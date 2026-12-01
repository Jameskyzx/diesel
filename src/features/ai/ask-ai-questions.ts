import {
  buildChatHref,
  type ChatUrlContext,
} from "@/features/ai/chat-url-context";
import { formatUtcDate } from "@/i18n/date";
import { getDictionary, interpolate } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locale";
import { applicationScopeLabel, localizedList } from "@/i18n/structured-labels";

// Page-specific questions for "Ask AI" links and /chat context starters.
// They are only questions: facts still come from the chat's verified tools,
// and a link only pre-fills the composer (it never sends a request).

export type AskAiLink = { href: string; prompt: string };

export function askAiLinks(
  context: ChatUrlContext,
  prompts: readonly string[],
): AskAiLink[] {
  return prompts.map((prompt) => ({
    href: buildChatHref(context, prompt),
    prompt,
  }));
}

// The chat request carries only the text and the selected country, so the
// question itself must restate the application, power and date it is about.
function conditionsText(context: ChatUrlContext, locale: Locale): string {
  const dictionary = getDictionary(locale);
  const copy = dictionary.askAi;
  const items = [
    context.applicationScope
      ? applicationScopeLabel(context.applicationScope, dictionary)
      : null,
    context.powerKw !== undefined ? `${context.powerKw} kW` : null,
    context.asOf
      ? interpolate(copy.conditionAsOf, {
          date: formatUtcDate(context.asOf, locale),
        })
      : null,
  ].filter((item): item is string => item !== null);
  return items.length > 0
    ? interpolate(copy.conditions, {
        items: items.join(copy.conditionSeparator),
      })
    : "";
}

export function countryQuestions(
  context: ChatUrlContext & { countryIso3: string },
  countryLabel: string,
  locale: Locale,
): string[] {
  const copy = getDictionary(locale).askAi;
  const values = {
    conditions: conditionsText(context, locale),
    country: countryLabel,
  };
  return [
    interpolate(copy.countryCurrent, values),
    ...(context.countryIso3 === "CHN"
      ? []
      : [interpolate(copy.countryCompareChina, values)]),
    interpolate(copy.countryNextChange, values),
  ];
}

export function productModelQuestions(
  context: ChatUrlContext & { productModelCode: string },
  countryLabel: string | null,
  locale: Locale,
): string[] {
  const copy = getDictionary(locale).askAi;
  const model = context.productModelCode;
  const markets = interpolate(copy.modelMarkets, { model });
  const prepare = interpolate(copy.modelPrepare, {
    market: countryLabel ?? copy.newMarket,
    model,
  });
  if (!countryLabel) return [markets, prepare];
  return [
    interpolate(copy.modelFit, {
      conditions: conditionsText(context, locale),
      country: countryLabel,
      model,
    }),
    prepare,
    markets,
  ];
}

/**
 * Starters for a validated /chat context: a model first, then a country.
 * Null means the page has no country or model and keeps its generic starters.
 */
export function contextStarters(
  context: ChatUrlContext,
  countryLabel: string | null,
  locale: Locale,
): string[] | null {
  if (context.productModelCode) {
    return productModelQuestions(
      { ...context, productModelCode: context.productModelCode },
      context.countryIso3 ? (countryLabel ?? context.countryIso3) : null,
      locale,
    );
  }
  if (context.countryIso3) {
    return countryQuestions(
      { ...context, countryIso3: context.countryIso3 },
      countryLabel ?? context.countryIso3,
      locale,
    );
  }
  return null;
}

const TIMELINE_QUESTION_COUNTRY_LIMIT = 3;

export function timelineEventQuestion(
  event: {
    countryLabels: readonly string[];
    date: string;
    isDemo: boolean;
    kind: "takes_effect" | "ends";
    proposed: boolean;
    regulation: string;
  },
  locale: Locale,
): string {
  const copy = getDictionary(locale).askAi;
  const shown = event.countryLabels.slice(0, TIMELINE_QUESTION_COUNTRY_LIMIT);
  const countries =
    event.countryLabels.length > shown.length
      ? interpolate(copy.timelineMoreCountries, {
          countries: localizedList(shown, locale),
          more: event.countryLabels.length - shown.length,
        })
      : localizedList(shown, locale);
  const sentence = interpolate(
    event.kind === "takes_effect"
      ? copy.timelineTakesEffect
      : copy.timelineEnds,
    {
      countries,
      date: formatUtcDate(event.date, locale),
      regulation: event.regulation,
    },
  );
  // Proposed stays explicitly non-binding and demo rows stay labelled.
  const status = `${event.proposed ? copy.timelineProposed : ""}${
    event.isDemo ? copy.timelineDemo : ""
  }`;
  return interpolate(copy.timelineQuestion, { event: `${sentence}${status}` });
}
