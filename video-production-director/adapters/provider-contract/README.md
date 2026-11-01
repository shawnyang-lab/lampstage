# Provider contract adapter

This directory documents the clean-room adapter boundary. An adapter receives a validated, serializable plan and returns request metadata, status events, and artifact metadata. The minimum method set is `getCapability`, `prepare`, `submit`, `getStatus`, `recover`, `download`, `cancel`, and `normalizeResult`. It must not hide capability failures as request failures. Credentials are supplied by the host's native secret configuration and are never stored in project files.

`scripts/providers/contract.py` performs a side-effect-free structural check before execution. The offline Mock implements the full method set, preserves request hashes during recovery, and returns truthful manifest-only download metadata. The current offline engine only uses local code; no provider SDK or network call is made by tests.

Provider-specific adapters may inject a transport for fake or host-authorized calls, but the adapter must keep request hash, parent hash, attempt, remote ID, and failure class in its normalized envelope. `capability_mismatch`, `request_failure`, and `transport_failure` remain separate states; an unknown submission is recovered by status lookup and is never blindly resubmitted.
