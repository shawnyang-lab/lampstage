# Clean-room checklist

- [ ] No Hypit package, runtime, CLI, private endpoint, credential, or source file is imported.
- [ ] Every provider entry names its source and verification state; unverified entries are gated before execution.
- [ ] Dependencies and licenses are inventoried before distribution.
- [ ] Project inputs and generated outputs have hashes and version records.
- [ ] Dry-runs use `runs/_dryrun/<run-id>/` and cannot write `candidates/`, `results/`, or `final/`.
- [ ] Offline tests pass with network and paid-service calls disabled.
- [ ] Real provider tests, if added later, use host-native credential configuration and an isolated project.

## License ledger template

| Component | Version | Source URL/path | License | Verification date | Notes |
|---|---|---|---|---|---|
| _fill before release_ | | | | | |
