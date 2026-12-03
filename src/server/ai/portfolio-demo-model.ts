import "server-only";

import { MockLanguageModelV4 } from "ai/test";

import type { ConversationState } from "@/features/ai/conversation-state";
import { buildConversationBusinessContext } from "@/server/ai/conversation-context";
import { buildKnowledgeRequestContext } from "@/server/ai/knowledge-request-context";
import type { Locale } from "@/i18n/locale";

/**
 * Deterministic offline model for `pnpm demo`. It speaks the same typed `act`
 * protocol as a real provider in the harness loop: the first step derives one
 * typed operation from the user's own words, the next step finishes with
 * general guidance. Facts are always rendered by the server from tool results.
 */

const usage = {
  inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 1, total: 1 },
  outputTokens: { reasoning: 0, text: 1, total: 1 },
} as const;

type DemoAction =
  | { type: "catalog"; query: { query: string } }
  | { type: "feedback"; query: { modelCode: string } }
  | {
      type: "evidence";
      task: ConversationState["tasks"][number];
      countryIso3: string | null;
      sourceQuery: string | null;
      marketPeriod: null;
      marketScope?: ConversationState["applicationScope"];
      sourceScope?: ConversationState["applicationScope"];
    }
  | { type: "answer"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((part: unknown) =>
      isRecord(part) && typeof part.text === "string" ? [part.text] : [],
    )
    .join("\n");
}

function userTextsFrom(prompt: readonly unknown[]): string[] {
  return prompt
    .flatMap((message) =>
      isRecord(message) && message.role === "user"
        ? [textOf(message.content)]
        : [],
    )
    .filter(Boolean);
}

/** The harness system prompt embeds the working context and the current request. */
function workingContextFrom(prompt: readonly unknown[]): {
  locale: Locale;
  state: ConversationState | null;
  currentRequest: string | null;
} {
  const system = prompt
    .flatMap((message) =>
      isRecord(message) && message.role === "system"
        ? [textOf(message.content)]
        : [],
    )
    .join("\n");
  const contextJson = /Working context \(intent, not facts\): (\{.*\})\./u.exec(
    system,
  )?.[1];
  const currentJson = /CURRENT USER REQUEST[^:]*: ("(?:[^"\\]|\\.)*")/u.exec(
    system,
  )?.[1];
  let locale: Locale = "en";
  let state: ConversationState | null = null;
  try {
    const parsed = contextJson
      ? (JSON.parse(contextJson) as {
          locale?: unknown;
          state?: ConversationState;
        })
      : {};
    if (parsed.locale === "zh-CN" || parsed.locale === "en")
      locale = parsed.locale;
    state = parsed.state ?? null;
  } catch {
    /* fall back to defaults */
  }
  let currentRequest: string | null = null;
  try {
    currentRequest = currentJson ? (JSON.parse(currentJson) as string) : null;
  } catch {
    /* ignore */
  }
  return { locale, state, currentRequest };
}

function lastToolResult(prompt: readonly unknown[]): unknown {
  for (let index = prompt.length - 1; index >= 0; index -= 1) {
    const message = prompt[index];
    if (
      !isRecord(message) ||
      message.role !== "tool" ||
      !Array.isArray(message.content)
    )
      continue;
    const part = message.content.at(-1);
    if (isRecord(part) && isRecord(part.output)) return part.output.value;
  }
  return undefined;
}

const feedbackPattern = /反馈|投诉|客户问题|常见问题|feedback|complaint/iu;
const catalogPattern = /\b(?:catalog(?:ue)?|DEMO-[A-Z]+\d*)\b|目录|型号库/iu;

