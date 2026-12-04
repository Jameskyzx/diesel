import {
  MAX_EXTRACTED_LIMITS,
  type RegulationExtraction,
  type RegulationExtractionLimit,
} from "@/features/regulation-extraction/schemas";

/**
 * Line rules for the offline demo and tests. They stand in for a model so the
 * extraction, checks and review flow run without a provider; they only read
 * the simple layout of the fictional sample and return nothing for anything
 * else. A real deployment uses the configured model instead.
 */

const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const writtenDate = /(\d{1,2}) ([A-Za-z]+) (\d{4})/u;

function isoFromWritten(text: string): string | null {
  const match = writtenDate.exec(text);
  if (!match) return null;
  const month = months.indexOf(match[2]!.toLowerCase()) + 1;
  if (month === 0) return null;
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[1]!.padStart(2, "0")}`;
}

const scopeWords: readonly [RegExp, string][] = [
  [/construction/iu, "construction"],
  [/agricultur/iu, "agriculture"],
  [/generator/iu, "generator-set"],
  [/marine/iu, "marine"],
];

const bandRow = /^(\d+(?:\.\d+)?) kW ≤ P < (\d+(?:\.\d+)?) kW: (.+)$/u;
const pollutantPart = /^([A-Za-z0-9+]+) (\d+(?:\.\d+)?) (\S+)$/u;

/** Pages as numbered in the prompt: `[PAGE n]` starts page n. */
export function splitPromptPages(text: string): string[] {
  const pages: string[] = [];
  let current: string[] | null = null;
  for (const line of text.split("\n")) {
    if (/^\[PAGE \d+\]$/u.test(line.trim())) {
      current = [];
      pages.push("");
    } else if (current) {
      current.push(line);
      pages[pages.length - 1] = current.join("\n");
    }
  }
  return pages;
}

export function demoExtractRegulation(
  pages: readonly string[],
): RegulationExtraction {
  let regulation: RegulationExtraction["regulation"] = null;
  let jurisdictionMention: string | null = null;
  type DatedQuote = NonNullable<
    RegulationExtraction["regulation"]
  >["adoptedOn"];
  let adoptedOn: DatedQuote = null;
  let effectiveFrom: DatedQuote = null;
  let name: {
    citation: string;
    name: string;
    page: number;
    quote: string;
  } | null = null;
  const limits: RegulationExtractionLimit[] = [];

  for (const [index, text] of pages.entries()) {
    const page = index + 1;
    let table: { section: string; scope: string; from: string | null } | null =
      null;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      const issuer = /^Issued by: (.+)$/u.exec(line);
      if (issuer) jurisdictionMention = issuer[1]!;
      const resolution = /^Resolution (\S+): (.+)$/u.exec(line);
      if (resolution)
        name = {
          citation: resolution[1]!,
          name: resolution[2]!,
          page,
          quote: line,
        };
      if (/^Adopted on /u.test(line)) {
        const value = isoFromWritten(line);
        if (value) adoptedOn = { page, quote: line, value };
      }
      if (/^Article \d+\./u.test(line) && / from /u.test(line)) {
        const value = isoFromWritten(line.slice(line.lastIndexOf(" from ")));
        if (value) effectiveFrom = { page, quote: line, value };
      }
      const caption = /^(Table \d+) — (.+)$/u.exec(line);
      if (caption) {
        const scope =
          scopeWords.find(([pattern]) => pattern.test(caption[2]!))?.[1] ??
          "non-road";
        table = {
          from: isoFromWritten(caption[2]!),
          scope,
          section: caption[1]!,
        };
        continue;
      }
      const band = bandRow.exec(line);
      if (!band || !table?.from) continue;
      for (const part of band[3]!.split(";")) {
        const pollutant = pollutantPart.exec(part.trim());
        if (!pollutant || limits.length >= MAX_EXTRACTED_LIMITS) continue;
        limits.push({
          applicationScope: table.scope,
          limitValue: pollutant[2]!,
          page,
          pollutantCode: pollutant[1]!,
          powerMaxKw: Number(band[2]),
          powerMinKw: Number(band[1]),
          quote: line,
          section: table.section,
          testCycleCode: null,
          unitCode: pollutant[3]!,
          validFrom: table.from,
          validTo: null,
        });
      }
    }
  }

  const found = name;
  if (found) {
    regulation = {
      adoptedOn,
      canonicalName: found.name,
      citationCode: found.citation,
      effectiveFrom,
      effectiveTo: null,
      jurisdictionMention,
      nameEvidence: { page: found.page, quote: found.quote },
      proposedOn: null,
      status: adoptedOn ? "adopted" : "proposed",
    };
  }
  return { limits: regulation ? limits : [], regulation };
}
