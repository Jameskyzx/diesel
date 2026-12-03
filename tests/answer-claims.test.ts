import { describe, expect, it } from "vitest";

import {
  buildAnswerClaimVocabulary,
  checkAnswerClaims,
  stageKeysIn,
} from "@/server/ai/answer-claims";

const regulation = (input: {
  name: string;
  citationCode: string;
  status: "effective" | "adopted" | "proposed" | "superseded";
  effectiveFrom: string | null;
  limits: { pollutantCode: string; limitValue: string }[];
}) => ({
  canonicalName: input.name,
  citationCode: input.citationCode,
  status: input.status,
  recordStatus: input.status,
  effectiveFrom: input.effectiveFrom,
  effectiveTo: null,
  limits: input.limits.map((limit, index) => ({
    id: `limit-${index}`,
    pollutantCode: limit.pollutantCode,
    limitValue: limit.limitValue,
    unitCode: "g/kWh",
    powerMinKw: 130,
    powerMaxKw: 560,
    validFrom: input.effectiveFrom,
    validTo: null,
  })),
});

const comparison = {
  tool: "compareRegulations",
  status: "ok",
  evidenceSufficient: true,
  informationAsOf: "2026-08-13",
  comparison: {
    query: {
      applicationScope: "non-road",
      asOf: "2026-08-13",
      countryIso3s: ["DEU"],
      powerKw: 300,
    },
    countries: [
      {
        countryIso3: "DEU",
        countryName: "Germany",
        currentEffective: [
          regulation({
            name: "Regulation (EU) 2016/1628 Stage V",
            citationCode: "(EU) 2016/1628",
            status: "effective",
            effectiveFrom: "2019-01-01",
            limits: [
              { pollutantCode: "NOX", limitValue: "0.400000" },
              { pollutantCode: "PM", limitValue: "0.015000" },
            ],
          }),
        ],
        futureAdopted: [
          regulation({
            name: "Fictional Stage VI",
            citationCode: "DEMO-EU-NR-VI",
            status: "adopted",
            effectiveFrom: "2030-01-01",
            limits: [{ pollutantCode: "NOX", limitValue: "0.200000" }],
          }),
        ],
      },
    ],
  },
};

const scorecard = {
  tool: "calculateOpportunityScore",
  status: "ok",
  scorecard: {
    weights: { marketPotential: 0.5, productReadiness: 0.3 },
    scores: [{ countryIso3: "DEU", overallScore: 72, dataCoveragePct: 100 }],
  },
};

const knowledge = {
  tool: "searchKnowledgeBase",
  status: "ok",
  search: {
    query: { countryIso3: "DEU", query: "non-road limits" },
    results: [{ content: "NOx shall not exceed 0.7 g/kWh in 2031." }],
  },
};

const vocabulary = buildAnswerClaimVocabulary({
  results: [comparison, scorecard, knowledge],
});
const check = (text: string) => checkAnswerClaims(text, vocabulary);
const kinds = (text: string) => check(text).issues.map((issue) => issue.kind);

describe("answer claim check (ADR-280)", () => {
  it("accepts an explanation that restates this turn's verified facts exactly", () => {
    const zh =
      "德国（DEU）在 2026-08-13 的非道路 300 kW 查询中，现行 Stage V，NOx 限值 0.4 g/kWh，PM 限值 0.015 g/kWh；Stage VI 将于 2030-01-01 生效，NOx 限值降至0.2g/kWh。建议先准备排放测试报告。";
    expect(check(zh).issues).toEqual([]);
    expect(check(zh).factClaims).toBeGreaterThan(5);
    const en =
      "Germany currently applies Stage V under (EU) 2016/1628 since 2019, with NOx at 0.4 g/kWh. Stage VI will take effect on 1 January 2030. Market potential carries a 50% weight and the overall score is 72.";
    expect(check(en).issues).toEqual([]);
  });

  it("treats general guidance without facts as unchecked prose", () => {
    const result = check(
      "1. 先核对产品的排放测试报告。\n2. 再确认适用范围与功率段。",
    );
    expect(result).toEqual({ issues: [], factClaims: 0 });
  });

  it("rejects values, years, dates and identifiers the results do not contain", () => {
    expect(kinds("NOx 限值 0.5 g/kWh。")).toContain("value");
    expect(kinds("限值为0.5g/kWh。")).toContain("value");
    expect(kinds("自 2027 年起执行。")).toContain("year");
    expect(kinds("2029-05-29 起适用。")).toContain("date");
    expect(kinds("依据 (EU) 2016/1629。")).toContain("identifier");
    expect(kinds("市场潜力权重 60%。")).toContain("value");
    expect(kinds("共有 7 条记录。")).toContain("number");
  });

  it("binds a limit value to the pollutant named in the same clause", () => {
    expect(kinds("PM 限值 0.4 g/kWh。")).toEqual(["pollutant"]);
    expect(kinds("NOx limit is 0.4 g/kWh, PM limit is 0.015 g/kWh.")).toEqual(
      [],
    );
  });

  it("binds an emission stage to the status the results record", () => {
    expect(kinds("Stage VI 现行有效。")).toEqual(["status"]);
    expect(kinds("Stage V 尚未生效。")).toEqual(["status"]);
    expect(kinds("Stage VI 尚未生效。")).toEqual([]);
    expect(kinds("Stage VI has been adopted.")).toEqual([]);
    expect(kinds("Stage V is proposed.")).toEqual(["status"]);
  });

  it("rejects stages and countries outside this turn's results", () => {
    expect(kinds("这相当于 Euro VI。")).toEqual(["stage"]);
    expect(kinds("法国的要求更严。")).toEqual(["country"]);
  });

  it("never publishes approval, certification, compliance, guarantees, absence or links", () => {
    for (const text of [
      "这台发动机可以销售。",
      "该型号已获得认证。",
      "This engine is certified.",
      "该型号完全符合 Stage V。",
      "德国没有排放要求。",
      "There are no emission limits for this engine.",
      "保证在德国合法销售。",
      "详见 https://example.com。",
      "所有国家都要求排放认证。",
    ])
      expect(kinds(text), text).toContain("banned");
  });

  it("does not let retrieved source text become restatable facts", () => {
    expect(kinds("原文规定 NOx 不超过 0.7 g/kWh。")).toContain("value");
    expect(kinds("2031 年起执行。")).toContain("year");
  });

  it("normalizes stage spellings across languages", () => {
    expect(stageKeysIn("国六标准、国 VI、China VI")).toEqual(["CHINA_6"]);
    expect(stageKeysIn("欧六、Euro 6、Euro VI")).toEqual(["EURO_6"]);
    expect(stageKeysIn("Stage IIIA and Stage IIIB")).toEqual([
      "STAGE_3A",
      "STAGE_3B",
    ]);
    expect(stageKeysIn("Tier 4 Final, Tier 4")).toEqual(["TIER_4F", "TIER_4"]);
    expect(stageKeysIn("中国四川、全国五个城市")).toEqual([]);
  });
});
