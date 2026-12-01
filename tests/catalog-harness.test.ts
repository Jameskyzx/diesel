import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import {
  catalogHarnessResponse,
  harnessEvidenceContract,
  harnessEvidenceModelOutput,
  harnessNarrativeMayPublish,
  harnessTurnTasks,
  type HarnessTurnSummary,
  resolveHarnessMarketPeriod,
  resolveHarnessMarketScope,
  validateHarnessState,
} from "@/server/ai/catalog-harness";
import { getDemoDatabase } from "@/server/db/demo-client";
import {
  getApprovedRealProductIds,
  getApprovedRealCertificationIds,
} from "@/server/config/public-product-publication";
import { createSalesChatTools } from "@/server/ai/sales-chat";
import {
  readConversationMetadata,
  type ConversationState,
} from "@/features/ai/conversation-state";
import {
  signConversationReceipt,
  verifyConversationReceipt,
} from "@/server/ai/conversation-receipt";
import { searchProductCatalog } from "@/server/services/product-catalog";
import {
  serializeChatHistory,
  parseChatHistory,
} from "@/features/ai/chat-history";
import { demoEngineCatalogFixture } from "@/server/db/seed/demo-engine-catalog";
import { compiledEvidenceToolCalls } from "@/server/ai/sales-chat-loop";