export function selectPortfolioDemoAction(userTexts: readonly string[]): {
  state: ConversationState;
  action: DemoAction;
} {
  const latest = userTexts.at(-1) ?? "";
  const context = buildConversationBusinessContext(userTexts);
  const state: ConversationState = {
    tasks: [],
    countryIso3s: context.countryIso3s.slice(0, 5),
    applicationScope: context.applicationScope,
    powerKw: context.powerKw,
    asOf: context.asOf ?? null,
    productModelCode: context.productModelCode,
  };
  const country = context.focusedCountryIso3 ?? context.countryIso3s[0] ?? null;
  const evidence = (
    task: ConversationState["tasks"][number],
    sourceQuery: string | null = null,
  ) => ({
    state: { ...state, tasks: [task] },
    // A market query keeps the user's scope so the harness can refuse an
    // unsupported single-country filter instead of silently broadening it.
    action: {
      type: "evidence" as const,
      task,
      sourceQuery,
      marketPeriod: null,
      // Source search, product fit and the brief's target use the country the
      // user focused on; the brief honours an explicitly named target market.
      countryIso3:
        task === "knowledge" || task === "product_fit"
          ? country
          : task === "sales_brief"
            ? (context.targetCountryIso3 ?? country)
            : null,
      ...(task === "knowledge" && context.applicationScope
        ? { sourceScope: context.applicationScope }
        : {}),
      ...(task === "market" && context.applicationScope
        ? { marketScope: context.applicationScope }
        : {}),
    },
  });

  if (context.hasScopeConflict) {
    return { state, action: { type: "answer", message: "scope_conflict" } };
  }
  const feedbackModel = /\bDEMO-[A-Z0-9]+(?:-[A-Z0-9]+)*/u.exec(latest)?.[0];
  if (
    context.activeTask === null &&
    feedbackModel &&
    feedbackPattern.test(latest)
  ) {
    return {
      state,
      action: { type: "feedback", query: { modelCode: feedbackModel } },
    };
  }
  if (context.activeTask === null && catalogPattern.test(latest)) {
    const model = /\bDEMO-[A-Z0-9-]+/u.exec(latest)?.[0] ?? "";
    return { state, action: { type: "catalog", query: { query: model } } };
  }
  switch (context.activeTask) {
    case "sales_brief":
      return evidence("sales_brief");
    case "opportunity_score":
      return evidence("opportunity_score");
    case "market_compare":
      return evidence("market");
    case "regulation_compare":
      return evidence("regulations");
    case "product_fit":
      return evidence("product_fit");
    case "knowledge": {
      const knowledge = buildKnowledgeRequestContext(userTexts, context);
      if (knowledge.requiresRestatement)
        return { state, action: { type: "answer", message: "restate_source" } };
      return evidence("knowledge", knowledge.query);
    }
    default:
      if (context.profileTopics.includes("regulations"))
        return evidence("regulations");
      if (context.profileTopics.includes("market")) return evidence("market");
      if (country) return evidence("country_profile");
      return { state, action: { type: "answer", message: "" } };
  }
}

type DemoTask = ConversationState["tasks"][number] | "catalog" | "feedback";

const taskSummaries: Record<DemoTask, { en: string; zh: string }> = {
  product_fit: {
    en: "The product-fit-v2 deterministic match is complete. Review regulatory/certification fit, query-date availability, and commercial readiness in the structured card. The offline demo uses explicitly fictional product and certification fixtures.",
    zh: "已运行 product-fit-v2 确定性匹配。法规/认证适配、查询日供应状态和商业准备度以结构化卡片为准；离线 Demo 只使用明确标记的虚构产品与认证数据。",
  },
  regulations: {
    en: "The regulations were compared under the same application, power, and date. Review statuses, limits, and sources in the structured card. The offline demo uses explicitly fictional fixtures.",
    zh: "已按同一场景、功率和日期完成法规比较。状态、限值和来源以结构化卡片为准；离线 Demo 只使用明确标记的虚构演示数据。",
  },
  market: {
    en: "Structured market metrics were queried using aligned methodology. Review comparability, observations, and sources in the structured card. The offline demo uses explicitly fictional fixtures.",
    zh: "已按一致口径查询结构化市场指标。可比性、观测值和来源以结构化卡片为准；离线 Demo 只使用明确标记的虚构演示数据。",
  },
  opportunity_score: {
    en: "The opportunity-score-v2 deterministic calculation is complete. Product readiness includes both compliance fit and query-date availability. Review scores, weights, coverage, and gaps in the structured card; the offline demo uses explicitly fictional fixtures.",
    zh: "已运行 opportunity-score-v2 确定性评分。产品准备度同时使用合规适配和查询日供应状态；分数、权重、数据覆盖率和缺口以结构化卡片为准；离线 Demo 只使用明确标记的虚构演示数据。",
  },
  sales_brief: {
    en: "The deterministic sales brief is complete. Review opportunities, risks, products, actions, and data gaps in the structured card. The offline demo uses explicitly fictional fixtures and cannot support quotes, certification claims, or sales commitments.",
    zh: "已生成确定性的结构化销售简报。机会、风险、产品建议、下一步和数据缺口以结构化卡片为准；离线 Demo 只使用明确标记的虚构演示数据，不可用于报价、认证声明或销售承诺。",
  },
  knowledge: {
    en: "Traceable document evidence was searched. Review matched text, page or section, validity, and source in the structured card. The offline demo uses explicitly fictional fixtures.",
    zh: "已检索可追溯文档证据。命中内容、页码或章节、有效期和来源以结构化卡片为准；离线 Demo 只使用明确标记的虚构演示数据。",
  },
  country_profile: {
    en: "The country profile was queried. Review current effective rules, future adopted rules, verification time, and sources in the structured card. The offline demo uses explicitly fictional fixtures.",
    zh: "已查询国家资料。当前有效法规、未来已采纳法规、核验时间和来源以结构化卡片为准；离线 Demo 只使用明确标记的虚构演示数据。",
  },
  feedback: {
    en: "Published feedback for this model was looked up. The counts and records below come from the server; all demo feedback is fictional.",
    zh: "已查询该型号已发布的客户反馈。下方计数和记录由服务端生成；演示反馈均为虚构示例。",
  },
  catalog: {
    en: "The fictional demo catalogue was searched. Review the declared ratings and citations in the cards; declarations are not certification.",
    zh: "已检索虚构 Demo 目录。声明的参数和法规编号以卡片为准；声明不等于认证。",
  },
};

