import "server-only";

import { canonicalDecimal } from "@/domain/ai/live-eval-response-text";
import { countryIso3sIn } from "@/server/ai/conversation-context";

/**
 * The fact check for the model's explanation (ADR-280). The model may restate
 * facts it received in this turn's verified results; every country, date,
 * year, emission stage, regulation status, value and identifier it writes must
 * be found in those results. Claims of approval, certification, compliance,
 * guarantees or absence of requirements are never publishable. This is a
 * deterministic gate, not a proof: unmatched wording falls back to the
 * server-rendered answer, never to unchecked prose.
 */

const regulationStatuses = [
  "proposed",
  "adopted",
  "effective",
  "superseded",
] as const;
type RegulationStatus = (typeof regulationStatuses)[number];

export type AnswerClaimVocabulary = {
  countries: Set<string>;
  dates: Set<string>;
  months: Set<string>;
  years: Set<string>;
  numbers: Set<string>;
  /** Canonical decimal values keyed by normalized unit (g/kwh, kw, %, usd…). */
  valuesByUnit: Map<string, Set<string>>;
  stages: Set<string>;
  stageStatuses: Map<string, Set<RegulationStatus>>;
  /** `${pollutant}|${value}|${unit}` for every verified emission limit. */
  pollutantValues: Set<string>;
  /** Normalized identifier tokens: citation codes, model codes, document numbers. */
  identifiers: Set<string>;
};

export type AnswerClaimIssue = {
  kind:
    | "banned"
    | "country"
    | "date"
    | "year"
    | "stage"
    | "status"
    | "value"
    | "pollutant"
    | "identifier"
    | "number";
  text: string;
  detail: string;
};

export type AnswerClaimCheck = {
  issues: AnswerClaimIssue[];
  /** How many factual tokens were checked; zero means general prose. */
  factClaims: number;
};

