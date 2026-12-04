import {
  applicationScopes,
  regulationLimitDecimalSchema,
} from "@/features/database/schemas";
import {
  evidenceFoundIn,
  matchDirectoryCountry,
  normalizeForEvidence,
  type DirectoryCountry,
} from "@/domain/feedback/resolve-extraction";
import {
  regulationDateFields,
  regulationPollutantCodes,
  regulationUnitCodes,
  type RegulationDateField,
  type RegulationDraftHeader,
  type RegulationDraftLimitItem,
  type RegulationExtraction,
  type RegulationExtractionIssue,
  type RegulationExtractionResult,
  type RegulationSelection,
} from "@/features/regulation-extraction/schemas";

/**
 * Deterministic checks for an AI-drafted regulation (ADR-282). The model only
 * reads and quotes; whether a quote is on its cited page, whether every number
 * and date is written in its quote, which codes are allowed and whether the
 * document belongs to the selected jurisdiction are decided here.
 */

export type SelectedJurisdiction = {
  code: string;
  countryIso3: string | null;
  name: string;
};

export type RegulationResolveContext = {
  /** Text of each page; index 0 is page 1. */
  pages: readonly string[];
  jurisdiction: SelectedJurisdiction;
  directory: readonly DirectoryCountry[];
  /** PDF pages with little readable text, from `lowTextPages`. */
  lowTextPages?: readonly number[];
};

/** Below this many non-space characters a PDF page is flagged regardless. */
export const LOW_TEXT_MIN_CHARACTERS = 100;
/** A PDF page with under this share of a typical page's text is flagged. */
export const LOW_TEXT_MEDIAN_SHARE = 0.25;

/**
 * PDF pages whose readable text is far below the document's typical page.
 * Tables printed as images, scanned pages and drawings leave such pages; the
 * model cannot read them, so the editor and reviewer must check the original.
 */
export function lowTextPages(pages: readonly string[]): number[] {
  const counts = pages.map((page) => page.replace(/\s+/gu, "").length);
  const sorted = [...counts].sort((left, right) => left - right);
  const median = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  const threshold = Math.max(
    LOW_TEXT_MIN_CHARACTERS,
    median * LOW_TEXT_MEDIAN_SHARE,
  );
  return counts.flatMap((count, index) =>
    count < threshold ? [index + 1] : [],
  );
}

const issue = (
  code: RegulationExtractionIssue["code"],
  message: string,
): RegulationExtractionIssue => ({ code, message });

/** True when the quote can be found on the page it cites. */
export function quoteOnPage(
  quote: string,
  page: number,
  pages: readonly string[],
): boolean {
  const text = pages[page - 1];
  return text !== undefined && evidenceFoundIn(quote, [text]);
}

/** Every reading of the numbers in a text: 0,40 and 0.40 are both 0.4; 1,000 is 1000. */
function numbersIn(text: string): number[] {
  const values: number[] = [];
  for (const [token] of text.normalize("NFKC").matchAll(/\d+(?:[.,]\d+)*/gu)) {
    const candidates = new Set<string>([token.replace(/,/gu, "")]);
    if (/^\d+,\d+$/u.test(token)) candidates.add(token.replace(",", "."));
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/u.test(token))
      candidates.add(token.replace(/\./gu, "").replace(",", "."));
    for (const candidate of candidates) {
      const value = Number(candidate);
      if (Number.isFinite(value)) values.push(value);
    }
  }
  return values;
}

/** Numeric comparison, so a limit of "0.40" is found in "0.4" or "0,40". */
export function numberAppearsIn(value: number | string, text: string): boolean {
  const wanted = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(wanted)) return false;
  return numbersIn(text).some(
    (candidate) =>
      Math.abs(candidate - wanted) <= 1e-9 * Math.max(1, Math.abs(wanted)),
  );
}

const monthNames: readonly (readonly string[])[] = [
  ["january", "jan", "janvier", "januar", "enero", "janeiro", "gennaio"],
  ["february", "feb", "février", "fevrier", "februar", "febrero", "fevereiro"],
  ["march", "mar", "mars", "märz", "marz", "marzo", "março", "marco"],
  ["april", "apr", "avril", "abril", "aprile"],
  ["may", "mai", "mayo", "maio", "maggio"],
  ["june", "jun", "juin", "juni", "junio", "junho", "giugno"],
  ["july", "jul", "juillet", "juli", "julio", "julho", "luglio"],
  ["august", "aug", "août", "aout", "agosto"],
  ["september", "sep", "sept", "septembre", "septiembre", "setembro"],
  ["october", "oct", "octobre", "oktober", "octubre", "outubro", "ottobre"],
  ["november", "nov", "novembre", "noviembre", "novembro"],
  ["december", "dec", "décembre", "decembre", "dezember", "diciembre"],
];

