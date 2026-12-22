# Renewal integration rehearsal — December 22, 2026

Current deployed baseline: 09f6b3411df1c1c7136d0787c9141a9d68e63607. Isolated renewal candidate: 6c8984a87ccf24beb8b7def2cdabcafc6aae1df4. The candidate and current production changes are disjoint; this rehearsal preserves current artwork and the corrected ABC link. No public renewal checkout route, activation flag, database migration, provider mutation or payment is authorized by this build.

The existing release build now also runs the three focused renewal suites, the isolated paid-renewal SQL verification fixture and fixed Live TV poster regression. All fixture Node processes inherit the existing credential-stripped test environment. This branch is for preview only, not production promotion.

Read-only connected check: both paid and legacy renewal execution controls disabled, live checkout control disabled, zero paid renewal send operations and completions, four linked services. Roomba ticket #713180 reopened and high-priority escalation requested; no technical reply establishing extension semantics found as of this review. General renewal execution, trial conversion and custom rate changes remain gated.