function emptyVocabulary(): AnswerClaimVocabulary {
  return {
    countries: new Set(),
    dates: new Set(),
    months: new Set(),
    years: new Set(),
    numbers: new Set(),
    valuesByUnit: new Map(),
    stages: new Set(),
    stageStatuses: new Map(),
    pollutantValues: new Set(),
    identifiers: new Set(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addValue(
  vocabulary: AnswerClaimVocabulary,
  unit: string,
  value: string,
) {
  const key = normalizeUnit(unit);
  if (!key) return;
  let values = vocabulary.valuesByUnit.get(key);
  if (!values) vocabulary.valuesByUnit.set(key, (values = new Set()));
  values.add(canonicalDecimal(value));
}

function decimalString(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/u.test(value))
    return value;
  return null;
}

/** Unit spellings of results and prose reduced to one comparable key. */
export function normalizeUnit(unit: string): string | null {
  const compact = unit
    .toLowerCase()
    .replace(/\s+/gu, "")
    .replace(/千瓦时|kw[·.\-*]?h/gu, "kwh")
    .replace(/千瓦/gu, "kw")
    .replace(/克/gu, "g")
    .replace(/毫克/gu, "mg")
    .replace(/公里/gu, "km")
    .replace(/^(?:1|个|particles|#)\/kwh$/u, "#/kwh")
    .replace(/^美元$/u, "usd")
    .replace(/^(?:人民币|元)$/u, "cny")
    .replace(/^欧元$/u, "eur");
  return compact || null;
}

const romanValues: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  Ⅰ: 1,
  Ⅱ: 2,
  Ⅲ: 3,
  Ⅳ: 4,
  Ⅴ: 5,
  Ⅵ: 6,
  Ⅶ: 7,
  Ⅷ: 8,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
};

function stageNumber(token: string): number | null {
  const upper = token.toUpperCase();
  if (/^\d$/u.test(upper)) return Number(upper);
  return romanValues[upper] ?? romanValues[token] ?? null;
}

const roman = "VIII|VII|VI|IV|V|III|II|I|[1-8]|[Ⅰ-Ⅷ]";
const hanNumeral = "[一二三四五六七八1-8Ⅰ-Ⅷ]|VIII|VII|VI|IV|V|III|II|I";
const latinEnd = "(?![\\p{L}\\p{N}])";
// Chinese stage names are usually followed by 标准/阶段/排放 without a space.
const hanEnd = "(?=$|[^\\p{L}\\p{N}]|标准|阶段|排放|[ab](?![\\p{L}\\p{N}]))";

const stagePatterns: {
  pattern: RegExp;
  key: (match: RegExpExecArray) => string | null;
}[] = [
  {
    pattern: new RegExp(
      `\\bEuro\\s*-?\\s*(${roman})\\s*([a-e])?(?:-?temp)?${latinEnd}`,
      "giu",
    ),
    key: (m) => keyed("EURO", m[1], m[2]),
  },
  {
    pattern: new RegExp(`欧\\s*(${hanNumeral})${hanEnd}`, "giu"),
    key: (m) => keyed("EURO", m[1]),
  },
  {
    pattern: new RegExp(`国\\s*(${hanNumeral})${hanEnd}`, "giu"),
    key: (m) => keyed("CHINA", m[1]),
  },
  {
    pattern: new RegExp(`\\bChina\\s*-?\\s*(${roman})${latinEnd}`, "giu"),
    key: (m) => keyed("CHINA", m[1]),
  },
  {
    pattern: new RegExp(
      `\\bStage\\s*-?\\s*(${roman})\\s*([AB])?${latinEnd}`,
      "giu",
    ),
    key: (m) => keyed("STAGE", m[1], m[2]),
  },
  {
    pattern: /第\s*([一二三四五六七八])\s*阶段/gu,
    key: (m) => keyed("PHASE", m[1]),
  },
  {
    pattern: /\bTier\s*([1-4])\s*(Final|Interim|F|I)?(?![\p{L}\p{N}])/giu,
    key: (m) =>
      keyed("TIER", m[1], m[2] ? m[2].slice(0, 1).toUpperCase() : undefined),
  },
  {
    pattern: new RegExp(
      `\\b(?:Bharat\\s*Stage|BS)\\s*-?\\s*(${roman})${latinEnd}`,
      "gu",
    ),
    key: (m) => keyed("BS", m[1]),
  },
  {
    pattern: new RegExp(
      `\\b(CEV|TREM)\\s*(?:Stage\\s*)?-?\\s*(${roman})\\s*([AB])?${latinEnd}`,
      "gu",
    ),
    key: (m) => keyed(m[1]!.toUpperCase(), m[2], m[3]),
  },
  {
    pattern: /\bMAR\s*-?\s*(II|I|[12])(?![\p{L}\p{N}])/gu,
    key: (m) => keyed("MAR", m[1]),
  },
];

function keyed(prefix: string, numeral?: string, suffix?: string) {
  const value = numeral ? stageNumber(numeral) : null;
  if (value === null) return null;
  return `${prefix}_${value}${suffix ? suffix.toUpperCase() : ""}`;
}

type Span = { start: number; end: number; text: string };

function stageSpans(text: string): (Span & { key: string })[] {
  const spans: (Span & { key: string })[] = [];
  for (const { pattern, key } of stagePatterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const stage = key(match as RegExpExecArray);
      if (stage)
        spans.push({
          start: match.index,
          end: match.index + match[0].length,
          text: match[0],
          key: stage,
        });
    }
  }
  return spans;
}

export function stageKeysIn(text: string): string[] {
  return [...new Set(stageSpans(text).map((span) => span.key))];
}

const pollutantPattern =
  /\b(?:NOx|NO2|NMHC|THC|HC|CO2|CO|PM\s*2\.5|PM10|PM|PN|CH4|NH3|N2O|SO2)\b|氮氧化物|颗粒物数量|颗粒物|粒子数|一氧化碳|碳氢化合物/giu;

const pollutantAliases: Record<string, string> = {
  氮氧化物: "NOX",
  颗粒物: "PM",
  颗粒物数量: "PN",
  粒子数: "PN",
  一氧化碳: "CO",
  碳氢化合物: "HC",
};

function pollutantCode(token: string): string {
  return pollutantAliases[token] ?? token.toUpperCase().replace(/\s+/gu, "");
}

function pollutantComponents(code: string): string[] {
  const normalized = code.toUpperCase().replace(/\s+/gu, "");
  return [normalized, ...normalized.split(/[+/]/u)];
}

// ASCII only: Chinese text writes identifiers directly against Han characters.
const identifierPattern =
  /(?<![A-Za-z0-9])[A-Za-z0-9]+(?:[-/.][A-Za-z0-9]+)+(?![A-Za-z0-9])/gu;

function identifierKey(token: string) {
  return token.toUpperCase().replace(/\s+/gu, "");
}

function addString(
  vocabulary: AnswerClaimVocabulary,
  key: string,
  value: string,
) {
  for (const date of value.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})/gu)) {
    vocabulary.dates.add(`${date[1]}-${date[2]}-${date[3]}`);
    vocabulary.months.add(`${date[1]}-${date[2]}`);
    vocabulary.years.add(date[1]!);
  }
  if (/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/u.test(value)) return;
  const decimal = decimalString(value);
  if (decimal) {
    vocabulary.numbers.add(canonicalDecimal(decimal));
    return;
  }
  if (/iso3/iu.test(key) && /^[A-Z]{3}$/u.test(value)) {
    vocabulary.countries.add(value);
    return;
  }
  if (/^https?:\/\//iu.test(value)) return;
  for (const iso3 of countryIso3sIn(value)) vocabulary.countries.add(iso3);
  for (const stage of stageKeysIn(value)) vocabulary.stages.add(stage);
  for (const match of value.matchAll(identifierPattern))
    if (/\d/u.test(match[0]))
      vocabulary.identifiers.add(identifierKey(match[0]));
  for (const year of value.matchAll(/(?<!\d)(?:19|20)\d{2}(?!\d)/gu))
    vocabulary.years.add(year[0]);
}

