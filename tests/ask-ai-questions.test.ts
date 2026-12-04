import { describe, expect, it } from "vitest";

import {
  askAiLinks,
  contextStarters,
  countryQuestions,
  productModelQuestions,
  timelineEventQuestion,
} from "@/features/ai/ask-ai-questions";
import {
  buildChatHref,
  CHAT_PROMPT_MAX_LENGTH,
  parseChatPrompt,
  parseChatUrlContext,
} from "@/features/ai/chat-url-context";

function searchOf(href: string): Record<string, string> {
  return Object.fromEntries(new URL(href, "https://example.test").searchParams);
}

describe("buildChatHref", () => {
  it("keeps the drawer's parameter order and adds the prompt last", () => {
    expect(
      buildChatHref({
        applicationScope: "non-road",
        asOf: "2026-01-20",
        countryIso3: "CHN",
        powerKw: 100,
        productModelCode: "DEMO-ENG-100",
      }),
    ).toBe(
      "/chat?asOf=2026-01-20&countryIso3=CHN&applicationScope=non-road&powerKw=100&productModelCode=DEMO-ENG-100",
    );
    expect(
      buildChatHref({ countryIso3: "BRA" }, "Which rules apply? 适用 & 生效"),
    ).toBe(
      `/chat?countryIso3=BRA&prompt=${new URLSearchParams({ p: "Which rules apply? 适用 & 生效" }).toString().slice(2)}`,
    );
    expect(buildChatHref({})).toBe("/chat");
  });

  it("round-trips through the /chat parser without a redirect", () => {
    const href = buildChatHref(
      {
        applicationScope: "construction",
        asOf: "2027-01-01",
        countryIso3: "DEU",
        powerKw: 120.5,
        productModelCode: "DEMO-ENG-200",
      },
      "What changes?",
    );
    const raw = searchOf(href);
    const parsed = parseChatUrlContext(raw);
    expect(parsed.needsRedirect).toBe(false);
    expect(parsed.context).toEqual({
      applicationScope: "construction",
      asOf: "2027-01-01",
      countryIso3: "DEU",
      powerKw: 120.5,
      productModelCode: "DEMO-ENG-200",
    });
    expect(parseChatPrompt(raw.prompt)).toBe("What changes?");
  });

  it("leaves out a prompt the chat page would reject instead of cutting it", () => {
    const longest = "a".repeat(CHAT_PROMPT_MAX_LENGTH);
    expect(searchOf(buildChatHref({}, longest)).prompt).toBe(longest);
    expect(buildChatHref({ countryIso3: "CHN" }, `${longest}b`)).toBe(
      "/chat?countryIso3=CHN",
    );
    expect(parseChatPrompt(`${longest}b`)).toBe("");
    expect(parseChatPrompt(["one", "two"])).toBe("");
    expect(parseChatPrompt(undefined)).toBe("");
  });
});

describe("country questions", () => {
  const context = {
    applicationScope: "non-road" as const,
    asOf: "2026-01-20",
    countryIso3: "BRA",
    powerKw: 100,
  };

  it("restates every condition and offers the China comparison", () => {
    expect(countryQuestions(context, "Brazil (BRA)", "en")).toEqual([
      "Which emission regulations apply in Brazil (BRA) (Non-road, 100 kW, as of Jan 20, 2026)?",
      "How do emission regulations in Brazil (BRA) compare with China (CHN) (Non-road, 100 kW, as of Jan 20, 2026)?",
      "When is the next emission regulation change in Brazil (BRA) (Non-road, 100 kW, as of Jan 20, 2026)?",
    ]);
    expect(countryQuestions(context, "巴西（BRA）", "zh-CN")).toEqual([
      "巴西（BRA）目前适用哪些排放法规（非道路，100 kW，以 2026年1月20日 为准）？",
      "巴西（BRA）与中国（CHN）的排放法规有什么不同（非道路，100 kW，以 2026年1月20日 为准）？",
      "巴西（BRA）下一次排放法规变化在什么时候（非道路，100 kW，以 2026年1月20日 为准）？",
    ]);
  });

  it("does not compare China with itself and omits absent conditions", () => {
    expect(
      countryQuestions({ countryIso3: "CHN" }, "China (CHN)", "en"),
    ).toEqual([
      "Which emission regulations apply in China (CHN)?",
      "When is the next emission regulation change in China (CHN)?",
    ]);
  });
});

