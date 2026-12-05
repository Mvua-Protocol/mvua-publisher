<p align="center">
  <img src="./assets/banner.svg" alt="Mvua Protocol publisher: public weather in, signed observations out" width="100%">
</p>

<h1 align="center">Mvua Protocol Publisher</h1>

<p align="center">
  <a href="./.github/workflows/ci.yml"><img src="https://github.com/Mvua-Protocol/mvua-publisher/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Stellar-testnet-14324e.svg" alt="Network: testnet">
  <img src="https://img.shields.io/badge/node-24-3c873a.svg" alt="Node 24">
</p>

<p align="center">
  <b>The off chain oracle publisher for <a href="https://github.com/Mvua-Protocol/mvua-contract">Mvua Protocol</a>: it turns public weather archives into signed, on chain rainfall observations.</b>
</p>

<p align="center">
  <a href="https://mvua-site.vercel.app"><b>mvua-site.vercel.app</b></a>
</p>

Mvua pays smallholder farmers automatically when on chain weather data crosses a predefined index trigger. That only works if the weather data on chain is trustworthy. This service is one publisher in the oracle: it fetches a day of rainfall from independent sources, corroborates them, scales the reading to an integer, signs the exact payload the contract will verify, and submits it to the on chain `oracle-adapter`.

> Status: **pre alpha**, in active development. Testnet only. Nothing here is deployed to mainnet.

## This repository in the whole project