function addRecord(
  vocabulary: AnswerClaimVocabulary,
  record: Record<string, unknown>,
) {
  const limitValue = decimalString(record.limitValue);
  if (
    limitValue &&
    typeof record.pollutantCode === "string" &&
    typeof record.unitCode === "string"
  ) {
    const unit = normalizeUnit(record.unitCode);
    const value = canonicalDecimal(limitValue);
    addValue(vocabulary, record.unitCode, limitValue);
    for (const pollutant of pollutantComponents(record.pollutantCode))
      vocabulary.pollutantValues.add(`${pollutant}|${value}|${unit}`);
  }
  const observed = decimalString(record.valueNumeric);
  if (observed) {
    if (typeof record.currencyCode === "string")
      addValue(vocabulary, record.currencyCode, observed);
    if (typeof record.unitCode === "string")
      addValue(vocabulary, record.unitCode, observed);
  }
  const status = record.status;
  if (
    typeof status === "string" &&
    (regulationStatuses as readonly string[]).includes(status) &&
    (typeof record.canonicalName === "string" ||
      typeof record.citationCode === "string")
  ) {
    const names = [record.canonicalName, record.citationCode, record.name]
      .filter((value): value is string => typeof value === "string")
      .join(" ");
    for (const stage of stageKeysIn(names)) {
      let statuses = vocabulary.stageStatuses.get(stage);
      if (!statuses)
        vocabulary.stageStatuses.set(stage, (statuses = new Set()));
      statuses.add(status as RegulationStatus);
    }
  }
  for (const [key, value] of Object.entries(record)) {
    const number = typeof value === "number" ? decimalString(value) : null;
    if (number && /kw$/iu.test(key)) addValue(vocabulary, "kw", number);
    if (number && /pct$|percent/iu.test(key)) addValue(vocabulary, "%", number);
    if (
      typeof value === "number" &&
      /weight$/iu.test(key) &&
      value >= 0 &&
      value <= 1
    )
      addValue(vocabulary, "%", String(Math.round(value * 10_000) / 100));
  }
  if (isRecord(record.weights))
    for (const weight of Object.values(record.weights))
      if (typeof weight === "number" && weight >= 0 && weight <= 1)
        addValue(vocabulary, "%", String(Math.round(weight * 10_000) / 100));
}

function visit(vocabulary: AnswerClaimVocabulary, key: string, value: unknown) {
  if (typeof value === "string") addString(vocabulary, key, value);
  else if (typeof value === "number") {
    const number = decimalString(value);
    if (number) vocabulary.numbers.add(canonicalDecimal(number));
  } else if (Array.isArray(value)) {
    vocabulary.numbers.add(String(value.length));
    for (const item of value) visit(vocabulary, key, item);
  } else if (isRecord(value)) {
    addRecord(vocabulary, value);
    for (const [childKey, child] of Object.entries(value))
      visit(vocabulary, childKey, child);
  }
}

/**
 * Everything the explanation may restate: this turn's complete validated tool
 * results (not the model projection), catalogue rows and feedback totals the
 * model saw, and the user's own working conditions. Source-search results
 * contribute only their query: the model never receives retrieved text.
 */
