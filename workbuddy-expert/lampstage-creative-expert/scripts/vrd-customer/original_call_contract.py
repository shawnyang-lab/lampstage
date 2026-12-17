"""原创三图调用的纯输入合同，与固定 B04-r3 TypeScript 合同对齐。"""

import hashlib
import json
import math
import re


_ID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")
_REQUEST_ID = re.compile(r"[A-Za-z0-9._:-]{1,128}\Z")
_HASH = re.compile(r"[a-f0-9]{64}\Z")
_PROMPT_CONTROL = re.compile(r"[\x00-\x09\x0b-\x1f\x7f]")
_LABEL_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_MIMES = frozenset(("image/jpeg", "image/png", "image/webp"))
_JS_WHITESPACE = "\x09\x0a\x0b\x0c\x0d \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_MISSING = object()


class OriginalCallError(ValueError):
    """固定错误代码；消息不包含输入值。"""

    def __init__(self, code, status=400):
        self.code = code
        self.status = status
        super().__init__(code)


def _fail(code="invalid_original_input", status=400):
    raise OriginalCallError(code, status)


def _record(value):
    return type(value) is dict and all(type(k) is str for k in value)


def _utf16_length(value):
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def _valid(pattern, value):
    return type(value) is str and pattern.fullmatch(value) is not None


def _integer(value, minimum, maximum):
    """JSON 中的整数值小数与 JS number 相同，bool 则不是 number。"""
    return (type(value) is int and minimum <= value <= maximum
            or type(value) is float and math.isfinite(value) and value.is_integer()
            and minimum <= value <= maximum)


def valid_duration(value):
    """Return whether a new Lampstage video request uses an integer 3–15 seconds."""
    return _integer(value, 3, 15)


def _js_string(value):
    """让 Python JSON 字符串的代理项行为匹配 JSON.stringify。"""
    units = value.encode("utf-16-le", "surrogatepass")
    result = []
    index = 0
    while index < len(units):
        code = units[index] | (units[index + 1] << 8)
        if 0xD800 <= code <= 0xDBFF and index + 3 < len(units):
            following = units[index + 2] | (units[index + 3] << 8)
            if 0xDC00 <= following <= 0xDFFF:
                result.append(chr(0x10000 + ((code - 0xD800) << 10) + following - 0xDC00))
                index += 4
                continue
        if 0xD800 <= code <= 0xDFFF:
            result.append("\\u%04x" % code)
        else:
            result.append(json.dumps(chr(code), ensure_ascii=False)[1:-1])
        index += 2
    return '"' + "".join(result) + '"'


def _js_json(value):
    if type(value) is str:
        return _js_string(value)
    if type(value) is dict:
        return "{" + ",".join(_js_string(k) + ":" + _js_json(v) for k, v in value.items()) + "}"
    if type(value) is list:
        return "[" + ",".join(_js_json(v) for v in value) + "]"
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _sha(value):
    return hashlib.sha256(_js_json(value).encode("utf-8")).hexdigest()