function finishMessage(
  locale: Locale,
  outcome: "failed" | "scope_conflict" | "restate_source" | DemoTask,
): string {
  const en = locale === "en";
  if (outcome === "restate_source") {
    return en
      ? "Please restate the complete source query with its topic, OR branches and exclusions in one message. I cannot safely merge this new query wording with the retained topic or OR branches. No evidence has been accepted for this refinement."
      : "请在同一条消息中重新写出完整来源查询，包含主题、OR 分支和排除条件。无法安全地将新增检索文字合并到原主题或 OR 分支中；本次追问尚未接受任何证据。";
  }
  if (outcome === "scope_conflict") {
    return en
      ? "Please specify one application scope, such as non-road or marine. The scopes in this request do not resolve to one supported filter; I cannot choose one or silently query all scopes."
      : "请明确一个应用场景，例如非道路或船用。当前用途无法确定唯一支持的筛选范围，不能替你任选一个，也不能静默查询所有用途。";
  }
  if (outcome === "failed") {
    return en
      ? "Some conditions are still missing or could not be verified. Please add the missing conditions and ask again."
      : "部分条件仍缺失或未能核验。请补充缺少的条件后再问。";
  }
  return en ? taskSummaries[outcome].en : taskSummaries[outcome].zh;
}

function canonical(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/u.test(value))
    return null;
  return value.includes(".")
    ? value.replace(/0+$/u, "").replace(/\.$/u, "")
    : value;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function limitText(limits: unknown, zh: boolean): string {
  return records(limits)
    .slice(0, 3)
    .flatMap((limit) => {
      const value = canonical(limit.limitValue);
      return value &&
        typeof limit.pollutantCode === "string" &&
        typeof limit.unitCode === "string"
        ? [`${limit.pollutantCode} ${value} ${limit.unitCode}`]
        : [];
    })
    .join(zh ? "、" : ", ");
}

function observationTexts(observations: unknown, zh: boolean): string[] {
  return records(observations).flatMap((observation) => {
    const value = canonical(observation.valueNumeric);
    return value &&
      typeof observation.countryIso3 === "string" &&
      typeof observation.periodStart === "string" &&
      typeof observation.periodEnd === "string"
      ? [
          zh
            ? `${observation.countryIso3} 在 ${observation.periodStart} 至 ${observation.periodEnd} 的观测值为 ${value}`
            : `${observation.countryIso3} recorded ${value} for ${observation.periodStart} to ${observation.periodEnd}`,
        ]
      : [];
  });
}