export function buildAnswerClaimVocabulary(input: {
  results: readonly unknown[];
  catalogs?: readonly unknown[];
  feedback?: readonly { modelCode: string; total: number }[];
  conditions?: unknown;
}): AnswerClaimVocabulary {
  const vocabulary = emptyVocabulary();
  for (const result of input.results) {
    if (isRecord(result) && result.tool === "searchKnowledgeBase") {
      const search = isRecord(result.search) ? result.search : {};
      visit(vocabulary, "query", search.query ?? null);
      continue;
    }
    visit(vocabulary, "result", result);
  }
  for (const catalog of input.catalogs ?? [])
    visit(vocabulary, "catalog", catalog);
  for (const lookup of input.feedback ?? []) {
    vocabulary.identifiers.add(identifierKey(lookup.modelCode));
    vocabulary.numbers.add(String(lookup.total));
  }
  if (input.conditions !== undefined)
    visit(vocabulary, "conditions", input.conditions);
  return vocabulary;
}

const bannedPatterns: { pattern: RegExp; detail: string }[] = [
  {
    pattern: /https?:\/\/|\bwww\./iu,
    detail: "links are shown by the server, not in the explanation",
  },
  {
    pattern:
      /(?:不能|不可|可以|能够|允许|禁止|准许|获准)(?:直接)?(?:卖|销售|出售|进口)|(?:已|通过|获得).{0,8}(?:认证|批准)|\b(?:is certified|has certification|can sell|cannot sell|may sell|must not sell|is compliant|is noncompliant)\b/iu,
    detail: "sale permission, certification or approval cannot be stated",
  },
  {
    pattern:
      /保证.{0,12}(?:合法|合规|销售)|(?:无需|不需要|免于).{0,6}(?:认证|审批)|\b(?:is approved|certified for|legally (?:sell|sold)|guaranteed compliant)\b/iu,
    detail: "guarantees and exemptions cannot be stated",
  },
  {
    pattern:
      /(?:已经?|完全|能够|可以|能)(?:符合|满足|达到)|\b(?:complies with|compliant with|meets (?:the |all )?(?:requirements?|standards?|limits?))\b/iu,
    detail: "product compliance cannot be stated",
  },
  {
    pattern:
      /(?:没有|不存在|无)(?:任何)?(?:排放)?(?:法规|要求|限值|限制|标准)|不受.{0,6}(?:管控|限制|约束)|\bno (?:emission )?(?:regulations?|requirements?|limits?|standards?)\b|\b(?:is|are) not regulated\b|\bunregulated\b/iu,
    detail: "missing records do not establish that no requirement exists",
  },
  {
    pattern:
      /(?:各国|所有国家|全球各地).{0,16}(?:管控|要求|规定|必须)|\b(?:all|every) (?:countries|country|jurisdictions|jurisdiction)\b.{0,25}\b(?:require|regulate|mandate)/iu,
    detail: "statements about all countries are not supported by one query",
  },
];

const emissionUnits = new Set(["g/kwh", "mg/kwh", "#/kwh", "g/km", "mg/km"]);
const numberToken = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?";
const unitToken =
  "(?:g|mg|#|1|克|毫克)\\s*/\\s*(?:kW\\s*[·.\\-*]?\\s*h|kWh|千瓦时|km|公里)|ppm|kW|千瓦|%|USD|CNY|EUR|美元|欧元";
// Left boundaries exclude Latin letters, digits and identifier separators but
// not Han characters: "限值为0.4 g/kWh" is a value, "DEMO-ENG-100 kW" is not.
const valueWithUnit = new RegExp(
  `(?<![A-Za-z0-9\\-/.])(${numberToken})\\s*(${unitToken})(?![A-Za-z])`,
  "giu",
);
const unitBeforeValue = new RegExp(
  `(?<![A-Za-z])(USD|CNY|EUR|US\\$|\\$|¥|€)\\s*(${numberToken})(?![0-9])`,
  "gu",
);
const currencySymbols: Record<string, string> = {
  US$: "usd",
  $: "usd",
  "¥": "cny",
  "€": "eur",
};

const monthNames: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};
const monthNamePattern = Object.keys(monthNames).join("|");

function pad(value: string) {
  return value.padStart(2, "0");
}

type StatusClass =
  | "proposed"
  | "superseded"
  | "not_effective"
  | "future"
  | "adopted"
  | "effective";

