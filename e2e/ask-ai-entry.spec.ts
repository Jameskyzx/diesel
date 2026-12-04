import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";

import { getDictionary } from "../src/i18n/dictionaries";

// "Ask AI" links only pre-fill /chat. Arriving must not send a paid request;
// only a click on a starter (or Send) does, through the normal v2 path.

const chatRequestSchema = z.object({
  conversation: z.object({ version: z.literal(2) }),
  locale: z.enum(["en", "zh-CN"]),
  messages: z.array(
    z.object({
      parts: z.array(z.object({ text: z.string(), type: z.literal("text") })),
      role: z.literal("user"),
    }),
  ),
  selectedCountryIso3: z.string().nullable(),
});

async function mockChat(page: Page) {
  const requests: z.infer<typeof chatRequestSchema>[] = [];
  await page.route("**/api/chat", async (route) => {
    requests.push(chatRequestSchema.parse(route.request().postDataJSON()));
    await route.fulfill({
      headers: {
        "content-type": "text/event-stream",
        "x-vercel-ai-ui-message-stream": "v1",
      },
      body:
        [
          { type: "start", messageId: "ask-ai-answer" },
          { type: "text-start", id: "answer" },
          { type: "text-delta", id: "answer", delta: "Ask AI test answer." },
          { type: "text-end", id: "answer" },
          { type: "finish", finishReason: "stop" },
        ]
          .map((event) => `data: ${JSON.stringify(event)}\n\n`)
          .join("") + "data: [DONE]\n\n",
    });
  });
  return requests;
}

function chatStarter(page: Page, name: string) {
  return page
    .locator("[data-sales-chat-root]")
    .getByRole("button", { name, exact: true });
}

async function expectUnsentDraft(
  page: Page,
  prompt: string,
  locale: "en" | "zh-CN",
  requests: readonly unknown[],
) {
  const copy = getDictionary(locale).chat;
  await expect(
    page.getByRole("textbox", { name: copy.questionInput, exact: true }),
  ).toHaveValue(prompt);
  // Send is enabled only once the chat has hydrated and loaded its history,
  // so by now an automatic request would already have been made.
  await expect(
    page.getByRole("button", { name: copy.send, exact: true }),
  ).toBeEnabled();
  expect(requests).toHaveLength(0);
}

/** Opens a link and checks the draft arrives unsent. */
async function openPreparedDraft(
  page: Page,
  link: ReturnType<Page["getByRole"]>,
  locale: "en" | "zh-CN",
  requests: readonly unknown[],
): Promise<string> {
  const prompt = (await link.textContent())?.trim() ?? "";
  expect(prompt.length).toBeGreaterThan(0);
  await link.click();
  await expect(page).toHaveURL(/\/chat\?.*prompt=/u);
  await expectUnsentDraft(page, prompt, locale, requests);
  return prompt;
}

for (const locale of ["en", "zh-CN"] as const) {
  const copy = getDictionary(locale).askAi;

  test.describe(`${locale} ask AI entry points`, () => {
    test.beforeEach(async ({ baseURL, context }) => {
      await context.addCookies([
        { name: "diesel_locale", value: locale, url: baseURL! },
      ]);
    });

    test("country links carry the filters and starters send on click", async ({
      page,
    }) => {
      const requests = await mockChat(page);
      await page.goto(
        "/countries/BRA?applicationScope=non-road&asOf=2026-01-20&powerKw=100",
      );
      const block = page.getByRole("dialog").getByTestId("ask-ai-links");
      await expect(
        block.getByRole("heading", { name: copy.heading, exact: true }),
      ).toBeVisible();
      const links = block.getByRole("link");
      // Current rules, comparison with China, next change.
      await expect(links).toHaveCount(3);
      for (const link of await links.all()) {
        await expect(link).toHaveAttribute(
          "href",
          /^\/chat\?asOf=2026-01-20&countryIso3=BRA&applicationScope=non-road&powerKw=100&prompt=[^&]+$/u,
        );
      }
      await expect(links.nth(1)).toContainText("CHN");

      const prompt = await openPreparedDraft(
        page,
        links.first(),
        locale,
        requests,
      );
      await expect(page.getByTestId("chat-query-context")).toContainText("BRA");
      // The context starters replace the generic ones and match the links.
      await expect(
        chatStarter(page, getDictionary(locale).chatPage.starterCurrent),
      ).toHaveCount(0);
      await chatStarter(page, prompt).click();
      await expect(page.getByText("Ask AI test answer.")).toBeVisible();
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        conversation: { version: 2 },
        locale,
        selectedCountryIso3: "BRA",
      });
      expect(requests[0]!.messages.at(-1)!.parts).toEqual([
        { text: prompt, type: "text" },
      ]);
    });
  });
}

