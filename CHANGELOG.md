# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2027-01-02

### Fixed

- A run reported "yesterday" by the clock when it actually started, so a scheduled start that GitHub delayed past midnight reported a day that had ended minutes earlier (the 21:15 UTC start of 2026-12-04 ran at 00:55 on 2026-12-05 and reported 2026-12-04, before the weather sources may have finished it). A run now reports the latest UTC day that ended at least 6 hours earlier (`src/day.ts`); a start before 06:00 UTC falls back to the day before, which is normally already submitted. The value that day was correct (0 mm in the dry season, both sources agreeing), but in a rainy season it could have signed a part-day total.
- A day whose run failed before it had a value was lost for good: the cache only replays days it already holds, and on 2026-11-20 and 2026-11-21 one publisher's GFS fetch failed four times, so that publisher never reported 2026-11-19 or 2026-11-20. The next run now also fetches and submits any days missed since the newest cached day (up to 7), oldest first; a missed day whose sources are still down is skipped so it cannot block newer days. Source fetches also retry longer, 6 tries over about 2.5 minutes instead of 4 over 14 seconds.
- The built entrypoint is `dist/src/index.js` (the build compiles `src/` and `test/` together under `dist/`), but the daily workflow, `npm start`, the `bin` entry and the README's cron and Task Scheduler examples all pointed at `dist/index.js`. The first scheduled run failed with `Cannot find module`; all of them now use the right path.

### Security

- `axios` 1.20.0 to 1.22.0 through an npm override, for GHSA-6746-99mh-37fc and GHSA-26pv-57r2-4g6r. `@stellar/stellar-sdk` pins 1.20.0 exactly, including in its latest release (17.5.0), so the override is needed until the SDK updates it. The publisher does not call `axios` directly; the SDK uses it for network requests.

### Changed

- README links the `oracle-adapter` redeployed on testnet with the rent fix (mvua-contract DR-0046), which this publisher has reported to since 2027-01-01. Its first data day there is 2026-12-31; the 30 day live run was on the previous oracle.
- The daily workflow now starts every 3 hours from 06:15 to 21:15 UTC (six starts, none before yesterday is complete in both sources) instead of once a day at 06:00 UTC. GitHub delayed the daily start by 6 to 11 hours through November and skipped both scheduled starts on 2026-12-01 (that day, and 2026-11-30, were run by hand). The first start of the day submits; later starts report `already submitted` and send no transaction, so a day is never counted twice.
- The cross check source is now NOAA's GFS model via Open-Meteo by default (`MVUA_CROSS_SOURCE=gfs`), with NOAA GHCN-Daily stations still selectable (`noaa`). Most GHCN-Daily stations in Kenya, Nigeria and Tanzania stopped reporting daily in 2025 (Kano's last value is from June 2025), so a NOAA cross check would refuse to submit almost every day (DR-0039). The Open-Meteo source takes an optional `model`.

### Added

- Publisher runbook (P2.3.3, `docs/RUNBOOK.md`): everything a third party needs to run a publisher from the documentation alone: requirements and costs, keys, registration through the 7 day timelock, configuration, a first run, daily scheduling, monitoring, a table of failures and what to do, key rotation and retirement, and a security checklist. Linked from the README.
- Uptime status (P2.2.3): `npm run status [days]` reports, from the observation cache, the days submitted and missed over the last 30 days (by default), the uptime percentage and whether it meets the 99.5% target. The daily workflow writes it to each run's summary, even when the run failed. The publisher is a one-shot run, so status comes from the cache rather than an HTTP endpoint.
- A scheduled GitHub Actions workflow (`publish.yml`) runs publishers A and B daily on testnet, keeps their caches between runs, and records each day in the run summary. It stays off until the repository variable `MVUA_PUBLISH_ENABLED` is `true`.

## [0.1.0] - 2026-11-09

### Added

- Repository governance baseline: README, contributing guide, security policy, code of conduct, MIT license, issue and pull request templates, and CI (typecheck, lint, format, build, test, dependency audit, commit lint, and secret scanning), mirroring `mvua-contract` for a Node 24 TypeScript service.
- Pinned toolchain and dependency set: Node 24 (`.nvmrc`, `engines`), TypeScript strict configuration, ESLint and Prettier, and exact-version dependencies (`@stellar/stellar-sdk`, `tweetnacl`, `zod`) with the lockfile to be committed on first install.
- Publisher service scaffold (Sprint 2.1, P2.1.1): a one-shot run that fetches a day of rainfall from Open-Meteo (primary) and NOAA GHCN-Daily (cross-check), normalizes and corroborates them, scales the value to the on-chain integer, ed25519-signs the XDR of `ObservationPayload { region, metric, timestamp, value }`, and submits it to `oracle-adapter.submit` on testnet. Fails closed on any unreachable source, failed validation, or source disagreement.
- Shared observation schema (P2.1.3 seed): `src/schema/observation.ts` reconstructs the contract's `#[contracttype]` payload as a sorted `ScVal` map and serializes it to XDR, with a golden fixture test (`test/observation.xdr.test.ts`) whose expected bytes are cross-checked against the Rust `to_xdr` reference so the off-chain signer and on-chain verifier cannot silently diverge.
- Startup configuration and secret handling (P2.1.2 seed): `src/config.ts` validates every environment variable with `zod` and separates the ed25519 publisher signing identity from the fee-paying transaction submitter; `.env.example` documents the full contract.
- README links the live testnet `oracle-adapter` this publisher feeds and the site's testnet deployment page, where the first settled season is recorded. The link points at the oracle redeployed on 2026-11-09 with the replay fix (DR-0035).
- Retries and daily scheduling (Sprint 2.2, P2.2.1): `src/retry.ts` retries both source fetches and the submission up to 4 times with exponential backoff (2, 4, 8 seconds). A submission the oracle rejects as a replay (`ReplayedObservation`, contract error 309, DR-0035) counts as already submitted, so a retry or a rerun of the same day never double counts. The run stays one shot; the README documents running it daily with cron or Windows Task Scheduler.
- Observation cache and replay (Sprint 2.2, P2.2.2): `src/cache.ts` keeps each day's value and submission outcome in `cache/<region>-<metric>.json`, written atomically. A run first replays cached days whose submission failed, oldest first and with the exact cached value, then reports the new day, and stops at the first failure so days always land in timestamp order.

### Changed

- `submitObservation` no longer returns a ring `slot`, which the fixed oracle no longer has (DR-0035); `hash` is `null` when the oracle already holds the observation.

### Security

- `zod` pin raised from `3.24.1` to `4.6.7` to clear GHSA-mrhx-c7xc-m3w5 (memory exhaustion validating oversized constrained collections, fixed only in 4.6.6 and later). The configuration schema in `src/config.ts` needed no changes; behavior is unchanged (DR-0034).
- Lockfile refresh moves the transitive `follow-redirects` (via `@stellar/stellar-sdk` and `axios`) from `1.16.0` to `1.16.2`, clearing three high severity credential header advisories (GHSA-q3jh-wrc6-jgq8, GHSA-8r9p-f939-6h3c, GHSA-mrwp-f3q8-3g9p).

[Unreleased]: https://github.com/Mvua-Protocol/mvua-publisher/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/Mvua-Protocol/mvua-publisher/releases/tag/v0.2.0
[0.1.0]: https://github.com/Mvua-Protocol/mvua-publisher/releases/tag/v0.1.0
