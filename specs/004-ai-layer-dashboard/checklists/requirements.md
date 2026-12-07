# Specification Quality Checklist: Optional AI layer and screen map dashboard

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-07
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs). Checked by search: no language, framework, library or
  vendor name appears, except that "Claude" is named once in FR-002a as one of the two ways to reach a model, which is a
  scope decision the owner took (clarification of 2026-12-07) and not a design detail. "Model", "report", "map",
  "journey", "exit status" and the result formats are what the developer sees and chooses, as in specs 002 and 003.
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders. The reader is the store's developer-owner, as before.
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain. None were needed: the four open questions (does the model drive the app,
  which part of the constitution is amended, may a finding fail a build, may the dashboard act) were answered in the
  Clarifications section with the defaults the description and the constitution give, and the five questions of the
  clarify session (agent access, hosted-model confirmation, ways to reach a model, how the layer runs, dismissals) are
  answered there too.
- [x] Requirements are testable and unambiguous. The caps (FR-006), the length limit of a note (FR-015) and the default
  port (FR-060) are left as "defaults the developer can change"; the plan sets the numbers. Each has an observable
  outcome already (the report says how many were read; the dashboard says the port is taken).
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined (7 stories)
- [x] Edge cases are identified (16)
- [x] Scope is clearly bounded (an opinion layer on saved files, a proposal layer behind the existing approval step, a
  read-only local dashboard; no driving, no gating, no hosting, no new measurement)
- [x] Dependencies and assumptions identified (specs 002 and 003; a model the developer supplies; the constitution
  amendment of FR-070 to FR-075 first)

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria (FR-001 to FR-008 in stories 1 and 2, FR-010 to FR-017
  in story 1, FR-020 to FR-022 in story 2, FR-030 to FR-036 in story 4, FR-040 to FR-042 in story 6, FR-050 to FR-053 in
  story 5, FR-060 to FR-068 in story 3, FR-070 to FR-075 in the owner's approval of the amendment)
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- **Constitution**: Principle IV already reserves the layer as "opt-in, off by default and outside this version", so this
  spec amends it and does not bypass it. The owner decided on 2026-12-07 that it is MAJOR (4.0.0), because the extension
  of Principle II lets pictures go to a model the developer names. The wording is still for the owner to approve.
- **Decisions taken here for the owner to change**: findings never affect the exit status or JUnit (no opt-in gate);
  the dashboard is read-only; on Android a persona is verified and never set; proposals come only from saved files
  and never from visiting the store or app.
- **Honest limit written into the spec**: the routine suite proves the layer handles any answer safely (FR-021, FR-022),
  not that a model finds bugs; User Story 7 gives the developer a measure on the demo.