Mvua Protocol is built as separate repositories under the [Mvua-Protocol](https://github.com/Mvua-Protocol) organization. **This repository is an off chain oracle publisher**: it holds no funds and decides no payouts. It only reads weather data and submits signed observations that the on chain core verifies independently.

| Layer                | Repository                                                        | What it does                                                            |
| -------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| On chain core        | [`mvua-contract`](https://github.com/Mvua-Protocol/mvua-contract) | Risk pools, policies, oracle adapter, trigger engine, payout vault.     |
| **Oracle publisher** | **`mvua-publisher`** (this repo)                                  | **Fetch weather archives, corroborate, sign, and submit observations.** |

The contract is the source of truth. This publisher is one of potentially several independent voices feeding it; the `oracle-adapter` aggregates a median and verifies every signature, so a single misbehaving or offline publisher cannot move the index on its own.

On testnet this publisher feeds the live [`oracle-adapter`](https://stellar.expert/explorer/testnet/contract/CCB4A2D3HYHRRL5XWEPRQPVPC4FD2GAU63WLQOXCW6AFLPNA64ETWSWF). The full deployment and the first settled season are on the [testnet deployment page](https://mvua-site.vercel.app/docs/reference/deployment).

## Why a separate repository

The publisher runs in a different place, on a different clock, with a different trust surface than the contracts:

- **Runtime**: this is a long running Node.js process with network egress and a signing key in memory. The contracts are deterministic on chain code with no I/O. Mixing them would drag an untrusted runtime into the audited core.
- **Trust boundary**: the contract must treat every observation as adversarial input and verify it. Keeping the publisher out of the contract repo keeps that boundary honest: the publisher earns no special trust from sharing a codebase.
- **Cadence**: the publisher iterates on data sources and scheduling far more often than the contract changes. Independent release cadences keep contract history clean.
- **Operators**: third parties can run their own publisher against the same contract without forking or building the contracts.

The one genuine coupling is the payload schema. See [The schema contract](#the-schema-contract).

## How a run works

A run reports a single UTC day and either submits one observation or aborts. By default that is the latest UTC day that ended at least 6 hours earlier, so a run that starts late, even just after midnight, never reports a day the weather sources have not finished. It never submits a half made reading: a missing observation is safe, a wrong one is not.

```
  Open-Meteo (primary) ─┐
                        ├─► corroborate ─► scale mm→i128 ─► sign (ed25519) ─► submit
  GFS model (cross) ────┘      within         value              payload         oracle-adapter
                              maxDelta         *scale             XDR             .submit(...)
```

1. **Fetch** the day from two independent sources: the [Open-Meteo](https://open-meteo.com) archive as primary (keyless, low latency) and, as the cross check, NOAA's GFS weather model served by Open-Meteo (`MVUA_CROSS_SOURCE=gfs`, the default). GFS comes from a different agency than the primary's ECMWF data and is available for yesterday everywhere. NOAA GHCN-Daily stations remain available as `MVUA_CROSS_SOURCE=noaa`, but most stations in the pilot regions stopped reporting daily in 2025, so use them only where a station is current. Note that Open-Meteo's free tier is for non-commercial use; an operator running for profit needs a licensed plan.
2. **Corroborate**: if the two sources disagree by more than `MVUA_MAX_SOURCE_DELTA` (in scaled units), the run throws and submits nothing.
3. **Scale**: millimetres are multiplied by `MVUA_VALUE_SCALE` and rounded to an integer, so a fractional reading becomes an exact `i128` the contract can store.
4. **Sign**: the payload is encoded to XDR and signed with the publisher ed25519 key. This is the message the contract reconstructs and verifies.
5. **Submit**: a separate fee paying account sends the transaction to `oracle-adapter.submit`.

Every failure path aborts before submission. The network steps are retried with exponential backoff before the run gives up: each source fetch up to 6 times over about 2.5 minutes (5, 10, 20, 40, 80 seconds), and the submission up to 4 times (2, 4, 8 seconds). A source disagreement is never retried. A retry or a rerun of the same day can never count twice: the oracle accepts each publisher's observation for a timestamp at most once (DR-0035), and the run reports `already submitted` instead of failing.

### Cache and replay

Each day's corroborated value is written to `cache/<region>-<metric>.json` (git ignored) before it is submitted, and the outcome is recorded once the oracle has it. If a submission fails or the process dies, the next run replays that day with the exact cached value, oldest first, before the new day; it does not refetch, because a source may have revised its figure. The oracle keeps only each publisher's latest observation and requires increasing timestamps, so a replayed backlog lands in order and only its newest day stays current. A day whose run failed before it had a value (a source was down) is not in the cache; the next run fetches and submits it, up to 7 days back, before the new day. If its sources are still down it is skipped, so it never blocks newer days. Delete the cache file only if you want to start over: the oracle still rejects anything already submitted.

### Uptime status

`npm run status [days]` (after `npm run build`) reads the cache and prints, per series, how many of the last `days` days (default 30) were submitted, which were missed, the uptime percentage and whether it meets the 99.5 percent target. Days before the cache's first entry are not counted. It reads no secrets, and the GitHub Actions workflow writes it to each run's summary.

### Running it on GitHub Actions

`.github/workflows/publish.yml` runs both registered publishers daily, scheduled every 3 hours from 06:15 to 21:15 UTC, not earlier so yesterday is complete in both sources (GitHub delays scheduled runs by hours and sometimes skips them; the first start of the day submits, and later starts find the day already submitted), one publisher after the other, and keeps each publisher's cache between runs. Each run's log and summary is the record of that day. It needs repository secrets `MVUA_PUBLISHER_SEED_HEX_A`, `MVUA_PUBLISHER_SEED_HEX_B` and `MVUA_SUBMITTER_SECRET`, and repository variables `MVUA_ORACLE_CONTRACT_ID`, `MVUA_REGION`, `MVUA_LATITUDE` and `MVUA_LONGITUDE`. The schedule stays off until the variable `MVUA_PUBLISH_ENABLED` is `true`, so it can be merged before the publishers are registered on the oracle; it can also be started by hand from the Actions tab.

### Running it daily

A run is one shot, so the operating system's scheduler starts it once a day. Pick a time a few hours after midnight UTC, so the previous day is complete in both archives. For example, with cron at 06:00 UTC:

```bash
0 6 * * * cd /opt/mvua-publisher && /usr/bin/node --env-file=.env dist/src/index.js >> publisher.log 2>&1
```

On Windows, Task Scheduler runs the same command daily: `schtasks /create /sc daily /st 06:00 /tn mvua-publisher /tr "cmd /c cd /d C:\mvua-publisher && node --env-file=.env dist\src\index.js >> publisher.log 2>&1"` (the time is local, so set it to the equivalent of 06:00 UTC). A non-zero exit code means the day was not submitted, so alert on it.

## The two keys

The `submit` call authenticates by the ed25519 signature over the payload, not by `require_auth`. Two distinct keys are therefore in play, and they must not be the same identity:

- **Publisher signing key** (`MVUA_PUBLISHER_SEED_HEX`): a raw 32 byte ed25519 seed. Its public key is registered on chain by the guardian. This key attests that the observation is genuine. Generate one with `npm run keygen`.
- **Submitter account** (`MVUA_SUBMITTER_SECRET`): an ordinary Stellar `S...` secret. It only pays the transaction fee and supplies a sequence number. It has no authority over the observation.

Keeping them separate means the fee paying account can be rotated or funded freely without touching the attestation identity, and a leaked submitter secret cannot forge observations.

## The schema contract

The contract verifies each submission by checking an ed25519 signature over the XDR of its `#[contracttype]` struct:

```rust
pub struct ObservationPayload {
    pub region: Symbol,
    pub metric: Symbol,
    pub timestamp: u64,
    pub value: i128,
}
```

A `#[contracttype]` struct is stored on the host as an `ScMap` whose keys are the field name `Symbol`s, and `to_xdr` emits those entries **sorted by key**. So the serialized field order is alphabetical, `metric, region, timestamp, value`, not the declaration order. `src/schema/observation.ts` reconstructs that exact `ScVal` and serializes it, so the bytes signed here are byte for byte what the contract verifies.

This is the single most likely point of silent divergence, so it is isolated in one `FIELD_ORDER` constant and pinned by a golden fixture test (`test/observation.xdr.test.ts`) against a Rust `to_xdr` reference. See [`test/fixtures/README.md`](./test/fixtures/README.md) for how to generate the reference. If the encoder and the contract ever drift, that test fails instead of every submission silently trapping.

## Getting started

To operate a publisher end to end (keys, registration, scheduling, monitoring and failures), follow the [publisher runbook](docs/RUNBOOK.md).

Requires Node.js 24 (pinned in `.nvmrc`).

```bash
npm ci                    # install pinned dependencies
cp .env.example .env      # then fill in the values
npm run keygen            # generate a publisher ed25519 identity
npm run build             # type check and compile to dist/
npm test                  # run the test suite
npm run dev 2026-09-28    # report one UTC day (defaults to yesterday)
```

Configuration is entirely through environment variables, validated at startup with zod; a missing or malformed value aborts the run before any work. See `.env.example` for the full contract, including the region, metric, coordinates, and NOAA station.

## Development

- Trunk based: short lived branches off `main`, no direct pushes to `main`.
- Conventional commits, subject line 72 characters or fewer.
- Before opening a PR: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build`, and `npm test` must all pass. CI enforces the same, plus a dependency audit, commit lint, and a secret scan.
- Determinism and fail closed behaviour are requirements, not preferences: the same inputs must produce the same bytes, and any doubt aborts the run.

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md).

## License

[MIT](./LICENSE).
