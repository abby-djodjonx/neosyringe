# Qualify and publish the same archives

The release pipeline builds a clean revision, packs its six public packages once, qualifies those archives, and uploads them with the evidence. The npm job downloads that bundle and verifies it before publishing the same bytes. It does not build or pack again. A retry skips an existing npm version only when its integrity equals the qualified archive; a conflicting version stops the whole preflight before the first publication.

## Prepare a candidate locally

Use an isolated worktree. Finish the version changes and migration notes, review and commit the result before preparing the candidate. Then run `pnpm sync-readme` to generate the ignored package README from that revision. The commit must contain the final source, lockfile and package metadata; `candidate.mjs` refuses a dirty checkout or a stale package README.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm sync-readme
node scripts/ci/candidate.mjs --out /tmp/neosyringe-release/candidate
node scripts/ci/prepare-performance-baselines.mjs --out /tmp/neosyringe-baselines
NEOSYRINGE_BASELINES=/tmp/neosyringe-baselines node scripts/ci/qualify.mjs \
  --candidate /tmp/neosyringe-release/candidate/candidate.json \
  --ledger docs/release/qualification-ledger.json \
  --logs /tmp/neosyringe-release/qualification --run --measure
```

`prepare-performance-baselines.mjs` checks out the exact commits pinned in `scripts/ci/performance-plan.json`, fetches a pinned commit if absent, installs its lockfile and builds it. The baseline worktrees remain available for inspection; remove them with `git worktree remove` when no longer needed. No source dist is swapped between checkouts.

The tracked ledger is a planning document. In `--run` mode, the tool derives an executed ledger from this invocation: every mandatory command must pass, every referenced proof must exist and be covered by a command, and every required topic must have evidence. It writes that executed ledger beside the logs without changing the planning document. `--accept-recorded` remains available for inspecting historical evidence, but it cannot produce an executable publication receipt.

An ordinary `--run` without `--measure` cannot qualify a release: the mandatory performance and soak commands would be missing. The complete campaign may take hours and should run without competing work. Shared CI runners can legitimately give an inconclusive result. Use a controlled runner to investigate such results; do not turn them into successes.

## Performance contract

The plan preserves the references of the previous campaign:

| Cases | Pinned reference |
|---|---|
| 10 and 100 services, all five shapes and four profile/mode combinations | `ba192b457f0efa13149cc7f64a647c7d9b5c86b3` |
| 1000 services, all five shapes and four combinations | `09f992cf4a9bcf38c04ce1e015f75ac31f988fd8` |
| 5000 services, flat, four combinations | `09f992cf4a9bcf38c04ce1e015f75ac31f988fd8` |

The historical base does not establish a large-graph baseline for every case, so those groups explicitly use the same intermediate reference as the recorded campaign. They are not described as a comparison against `ba192b4`.

Each pair uses the current measurement harness and the same TypeScript, Node, machine, matrix and locked batch sizes. It records the source and harness revisions, dirty flags, lockfile/build hashes, generated module hash and raw samples. The selected compiler modules must actually resolve inside the selected core distribution. The archives must match the candidate build before measurement.

The runner calibrates both variants, takes the union of their batch sizes and measures them sequentially. It requires five process groups and seven samples, including builds at 1000 and 5000. No large build is silently exempted. `--strict` rejects both failing and inconclusive budgets. The qualification also validates complete case coverage and all required metrics. Existing informative comparisons keep their original behavior without `--strict`.

The previously recorded regressions are not declared fixed by a tooling change. This gate must measure them again and refuses publication if they remain outside the unchanged budget.

## Verify without publishing

```sh
node scripts/ci/publish-candidate.mjs \
  --candidate /tmp/neosyringe-release/candidate/candidate.json \
  --qualification /tmp/neosyringe-release/qualification/qualification.json \
  --source <qualified-40-character-source-sha>
```

This command only verifies the local bundle and prints its publication order. The release workflow adds the explicit publication and provenance flags when it is authorized to publish. The verifier checks the source, complete package set, archive bytes, metadata, dependencies, logs, executed ledger and performance reports. It snapshots the verified archive bytes before passing their paths to npm with lifecycle scripts disabled.

The evidence format is an integrity contract inside the trusted workflow, not a cryptographic attestation of an arbitrary third-party run. A person who controls all files can forge a bundle. The CI upload/download boundary and the trusted job producing the bundle remain part of the trust model. npm provenance is additional evidence, not a substitute for verifying the bundle.