/** One current and one future regulation per country, values copied exactly. */
function regulationSentences(
  iso3: string,
  currentEffective: unknown,
  futureAdopted: unknown,
  zh: boolean,
): string[] {
  const current = records(currentEffective)[0];
  const future = records(futureAdopted)[0];
  if (!current || typeof current.canonicalName !== "string") return [];
  const since =
    typeof current.effectiveFrom === "string" ? current.effectiveFrom : null;
  const limits = limitText(current.limits, zh);
  const sentences = [
    zh
      ? `${iso3} 现行 ${current.canonicalName}${since ? `（自 ${since} 起生效）` : ""}${limits ? `，限值为 ${limits}` : ""}。`
      : `${iso3} currently applies ${current.canonicalName}${since ? ` (in force since ${since})` : ""}${limits ? `, with limits of ${limits}` : ""}.`,
  ];
  if (
    future &&
    typeof future.canonicalName === "string" &&
    typeof future.effectiveFrom === "string"
  ) {
    const futureLimits = limitText(future.limits, zh);
    sentences.push(
      zh
        ? `已采纳的 ${future.canonicalName} 将于 ${future.effectiveFrom} 生效${futureLimits ? `，限值为 ${futureLimits}` : ""}。`
        : `The adopted ${future.canonicalName} will take effect on ${future.effectiveFrom}${futureLimits ? `, with limits of ${futureLimits}` : ""}.`,
    );
  }
  return sentences;
}

/**
 * ADR-280: the offline model explains the verified `facts` it received, so the
 * demo shows the same fact-checked explanation as a live provider. It copies
 * values exactly and never describes product fit or supply.
 */
export function demoFactExplanation(
  output: unknown,
  locale: Locale,
): string | null {
  if (!isRecord(output) || !isRecord(output.facts)) return null;
  const facts = output.facts;
  const zh = locale !== "en";
  if (facts.tool === "compareRegulations" && isRecord(facts.comparison)) {
    const query = isRecord(facts.comparison.query)
      ? facts.comparison.query
      : {};
    const lines = records(facts.comparison.countries).flatMap((country) =>
      typeof country.countryIso3 === "string"
        ? regulationSentences(
            country.countryIso3,
            country.currentEffective,
            country.futureAdopted,
            zh,
          )
        : [],
    );
    if (!lines.length) return null;
    const asOf = typeof query.asOf === "string" ? query.asOf : null;
    return [
      asOf
        ? zh
          ? `按 ${asOf} 的查询条件：`
          : `For the query as of ${asOf}:`
        : null,
      ...lines,
      zh
        ? "建议对照这些限值核对发动机的排放测试报告，并提前规划未来阶段的切换。"
        : "Next, compare the engine's emission test reports with these limits and plan for the later stage.",
    ]
      .filter(Boolean)
      .join(zh ? "" : " ");
  }
  if (facts.tool === "getCountryProfile" && isRecord(facts.profile)) {
    const identity = isRecord(facts.profile.identity)
      ? facts.profile.identity
      : {};
    const country = isRecord(facts.profile.country)
      ? facts.profile.country
      : {};
    const verified =
      typeof country.lastVerifiedAt === "string"
        ? country.lastVerifiedAt.slice(0, 10)
        : null;
    const market = isRecord(facts.profile.market)
      ? observationTexts(facts.profile.market.metrics, zh)
      : [];
    const regulations =
      isRecord(facts.profile.regulations) && typeof identity.iso3 === "string"
        ? regulationSentences(
            identity.iso3,
            facts.profile.regulations.currentEffective,
            facts.profile.regulations.futureAdopted,
            zh,
          )
        : [];
    if (typeof identity.iso3 !== "string") return null;
    const stale = country.isStale === true;
    const sentences = [
      verified
        ? zh
          ? `${identity.iso3} 的国家资料最近核验于 ${verified}${stale ? "，已超过核验时效，使用前请重新核对原始来源" : ""}。`
          : `${identity.iso3}'s country profile was last verified on ${verified}${stale ? ", which is past its review window, so recheck the original source before use" : ""}.`
        : null,
      ...regulations,
      market.length
        ? zh
          ? `${market.join("；")}。这些是历史观测期的数值，不代表当前销量。`
          : `${market.join("; ")}. These are past observation periods, not current sales.`
        : null,
    ].filter(Boolean);
    if (!sentences.length) return null;
    return sentences.join(zh ? "" : " ");
  }
  if (
    facts.tool === "generateSalesBrief" &&
    isRecord(facts.brief) &&
    isRecord(facts.brief.marketScore)
  ) {
    const score = facts.brief.marketScore;
    if (
      typeof score.countryIso3 !== "string" ||
      typeof score.overallScore !== "number"
    )
      return null;
    return zh
      ? `简报的目标市场 ${score.countryIso3} 综合得分 ${score.overallScore}。简报中的机会、风险和行动项由规则生成，报价或承诺前请先处理列出的数据缺口。`
      : `The brief's target market ${score.countryIso3} scores ${score.overallScore}. Its opportunities, risks and actions come from fixed rules; resolve the listed data gaps before quoting or committing.`;
  }
  if (facts.tool === "calculateOpportunityScore" && isRecord(facts.scorecard)) {
    const scores = records(facts.scorecard.scores).flatMap((score) =>
      typeof score.countryIso3 === "string" &&
      typeof score.overallScore === "number"
        ? [
            zh
              ? `${score.countryIso3} 综合得分 ${score.overallScore}`
              : `${score.countryIso3} scores ${score.overallScore}`,
          ]
        : [],
    );
    if (!scores.length) return null;
    return zh
      ? `按确定性评分规则，${scores.join("，")}。分数由程序计算，缺失的数据会降低覆盖率；建议先补齐缺口再比较。`
      : `Under the deterministic scoring rules, ${scores.join("; ")}. Scores are computed by the program and missing data lowers coverage; close the gaps before comparing.`;
  }
  if (facts.tool === "compareMarkets" && isRecord(facts.comparison)) {
    const observations = records(facts.comparison.metrics).flatMap((metric) =>
      observationTexts(metric.observations, zh),
    );
    if (!observations.length) return null;
    return zh
      ? `${observations.join("；")}。比较前请先确认统计口径一致。`
      : `${observations.join("; ")}. Confirm the methodology matches before comparing.`;
  }
  return null;
}

