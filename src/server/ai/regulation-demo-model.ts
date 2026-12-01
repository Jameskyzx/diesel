import "server-only";

import { MockLanguageModelV4 } from "ai/test";

import {
  demoExtractRegulation,
  splitPromptPages,
} from "@/domain/regulation-extraction/demo-extraction";

const usage = {
  inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 1, total: 1 },
  outputTokens: { reasoning: 0, text: 1, total: 1 },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Offline stand-in for the regulation extraction model in the demos and tests
 * (ADR-282). It reads only the text parts of the request and answers through
 * the same `record_regulation` tool a real provider uses.
 */
export function createRegulationDemoModel() {
  return new MockLanguageModelV4({
    modelId: "regulation-demo-v1",
    provider: "portfolio-demo",
    doGenerate: async (options) => {
      const text = (options.prompt as readonly unknown[])
        .flatMap((message) =>
          isRecord(message) &&
          message.role === "user" &&
          Array.isArray(message.content)
            ? message.content
            : [],
        )
        .flatMap((part: unknown) =>
          isRecord(part) &&
          part.type === "text" &&
          typeof part.text === "string"
            ? [part.text]
            : [],
        )
        .join("\n")
        .replace(/^\[(?:BEGIN|END) [^\]]*\]$/gmu, "");
      return {
        warnings: [],
        usage,
        finishReason: { unified: "tool-calls" as const, raw: undefined },
        content: [
          {
            type: "tool-call" as const,
            toolCallId: "regulation-demo-1",
            toolName: "record_regulation",
            input: JSON.stringify(
              demoExtractRegulation(splitPromptPages(text)),
            ),
          },
        ],
      };
    },
  });
}
