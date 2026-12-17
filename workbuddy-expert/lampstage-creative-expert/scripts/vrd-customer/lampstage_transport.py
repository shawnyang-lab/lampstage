"""Native Lampstage HTTP transport. Never logs credentials or supplier responses."""
from __future__ import annotations

import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import ssl
import tempfile
from urllib.parse import parse_qs, urlsplit

from lampstage_call_core import ApiError
import vrd_records as rec


_BASE = 'https://lampstage.com/api/v1'
_ID = re.compile(r'[A-Za-z0-9_-]{1,128}\Z')
_DIGEST = re.compile(r'[a-f0-9]{64}\Z')
_JSON_LIMIT = 1024 * 1024
_VIDEO_LIMIT = 150 * 1024 * 1024
_IMAGE_LIMIT = 5 * 1024 * 1024
_OUTPUT_LIMIT = 500 * 1024 * 1024
# Only pass through first-party, named error codes.  Response bodies, URLs, and
# provider-controlled free text remain private and are never returned verbatim.
_SAFE_CODES = frozenset({
    # Common HTTP/API and readiness errors.
    'not_found', 'invalid_api_key', 'unauthorized', 'forbidden', 'invalid_request',
    'invalid_json', 'request_too_large', 'rate_limited', 'insufficient_credits',
    'video_call_unavailable', 'single_call_unavailable', 'quota_exceeded',
    'asset_not_ready', 'input_not_ready', 'output_not_ready', 'model_unavailable',
    'capability_unavailable', 'service_unavailable', 'not_ready',
    'video_call_not_ready', 'preview_unavailable', 'unavailable',
    'single_call_backend_unavailable', 'original_backend_unavailable',
    'single_call_price_unconfigured', 'video_generation_paused',
    'private_storage_unavailable', 'single_call_worker_unavailable',
    'readiness_unavailable', 'account_balance_unavailable', 'insufficient_account_balance',
    # Video-call input and identity contract errors.
    'invalid_input', 'unknown_field', 'invalid_request_id', 'invalid_max_credits',
    'invalid_motion_asset_id', 'invalid_prompt', 'invalid_duration',
    'invalid_references', 'invalid_reference', 'invalid_reference_label',
    'invalid_delivery_policy', 'invalid_original_input', 'invalid_review_binding',
    'invalid_frozen_references', 'duplicate_references', 'duplicate_reference_content',
    'max_credits_exceeded', 'request_id_conflict', 'review_binding_mismatch',
    'invalid_original_identity', 'authorization_changed', 'delivery_policy_unavailable',
    'video_job_limit',
    # Asset and execution lifecycle errors intentionally exposed by the API.
    'motion_asset_not_found', 'motion_audio_required', 'motion_content_changed',
    'unsupported_motion_media', 'reference_asset_not_found', 'reference_content_changed',
    'frozen_asset_changed', 'not_single_call', 'invalid_single_call',
    'no_submission_to_reconcile', 'provider_permit_unavailable', 'submission_unknown',
    'call_busy', 'manual_review_required', 'single_call_needs_reconciliation',
    'single_call_failed', 'single_call_output_quality_failed',
    # Provider classifications are emitted as fixed first-party codes only.
    'provider_auth_rejected', 'provider_upload_rejected', 'provider_upload_malformed',
    'provider_permit_unavailable', 'provider_submission_rejected', 'submission_conflict',
    'submission_response_unknown', 'submission_http_unknown', 'submission_transport_unknown',
    'provider_transport_unavailable', 'provider_http_unavailable', 'provider_http_rejected',
    'provider_task_not_found', 'provider_task_failed', 'provider_response_unknown',
    'provider_results_invalid', 'cancel_unsupported', 'not_single_call', 'invalid_single_call',
    # Image-content errors can be returned by the asset endpoints used by this client.
    'asset_not_found', 'file_too_large', 'invalid_image', 'invalid_image_location',
    'invalid_multipart', 'missing_file', 'image_content_changed',
})


def _safe_id(value):
    return isinstance(value, str) and _ID.fullmatch(value) is not None


def _media_type(content, kind):
    """Derive MIME and an anonymous extension from the frozen bytes."""
    if kind == 'image':
        if content.startswith(b'\x89PNG\r\n\x1a\n'):
            return 'image/png', '.png'
        if content.startswith(b'\xff\xd8\xff'):
            return 'image/jpeg', '.jpg'
        if content.startswith(b'RIFF') and content[8:12] == b'WEBP':
            return 'image/webp', '.webp'
    if kind == 'video':
        if len(content) >= 12 and content[4:8] == b'ftyp':
            if content[8:12] == b'qt  ':
                return 'video/quicktime', '.mov'
            return 'video/mp4', '.mp4'
        if content.startswith(b'\x1a\x45\xdf\xa3'):
            return 'video/webm', '.webm'
    raise ApiError('invalid_media')


