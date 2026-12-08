import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  acceptanceFixtureIds,
  baseFixtureSources,
  fixtureSources,
} from "@/server/db/seed/acceptance-fixtures";
import {
  november2026ReverifiedSourceIds,
  november2026StillStaleCountryIso3,
} from "@/server/db/seed/reverification-2026-11";
import {
  DECEMBER_2026_REVERIFICATION_ISO,
  december2026ReverifiedCountryIso3,
  december2026ReverifiedSourceIds,
  december2026SourceUrlChanges,
  december2026StillStaleCountryIso3,
} from "@/server/db/seed/reverification-2026-12";

const december = new Date(DECEMBER_2026_REVERIFICATION_ISO);

/** The evidence CSV has no embedded newlines; quoted fields may hold commas. */
function readCsv(content: string): Record<string, string>[] {
  const lines = content.split(/\r?\n/).filter((line) => line !== "");
  const parse = (line: string): string[] => {
    const cells: string[] = [];
    let field = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (quoted) {
        if (char === '"' && line[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
        } else {
          field += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === ",") {
        cells.push(field);
        field = "";
      } else {
        field += char;
      }
    }
    cells.push(field);
    return cells;
  };
  const [header, ...body] = lines.map(parse);
  return body.map((cells) =>
    Object.fromEntries(
      header!.map((name, column) => [name, cells[column] ?? ""]),
    ),
  );
}

const evidence = readCsv(
  readFileSync("docs/evidence/reverification-2026-12.csv", "utf8"),
);

describe("December 2026 re-verification of the 20 still-stale countries", () => {
  it("covers every source of the 20 countries and re-verifies exactly the write_back=yes rows", () => {
    expect(evidence).toHaveLength(37);
    expect(new Set(evidence.map((row) => row.countries))).toEqual(
      new Set(november2026StillStaleCountryIso3),
    );
    for (const row of evidence) {
      expect(november2026ReverifiedSourceIds.has(row.source_id!)).toBe(false);
    }
    const writeBack = evidence
      .filter((row) => row.write_back === "yes")
      .map((row) => row.source_id);
    expect(new Set(writeBack)).toEqual(december2026ReverifiedSourceIds);
    expect(writeBack).toHaveLength(9);
  });

  it("moves only the re-verified sources, and only their dates and moved addresses", () => {
    let moved = 0;
    baseFixtureSources.forEach((source, index) => {
      const published = fixtureSources[index]!;
      if (!december2026ReverifiedSourceIds.has(source.id!)) {
        expect(published.verifiedAt).not.toEqual(december);
        return;
      }
      moved += 1;
      // The production guard rejects any source date that moves backwards.
      expect(source.verifiedAt.getTime()).toBeLessThan(december.getTime());
      expect(published).toEqual({
        ...source,
        updatedAt: december,
        url: december2026SourceUrlChanges.get(source.id!) ?? source.url,
        verifiedAt: december,
      });
    });
    expect(moved).toBe(9);
  });

  it("points the Brunei Road Traffic Regulations at the AGC's new address", () => {
    const evidenceRow = evidence.find(
      (row) => row.source_id === acceptanceFixtureIds.source.bruneiEnvironment,
    );
    const published = fixtureSources.find(
      (source) => source.id === acceptanceFixtureIds.source.bruneiEnvironment,
    );
    expect(published?.url).toBe(
      "https://www.agc.gov.bn/wp-content/uploads/2026/07/CAP-68-RG-1-2022-ED-ROAD-TRAFFIC-REGULATIONS.pdf",
    );
    expect(evidenceRow?.new_url).toBe(published?.url);
    expect([...december2026SourceUrlChanges.keys()]).toEqual([
      acceptanceFixtureIds.source.bruneiEnvironment,
    ]);
  });

  it("clears only countries whose every source was confirmed", () => {
    const confirmedByCountry = new Map<string, boolean>();
    for (const row of evidence) {
      const confirmed = row.write_back === "yes";
      confirmedByCountry.set(
        row.countries!,
        (confirmedByCountry.get(row.countries!) ?? true) && confirmed,
      );
    }
    const allConfirmed = [...confirmedByCountry]
      .filter(([, confirmed]) => confirmed)
      .map(([iso3]) => iso3)
      .sort();
    expect(allConfirmed).toEqual([...december2026ReverifiedCountryIso3]);
    expect(allConfirmed).toEqual(["ATF", "HND", "UKR", "YEM"]);
    expect(december2026StillStaleCountryIso3).toHaveLength(16);
    expect(
      [
        ...december2026ReverifiedCountryIso3,
        ...december2026StillStaleCountryIso3,
      ].sort(),
    ).toEqual([...november2026StillStaleCountryIso3].sort());
  });
});