/** The task of the demo's own earlier action in this turn. */
function previousTask(prompt: readonly unknown[]): DemoTask | null {
  for (let index = prompt.length - 1; index >= 0; index -= 1) {
    const message = prompt[index];
    if (
      !isRecord(message) ||
      message.role !== "assistant" ||
      !Array.isArray(message.content)
    )
      continue;
    for (const part of message.content) {
      if (!isRecord(part) || part.type !== "tool-call") continue;
      const input =
        typeof part.input === "string"
          ? (JSON.parse(part.input) as unknown)
          : part.input;
      const action =
        isRecord(input) && isRecord(input.action) ? input.action : null;
      if (action?.type === "catalog") return "catalog";
      if (action?.type === "feedback") return "feedback";
      if (action?.type === "evidence" && typeof action.task === "string")
        return action.task as DemoTask;
    }
  }
  return null;
}

export function createPortfolioDemoModel() {
  let call = 0;
  return new MockLanguageModelV4({
    modelId: "portfolio-demo-v2",
    provider: "portfolio-demo",
    doGenerate: async (options) => {
      call += 1;
      const prompt = options.prompt as readonly unknown[];
      const {
        locale,
        state: workingState,
        currentRequest,
      } = workingContextFrom(prompt);
      const texts = userTextsFrom(prompt);
      if (currentRequest && texts.at(-1) !== currentRequest)
        texts.push(currentRequest);
      const previous = lastToolResult(prompt);

      let input: {
        state: ConversationState;
        locale: Locale;
        action: DemoAction;
      };
      if (previous === undefined) {
        const selected = selectPortfolioDemoAction(texts);
        // A clarification keeps the conditions the user already gave.
        const clarification =
          selected.action.type === "answer" ? selected.action.message : null;
        input =
          clarification !== null
            ? {
                state: selected.state,
                locale,
                action: {
                  type: "answer",
                  message: finishMessage(
                    locale,
                    clarification === "scope_conflict" ||
                      clarification === "restate_source"
                      ? clarification
                      : "failed",
                  ),
                },
              }
            : { ...selected, locale };
      } else {
        const failed =
          isRecord(previous) && previous.error === "invalid_action";
        const summary = finishMessage(
          locale,
          failed ? "failed" : (previousTask(prompt) ?? "failed"),
        );
        const explanation = failed
          ? null
          : demoFactExplanation(previous, locale);
        input = {
          state: workingState ?? selectPortfolioDemoAction(texts).state,
          locale,
          action: {
            type: "answer",
            message: explanation ? `${explanation}\n\n${summary}` : summary,
          },
        };
      }
      return {
        warnings: [],
        usage,
        finishReason: { unified: "tool-calls" as const, raw: undefined },
        content: [
          {
            type: "tool-call" as const,
            toolCallId: `portfolio-demo-act-${call}`,
            toolName: "act",
            input: JSON.stringify(input),
          },
        ],
      };
    },
  });
}
