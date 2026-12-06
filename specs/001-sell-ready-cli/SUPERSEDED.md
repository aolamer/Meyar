# Superseded

On 2026-12-06 the owner approved a pivot: Meyar is now a deterministic QA toolkit (checks library,
rule packs as YAML, store map, agent skills), not an AI agent that shops a store. This specification,
its plan and its 170 tasks describe the earlier product and are kept as history.

- Plan and decisions: [docs/pivot/2026-12-05-migration-plan.md](../../docs/pivot/2026-12-05-migration-plan.md)
- Current specification: [specs/002-qa-toolkit/spec.md](../002-qa-toolkit/spec.md)
- Constitution 2.0.0: `.specify/memory/constitution.md`

Parts that carry over: the safety layers (T018–T024), the browser layer (T025–T028), the demo store
(T035–T037, T043), amounts and VAT arithmetic (T039–T041), report plumbing. Tasks T029–T034, T038,
T042, T050–T054 and everything after T054 are not continued. The unfinished patches are in
`docs/pivot/parked/`.
