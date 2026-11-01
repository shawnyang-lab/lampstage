# Lampstage adapter

Lampstage is an external, unverified provider in the capability registry. The observed validation-v4 boundaries are recorded as data only: 5 s was the stable tested window, 6 s failed repeatedly, and some 4 s windows were rejected.

`adapter.py` implements the provider contract behind an injected transport. Its tests use fake responses only and cover request/parent hashes, attempt limits, status recovery, download failures, and capability rejection. With no transport configured it returns an explicit transport failure; it never creates a network client, reads credentials, or retries an unknown submission.

The live transport, current endpoint semantics, credentials, pricing, and execution capability remain unverified. A future host may inject an authorized transport only after readiness and Pilot approval.
