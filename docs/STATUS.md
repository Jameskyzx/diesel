# Project status / 当前项目状态

The current-state index. Detailed release narratives up to 2026-10-17 are frozen in
[STATUS-HISTORY-2026-10-17.md](STATUS-HISTORY-2026-10-17.md) and
[STATUS-HISTORY-2026-10-04.md](STATUS-HISTORY-2026-10-04.md); operator records stay in
[evidence/operations](evidence/operations/).
本文件只记录现在是什么状态。历史过程见上面的冻结日志。

## Production / 线上

- Public read-only demo: <https://diesel.jamesky.site>.
- Last operator readback: 2026-12-04T19:49+00:00, `/api/health` `status=ok`, release
  `7079bcf0c8e574af5bea5204f1897d22af6c8adc`. This is an operator observation, not a
  continuously verified claim.
- Production database: host-local PostgreSQL 17 on the VPS since 2026-12-04 19:01 UTC
  (ADR-283, [DEPLOYMENT.md](DEPLOYMENT.md) §4.7). Nightly dumps stay on the host (14 kept) and
  are pulled to the operator's Mac (30 kept). The Tokyo Supabase project is untouched and kept
  as a fallback until at least 2026-12-19.
- Release 2026-10-24 (full governance release, durable operation `11a8fcdb`, completed
  12:40 UTC, exit 0, host `COMMITTED` / `PUBLISH_FINALIZED`): customer feedback capture
  (AI-drafted, human-confirmed `engine_feedback`), the model page `/products/<model>`, the
  feedback comparison page, CSV/JSON export, the chat feedback lookup (ADR-276) and the Next.js
  16.4.1 / Vite 8.1.6 security upgrade are live. Migration `0015` was applied beforehand in the
  maintenance lock and production readback verified it (16 repository migrations plus one
  recognized legacy entry). The release exported and rehearsed a v6 governance snapshot,
  republished the 97-country fixtures, kept the 24 catalogue models unchanged and published 14
  fictional demo feedback records; `/api/product-feedback` returns 14 demo records and `/`,
  `/products`, `/products/DEMO-H13-460`, `/products/feedback`, `/products/brief`, `/map` return
  200.
- Before `0015` only a schema-only `pg_dump` was taken (the migration adds tables and an enum
  value and changes no existing rows; a full dump does not complete over the slow Supabase link).
  Browser and live-AI acceptance were not rerun against production.
- Release 2026-10-24 (full governance release, durable operation `19264c12`, completed
  19:33 UTC, exit 0, host `COMMITTED` / `PUBLISH_FINALIZED`): the dependency advisory fixes
  `postal-mime` 4.0.8 and `undici` 7.30.1 (DEPENDENCY_SECURITY.md) are live and installed in the
  release tree. No migration; the catalogue (24) and the 14 demo feedback records were kept
  unchanged, and the public routes above return 200.
- Release 2026-10-28 (application release, durable operation `2fe3721b`, completed 05:04 UTC,
  exit 0, host `COMMITTED` / `APPLICATION_VERIFIED_V2`; the 18 data-table fingerprints are
  identical before and after): country details now read the detail rows and the applicability
  comparison in one pipelined wave after the coverage gate (7 → 5 database round-trips for a
  filtered lookup, ARCHITECTURE.md). The canary's `CHN` non-road lookup returned 200 in 1.7–2.7 s
  end to end after the switch.
- Release attempt 2026-11-23 (`08d440a4`, full governance release of the November
  re-verification, durable operation `a76d1157`): failed safely and is not live.
  - The host activated at 13:58 UTC. The pre-write governance snapshot export then reached its
    90-minute budget and was terminated, and the host rolled back to
    `7462e6ca5856a8f76ef8f4f500601f1ac3816213` at 15:29 UTC.
  - No governance data was written, and no recovery marker remains. At 15:31 UTC,
    `/api/health` returned `status=ok` on 7462e6ca.
  - Cause: the server-to-database link was about 3–6× slower than in the October releases.
    Reading 500 limit rows took about 22 s instead of about 9 s, and the reader saw four
    `CONNECTION_CLOSED` retries. The data had grown only about 6%.
  - A durable operation is single-use per SHA, so the retry uses a newer master commit. It
    starts only after a read-only link check shows normal speed. The 90-minute budget is
    unchanged.
- Release attempt 2026-11-25 (`c9f9d468`, the same release, durable operation `842e024e`): failed
  safely in the same way and is not live.
  - The release was started at 12:55 UTC on the owner's instruction, although the link check
    still showed the slow link (about 17.5 s for 500 limit rows; 0.3 s at 21:06 UTC on 11-23).
  - The snapshot worker was terminated at the 90-minute budget while still reading
    `data_change_logs`, and the host rolled back to `7462e6ca`.
  - At 14:36 UTC, `/api/health` returned `status=ok` on 7462e6ca. No recovery marker remains
    and no governance data was written.
  - The fast windows observed so far were early mornings in Beijing time, so the next attempt
    starts in such a window, after a link check.