/**
 * True when the full date is written in the text, in ISO, numeric day-first,
 * CJK (年月日 / 년월일) or with a written month name. A year alone
 * never counts: a day the source does not state must not be guessed.
 */
export function dateAppearsIn(isoDate: string, text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(isoDate);
  if (!match) return false;
  const [, year, month, day] = match as unknown as [
    string,
    string,
    string,
    string,
  ];
  const m = String(Number(month));
  const d = String(Number(day));
  const mm = `0?${m}`;
  const dd = `0?${d}`;
  const ordinal = "(?:st|nd|rd|th|er|º|°|o|\\.)?";
  const names = monthNames[Number(month) - 1]!.map((name) =>
    name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"),
  ).join("|");
  // Numeric month-first dates (01/02/2027) are not accepted: they read as a
  // different day in most jurisdictions, so a person has to decide.
  const patterns = [
    `(?<!\\p{N})${year}\\s*[-/.]\\s*${mm}\\s*[-/.]\\s*${dd}`,
    `(?<!\\p{N})${dd}\\s*[-/.]\\s*${mm}\\s*[-/.]\\s*${year}`,
    `(?<!\\p{N})${year}\\s*年\\s*${mm}\\s*月\\s*${dd}\\s*日`,
    `(?<!\\p{N})${year}\\s*년\\s*${mm}\\s*월\\s*${dd}\\s*일`,
    `(?<!\\p{N})${dd}${ordinal}\\s+(?:of\\s+|de\\s+)?(?:${names})\\.?\\s*,?\\s+(?:de\\s+)?${year}`,
    `(?<!\\p{L})(?:${names})\\.?\\s+${dd}${ordinal}\\s*,?\\s+${year}`,
  ];
  const normalized = text.normalize("NFKC").toLocaleLowerCase("en-US");
  return patterns.some((pattern) =>
    new RegExp(`${pattern}(?!\\p{N})`, "u").test(normalized),
  );
}

/** Case- and space-insensitive match to an allowed code; null when not allowed. */
export function canonicalCode<T extends string>(
  value: string,
  allowed: readonly T[],
): T | null {
  const compact = (text: string) =>
    text.normalize("NFKC").replace(/\s+/gu, "").toLocaleUpperCase("en-US");
  const wanted = compact(value);
  return allowed.find((code) => compact(code) === wanted) ?? null;
}

function countryNames(
  iso3: string,
  directory: readonly DirectoryCountry[],
): string[] {
  const country = directory.find((entry) => entry.iso3 === iso3);
  const names = [iso3];
  if (country) {
    names.push(country.name);
    if (country.iso2) {
      try {
        const zh = new Intl.DisplayNames(["zh-CN"], { type: "region" }).of(
          country.iso2,
        );
        if (zh) names.push(zh);
      } catch {
        // An unknown region code simply has no Chinese name.
      }
    }
  }
  return names;
}

/**
 * Whether the issuing authority written in the document is the selected
 * jurisdiction: the same name or code, or a mention of its country.
 */
export function jurisdictionMatches(
  mention: string,
  jurisdiction: SelectedJurisdiction,
  directory: readonly DirectoryCountry[],
): boolean {
  const wanted = normalizeForEvidence(mention);
  if (!wanted) return false;
  const own = [jurisdiction.name, jurisdiction.code]
    .map(normalizeForEvidence)
    .filter(Boolean);
  if (own.some((name) => name.includes(wanted) || wanted.includes(name)))
    return true;
  if (!jurisdiction.countryIso3) return false;
  if (matchDirectoryCountry(mention, directory) === jurisdiction.countryIso3)
    return true;
  return countryNames(jurisdiction.countryIso3, directory)
    .map(normalizeForEvidence)
    .some((name) => name.length >= 4 && wanted.includes(name));
}

type LimitFields = Pick<
  RegulationDraftLimitItem,
  | "applicationScope"
  | "limitValue"
  | "pollutantCode"
  | "powerMaxKw"
  | "powerMinKw"
  | "quote"
  | "unitCode"
  | "validFrom"
  | "validTo"
>;

/**
 * Checks one limit. `verifiedDates` are header dates whose own quote is on
 * its page and contains them: a limit may take its start date from there.
 */