test.describe("en ask AI on models and the timeline", () => {
  const copy = getDictionary("en").askAi;

  test.beforeEach(async ({ baseURL, context }) => {
    await context.addCookies([
      { name: "diesel_locale", value: "en", url: baseURL! },
    ]);
  });

  test("model links keep the demo notice and model starters send", async ({
    page,
  }) => {
    const requests = await mockChat(page);
    await page.goto("/products/DEMO-H13-460");
    const block = page.getByTestId("ask-ai-links");
    await expect(block).toContainText(copy.productNotice);
    const links = block.getByRole("link");
    await expect(links).toHaveText([
      "Which markets suit DEMO-H13-460?",
      "What should I prepare to sell DEMO-H13-460 in a new market?",
    ]);
    await expect(links.first()).toHaveAttribute(
      "href",
      "/chat?productModelCode=DEMO-H13-460&prompt=Which+markets+suit+DEMO-H13-460%3F",
    );

    await openPreparedDraft(page, links.first(), "en", requests);
    const prepare =
      "What should I prepare to sell DEMO-H13-460 in a new market?";
    await chatStarter(page, prepare).click();
    await expect(page.getByText("Ask AI test answer.")).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      conversation: { version: 2 },
      selectedCountryIso3: null,
    });
    expect(requests[0]!.messages.at(-1)!.parts).toEqual([
      { text: prepare, type: "text" },
    ]);
  });

  test("each timeline change links to a dated question", async ({ page }) => {
    const requests = await mockChat(page);
    await page.goto("/timeline");
    const events = page.getByTestId("timeline-event");
    await expect(events.first()).toBeVisible();
    await expect(events.getByTestId("ask-ai-inline-link")).toHaveCount(
      await events.count(),
    );
    // The demo seed's proposed date stays explicitly non-binding.
    const proposedHref = await page
      .locator('[data-regulation-status="proposed"]')
      .first()
      .getByTestId("ask-ai-inline-link")
      .getAttribute("href");
    expect(
      new URL(proposedHref!, "https://example.test").searchParams.get("prompt"),
    ).toContain("The date is only proposed: not adopted, not binding.");

    await page.goto("/timeline?applicationScope=non-road&powerKw=100");
    const event = events.first();
    const date = await event.locator("time").getAttribute("datetime");
    const name = (await event.locator("h3").textContent())!.trim();
    const link = event.getByTestId("ask-ai-inline-link");
    await expect(link).toContainText(copy.timelineLink);
    const params = new URL(
      (await link.getAttribute("href"))!,
      "https://example.test",
    ).searchParams;
    expect(params.get("asOf")).toBe(date);
    expect(params.get("applicationScope")).toBe("non-road");
    expect(params.get("powerKw")).toBe("100");
    const prompt = params.get("prompt")!;
    expect(prompt).toContain(name);
    expect(prompt).toMatch(/What does this change mean for my product\?$/u);

    await link.click();
    await expect(page).toHaveURL(/\/chat\?.*prompt=/u);
    await expectUnsentDraft(page, prompt, "en", requests);
  });
});