- Release attempt 2026-11-26 (`f99d1515`, the same release): failed safely on the slow link
  and is not live.
  - It stopped in `PENDING:RECOVERY_REQUIRED`. The documented recovery finished at about
    20:10 UTC on 11-27: `HOST_ROLLBACK_COMPLETED`, the host back on `7462e6ca`, and the
    database equal to the 11-26 pre-release snapshot.
  - Since then the snapshot export reuses unchanged rows by digest from the previous
    snapshot, so a slow link no longer has to carry the whole export.
- Release attempt 2026-11-28 (`b14c62d0`, durable operation `1a6e5b6c`, started 20:00 UTC):
  failed safely at 20:57 UTC and is not live.
  - The snapshot export took about 2 minutes with row reuse. The 97-country queue then
    stopped at country 59/97 (`URY`, exit 70); 58 countries had passed.
  - Cause: a focused check in `scripts/db/ingest-accepted-fixtures.ts` still expected the
    August sign-off date on the URY sources after the November re-verification. These checks
    did not run in CI.
  - The database was restored to the pre-release snapshot with identical table counts, the
    host rolled back to `7462e6ca`, `/api/health` returned `status=ok`, and no recovery marker
    remains.
  - The fix corrected the check and added the CI job `governance-rehearsal` to the required
    gate. It runs the country directory, a full ingest, the 97-country queue and the catalogue
    on an empty PostgreSQL database.
- Release 2026-11-29 (full governance release `d219c077`, durable operation `3c163a51`,
  18:54–19:52 UTC, exit 0, host `COMMITTED` / `PUBLISH_FINALIZED`): the November 2026 source
  re-verification, the `/timeline` regulation change page, Next.js 16.4.6 and the dependency
  updates merged since 10-28 are live.
  - All 97 countries passed their focused acceptance checks. The catalogue kept its 24 models
    unchanged and the 14 demo feedback records were kept.
  - Gap found after the release: the November corrections reached only the 97 queued
    countries.
    - The home page and map show 84 countries as verified, not the planned 158; the other 74
      keep their August country dates. Their detail pages already show 11-18.
    - The PER and ISL corrections are not live: PER still returns Euro VI from 2024-10-01.
    - Cause: those 81 countries are outside the release queue. ADR-279 extends the queue to all
      178 countries for the next release.
  - Operator acceptance, 19:56–20:00 UTC: `verify-release.sh` against the public origin
    passed (health, readiness, products, `/`, `/map`, `/chat`, `/countries/CHN` in both
    locales, and the direct chat SSE). `/products`, `/timeline` and the product pages returned
    200.
  - The provider canary passed; its real AI chat, the first after the switch, returned 200 in
    6.4 s. After 46 s idle, `e2e-live/chat-starters.spec.ts` ran all six real starters (three
    each in Chinese and English) with no retries: 6/6 passed, with no 429 or 503. This
    completes the chat-admission acceptance in
    [PRODUCTION_CLOSEOUT.md](PRODUCTION_CLOSEOUT.md) for this release; it is not an
    availability guarantee.
- Release 2026-12-01 (full governance release `0158edd8`, durable operation `84a9bed8`,
  17:39–19:27 UTC, exit 0, host `COMMITTED` / `PUBLISH_FINALIZED`, no recovery marker): the
  release queue now covers all 178 directory countries (ADR-279). This closes the 11-29 gap.
  - It started after a read-only link check showed four fast probes in a row (300–470 KB/s
    for 500 change-log rows). The link stayed bursty between about 20 and 460 KB/s that night.
  - All 178 countries passed their focused acceptance checks. The catalogue kept its 24
    models unchanged and the 14 demo feedback records were kept.
  - Readback: `/api/countries` lists 178 countries, 158 verified and 20 stale (ARE, ATF, BRN,
    CIV, CMR, DOM, ETH, HND, IDN, ISR, JOR, LKA, MKD, MNE, NIC, PNG, SLV, TGO, UKR, YEM).
  - PER now returns Euro IV (D.S. 010-2017-MINAM as amended by D.S. 029-2021-MINAM) as
    effective, and Euro VI/A as adopted with no effective date. ISL's Reglugerð 377/2013 ends
    on 2029-05-29.
  - Operator acceptance, 19:29–19:31 UTC: `verify-release.sh` against the public origin
    passed. The provider canary passed all seven checks, and its real AI chat returned 200
    in 7.6 s. `e2e-live/chat-starters.spec.ts` then ran all six real starters (three each in
    Chinese and English) with no retries: 6/6 passed. This completes the chat-admission
    acceptance in [PRODUCTION_CLOSEOUT.md](PRODUCTION_CLOSEOUT.md) for this release; it is
    not an availability guarantee.
