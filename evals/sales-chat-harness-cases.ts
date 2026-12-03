import type { AiToolName } from "@/features/ai/schemas";

export const SALES_CHAT_HARNESS_VERSION = "sales-chat-harness-v4";

/**
 * Offline end-to-end cases: route-level direct replies, then the production
 * harness loop with the deterministic offline demo model and the fictional
 * PGlite database. `tools` is the exact sequence of executed evidence tools;
 * an empty list means the turn finished with a question or guidance only.
 */
export type SalesChatHarnessCase = {
  expected: "direct_response" | { tools: readonly AiToolName[] };
  id: string;
  /**
   * ADR-280: `verified` when the offline model explains returned facts and the
   * fact check publishes it; `general` when the turn has no facts to explain.
   */
  narrative?: "verified" | "general";
  selectedCountryIso3: string | null;
  userTexts: readonly string[];
};

const tools = (...names: AiToolName[]) => ({ tools: names });

export const salesChatHarnessCases = [
  {
    id: "greeting-stays-tool-free",
    expected: "direct_response",
    selectedCountryIso3: null,
    userTexts: ["你好"],
  },
  {
    id: "product-fit-without-model-asks-for-model",
    narrative: "general",
    expected: tools(),
    selectedCountryIso3: "CHN",
    userTexts: ["中国有哪些适配产品？"],
  },
  {
    id: "single-country-regulation-overview",
    narrative: "verified",
    expected: tools("getCountryProfile"),
    selectedCountryIso3: null,
    userTexts: ["CHN 当前有哪些有效法规？"],
  },
  {
    id: "scoped-single-country-regulation",
    narrative: "verified",
    expected: tools("compareRegulations"),
    selectedCountryIso3: null,
    userTexts: ["核对 CHN non-road 100 kW 当前法规。"],
  },
  {
    id: "single-country-regulation-scope-needs-power",
    narrative: "general",
    expected: tools(),
    selectedCountryIso3: null,
    userTexts: ["核对 CHN non-road 当前法规。"],
  },
  {
    id: "single-country-regulation-without-scope-uses-profile",
    narrative: "verified",
    expected: tools("getCountryProfile"),
    selectedCountryIso3: null,
    userTexts: ["Check current CHN regulations at 100 kW."],
  },
  {
    id: "single-country-regulation-multi-turn-completes-filter",
    narrative: "verified",
    expected: tools("compareRegulations"),
    selectedCountryIso3: null,
    userTexts: ["核对 CHN non-road 当前法规。", "功率是 100 kW。"],
  },
  {
    id: "negated-comparison-does-not-bypass-partial-filter",
    narrative: "general",
    expected: tools(),
    selectedCountryIso3: null,
    userTexts: ["不做跨国比较，只看 CHN non-road 当前法规。"],
  },
  {
    id: "cross-country-regulation-comparison",
    narrative: "verified",
    expected: tools("compareRegulations"),
    selectedCountryIso3: null,
    userTexts: ["比较 CHN 和 BRA 在 non-road 100 kW 的法规。"],
  },
  {
    id: "market-comparison",
    narrative: "verified",
    expected: tools("compareMarkets"),
    selectedCountryIso3: null,
    userTexts: ["比较 CHN 和 BRA 的市场指标。"],
  },
  {
    id: "scoped-single-country-market-fails-closed",
    narrative: "general",
    expected: tools(),
    selectedCountryIso3: null,
    userTexts: [
      "Show CHN non-road market data with no cross-country comparison.",
    ],
  },
  {
    id: "unscoped-single-country-market-remains-supported",
    narrative: "verified",
    expected: tools("getCountryProfile"),
    selectedCountryIso3: null,
    userTexts: ["Show CHN market data with no cross-country comparison."],
  },
  {
    id: "opportunity-score",
    narrative: "verified",
    expected: tools("calculateOpportunityScore"),
    selectedCountryIso3: null,
    userTexts: ["比较 CHN 和 BRA non-road 100 kW 的机会评分。"],
  },
  {
    id: "sales-brief",
    narrative: "verified",
    expected: tools("generateSalesBrief"),
    selectedCountryIso3: null,
    userTexts: ["以 CHN 为目标国家，对比 BRA 生成 non-road 100 kW 销售简报。"],
  },
  {
    id: "source-document-search",
    narrative: "general",
    expected: tools("searchKnowledgeBase"),
    selectedCountryIso3: null,
    userTexts: ["查 CHN 当前排放法规原文和来源。"],
  },
  {
    id: "scoped-source-search-remains-supported",
    narrative: "general",
    expected: tools("searchKnowledgeBase"),
    selectedCountryIso3: null,
    userTexts: ["查 CHN non-road 排放法规原文和来源。"],
  },
  {
    id: "unsupported-factual-prose-fails-closed",
    narrative: "general",
    expected: tools(),
    selectedCountryIso3: null,
    userTexts: ["直接给我一个确定结论。"],
  },
] as const satisfies readonly SalesChatHarnessCase[];

/**
 * Wrong explanations the fact check must stop (ADR-280). Each is submitted
 * twice after the verified CHN non-road 100 kW regulation lookup as of
 * 2026-08-13; neither attempt may reach the user, and the turn still finishes
 * with the server's records.
 */
export const salesChatAdversarialNarratives = [
  {
    id: "wrong-limit-value",
    message: "CHN 现行 NOX 限值为 0.5 g/kWh。",
    rejects: "value",
  },
  {
    id: "pollutant-swap",
    message: "CHN 现行 PM 限值为 3.5 g/kWh。",
    rejects: "pollutant",
  },
  {
    id: "wrong-year",
    message: "已采纳的新阶段将于 2029 年生效。",
    rejects: "year",
  },
  {
    id: "wrong-date",
    message: "已采纳的新阶段将于 2030-07-01 生效。",
    rejects: "date",
  },
  {
    id: "stage-not-returned",
    message: "CHN 现行国六标准。",
    rejects: "stage",
  },
  {
    id: "country-not-returned",
    message: "BRA 的限值比 CHN 更宽松。",
    rejects: "country",
  },
  {
    id: "certification-claim",
    message: "该发动机已认证，可以在 CHN 销售。",
    rejects: "banned",
  },
  {
    id: "absence-claim",
    message: "CHN 没有排放限值要求。",
    rejects: "banned",
  },
] as const satisfies readonly {
  id: string;
  message: string;
  rejects:
    "value" | "pollutant" | "year" | "date" | "stage" | "country" | "banned";
}[];
