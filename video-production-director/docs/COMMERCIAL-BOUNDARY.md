# Commercial Boundary

## Clean-room rule

This project uses public Hypit documentation as product research. It does not copy or import Hypit source code, runtime packages, private endpoints, credentials, project records, or test media.

The implementation owns its own:

- project files and JSON contracts;
- semantic timeline and component model;
- provider adapter boundary;
- local media engine;
- candidate/result lineage;
- QA and delivery records.

## Credentials

Provider credentials are supplied by the host's supported native configuration. They are never requested in chat, stored in project records, printed in logs, or copied into release packages.

## Release allowlist

A release may include:

- skill entrypoint and public documentation;
- schemas and templates;
- reviewed local scripts;
- reviewed provider adapters;
- tests and synthetic fixtures;
- provenance and third-party notices.

A release must exclude:

- customer media;
- personal provider keys;
- signed URLs;
- old research projects;
- task histories containing secrets;
- unreviewed provider code;
- private Hypit material;
- generated outputs whose rights are not documented.

## Verification levels

- design-compatible: contracts and architecture reviewed;
- workflow-verified: local plans, records, isolation, and recovery tested;
- execution-verified: authorized provider calls produce traceable artifacts;
- commercially-ready: clean environment, provenance, credentials, packaging, quality, and user acceptance pass.

Do not label a lower level as a commercial release.