export function limitIssues(
  limit: LimitFields,
  quoteVerified: boolean,
  verifiedDates: ReadonlySet<string>,
): RegulationExtractionIssue[] {
  const issues: RegulationExtractionIssue[] = [];
  if (!quoteVerified)
    issues.push(
      issue(
        "quote_not_on_page",
        "原文摘录在所注页码上找不到，请核对页码或摘录。",
      ),
    );
  if (!canonicalCode(limit.applicationScope, applicationScopes))
    issues.push(
      issue(
        "invalid_scope",
        `适用范围“${limit.applicationScope}”不在允许列表中，请选择。`,
      ),
    );
  if (!canonicalCode(limit.pollutantCode, regulationPollutantCodes))
    issues.push(
      issue(
        "invalid_pollutant",
        `污染物“${limit.pollutantCode}”不在允许列表中，请选择。`,
      ),
    );
  if (!canonicalCode(limit.unitCode, regulationUnitCodes))
    issues.push(
      issue(
        "invalid_unit",
        `单位“${limit.unitCode}”不在允许列表中，请换算后选择。`,
      ),
    );
  if (!regulationLimitDecimalSchema.safeParse(limit.limitValue).success)
    issues.push(issue("invalid_value", "限值不是有效的非负小数。"));
  else if (!numberAppearsIn(limit.limitValue, limit.quote))
    issues.push(
      issue(
        "value_not_in_quote",
        `限值 ${limit.limitValue} 没有出现在原文摘录里。`,
      ),
    );
  const bounds = [limit.powerMinKw, limit.powerMaxKw].filter(
    (value): value is number => value !== null,
  );
  if (bounds.some((value) => !numberAppearsIn(value, limit.quote)))
    issues.push(
      issue("power_not_in_quote", "功率上下限没有出现在原文摘录里，请核对。"),
    );
  if (
    limit.powerMinKw !== null &&
    limit.powerMaxKw !== null &&
    limit.powerMaxKw <= limit.powerMinKw
  )
    issues.push(issue("invalid_power_range", "功率上限必须大于下限。"));
  if (limit.validFrom === null)
    issues.push(
      issue(
        "date_missing",
        "原文没有写明这条限值从哪天开始，请对照原文填写起始日期。",
      ),
    );
  const dates = [limit.validFrom, limit.validTo].filter(
    (value): value is string => value !== null,
  );
  if (
    dates.some(
      (value) =>
        !dateAppearsIn(value, limit.quote) && !verifiedDates.has(value),
    )
  )
    issues.push(
      issue(
        "date_not_in_quote",
        "适用日期既不在本条摘录里，也不是已核对的法规日期，请核对。",
      ),
    );
  if (
    limit.validFrom !== null &&
    limit.validTo !== null &&
    limit.validTo <= limit.validFrom
  )
    issues.push(issue("invalid_date_range", "截止日期必须晚于起始日期。"));
  return issues;
}

type DatedQuote = { value: string; page: number; quote: string };

/** Checks one regulation date: quote on its page, full date written in it. */
export function dateIssues(
  field: RegulationDateField,
  dated: DatedQuote,
  quoteVerified: boolean,
): RegulationExtractionIssue[] {
  const label: Record<RegulationDateField, string> = {
    adoptedOn: "通过日期",
    effectiveFrom: "生效日期",
    effectiveTo: "失效日期",
    proposedOn: "提出日期",
  };
  const issues: RegulationExtractionIssue[] = [];
  if (!quoteVerified)
    issues.push(
      issue("quote_not_on_page", `${label[field]}的摘录在所注页码上找不到。`),
    );
  if (!dateAppearsIn(dated.value, dated.quote))
    issues.push(
      issue(
        "date_not_in_quote",
        `${label[field]} ${dated.value} 没有完整写在摘录里（只写了年份时不能补全日期）。`,
      ),
    );
  return issues;
}

type HeaderFields = {
  canonicalName: string;
  citationCode: string | null;
  status: RegulationDraftHeader["status"];
  nameQuote: string;
} & Record<RegulationDateField, DatedQuote | null>;

