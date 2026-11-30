/**
 * CI rehearsal of the production fixture publication on a migrated, empty
 * PostgreSQL database.
 *
 * The focused per-country acceptance checks in `ingest-accepted-fixtures.ts`
 * otherwise only run inside a production release, where each failure burns the
 * release SHA. This runs the same commands in the same order:
 *
 * 1. country directory seed and a full accepted fixture ingest (empty-DB rebuild
 *    steps 2-3 in docs/DEPLOYMENT.md), so the queue sees a populated database;
 * 2. the 178-country queue of `publish-governance-country-fixtures.sh`, one
 *    `--country=<ISO3>` process each;
 * 3. the demo catalogue ingest that follows the queue.
 *
 * Unlike the release it continues past a failure, so one run lists every failing
 * step. It exits non-zero when any step failed.
 *
 * Usage: DATABASE_URL=... node --conditions=react-server --import tsx \
 *   scripts/db/rehearse-governance-country-queue.ts
 */
import { spawnSync } from "node:child_process";

import { portfolioReleaseCountryIso3s } from "../../src/domain/portfolio-evidence";
import { countryCatalog } from "../../src/server/db/seed/country-catalog";

type Step = { label: string; args: readonly string[] };

function runStep({ label, args }: Step): boolean {
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    ["--conditions=react-server", "--import", "tsx", ...args],
    { env: process.env, stdio: "inherit" },
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (result.status === 0) {
    process.stdout.write(`REHEARSAL_STEP_COMPLETE ${label} ${seconds}s\n`);
    return true;
  }
  const status = result.error?.message ?? result.signal ?? result.status;
  process.stdout.write(
    `REHEARSAL_STEP_FAILED ${label} status=${status} ${seconds}s\n`,
  );
  return false;
}

function main(): void {
  const countries = [...portfolioReleaseCountryIso3s];
  const directory = new Set(countryCatalog.map(({ iso3 }) => iso3));
  if (
    new Set(countries).size !== countries.length ||
    countries.length !== directory.size ||
    countries.some((iso3) => !directory.has(iso3))
  ) {
    throw new Error(
      "The release country queue must hold every directory ISO3 exactly once.",
    );
  }

  const steps: Step[] = [
    {
      label: "country-directory",
      args: ["scripts/db/seed.ts", "--country-directory-only"],
    },
    { label: "full-ingest", args: ["scripts/db/ingest-accepted-fixtures.ts"] },
    ...countries.map((iso3, index) => ({
      label: `country ${index + 1}/${countries.length} ${iso3}`,
      args: ["scripts/db/ingest-accepted-fixtures.ts", `--country=${iso3}`],
    })),
    { label: "demo-catalogue", args: ["scripts/db/ingest-demo-catalogue.ts"] },
  ];

  const failed = steps.filter((step) => !runStep(step)).map((s) => s.label);
  if (failed.length > 0) {
    process.stdout.write(
      `REHEARSAL_FAILED ${failed.length}/${steps.length}: ${failed.join(", ")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`REHEARSAL_PASSED ${steps.length} steps\n`);
}

main();