const statusClasses: { status: StatusClass; pattern: RegExp }[] = [
  {
    status: "proposed",
    pattern: /拟议|提案|草案|征求意见|\b(?:proposed|draft|proposal)\b/iu,
  },
  {
    status: "superseded",
    pattern: /已被?取代|已?废止|\b(?:superseded|repealed|replaced by)\b/iu,
  },
  {
    status: "not_effective",
    pattern:
      /(?:尚未|还未|还没有?|未|没有)\s*(?:正式)?(?:生效|实施|执行)|\bnot (?:yet )?(?:in force|effective|applicable|apply)\b/iu,
  },
  {
    status: "future",
    pattern:
      /(?:将|将于|将在|计划|预计|拟于)[^，。；;]{0,24}(?:生效|实施|执行|适用)|\bwill (?:take effect|apply|enter into force|become effective|be effective)\b/iu,
  },
  { status: "adopted", pattern: /已(?:通过|采纳|发布)|\badopted\b/iu },
  {
    status: "effective",
    pattern:
      /生效|实施|执行|现行|当前有效|目前有效|\b(?:effective|in force|applies|applicable|currently applies)\b/iu,
  },
];

const allowedStatuses: Record<StatusClass, RegulationStatus[]> = {
  proposed: ["proposed"],
  superseded: ["superseded"],
  not_effective: ["adopted", "proposed"],
  future: ["adopted", "proposed"],
  adopted: ["adopted", "effective"],
  effective: ["effective"],
};

function statusClassOf(clause: string): StatusClass | null {
  return (
    statusClasses.find(({ pattern }) => pattern.test(clause))?.status ?? null
  );
}

/** Replace consumed spans so later scanners do not read them again. */
function mask(chars: string[], start: number, end: number) {
  for (let index = start; index < end; index += 1) chars[index] = " ";
}