def parse_original_input(value, preview=False):
    """校验并按 TS 属性顺序返回新字典。preview 仅接受预览字段。"""
    if not _record(value):
        _fail()
    allowed = {"input_contract", "mode", "reference_assets", "prompt", "duration", "delivery_policy"}
    if not preview:
        allowed.update(("request_id", "max_credits", "review_binding"))
    if set(value) - allowed:
        _fail("unknown_field")
    if value.get("input_contract") != "video-call-input@2" or value.get("mode") != "original_images":
        _fail()
    prompt = value.get("prompt")
    if type(prompt) is not str or not prompt.strip(_JS_WHITESPACE) or _utf16_length(prompt) > 10000 or _PROMPT_CONTROL.search(prompt):
        _fail("invalid_prompt")
    duration = value.get("duration")
    if not valid_duration(duration):
        _fail("invalid_duration")
    raw_refs = value.get("reference_assets")
    if type(raw_refs) is not list or len(raw_refs) != 3:
        _fail("invalid_references")
    refs = []
    for ref in raw_refs:
        if not _record(ref) or set(ref) - {"asset_id", "role", "label"} or not _valid(_ID, ref.get("asset_id")):
            _fail("invalid_reference")
        parsed = {"asset_id": ref["asset_id"]}
        for field in ("role", "label"):
            if field in ref:
                item = ref[field]
                if type(item) is not str or not item.strip(_JS_WHITESPACE) or _utf16_length(item) > 80 or _LABEL_CONTROL.search(item):
                    _fail("invalid_reference_label")
                parsed[field] = item
        refs.append(parsed)
    if len({r["asset_id"] for r in refs}) != 3:
        _fail("duplicate_references")
    parsed = {"input_contract": "video-call-input@2", "mode": "original_images", "reference_assets": refs,
              "prompt": prompt, "duration": int(duration)}
    if preview:
        if "delivery_policy" in value:
            if value["delivery_policy"] != "bounded_retry@1":
                _fail("invalid_delivery_policy")
            parsed["delivery_policy"] = "bounded_retry@1"
        return parsed
    if not _valid(_REQUEST_ID, value.get("request_id")):
        _fail("invalid_request_id")
    credits = value.get("max_credits")
    if not _integer(credits, 0, 1000000):
        _fail("invalid_max_credits")
    binding = value.get("review_binding")
    binding_fields = ("version", "project_id", "revision_id", "script_digest", "plan_digest", "frozen_input_digest")
    if (not _record(binding) or set(binding) != set(binding_fields) or not _integer(binding.get("version"), 1, 1)
            or not _valid(_ID, binding.get("project_id"))
            or not _valid(_ID, binding.get("revision_id"))
            or any(not _valid(_HASH, binding.get(field)) for field in binding_fields[3:])):
        _fail("invalid_review_binding")
    parsed["request_id"] = value["request_id"]
    parsed["max_credits"] = int(credits)
    parsed["review_binding"] = {field: 1 if field == "version" else binding[field] for field in binding_fields}
    if "delivery_policy" in value:
        if value["delivery_policy"] != "bounded_retry@1":
            _fail("invalid_delivery_policy")
        parsed["delivery_policy"] = "bounded_retry@1"
    return parsed


def _frozen_references(input_value, refs):
    if type(refs) is not list or len(refs) != 3:
        _fail("duplicate_reference_content")
    # TS 先比较 SHA 的集合大小，再逐张检查 SHA 的格式。
    if all(_record(ref) for ref in refs) and all(type(ref.get("sha256")) is str for ref in refs) and len({ref["sha256"] for ref in refs}) != 3:
        _fail("duplicate_reference_content")
    frozen = []
    for index, ref in enumerate(refs):
        expected = input_value["reference_assets"][index]
        if (not _record(ref) or ref.get("asset_id") != expected["asset_id"]
                or ref.get("role", _MISSING) != expected.get("role", _MISSING)
                or ref.get("label", _MISSING) != expected.get("label", _MISSING)
                or not _valid(_HASH, ref.get("sha256")) or type(ref.get("mime")) is not str or ref["mime"] not in _MIMES
                or not _integer(ref.get("size_bytes"), 1, 9007199254740991)):
            _fail("invalid_frozen_references")
        item = {"asset_id": ref["asset_id"], "sha256": ref["sha256"]}
        for field in ("role", "label"):
            if field in ref:
                item[field] = ref[field]
        frozen.append(item)
    return frozen


def original_frozen_input_digest(input_value, refs):
    """预览或提交输入的冻结摘要；refs 为服务器冻结资产记录。"""
    if not _record(input_value):
        _fail()
    # 提交字段不参与冻结摘要；仍由完整解析校验它们。
    parsed = parse_original_input(input_value, preview=False) if "request_id" in input_value else parse_original_input(input_value, preview=True)
    return _sha({"domain": "video-call-frozen-input@2", "input_contract": parsed["input_contract"],
                 "mode": parsed["mode"], "reference_assets": _frozen_references(parsed, refs),
                 "prompt": parsed["prompt"], "duration": parsed["duration"]})


def original_input_digest(input_value, refs):
    """提交摘要；review_binding 必须绑定当前冻结输入。"""
    parsed = parse_original_input(input_value)
    frozen = original_frozen_input_digest(parsed, refs)
    if parsed["review_binding"]["frozen_input_digest"] != frozen:
        _fail("review_binding_mismatch", 409)
    return _sha({"domain": "video-call-input-digest@2", "input": parsed, "frozen_input_digest": frozen})