/** Header checks that do not depend on the page text. */
export function headerIssues(
  header: HeaderFields,
  nameQuoteVerified: boolean,
  limitCount: number,
): RegulationExtractionIssue[] {
  const issues: RegulationExtractionIssue[] = [];
  const quote = normalizeForEvidence(header.nameQuote);
  const nameWritten =
    quote.includes(normalizeForEvidence(header.canonicalName)) &&
    (!header.citationCode ||
      quote.includes(normalizeForEvidence(header.citationCode)));
  if (!nameQuoteVerified)
    issues.push(
      issue("quote_not_on_page", "名称摘录在所注页码上找不到，请核对。"),
    );
  if (!nameWritten)
    issues.push(
      issue("name_not_in_quote", "法规名称或编号没有原样出现在名称摘录里。"),
    );
  if (header.status === "effective" && !header.effectiveFrom)
    issues.push(
      issue("invalid_date_range", "状态为“已生效”时必须有原文写明的生效日期。"),
    );
  if (
    header.effectiveFrom &&
    header.effectiveTo &&
    header.effectiveTo.value <= header.effectiveFrom.value
  )
    issues.push(issue("invalid_date_range", "失效日期必须晚于生效日期。"));
  if (limitCount === 0)
    issues.push(
      issue(
        "no_limits",
        "没有识别出数值限值；如果原文确实没有，请勾选“原文没有数值限值”并写明说明。",
      ),
    );
  return issues;
}

/** Header dates whose quote is on its page and states the full date. */
export function verifiedHeaderDates(
  header: Record<RegulationDateField, DatedQuote | null>,
  isQuoteVerified: (dated: DatedQuote) => boolean,
): Set<string> {
  const verified = new Set<string>();
  for (const field of regulationDateFields) {
    const dated = header[field];
    if (
      dated &&
      isQuoteVerified(dated) &&
      dateAppearsIn(dated.value, dated.quote)
    )
      verified.add(dated.value);
  }
  return verified;
}

/** Key of a (page, quote) pair that the preview found on its page. */
export function quoteKey(page: number, quote: string): string {
  return `${page}:${normalizeForEvidence(quote)}`;
}

export function resolveRegulationExtraction(
  extraction: RegulationExtraction,
  context: RegulationResolveContext,
  selection: RegulationSelection,
  isDemo: boolean,
): RegulationExtractionResult {
  const onPage = ({ page, quote }: { page: number; quote: string }) =>
    quoteOnPage(quote, page, context.pages);

  let regulation: RegulationDraftHeader | null = null;
  let verifiedDates = new Set<string>();
  if (extraction.regulation) {
    const source = extraction.regulation;
    verifiedDates = verifiedHeaderDates(source, onPage);
    const dates = Object.fromEntries(
      regulationDateFields.map((field) => {
        const dated = source[field];
        if (!dated) return [field, null];
        const quoteVerified = onPage(dated);
        return [
          field,
          {
            ...dated,
            issues: dateIssues(field, dated, quoteVerified),
            quoteVerified,
          },
        ];
      }),
    ) as Pick<RegulationDraftHeader, RegulationDateField>;
    const nameQuoteVerified = onPage(source.nameEvidence);
    const issues = headerIssues(
      {
        ...source,
        nameQuote: source.nameEvidence.quote,
      },
      nameQuoteVerified,
      extraction.limits.length,
    );
    if (!source.jurisdictionMention) {
      issues.push(
        issue(
          "jurisdiction_not_stated",
          "AI 没有在原文中找到发布机关或国家，请确认文件属于所选辖区。",
        ),
      );
    } else if (
      !jurisdictionMatches(
        source.jurisdictionMention,
        context.jurisdiction,
        context.directory,
      )
    ) {
      issues.push(
        issue(
          "jurisdiction_mismatch",
          `原文写的是“${source.jurisdictionMention}”，与所选辖区“${context.jurisdiction.name}”不一致。`,
        ),
      );
    }
    regulation = {
      adoptedOn: dates.adoptedOn,
      canonicalName: source.canonicalName,
      citationCode: source.citationCode,
      effectiveFrom: dates.effectiveFrom,
      effectiveTo: dates.effectiveTo,
      issues,
      jurisdictionMention: source.jurisdictionMention,
      namePage: source.nameEvidence.page,
      nameQuote: source.nameEvidence.quote,
      nameQuoteVerified,
      proposedOn: dates.proposedOn,
      status: source.status,
    };
  }

  const limits = extraction.limits.map((limit): RegulationDraftLimitItem => {
    const quoteVerified = onPage(limit);
    const applicationScope =
      canonicalCode(limit.applicationScope, applicationScopes) ??
      limit.applicationScope;
    const pollutantCode =
      canonicalCode(limit.pollutantCode, regulationPollutantCodes) ??
      limit.pollutantCode;
    const unitCode =
      canonicalCode(limit.unitCode, regulationUnitCodes) ?? limit.unitCode;
    return {
      ...limit,
      applicationScope,
      issues: limitIssues(limit, quoteVerified, verifiedDates),
      pollutantCode,
      quoteVerified,
      unitCode,
    };
  });

  return {
    isDemo,
    limits,
    lowTextPages: [...(context.lowTextPages ?? [])],
    pageCount: context.pages.length,
    regulation,
    selection,
  };
}