describe("product model questions", () => {
  it("asks about markets and preparation without a country", () => {
    expect(
      productModelQuestions({ productModelCode: "DEMO-ENG-100" }, null, "en"),
    ).toEqual([
      "Which markets suit DEMO-ENG-100?",
      "What should I prepare to sell DEMO-ENG-100 in a new market?",
    ]);
    expect(
      productModelQuestions(
        { productModelCode: "DEMO-ENG-100" },
        null,
        "zh-CN",
      ),
    ).toEqual([
      "DEMO-ENG-100 适合哪些市场？",
      "DEMO-ENG-100 进入新市场需要准备什么？",
    ]);
  });

  it("puts the fit question first when a country is known", () => {
    expect(
      productModelQuestions(
        {
          applicationScope: "non-road",
          countryIso3: "CHN",
          powerKw: 100,
          productModelCode: "DEMO-ENG-100",
        },
        "China (CHN)",
        "en",
      ),
    ).toEqual([
      "Does DEMO-ENG-100 fit China (CHN) (Non-road, 100 kW)?",
      "What should I prepare to sell DEMO-ENG-100 in China (CHN)?",
      "Which markets suit DEMO-ENG-100?",
    ]);
  });
});

describe("context starter selection", () => {
  it("keeps the generic starters when there is no country or model", () => {
    expect(contextStarters({}, null, "en")).toBeNull();
    expect(
      contextStarters(
        { applicationScope: "marine", asOf: "2026-01-01", powerKw: 50 },
        null,
        "zh-CN",
      ),
    ).toBeNull();
  });

  it("prefers the model, then the country", () => {
    expect(
      contextStarters(
        { countryIso3: "JPN", productModelCode: "DEMO-ENG-100" },
        "Japan (JPN)",
        "en",
      )?.[0],
    ).toBe("Does DEMO-ENG-100 fit Japan (JPN)?");
    expect(
      contextStarters({ countryIso3: "JPN" }, "Japan (JPN)", "en"),
    ).toEqual(countryQuestions({ countryIso3: "JPN" }, "Japan (JPN)", "en"));
  });

  it("falls back to the ISO3 code when no label is available", () => {
    expect(contextStarters({ countryIso3: "XKX" }, null, "en")?.[0]).toBe(
      "Which emission regulations apply in XKX?",
    );
  });

  it("returns two or three starters for every context", () => {
    for (const context of [
      { countryIso3: "CHN" },
      { countryIso3: "BRA" },
      { productModelCode: "DEMO-ENG-100" },
      { countryIso3: "BRA", productModelCode: "DEMO-ENG-100" },
    ]) {
      for (const locale of ["en", "zh-CN"] as const) {
        const starters = contextStarters(context, null, locale) ?? [];
        expect(starters.length).toBeGreaterThanOrEqual(2);
        expect(starters.length).toBeLessThanOrEqual(3);
        expect(new Set(starters).size).toBe(starters.length);
      }
    }
  });
});

describe("timeline event question", () => {
  const event = {
    countryLabels: ["Brazil (BRA)"],
    date: "2027-01-01",
    isDemo: false,
    kind: "takes_effect" as const,
    proposed: false,
    regulation: "PROCONVE MAR-II (MAR-II)",
  };

  it("names the regulation, country and date", () => {
    expect(timelineEventQuestion(event, "en")).toBe(
      "PROCONVE MAR-II (MAR-II) takes effect in Brazil (BRA) on Jan 1, 2027. What does this change mean for my product?",
    );
    expect(
      timelineEventQuestion(
        { ...event, countryLabels: ["巴西（BRA）"], kind: "ends" },
        "zh-CN",
      ),
    ).toBe(
      "PROCONVE MAR-II (MAR-II)在巴西（BRA）的停止适用日期为 2027年1月1日。这项变化对我的产品意味着什么？",
    );
  });

  it("keeps proposed dates non-binding and demo rows labelled", () => {
    expect(
      timelineEventQuestion({ ...event, isDemo: true, proposed: true }, "en"),
    ).toBe(
      "PROCONVE MAR-II (MAR-II) takes effect in Brazil (BRA) on Jan 1, 2027. The date is only proposed: not adopted, not binding. (Fictional demo data.) What does this change mean for my product?",
    );
    expect(
      timelineEventQuestion(
        { ...event, isDemo: true, proposed: true },
        "zh-CN",
      ),
    ).toContain("该日期仅为拟议，尚未采纳，不具约束力。（虚构演示数据）");
  });

  it("shortens long country lists", () => {
    const countryLabels = [
      "A (AAA)",
      "B (BBB)",
      "C (CCC)",
      "D (DDD)",
      "E (EEE)",
    ];
    expect(timelineEventQuestion({ ...event, countryLabels }, "en")).toContain(
      "in A (AAA), B (BBB), C (CCC) and 2 more on",
    );
    expect(
      timelineEventQuestion({ ...event, countryLabels }, "zh-CN"),
    ).toContain("在A (AAA)、B (BBB)、C (CCC)及另外 2 个国家的生效日期");
  });
});

describe("askAiLinks", () => {
  it("pairs each question with a /chat link that pre-fills it", () => {
    const links = askAiLinks({ productModelCode: "DEMO-ENG-100" }, [
      "Which markets suit DEMO-ENG-100?",
    ]);
    expect(links).toEqual([
      {
        href: "/chat?productModelCode=DEMO-ENG-100&prompt=Which+markets+suit+DEMO-ENG-100%3F",
        prompt: "Which markets suit DEMO-ENG-100?",
      },
    ]);
  });
});