export function checkAnswerClaims(
  text: string,
  vocabulary: AnswerClaimVocabulary,
): AnswerClaimCheck {
  const issues: AnswerClaimIssue[] = [];
  let factClaims = 0;
  const issue = (
    kind: AnswerClaimIssue["kind"],
    token: string,
    detail: string,
  ) => issues.push({ kind, text: token.trim(), detail });

  for (const { pattern, detail } of bannedPatterns) {
    const match = pattern.exec(text);
    if (match) issue("banned", match[0], detail);
  }

  for (const iso3 of countryIso3sIn(text)) {
    factClaims += 1;
    if (!vocabulary.countries.has(iso3))
      issue("country", iso3, "country not in this turn's results");
  }

  // UTF-16 units, so regex match indices address the same positions.
  const chars = text.split("");
  const current = () => chars.join("");

  /** `check` returns false to leave a match for a later scanner. */
  const consume = (
    pattern: RegExp,
    check: (match: RegExpExecArray) => boolean | void,
  ) => {
    pattern.lastIndex = 0;
    for (const match of current().matchAll(pattern)) {
      if (check(match as RegExpExecArray) === false) continue;
      mask(chars, match.index, match.index + match[0].length);
    }
  };

  // Markdown list markers are layout, not claims.
  consume(/^\s*\d{1,2}[.)、]\s+/gmu, () => undefined);

  consume(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gu, (m) => {
    factClaims += 1;
    if (!vocabulary.dates.has(`${m[1]}-${m[2]}-${m[3]}`))
      issue("date", m[0], "date not in this turn's results");
  });
  consume(/(?<!\d)(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/gu, (m) => {
    factClaims += 1;
    if (!vocabulary.dates.has(`${m[1]}-${pad(m[2]!)}-${pad(m[3]!)}`))
      issue("date", m[0], "date not in this turn's results");
  });
  consume(
    new RegExp(
      `\\b(${monthNamePattern})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`,
      "giu",
    ),
    (m) => {
      factClaims += 1;
      const month = monthNames[m[1]!.toLowerCase()]!;
      if (!vocabulary.dates.has(`${m[3]}-${month}-${pad(m[2]!)}`))
        issue("date", m[0], "date not in this turn's results");
    },
  );
  consume(
    new RegExp(
      `\\b(\\d{1,2})\\s+(${monthNamePattern}),?\\s+(\\d{4})\\b`,
      "giu",
    ),
    (m) => {
      factClaims += 1;
      const month = monthNames[m[2]!.toLowerCase()]!;
      if (!vocabulary.dates.has(`${m[3]}-${month}-${pad(m[1]!)}`))
        issue("date", m[0], "date not in this turn's results");
    },
  );
  consume(/(?<!\d)(\d{4})-(\d{2})(?![\d-])/gu, (m) => {
    factClaims += 1;
    if (!vocabulary.months.has(`${m[1]}-${m[2]}`))
      issue("date", m[0], "month not in this turn's results");
  });
  consume(/(?<!\d)(\d{4})\s*年\s*(\d{1,2})\s*月/gu, (m) => {
    factClaims += 1;
    if (!vocabulary.months.has(`${m[1]}-${pad(m[2]!)}`))
      issue("date", m[0], "month not in this turn's results");
  });
  consume(new RegExp(`\\b(${monthNamePattern})\\s+(\\d{4})\\b`, "giu"), (m) => {
    factClaims += 1;
    const month = monthNames[m[1]!.toLowerCase()]!;
    if (!vocabulary.months.has(`${m[2]}-${month}`))
      issue("date", m[0], "month not in this turn's results");
  });

  for (const span of stageSpans(current())) {
    factClaims += 1;
    if (!vocabulary.stages.has(span.key))
      issue("stage", span.text, "emission stage not in this turn's results");
    mask(chars, span.start, span.end);
  }

  consume(pollutantPattern, () => undefined);

  consume(valueWithUnit, (m) => {
    factClaims += 1;
    const unit = normalizeUnit(m[2]!);
    const value = canonicalDecimal(m[1]!);
    if (!unit || !vocabulary.valuesByUnit.get(unit)?.has(value))
      issue("value", m[0], "value with this unit not in this turn's results");
  });
  consume(unitBeforeValue, (m) => {
    factClaims += 1;
    const unit = currencySymbols[m[1]!] ?? normalizeUnit(m[1]!);
    const value = canonicalDecimal(m[2]!);
    if (!unit || !vocabulary.valuesByUnit.get(unit)?.has(value))
      issue("value", m[0], "value with this unit not in this turn's results");
  });

  consume(identifierPattern, (m) => {
    if (!/\d/u.test(m[0]) || /^\d+(?:\.\d+)?$/u.test(m[0])) return false;
    // Checked but not counted: the verified-explanation note names countries,
    // stages, statuses, dates and values, and a ruleset version is none of them.
    if (!vocabulary.identifiers.has(identifierKey(m[0])))
      issue("identifier", m[0], "identifier not in this turn's results");
  });

  consume(/(?<![A-Za-z0-9.])((?:19|20)\d{2})(?![0-9.])/gu, (m) => {
    factClaims += 1;
    if (!vocabulary.years.has(m[1]!) && !vocabulary.numbers.has(m[1]!))
      issue("year", m[0], "year not in this turn's results");
  });

  consume(new RegExp(`(?<![A-Za-z0-9.])${numberToken}(?![0-9])`, "gu"), (m) => {
    factClaims += 1;
    if (!vocabulary.numbers.has(canonicalDecimal(m[0])))
      issue("number", m[0], "number not in this turn's results");
  });

  // Bindings inside one clause: a value next to a pollutant must be that
  // pollutant's limit, and a stage next to a status word must have that status.
  for (const clause of text.split(/[。；;！？!?\n]|，|,\s|\.\s/u)) {
    const pollutants = [...clause.matchAll(pollutantPattern)].map((m) =>
      pollutantCode(m[0]),
    );
    if (pollutants.length) {
      for (const m of clause.matchAll(valueWithUnit)) {
        const unit = normalizeUnit(m[2]!);
        if (!unit || !emissionUnits.has(unit)) continue;
        const value = canonicalDecimal(m[1]!);
        if (
          !pollutants.some((pollutant) =>
            vocabulary.pollutantValues.has(`${pollutant}|${value}|${unit}`),
          )
        )
          issue(
            "pollutant",
            `${pollutants.join("/")} ${m[0]}`,
            "this value is not the recorded limit for this pollutant",
          );
      }
    }
    const stages = stageKeysIn(clause);
    const status = stages.length ? statusClassOf(clause) : null;
    if (status) {
      for (const stage of stages) {
        const recorded = vocabulary.stageStatuses.get(stage);
        if (
          !recorded ||
          !allowedStatuses[status].some((allowed) => recorded.has(allowed))
        )
          issue(
            "status",
            clause,
            `status "${status}" for this stage is not what the results record${recorded ? ` (${[...recorded].join(", ")})` : ""}`,
          );
      }
    }
  }

  return { issues, factClaims };
}

export function describeAnswerClaimIssues(issues: readonly AnswerClaimIssue[]) {
  return issues
    .slice(0, 8)
    .map((item) => `"${item.text.slice(0, 80)}" (${item.detail})`)
    .join("; ");
}