const h10 = demoEngineCatalogFixture.records.find(
  (record) => record.model === "DEMO-H10-375",
)!.id;
const empty: ConversationState = {
  tasks: [],
  countryIso3s: [],
  applicationScope: null,
  powerKw: null,
  asOf: null,
  productModelCode: null,
};
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const sessionId = crypto.randomUUID();
let demoDatabase: Awaited<ReturnType<typeof getDemoDatabase>> | undefined;
const fileDatabaseMode = process.env.DATABASE_MODE;
// Catalogue lookups read the governed catalogue table from the demo database.
beforeAll(() => {
  process.env.DATABASE_MODE = "pglite-demo";
});
afterAll(async () => {
  await demoDatabase?.$client.close();
  if (fileDatabaseMode === undefined) delete process.env.DATABASE_MODE;
  else process.env.DATABASE_MODE = fileDatabaseMode;
});
function modelFor(actions: unknown[]) {
  let index = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      warnings: [],
      usage,
      finishReason: { unified: "tool-calls", raw: undefined },
      content: [
        { type: "reasoning", text: "PRIVATE_REASONING_MARKER" },
        {
          type: "tool-call",
          toolCallId: `action-${index}`,
          toolName: "act",
          input: JSON.stringify(
            actions[index++] ?? {
              state: empty,
              locale: "en",
              action: {
                type: "answer",
                message: "Which configuration would you like to inspect?",
              },
            },
          ),
        },
      ],
    }),
  });
}
function request(
  model: MockLanguageModelV4,
  text: string,
  previous: ReturnType<typeof verifyConversationReceipt> = null,
  signal = new AbortController().signal,
  onTurnComplete?: (summary: HarnessTurnSummary) => void,
) {
  return catalogHarnessResponse({
    onTurnComplete,
    model,
    tools: createSalesChatTools({
      auditRepository: { recordToolCall: async () => undefined },
      sessionId,
      selectedCountryIso3: null,
    }),
    signal,
    locale: "en",
    today: "2026-10-16",
    userText: text,
    messages: [{ role: "user", content: text }],
    previous,
    sessionId,
    selectedCountryIso3: null,
    requestId: crypto.randomUUID(),
  });
}
function metadata(body: string) {
  return body
    .split("\n")
    .filter((l) => l.startsWith("data: {"))
    .map((l) => JSON.parse(l.slice(6)))
    .map((p) => readConversationMetadata(p.messageMetadata))
    .findLast(Boolean);
}
describe(
  "single typed multi-turn catalogue harness",
  { timeout: 30_000 },
  () => {
    it("isolates source filters from engine context and does not broaden unsupported market filters", () => {
      const state = {
        ...empty,
        countryIso3s: ["CHN"],
        applicationScope: "non-road" as const,
        powerKw: 120,
      };
      const contract = harnessEvidenceContract(
        state,
        {
          type: "evidence",
          task: "knowledge",
          countryIso3: null,
          sourceQuery: "EU 2016/1628 Annex II page 9",
          marketPeriod: null,
        },
        "2026-10-16",
      );
      // The existing tool compiler omits an unscoped filter rather than sending null.
      expect(compiledEvidenceToolCalls(contract)[0]?.input).toEqual({
        countryIso3: null,
        asOf: "2026-10-16",
        query: "EU 2016/1628 Annex II page 9",
      });
      expect(() =>
        resolveHarnessMarketScope("Compare 2023 market data", "non-road", null),
      ).toThrow();
      expect(resolveHarnessMarketScope("只看巴西", undefined, "non-road")).toBe(
        "non-road",
      );
      expect(() =>
        resolveHarnessMarketScope("只看巴西", null, "non-road"),
      ).toThrow("do not silently broaden");
      expect(
        resolveHarnessMarketScope("取消用途筛选", null, "non-road"),
      ).toBeNull();
    });
    it("normalizes selected human reporting years rather than guessing model-computed inclusive ends", () => {
      const action = {
        type: "evidence" as const,
        task: "market" as const,
        countryIso3: null,
        sourceQuery: null,
        marketPeriod: { start: "2023-01-01", end: "2023-12-31" },
      };
      expect(
        resolveHarnessMarketPeriod("Compare 2023 market data", action),
      ).toEqual({ start: "2023-01-01", end: "2024-01-01" });
      expect(
        resolveHarnessMarketPeriod("不看2023了，改成2022", {
          ...action,
          marketPeriodText: "2022",
        }),
      ).toEqual({ start: "2022-01-01", end: "2023-01-01" });
      expect(() =>
        resolveHarnessMarketPeriod("不看2023了，改成2022", {
          ...action,
          marketPeriod: null,
        }),
      ).toThrow("Do not remove");
      expect(
        resolveHarnessMarketPeriod(
          "Only BRA now",
          { ...action, marketPeriod: null },
          { start: "2022-01-01", end: "2023-01-01" },
        ),
      ).toEqual({ start: "2022-01-01", end: "2023-01-01" });
      expect(
        resolveHarnessMarketPeriod(
          "只看巴西，保留年份",
          { ...action, marketPeriodUpdate: "retain", marketPeriodText: "2022" },
          { start: "2022-01-01", end: "2023-01-01" },
        ),
      ).toEqual({ start: "2022-01-01", end: "2023-01-01" });
    });
    it("requires every requested evidence task before finishing, and never approves an imported catalogue model", async () => {
      const original = process.env.DATABASE_MODE;
      process.env.DATABASE_MODE = "pglite-demo";
      try {
        demoDatabase = await getDemoDatabase();
        const state: ConversationState = {
          ...empty,
          tasks: ["regulations", "product_fit"],
          countryIso3s: ["CHN"],
          applicationScope: "construction",
          powerKw: 120,
          productModelCode: "DEMO-H10-375",
        };
        const evidence = (task: "regulations" | "product_fit") => ({
          state,
          locale: "en",
          action: {
            type: "evidence",
            task,
            countryIso3: null,
            sourceQuery: null,
            marketPeriod: null,
          },
        });
        const finish = {
          state,
          locale: "en",
          action: {
            type: "answer",
            message: "Review the missing evidence before making a commitment.",
          },
        };
        const model = modelFor([
          evidence("regulations"),
          finish,
          evidence("product_fit"),
          finish,
        ]);
        const body = await request(
          model,
          "CHN construction 120 kW DEMO-H10-375: check both regulations and product fit",
        ).text();
        expect(model.doGenerateCalls).toHaveLength(4);
        expect(body).toContain('"toolName":"findCompatibleProducts"');
        expect(body).toContain('"toolName":"compareRegulations"');
        expect(body).toContain('"finishReason":"stop"');
        expect(getApprovedRealProductIds()).toEqual([]);
        expect(getApprovedRealCertificationIds()).toEqual([]);
        expect(body).not.toContain('"status":"fit"');
      } finally {
        if (original === undefined) delete process.env.DATABASE_MODE;
        else process.env.DATABASE_MODE = original;
      }
    });
    it.each([
      [
        ["product_fit", "regulations"],
        "Evaluate the regulatory fit and supply status of DEMO-ENG-100 for CHN non-road at 100 kW as of 2026-08-13.",
        ["product_fit"],
      ],
      [
        ["product_fit", "regulations"],
        "判断 DEMO-ENG-100 在 CHN non-road 100 kW、2031-01-01 的合规适配与供应状态。",
        ["product_fit"],
      ],
      [
        ["product_fit", "regulations"],
        "同时核对 CHN non-road 100 kW 在 2026-08-13 的法规，并判断 DEMO-ENG-100 是否适配。",
        ["product_fit", "regulations"],
      ],
      [
        ["product_fit", "regulations"],
        "Does DEMO-ENG-100 fit CHN non-road 100 kW, and what are the NOx limits?",
        ["product_fit", "regulations"],
      ],
      [
        ["opportunity_score", "market", "regulations"],
        "为 CHN 和 BRA 的 non-road 100 kW 做 2026-08-13 机会评分。",
        ["opportunity_score"],
      ],
      [
        ["opportunity_score", "market"],
        "Calculate the market opportunity score for CHN and BRA non-road 100 kW.",
        ["opportunity_score"],
      ],
      [
        ["opportunity_score", "market"],
        "Compare the CHN and BRA markets and score the opportunity for non-road 100 kW.",
        ["opportunity_score", "market"],
      ],
      [
        ["sales_brief", "opportunity_score", "market", "regulations"],
        "以 CHN 为目标、BRA 为对照，生成 non-road 100 kW、2026-08-13 的销售简报。",
        ["sales_brief"],
      ],
      [
        ["sales_brief", "opportunity_score"],
        "生成 CHN 的销售简报，并单独给出机会评分。",
        ["sales_brief", "opportunity_score"],
      ],
      [
        ["regulations", "market"],
        "Evaluate the regulatory fit of CHN non-road 100 kW.",
        ["regulations", "market"],
      ],
    ] as const)(
      "keeps a task a composite task covers only when the user asks for it: %j %s",
      (tasks, text, expected) => {
        expect(harnessTurnTasks([...tasks], text)).toEqual(expected);
      },
    );
    it("rejects a regulations query the user never asked for next to product fit", async () => {
      const original = process.env.DATABASE_MODE;
      process.env.DATABASE_MODE = "pglite-demo";
      try {
        demoDatabase = await getDemoDatabase();
        const state: ConversationState = {
          ...empty,
          tasks: ["product_fit", "regulations"],
          countryIso3s: ["CHN"],
          applicationScope: "construction",
          powerKw: 120,
          productModelCode: "DEMO-H10-375",
        };
        const evidence = (task: "regulations" | "product_fit") => ({
          state,
          locale: "en",
          action: {
            type: "evidence",
            task,
            countryIso3: null,
            sourceQuery: null,
            marketPeriod: null,
          },
        });
        const model = modelFor([
          evidence("product_fit"),
          evidence("regulations"),
          {
            state,
            locale: "en",
            action: {
              type: "answer",
              message:
                "Review the missing evidence before making a commitment.",
            },
          },
        ]);
        let summary: HarnessTurnSummary | undefined;
        const body = await request(
          model,
          "Evaluate the regulatory fit and supply status of DEMO-H10-375 for CHN construction at 120 kW.",
          null,
          undefined,
          (completed) => {
            summary = completed;
          },
        ).text();
        expect(model.doGenerateCalls).toHaveLength(3);
        expect(body).toContain('"toolName":"findCompatibleProducts"');
        expect(body).not.toContain('"toolName":"compareRegulations"');
        expect(body).toContain('"finishReason":"stop"');
        expect(summary?.completed).toBe(true);
        expect(summary?.evidence.map((e) => e.result.tool)).toEqual([
          "findCompatibleProducts",
        ]);
      } finally {
        if (original === undefined) delete process.env.DATABASE_MODE;
        else process.env.DATABASE_MODE = original;
      }
    });
    it("rejects market and regulation queries the user never asked for after an opportunity score", async () => {
      const original = process.env.DATABASE_MODE;
      process.env.DATABASE_MODE = "pglite-demo";
      try {
        demoDatabase = await getDemoDatabase();
        const state: ConversationState = {
          ...empty,
          tasks: ["opportunity_score"],
          countryIso3s: ["CHN", "BRA"],
          applicationScope: "non-road",
          powerKw: 100,
          asOf: "2026-08-13",
        };
        const evidence = (
          task: "opportunity_score" | "market" | "regulations",
        ) => ({
          state,
          locale: "en",
          action: {
            type: "evidence",
            task,
            countryIso3: null,
            sourceQuery: null,
            marketPeriod: null,
          },
        });
        const model = modelFor([
          evidence("opportunity_score"),
          evidence("market"),
          evidence("regulations"),
          {
            state,
            locale: "en",
            action: {
              type: "answer",
              message: "Review the score components before prioritising.",
            },
          },
        ]);
        let summary: HarnessTurnSummary | undefined;
        const body = await request(
          model,
          "Score the opportunity for CHN and BRA non-road 100 kW as of 2026-08-13.",
          null,
          undefined,
          (completed) => {
            summary = completed;
          },
        ).text();
        expect(model.doGenerateCalls).toHaveLength(4);
        expect(body).toContain('"toolName":"calculateOpportunityScore"');
        expect(body).not.toContain('"toolName":"compareMarkets"');
        expect(body).not.toContain('"toolName":"compareRegulations"');
        expect(body).toContain('"finishReason":"stop"');
        expect(summary?.completed).toBe(true);
        expect(summary?.evidence.map((e) => e.result.tool)).toEqual([
          "calculateOpportunityScore",
        ]);
      } finally {
        if (original === undefined) delete process.env.DATABASE_MODE;
        else process.env.DATABASE_MODE = original;
      }
    });
    it("renders published feedback for a named model and refuses a model the user never named", async () => {
      const finish = {
        state: empty,
        locale: "en",
        action: {
          type: "answer",
          message: "Review the records with the dealer before replying.",
        },
      };
      const lookup = {
        state: empty,
        locale: "en",
        action: { type: "feedback", query: { modelCode: "DEMO-H13-460" } },
      };
      const body = await request(
        modelFor([lookup, finish]),
        "What customer feedback do we have for DEMO-H13-460?",
      ).text();
      expect(body).toContain("DEMO-H13-460 has 3 published feedback records");
      expect(body).toContain("fictional and comes from no real customer");
      expect(body).toContain('"finishReason":"stop"');

      const invented = {
        state: empty,
        locale: "en",
        action: { type: "feedback", query: { modelCode: "DEMO-N6-220" } },
      };
      const refused = await request(
        modelFor([
          invented,
          {
            ...finish,
            action: {
              type: "answer",
              message: "Which model should I look up?",
            },
          },
        ]),
        "Any complaints about the truck engines?",
      ).text();
      expect(refused).not.toContain("published feedback records");
      expect(refused).toContain("Which model should I look up?");
    });
    it("retains grounded country edits after an incomplete tool call and asks only for the missing field", async () => {
      const state: ConversationState = {
        ...empty,
        tasks: ["product_fit"],
        countryIso3s: ["DEU"],
        applicationScope: "on-road-truck",
        productModelCode: "DEMO-H10-375",
      };
      const model = modelFor([
        {
          state,
          locale: "en",
          action: {
            type: "evidence",
            task: "product_fit",
            countryIso3: null,
            sourceQuery: null,
            marketPeriod: null,
          },
        },
        {
          state,
          locale: "en",
          action: {
            type: "answer",
            message: "Please confirm the rated power for this configuration.",
          },
        },
      ]);
      const body = await request(
        model,
        "DEMO-H10-375 truck for Germany",
      ).text();
      expect(metadata(body)?.conversation.state).toEqual(state);
      expect(body).toContain("Please confirm the rated power");
      expect(body).not.toContain("tool-input-available");
    });
    it("never turns missing certification into either a positive or negative legal verdict", () => {
      expect(harnessNarrativeMayPublish("可以直接卖")).toBe(false);
      expect(harnessNarrativeMayPublish("不能直接卖")).toBe(false);
      expect(harnessNarrativeMayPublish("This engine is certified.")).toBe(
        false,
      );
      expect(
        harnessNarrativeMayPublish("目前不能确认是否可销售；还需核验证据。"),
      ).toBe(true);
    });
    it("keeps market reporting periods separate and does not send unsupported asOf or product filters", () => {
      const state = {
        ...empty,
        countryIso3s: ["CHN", "BRA"],
        productModelCode: "DEMO-H10-375",
        powerKw: 120,
      };
      const contract = harnessEvidenceContract(
        state,
        {
          type: "evidence",
          task: "market",
          countryIso3: null,
          sourceQuery: null,
          marketPeriod: { start: "2022-01-01", end: "2023-01-01" },
        },
        "2026-10-16",
      );
      expect(compiledEvidenceToolCalls(contract)[0]).toEqual({
        tool: "compareMarkets",
        input: {
          countryIso3s: ["CHN", "BRA"],
          marketPeriod: { start: "2022-01-01", end: "2023-01-01" },
        },
      });
      expect(() =>
        harnessEvidenceContract(
          { ...state, countryIso3s: ["CHN"] },
          {
            type: "evidence",
            task: "market",
            countryIso3: null,
            sourceQuery: null,
            marketPeriod: null,
            marketScope: "construction",
          },
          "2026-10-16",
        ),
      ).toThrow("cannot filter");
    });
    it("searches then clarifies in the same loop, without publishing reasoning or claiming certification", async () => {
      const model = modelFor([
        {
          state: empty,
          locale: "en",
          action: { type: "catalog", query: { query: "DEMO-H10" } },
        },
        {
          state: empty,
          locale: "en",
          action: {
            type: "answer",
            message:
              "Which application do you intend to use? The source rows need to be kept separate.",
          },
        },
      ]);
      const body = await request(model, "Show DEMO-H10 variants").text();
      expect(model.doGenerateCalls).toHaveLength(2);
      expect(body).toContain("data-productCatalog");
      expect(body).toContain("fictional_declaration");
      expect(body).toContain("not certification");
      expect(body).not.toContain("PRIVATE_REASONING_MARKER");
      expect(body).toContain('"finishReason":"stop"');
    });
    it("retains signed product selection across follow-up turns and ignores browser-authored facts", async () => {
      const firstText = `Look up ${h10}`;
      const first = await request(
        modelFor([
          {
            state: empty,
            locale: "en",
            action: { type: "catalog", query: { recordIds: [h10] } },
          },
          {
            state: empty,
            locale: "en",
            action: {
              type: "answer",
              message: "Which country is the target market?",
            },
          },
        ]),
        firstText,
      ).text();
      const previous = verifyConversationReceipt(
        metadata(first)!.conversation.receipt,
        { sessionId, selectedCountryIso3: null, previousUserText: firstText },
      );
      expect(previous?.memory?.catalogRecordIds).toEqual([h10]);
      const next = { ...empty, countryIso3s: ["DEU"] };
      const model = modelFor([
        {
          state: next,
          locale: "zh-CN",
          action: {
            type: "answer",
            message: "请确认实际用途和功率，目录参数尚不能作为认证证明。",
          },
        },
      ]);
      const second = await request(
        model,
        "德国，用中文，先别查法规",
        previous,
      ).text();
      expect(metadata(second)?.conversation.state).toEqual(next);
      expect(second).not.toContain("tool-input-available");
      expect(
        verifyConversationReceipt(metadata(second)!.conversation.receipt, {
          sessionId,
          selectedCountryIso3: null,
          previousUserText: "德国，用中文，先别查法规",
        })?.memory?.catalogRecordIds,
      ).toEqual([h10]);
    });
    it("applies country removals and power resets without a second intent parser", () => {
      const prior = {
        ...empty,
        countryIso3s: ["DEU", "FRA"],
        applicationScope: "construction" as const,
        powerKw: 120,
        asOf: "2026-10-01",
      };
      const next = { ...prior, countryIso3s: ["DEU"], powerKw: null };
      expect(() =>
        validateHarnessState(
          next,
          prior,
          "只保留德国，不要法国，功率先清空",
          null,
          [],
        ),
      ).not.toThrow();
      expect(() =>
        validateHarnessState(
          { ...next, countryIso3s: ["USA"] },
          prior,
          "只保留德国",
          null,
          [],
        ),
      ).toThrow();
      expect(() =>
        validateHarnessState(
          { ...next, powerKw: 999 },
          prior,
          "只保留德国",
          null,
          [],
        ),
      ).toThrow();
    });
    it("does not derive certification scope or regulatory power from a catalogue record", async () => {
      const catalog = await searchProductCatalog({ recordIds: [h10] });
      expect(() =>
        validateHarnessState(
          { ...empty, powerKw: 276 },
          empty,
          "用这个型号",
          null,
          [catalog],
        ),
      ).toThrow();
      expect(() =>
        validateHarnessState(
          { ...empty, applicationScope: "on-road-truck" },
          empty,
          "用这个型号",
          null,
          [catalog],
        ),
      ).toThrow();
      expect(() =>
        validateHarnessState(
          { ...empty, productModelCode: h10 },
          empty,
          `选${h10}`,
          null,
          [],
        ),
      ).toThrow("not a model code");
    });
    it("compiles selected evidence tasks exactly and independently", () => {
      const state: ConversationState = {
        ...empty,
        tasks: ["product_fit"],
        countryIso3s: ["DEU"],
        applicationScope: "construction",
        powerKw: 120,
        productModelCode: "DEMO-H10",
      };
      const contract = harnessEvidenceContract(
        state,
        {
          type: "evidence",
          task: "product_fit",
          countryIso3: null,
          sourceQuery: null,
          marketPeriod: null,
        },
        "2026-10-16",
      );
      expect(compiledEvidenceToolCalls(contract).map((c) => c.tool)).toEqual([
        "findCompatibleProducts",
      ]);
      const source = harnessEvidenceContract(
        state,
        {
          type: "evidence",
          task: "knowledge",
          countryIso3: null,
          sourceQuery: "EU 2016/1628 Annex II page 9 原文",
          marketPeriod: null,
        },
        "2026-10-16",
      );
      expect(compiledEvidenceToolCalls(source).map((c) => c.tool)).toEqual([
        "searchKnowledgeBase",
      ]);
      expect(source.requirements[0]?.query.knowledgeQuery).toContain("page 9");
    });
    it("keeps previous confirmed conditions after provider failure, without leaking provider details", async () => {
      const state = { ...empty, countryIso3s: ["DEU"] };
      const token = signConversationReceipt({
        sessionId,
        selectedCountryIso3: null,
        userText: "Germany",
        answer: "Which application?",
        state,
      });
      const previous = verifyConversationReceipt(token, {
        sessionId,
        selectedCountryIso3: null,
        previousUserText: "Germany",
      });
      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error("PROVIDER_SECRET_DETAIL");
        },
      });
      const body = await request(model, "switch to France", previous).text();
      expect(body).toContain('"finishReason":"error"');
      expect(body).not.toContain("PROVIDER_SECRET_DETAIL");
      expect(metadata(body)?.conversation.state).toEqual(state);
    });
    it("bounds invalid-action repair without emitting invented product approval", async () => {
      const model = modelFor(
        Array.from({ length: 8 }, () => ({
          state: empty,
          locale: "en",
          action: {
            type: "answer",
            message:
              "This engine is guaranteed compliant and legally sold in DEU.",
          },
        })),
      );
      const body = await request(model, "Can you guarantee a sale?").text();
      expect(model.doGenerateCalls).toHaveLength(1);
      expect(body).not.toContain("guaranteed compliant");
      expect(body).toContain("does not establish compliance");
      expect(body).toContain('"finishReason":"stop"');
    });
    it("retains catalogue provenance in browser history without converting it to verified evidence", async () => {
      const data = await searchProductCatalog({ recordIds: [h10] });
      const serialized = serializeChatHistory({
        contextKey: "catalog",
        sessionId,
        messages: [
          {
            id: "u",
            role: "user",
            parts: [{ type: "text", text: "Show row 2" }],
          },
          {
            id: "a",
            role: "assistant",
            parts: [
              { type: "data-productCatalog", data },
              { type: "text", text: "Fictional declaration only" },
            ],
          },
        ],
      });
      expect(
        parseChatHistory(serialized, "catalog")?.messages[1]?.parts[0],
      ).toEqual({ type: "data-productCatalog", data });
    });
    it("asks for an explicit source scope the user named, and returns status, not evidence, to the model", async () => {
      demoDatabase ??= await getDemoDatabase();
      const text =
        "Retrieve the original text, sections, and source evidence for CHN non-road emissions regulations.";
      const state: ConversationState = {
        ...empty,
        tasks: ["knowledge"],
        countryIso3s: ["CHN"],
        applicationScope: "non-road",
      };
      const knowledge = (scope: object) => ({
        state,
        locale: "en",
        action: {
          type: "evidence",
          task: "knowledge",
          countryIso3: "CHN",
          sourceQuery: "non-road emissions regulations",
          marketPeriod: null,
          ...scope,
        },
      });
      // Scope only in engine context would search unscoped; the guard asks first.
      const model = modelFor([
        knowledge({}),
        knowledge({ sourceScope: "non-road" }),
        {
          state,
          locale: "en",
          action: {
            type: "answer",
            message: "Review the source evidence below.",
          },
        },
      ]);
      const body = await request(model, text).text();
      const searches = body
        .split("\n")
        .filter((l) => l.startsWith("data: {"))
        .map((l) => JSON.parse(l.slice(6)))
        .filter((p) => p.type === "tool-input-available");
      expect(searches).toHaveLength(1);
      expect(searches[0].input).toMatchObject({
        countryIso3: "CHN",
        applicationScope: "non-road",
      });
      expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain(
        "Set sourceScope explicitly",
      );
      // The verified card reaches the user; the model sees only the query status.
      expect(body).toContain("DEMO ONLY");
      const modelView = JSON.stringify(model.doGenerateCalls[2]?.prompt);
      expect(modelView).toMatch(/answered\\*":true/u);
      expect(modelView).not.toContain("DEMO ONLY");
      expect(body).toContain('"finishReason":"stop"');
    });
    it.each([
      "非道路 排放法规 原文 章节",
      "China's non-road emission regulations",
      "GB 20891 non-road emission regulation",
      "non-road emission regulation text or sections",
    ])(
      "searches the user's own source terms whatever the model's wording (%s)",
      async (sourceQuery) => {
        demoDatabase ??= await getDemoDatabase();
        const text =
          "Retrieve the original text, sections, and source evidence for CHN non-road emissions regulations.";
        const state: ConversationState = {
          ...empty,
          tasks: ["knowledge"],
          countryIso3s: ["CHN"],
        };
        const model = modelFor([
          {
            state,
            locale: "en",
            action: {
              type: "evidence",
              task: "knowledge",
              countryIso3: "CHN",
              sourceQuery,
              sourceScope: "non-road",
              marketPeriod: null,
            },
          },
          {
            state,
            locale: "en",
            action: {
              type: "answer",
              message: "Review the source evidence below.",
            },
          },
        ]);
        const parts = (await request(model, text).text())
          .split("\n")
          .filter((l) => l.startsWith("data: {"))
          .map((l) => JSON.parse(l.slice(6)));
        expect(
          parts.find((p) => p.type === "tool-input-available")?.input.query,
        ).toBe("non road emissions regulation");
        const output = parts.find(
          (p) => p.type === "tool-output-available",
        )?.output;
        expect(output?.status).toBe("ok");
        expect(output?.search.results[0]?.sectionLocator).toBe(
          "DEMO-SECTION-1",
        );
      },
    );
    it("keeps the model's query when the user's own request has constructs a term list cannot preserve", () => {
      const state = {
        ...empty,
        tasks: ["knowledge" as const],
        countryIso3s: ["CHN"],
      };
      const action = {
        type: "evidence" as const,
        task: "knowledge" as const,
        countryIso3: "CHN",
        sourceQuery: "非道路 法规",
        sourceScope: "non-road" as const,
        marketPeriod: null,
      };
      for (const userText of [
        "查 CHN 非道路法规原文。",
        "Search the CHN knowledge base for ZZZ_QUANTUM_BANANA_98765.",
      ]) {
        expect(
          harnessEvidenceContract(state, action, "2026-10-18", [userText])
            .requirements[0]?.query.knowledgeQuery,
        ).toBe("非道路 法规");
      }
    });
    it("finishes on the brief target it ran, whatever the working-country order", async () => {
      demoDatabase ??= await getDemoDatabase();
      const state: ConversationState = {
        ...empty,
        tasks: ["sales_brief"],
        countryIso3s: ["BRA", "CHN"],
        applicationScope: "non-road",
        powerKw: 100,
        asOf: "2026-08-13",
      };
      const model = modelFor([
        {
          state,
          locale: "en",
          action: {
            type: "evidence",
            task: "sales_brief",
            countryIso3: "CHN",
            sourceQuery: null,
            marketPeriod: null,
          },
        },
        {
          state,
          locale: "en",
          action: { type: "answer", message: "Review the brief below." },
        },
      ]);
      const body = await request(
        model,
        "Sales brief for CHN as target with BRA as comparison, non-road 100 kW, 2026-08-13.",
      ).text();
      const briefs = body
        .split("\n")
        .filter((l) => l.startsWith("data: {"))
        .map((l) => JSON.parse(l.slice(6)))
        .filter((p) => p.type === "tool-input-available");
      expect(
        briefs.map((p) => [p.toolName, p.input.targetCountryIso3]),
      ).toEqual([["generateSalesBrief", "CHN"]]);
      expect(model.doGenerateCalls).toHaveLength(2);
      expect(body).toContain('"finishReason":"stop"');
    });
    describe("fact-checked explanation (ADR-280)", () => {
      const state: ConversationState = {
        ...empty,
        tasks: ["regulations"],
        countryIso3s: ["CHN"],
        applicationScope: "non-road",
        powerKw: 100,
        asOf: "2026-08-13",
      };
      const text = "CHN non-road 100 kW regulations as of 2026-08-13";
      const regulations = {
        state,
        locale: "en",
        action: {
          type: "evidence",
          task: "regulations",
          countryIso3: null,
          sourceQuery: null,
          marketPeriod: null,
        },
      };
      const answer = (message: string) => ({
        state,
        locale: "en",
        action: { type: "answer", message },
      });
      const correct =
        "CHN currently applies DEMO-CHN-NR-A, in force since 2025-01-01, with NOX at 3.5 g/kWh and PM at 0.025 g/kWh. The adopted DEMO-CHN-NR-C-ADOPTED will take effect on 2030-01-01 with NOX at 1.5 g/kWh, so plan the engine's test evidence for it now.";
      const note = "were checked against this turn's verified records";
      async function run(actions: unknown[]) {
        demoDatabase ??= await getDemoDatabase();
        const model = modelFor(actions);
        let summary: HarnessTurnSummary | undefined;
        const body = await request(
          model,
          text,
          null,
          new AbortController().signal,
          (value) => {
            summary = value;
          },
        ).text();
        return { model, body, summary };
      }

      it("shows the model the verified facts and publishes an exact restatement with the checked note", async () => {
        const { model, body, summary } = await run([
          regulations,
          answer(correct),
        ]);
        const modelView = JSON.stringify(model.doGenerateCalls[1]?.prompt);
        expect(modelView).toContain("DEMO-CHN-NR-A");
        expect(modelView).toContain("copy values, dates, stage names");
        expect(body).toContain("in force since 2025-01-01");
        expect(body).toContain(note);
        // The verified records still follow the explanation.
        expect(body).toContain('"toolName":"compareRegulations"');
        expect(summary).toMatchObject({
          completed: true,
          narrative: "verified",
          narrativeRejections: 0,
        });
      });

      it("returns a wrong fact to the model once and publishes only the corrected explanation", async () => {
        const { model, body, summary } = await run([
          regulations,
          answer("CHN limits NOX to 0.5 g/kWh from 2027."),
          answer(correct),
        ]);
        expect(model.doGenerateCalls).toHaveLength(3);
        const retryView = JSON.stringify(model.doGenerateCalls[2]?.prompt);
        expect(retryView).toContain("The fact check rejected this answer");
        expect(retryView).toContain("0.5 g/kWh");
        expect(body).not.toContain("0.5 g/kWh from 2027");
        expect(body).toContain(note);
        expect(summary).toMatchObject({
          narrative: "verified",
          narrativeRejections: 1,
        });
      });

      it.each([
        ["a wrong stage", "CHN already enforces Stage V."],
        [
          "an approval claim",
          "DEMO-CHN-NR-A is met, so the engine is certified for CHN.",
        ],
        ["a wrong date", "The adopted rule takes effect on 2029-01-01."],
      ])(
        "falls back to the records when the rewrite still states %s",
        async (_label, wrong) => {
          const { model, body, summary } = await run([
            regulations,
            answer(wrong),
            answer(wrong),
          ]);
          expect(model.doGenerateCalls).toHaveLength(3);
          expect(body).not.toContain(wrong);
          expect(body).not.toContain(note);
          expect(body).toContain('"toolName":"compareRegulations"');
          expect(body).toContain('"finishReason":"stop"');
          expect(summary).toMatchObject({
            completed: true,
            narrative: "fallback",
            narrativeRejections: 2,
          });
        },
      );

      it("withholds facts that would exceed the turn budget", async () => {
        const { body } = await run([regulations, answer(correct)]);
        const output = body
          .split("\n")
          .filter((l) => l.startsWith("data: {"))
          .map((l) => JSON.parse(l.slice(6)))
          .find((p) => p.type === "tool-output-available")?.output;
        expect(harnessEvidenceModelOutput(output, true)).toHaveProperty(
          "facts",
        );
        const tight = harnessEvidenceModelOutput(output, true, 512);
        expect(tight).not.toHaveProperty("facts");
        expect(tight.note).toContain("do not restate them");
      });
    });
  },
);