def _public_ip(host):
    try:
        addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        ips = [item[4][0] for item in addresses]
        if not ips or any(not ipaddress.ip_address(ip).is_global for ip in ips):
            raise ApiError('unsafe_output_host')
        return ips[0]
    except ApiError:
        raise
    except (OSError, ValueError, IndexError):
        raise ApiError('network_error') from None


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, port, ip, timeout):
        super().__init__(host, port=port, timeout=timeout, context=ssl.create_default_context())
        self._ip = ip

    def connect(self):
        raw = socket.create_connection((self._ip, self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


class NativeTransport:
    def __init__(self, key=None, base_url=_BASE, connection_factory=None):
        if base_url != _BASE:
            raise ApiError('invalid_base_url')
        self._key = os.environ.get('LAMPSTAGE_API_KEY') if key is None else key
        self._factory = connection_factory or _PinnedHTTPSConnection

    def _connection(self, host):
        ip = _public_ip(host)
        try:
            return self._factory(host, 443, ip, 30)
        except (OSError, TimeoutError):
            raise ApiError('network_error') from None

    def _exchange(self, host, method, target, payload=None, headers=None):
        conn = self._connection(host)
        try:
            conn.request(method, target, body=payload, headers=headers or {})
            return conn, conn.getresponse()
        except (OSError, TimeoutError, http.client.HTTPException, ValueError):
            conn.close()
            raise ApiError('network_error') from None

    @staticmethod
    def _read_limited(response, limit):
        chunks = []
        remaining = limit
        while True:
            chunk = response.read(min(65536, remaining + 1))
            if not chunk:
                return b''.join(chunks)
            remaining -= len(chunk)
            if remaining < 0:
                raise ApiError('response_too_large')
            chunks.append(chunk)

    @staticmethod
    def _decode(response):
        raw = NativeTransport._read_limited(response, _JSON_LIMIT)
        try:
            result = json.loads(raw)
            if not isinstance(result, dict):
                raise ValueError()
            return result
        except (ValueError, UnicodeError):
            raise ApiError('invalid_response') from None

    @staticmethod
    def _http_error(response):
        # Remote free text and URLs are never propagated, including on failure.
        try:
            data = NativeTransport._decode(response)
            code = data.get('code')
            if not isinstance(code, str) or code not in _SAFE_CODES:
                error = data.get('error')
                code = error.get('code') if isinstance(error, dict) else error
            if isinstance(code, str) and code in _SAFE_CODES:
                return ApiError(code, response.status)
        except ApiError:
            pass
        defaults = {400: 'invalid_request', 401: 'invalid_api_key', 403: 'forbidden',
                    402: 'insufficient_credits', 404: 'not_found', 429: 'rate_limited'}
        return ApiError(defaults.get(response.status, 'remote_error'), response.status)

    def _json_request(self, method, path, body=None, *, auth=True, headers=None, payload=None):
        if auth and (not isinstance(self._key, str) or not self._key):
            raise ApiError('api_key_unconfigured')
        request_headers = {'Accept': 'application/json'}
        if auth:
            request_headers['Authorization'] = 'Bearer ' + self._key
        if headers:
            request_headers.update(headers)
        if payload is None and body is not None:
            try:
                payload = json.dumps(body, allow_nan=False, separators=(',', ':')).encode('utf-8')
            except (ValueError, TypeError):
                raise ApiError('invalid_request') from None
            request_headers['Content-Type'] = 'application/json'
        if payload is not None and len(payload) > _VIDEO_LIMIT + 1024:
            raise ApiError('request_too_large')
        conn, response = self._exchange('lampstage.com', method, '/api/v1' + path, payload, request_headers)
        try:
            if 300 <= response.status < 400:
                raise ApiError('unexpected_redirect', response.status)
            if not 200 <= response.status < 300:
                raise self._http_error(response)
            return self._decode(response)
        except (OSError, TimeoutError, http.client.HTTPException):
            raise ApiError('network_error') from None
        finally:
            conn.close()

    def request(self, method, path, body=None) -> dict:
        if not isinstance(method, str) or not isinstance(path, str):
            raise ApiError('invalid_request_path')
        if method == 'GET' and body is None and path in ('/capabilities', '/account/usage'):
            return self._json_request(method, path, auth=path != '/capabilities')
        if method == 'POST' and path in ('/video-calls/preview', '/video-calls') and isinstance(body, dict):
            return self._json_request(method, path, body)
        if method == 'GET' and body is None and path.startswith('/video-calls?'):
            try:
                query = parse_qs(path.partition('?')[2], keep_blank_values=True, strict_parsing=True)
            except ValueError:
                raise ApiError('invalid_request_path') from None
            if set(query) == {'request_id'} and len(query['request_id']) == 1 and _safe_id(query['request_id'][0]) and path == '/video-calls?request_id=' + query['request_id'][0]:
                return self._json_request(method, path)
        match = re.fullmatch(r'/video-calls/([A-Za-z0-9_-]{1,128})(/reconcile)?', path)
        if match and ((method == 'GET' and body is None and not match[2]) or
                      (method == 'POST' and body is None and bool(match[2])) or
                      (method == 'POST' and isinstance(body, dict) and bool(match[2]))):
            return self._json_request(method, path, body)
        raise ApiError('invalid_request_path')

    def download(self, video_call_id, destination: Path) -> None:
        if not _safe_id(video_call_id) or not isinstance(destination, Path) or not destination.is_absolute():
            raise ApiError('invalid_download')
        # Reserve before making a request. An existing file is never changed.
        try:
            out = destination.open('xb')
        except FileExistsError:
            raise ApiError('output_exists') from None
        except OSError:
            raise ApiError('invalid_download') from None
        completed = False
        try:
            if not isinstance(self._key, str) or not self._key:
                raise ApiError('api_key_unconfigured')
            host, path = 'lampstage.com', '/api/v1/video-calls/' + video_call_id + '/output'
            headers = {'Authorization': 'Bearer ' + self._key, 'Accept': 'application/octet-stream'}
            for hop in range(2):
                conn, response = self._exchange(host, 'GET', path, headers=headers)
                try:
                    if response.status in (302, 303, 307, 308) and hop == 0:
                        location = response.getheader('Location')
                        target = urlsplit(location or '')
                        try:
                            port = target.port
                        except ValueError:
                            raise ApiError('unsafe_output_url') from None
                        if (target.scheme != 'https' or not target.hostname or target.username or
                                target.password or port not in (None, 443) or target.fragment or
                                not target.hostname.isascii()):
                            raise ApiError('unsafe_output_url')
                        host = target.hostname
                        # _connection pins a validated public DNS address on the next hop.
                        path = (target.path or '/') + ('?' + target.query if target.query else '')
                        headers = {'Accept': 'application/octet-stream'}
                        continue
                    if 300 <= response.status < 400:
                        raise ApiError('unexpected_redirect', response.status)
                    if not 200 <= response.status < 300:
                        raise self._http_error(response)
                    remaining = _OUTPUT_LIMIT
                    while True:
                        chunk = response.read(min(65536, remaining + 1))
                        if not chunk:
                            completed = True
                            break
                        remaining -= len(chunk)
                        if remaining < 0:
                            raise ApiError('response_too_large')
                        out.write(chunk)
                    break
                finally:
                    conn.close()
        except (OSError, TimeoutError, http.client.HTTPException):
            raise ApiError('network_error') from None
        finally:
            out.close()
            if not completed:
                destination.unlink(missing_ok=True)

    def upload(self, file_path, kind) -> dict:
        if kind not in ('image', 'video') or not isinstance(file_path, (str, Path)):
            raise ApiError('invalid_upload')
        path = Path(file_path)
        if not path.is_absolute() or not path.is_file():
            raise ApiError('invalid_upload')
        limit = _IMAGE_LIMIT if kind == 'image' else _VIDEO_LIMIT
        try:
            if path.stat().st_size > limit:
                raise ApiError('input_too_large')
            with path.open('rb') as source:
                content = source.read(limit + 1)
            if len(content) > limit:
                raise ApiError('input_too_large')
        except ApiError:
            raise
        except (OSError, ValueError):
            raise ApiError('invalid_media') from None
        mime, suffix = _media_type(content, kind)
        frozen = None
        try:
            with tempfile.NamedTemporaryFile(prefix='vrd-upload-', suffix=suffix, delete=False) as tmp:
                frozen = Path(tmp.name)
                tmp.write(content)
            rec.validate_media(frozen, kind)
        except (OSError, ValueError):
            raise ApiError('invalid_media') from None
        finally:
            if frozen is not None:
                frozen.unlink(missing_ok=True)
        digest = hashlib.sha256(content).hexdigest()
        boundary = 'vrd' + os.urandom(12).hex()
        prefix = (f'--{boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\n{kind}\r\n'
                  f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="input{suffix}"\r\n'
                  f'Content-Type: {mime}\r\n\r\n').encode('ascii')
        payload = prefix + content + f'\r\n--{boundary}--\r\n'.encode('ascii')
        raw = self._json_request('POST', '/video-assets' if kind == 'video' else '/assets', auth=True,
                                 headers={'Content-Type': 'multipart/form-data; boundary=' + boundary},
                                 payload=payload)
        result = {}
        for key in ('asset_id', 'id'):
            if _safe_id(raw.get(key)):
                result[key] = raw[key]
        if not result:
            raise ApiError('invalid_response')
        if isinstance(raw.get('sha256'), str) and _DIGEST.fullmatch(raw['sha256']):
            result['sha256'] = raw['sha256']
        else:
            raise ApiError('invalid_response')
        if result['sha256'] != digest:
            raise ApiError('remote_input_mismatch')
        return result