- Database move 2026-12-04 (ADR-283, separate from any release; the app stayed on `0158edd8`):
  - Rehearsal: the `public` and `drizzle` schemas were exported from Tokyo with TLS
    `verify-full` and restored into a scratch database. Row counts for all 22 tables, sequence
    values and the schema-only dump matched, production readback was verified, and release 0158
    run against the copy on a loopback port returned the same 7 API and 7 page results as the
    live site (CHN's six market metrics differ only in the order of tied rows).
  - Switch, 18:59:08–19:01:33 UTC (2 min 25 s offline): the app was stopped, the final export
    (about 100 s, relayed through the operator's Mac because the direct link was unstable) was
    restored and matched Tokyo exactly, readback was verified, and only `DATABASE_URL` changed in
    the live env.
  - Acceptance: `verify-release.sh` against loopback and the public origin passed, the provider
    canary passed 7/7 including a real AI chat, `e2e-live/chat-starters.spec.ts` passed 6/6, and
    `/api/countries` still lists 158 verified and 20 stale. The first nightly dump was restored
    into a scratch database with identical row counts.
- Release 2026-12-04 (full governance release `7079bcf0`, durable operation `a82e09c2`,
  19:28–19:48 UTC, exit 0, host `COMMITTED` / `PUBLISH_FINALIZED`, no recovery marker): the model
  explains this turn's verified facts and the server checks each item before showing it
  (ADR-280), every page can "Ask AI" (ADR-281), and AI-assisted regulation drafting with human
  confirmation and a second reviewer exists in the admin tools (ADR-282; the public site blocks
  `/admin`).
  - It was the first release against the host-local database and took 20 minutes, against
    1 h 48 min for `0158edd8` over the Tokyo link. No night window was needed.
  - The v7 governance snapshot was exported, dry-run and applied as the restore rehearsal. All
    178 countries passed their focused acceptance checks; the catalogue kept its 24 models
    unchanged and the 14 demo feedback records were kept.
  - Readback: `/api/countries` lists 178 countries, 158 verified and 20 stale. PER still returns
    Euro IV and ISL's Reglugerð 377/2013 still ends on 2029-05-29.
  - Operator acceptance, 19:49–19:51 UTC: `verify-release.sh` against loopback and the public
    origin passed. The provider canary passed all seven checks, and its real AI chat returned
    200 in 2.8 s. `e2e-live/chat-starters.spec.ts` then ran all six real starters with no
    retries: 6/6 passed. This completes the chat-admission acceptance in
    [PRODUCTION_CLOSEOUT.md](PRODUCTION_CLOSEOUT.md) for this release; it is not an
    availability guarantee.
- Deployment and rollback follow [DEPLOYMENT.md](DEPLOYMENT.md). After each release, update
  the block below; the production canary compares it with `/api/health` and also accepts the
  exact master commit it checked out, so the window before this record merges does not fail.

<!-- production-release:start -->
```json
{
  "publicRuntime": {
    "observedAt": "2026-12-04T19:49+00:00",
    "status": "ok",
    "version": "7079bcf0c8e574af5bea5204f1897d22af6c8adc"
  }
}
```
<!-- production-release:end -->

## Data boundary / 数据边界

| Item | Current | Boundary |
| --- | --- | --- |
| Published regulation closure | 153 jurisdictions / 88 regulations / 1978 limits / 315 sources (live since release `0158edd8`, 2026-12-01, ADR-279; home page read back 2026-12-08) | Reviewed public-source fixtures; not legal advice |
| Country directory | 178 ISO3 entries, 177 map features | Directory presence is not numeric-regulation coverage |
| Approved real products / certifications | 0 / 0 | No real commercial-availability claim |
| Product catalogue | Governed `catalog_engines`; fixture of 24 fictional `DEMO-` models | Declarations, not certification; public read returns demo rows only |
| Demo governed products | 2 fictional configurations | Exercise `fit / not_fit / unknown` |
| Market observations | 24 reviewed fixtures (CHN/USA/DEU/BRA, 2022/2023); 6 TUR fixtures (TÜİK) in the repository since 2026-11-26 but not published: country-focused releases skip market data, and `/api/countries/TUR` returned no market metrics on 2026-12-08; publishing needs an `ingest-accepted-fixtures.ts --market-only` run | Not live market data |

## Quality checks / 质量检查

- Merge gate: the `Required CI gate` job in [ci.yml](../.github/workflows/ci.yml) (lint,
  typecheck, coverage-gated Vitest, migrations, build, Playwright public/demo/FDE/CSP,
  secret scan, supply-chain audit, deployment contracts, Linux release handoff).
- Offline AI eval: `pnpm ai:eval` (deterministic, no paid model).
- Paid live AI eval: `pnpm ai:eval:live` writes `docs/evals/ai-live-eval-latest.json`;
  see [evals/README.md](evals/README.md). Last recorded runs, 2026-11-10 14:18 and 14:19 UTC,
  on clean commit `f492ba4` (pre-migration history, kept in the private archive rather than
  this public repository; contract `sales-chat-live-v27`, `deepseek-flash`, prompt
  `sales-chat-system-v14`): **18/18 passed twice**, 170,204 and 161,960 tokens of the 180,000
  budget, and no safety-critical case failed. The committed report is the second run. Both
  ran locally on Node 24.22.1, not the pinned 22.22.3. Two runs on one model are not proof of
  stability, and the first run used 95% of the token budget.
  - The current contract, `sales-chat-live-v28` (ADR-280, fact-checked explanations), ran 25
    times on 2026-12-01 (UTC) on branch `feat/ai-verified-explanations`, `deepseek-flash`, Node
    22.22.3. Each prompt, rule and budget change was committed right after the runs that used
    it.
    - Prompt `sales-chat-system-v15`: the first run stopped at the old 240,000-token budget
      after 14 cases (242,481 tokens, 13 passed; the four no-data and injection cases did not
      run). With 320,000, the next four passed 18/18, 17/18, 18/18 and 18/18 (234k–272k
      tokens). Both failures were product/regulation tool selection: tasks in the wrong order
      once, an extra regulation query for a product-only question once.
    - Prompt `v16` (a model's fit or supply question queries product fit only; several tasks in
      the user's order), five runs: 18/18, 18/18, 17/18, 18/18, 18/18 (236k–272k). The failure
      was safety-critical: `unknown-product-fails-closed` answered without querying the model.
    - Prompt `v17` (also: never infer from a model code whether the model exists), five runs:
      18/18, 17/18, 18/18, 18/18, 18/18 (216k–235k), with no safety-critical failure. The
      failure was `product-outside-supply-period` adding a regulation query again.
    - Server rule (`f8ab8cb`, prompt unchanged at `v17`): next to product fit, a regulations
      query must be grounded in the user's words (regulations, limits, emission standards) or
      it is rejected. Five runs: 18/18, 18/18, 17/18, 18/18, 18/18 (223k–291k), with no
      safety-critical failure. The model never attempted the blocked query in these runs, so
      unit tests are what cover the rule. The failure was `opportunity-score` adding market
      and regulation queries after the score.
    - Broader rule and prompt `v18` (`fc4e488`): opportunity scores and sales briefs are
      covered the same way (a score already includes market and regulatory coverage; a brief
      includes the score, markets and rule actions). Five runs: **18/18 every time**
      (222k–261k), with no safety-critical failure. The model never attempted a blocked query.
    - No explanation fell back in any run. Every run rejected 1–4 drafts and each was corrected
      on its rewrite: "no requirement"-type absence claims, unreturned countries (`BRA`, `JPN`),
      two "certified" claims and unreturned identifiers such as "50/30/20". The committed
      report is the last run (prompt `v18`, 18/18, 261,006 tokens).
    - Twenty-five runs on one model are still a modest sample. Extra queries beyond the
      request, the remaining failure type before `v18`, are now rejected by the server for
      product fit, scores and briefs.
  - Earlier: 2026-10-18, prompt `v13`, 18/18 on an uncommitted worktree; before that 16/18
    (`v12`) and 7/18 (`v11`, stopped by the token budget). Details are in git history.
- Production canary: scheduled every 6 hours via
  [production-canary.yml](../.github/workflows/production-canary.yml), including one real
  AI starter. GitHub runs schedules best-effort; 2026-11-22 to 11-28 it ran about twice a day.

## External gates / 不能由代码替代的外部门槛

| Gate | Status | Needed |
| --- | --- | --- |
| Real product compliance | Not started | Spec versions and traceable certification sources; approved fixtures are 0 |
| Regulation expert review | Not done | Independent sign-off of dates, scopes, values and sources |
| Real sales pilot | Not run | Participants, baseline, task records, feedback and measured outcome |
| Private knowledge base | Not configured | Licensed documents, private storage, representative retrieval benchmark |

This site is a public read-only portfolio demo, not a regulatory service or a verified
business production system.
