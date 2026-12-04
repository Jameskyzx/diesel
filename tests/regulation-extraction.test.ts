import { MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  demoExtractRegulation,
  splitPromptPages,
} from "@/domain/regulation-extraction/demo-extraction";
import {
  dateAppearsIn,
  jurisdictionMatches,
  lowTextPages,
  numberAppearsIn,
  resolveRegulationExtraction,
} from "@/domain/regulation-extraction/resolve-extraction";
import { FICTIONAL_REGULATION_SAMPLE_TEXT } from "@/features/regulation-extraction/demo-sample";
import type {
  RegulationConfirmRequest,
  RegulationExtraction,
  RegulationExtractionPreview,
} from "@/features/regulation-extraction/schemas";
import { createRegulationDemoModel } from "@/server/ai/regulation-demo-model";
import { demoIds } from "@/server/db/seed/demo-data";

const directory = [
  { iso2: "BR", iso3: "BRA", name: "Brazil" },
  { iso2: "CL", iso3: "CHL", name: "Chile" },
];
const brazil = {
  code: "DEMO-BRA-AUTHORITY",
  countryIso3: "BRA",
  name: "DEMO ONLY — Fictional Brazil Emissions Authority",
};
const selection = {
  dataSourceId: demoIds.source.regulation,
  jurisdictionId: demoIds.jurisdiction.brazil,
};

const pages = [
  "Issued by: Fictional Brazil Emissions Authority\nResolution X-1: Stage B\nIn force from 1 January 2028.",
  "Table 1 — limits\n56 kW ≤ P < 130 kW: NOx 3.3 g/kWh; PM 0.025 g/kWh",
];

function extraction(
  overrides: Partial<RegulationExtraction["limits"][number]> = {},
  regulation: Partial<NonNullable<RegulationExtraction["regulation"]>> = {},
): RegulationExtraction {
  return {
    limits: [
      {
        applicationScope: "construction",
        limitValue: "3.3",
        page: 2,
        pollutantCode: "NOx",
        powerMaxKw: 130,
        powerMinKw: 56,
        quote: "56 kW ≤ P < 130 kW: NOx 3.3 g/kWh",
        section: "Table 1",
        testCycleCode: null,
        unitCode: "g/kWh",
        validFrom: "2028-01-01",
        validTo: null,
        ...overrides,
      },
    ],
    regulation: {
      adoptedOn: null,
      canonicalName: "Stage B",
      citationCode: "X-1",
      effectiveFrom: {
        page: 1,
        quote: "In force from 1 January 2028.",
        value: "2028-01-01",
      },
      effectiveTo: null,
      jurisdictionMention: "Fictional Brazil Emissions Authority",
      nameEvidence: { page: 1, quote: "Resolution X-1: Stage B" },
      proposedOn: null,
      status: "effective",
      ...regulation,
    },
  };
}

function resolve(value: RegulationExtraction) {
  return resolveRegulationExtraction(
    value,
    { directory, jurisdiction: brazil, pages },
    selection,
    true,
  );
}

const codes = (issues: readonly { code: string }[]) =>
  issues.map(({ code }) => code).sort();

describe("regulation extraction checks", () => {
  it("compares numbers by value, including decimal commas", () => {
    expect(numberAppearsIn("0.40", "NOx 0.4 g/kWh")).toBe(true);
    expect(numberAppearsIn("0.40", "NOx 0,40 g/kWh")).toBe(true);
    expect(numberAppearsIn(1000, "1,000 kW")).toBe(true);
    expect(numberAppearsIn("3.3", "NOx 3.5 g/kWh")).toBe(false);
  });

  it("accepts a date only when day, month and year are written", () => {
    expect(dateAppearsIn("2028-01-01", "from 1 January 2028")).toBe(true);
    expect(dateAppearsIn("2028-01-01", "自2028年1月1日起实施")).toBe(true);
    expect(
      dateAppearsIn("2028-01-01", "a partir de 1º de janeiro de 2028"),
    ).toBe(true);
    expect(dateAppearsIn("2028-01-01", "ab 01.01.2028")).toBe(true);
    expect(dateAppearsIn("2028-01-01", "from 2028")).toBe(false);
    // A month-first numeric date is ambiguous and needs a person.
    expect(dateAppearsIn("2027-01-02", "01/02/2027")).toBe(false);
  });

  it("matches the issuing authority to the selected jurisdiction", () => {
    expect(
      jurisdictionMatches(
        "Fictional Brazil Emissions Authority",
        brazil,
        directory,
      ),
    ).toBe(true);
    expect(jurisdictionMatches("巴西", brazil, directory)).toBe(true);
    expect(
      jurisdictionMatches(
        "Ministerio del Medio Ambiente de Chile",
        brazil,
        directory,
      ),
    ).toBe(false);
  });

  it("passes a clean draft and normalises code spelling", () => {
    const result = resolve(extraction());
    expect(result.regulation?.issues).toEqual([]);
    expect(result.regulation?.effectiveFrom?.issues).toEqual([]);
    expect(result.limits[0]).toMatchObject({
      issues: [],
      pollutantCode: "NOX",
      quoteVerified: true,
    });
  });

  it("flags a quote that is not on its cited page", () => {
    const result = resolve(extraction({ page: 1 }));
    expect(result.limits[0]?.quoteVerified).toBe(false);
    expect(codes(result.limits[0]!.issues)).toEqual(["quote_not_on_page"]);
  });

  it("flags a limit value or power bound missing from the quote", () => {
    expect(
      codes(resolve(extraction({ limitValue: "0.30" })).limits[0]!.issues),
    ).toEqual(["value_not_in_quote"]);
    expect(
      codes(resolve(extraction({ powerMinKw: 37 })).limits[0]!.issues),
    ).toEqual(["power_not_in_quote"]);
  });

  it("flags units, pollutants and scopes outside the allowed codes", () => {
    const result = resolve(
      extraction({
        applicationScope: "excavators",
        pollutantCode: "SO2",
        unitCode: "#/kWh",
      }),
    );
    expect(codes(result.limits[0]!.issues)).toEqual([
      "invalid_pollutant",
      "invalid_scope",
      "invalid_unit",
    ]);
  });

  it("flags a document from another jurisdiction", () => {
    const result = resolve(
      extraction(
        {},
        { jurisdictionMention: "Ministerio del Medio Ambiente de Chile" },
      ),
    );
    expect(codes(result.regulation!.issues)).toEqual(["jurisdiction_mismatch"]);
  });

  it("flags a completed date the source does not state", () => {
    const result = resolve(
      extraction(
        { validFrom: "2028-07-01" },
        {
          effectiveFrom: {
            page: 1,
            quote: "Resolution X-1: Stage B",
            value: "2028-01-01",
          },
        },
      ),
    );
    expect(codes(result.regulation!.effectiveFrom!.issues)).toEqual([
      "date_not_in_quote",
    ]);
    expect(codes(result.limits[0]!.issues)).toEqual(["date_not_in_quote"]);
  });

  it("flags PDF pages with little readable text", () => {
    const page = (characters: number) => " x\n".repeat(characters);
    // Non-space characters per page of the official 40 CFR 1039.101 PDF,
    // whose Table 1 has no readable text; pages 2 and 3 are nearly empty.
    expect(lowTextPages([3169, 470, 290, 3872, 3145, 3448].map(page))).toEqual([
      2, 3,
    ]);
    expect(lowTextPages([page(3000)])).toEqual([]);
    expect(lowTextPages([page(3000), page(60)])).toEqual([2]);
  });

  it("keeps an unstated start date empty for the editor to fill", async () => {
    // A real model answered null for table rows without a start date; the
    // whole extraction must not be rejected for that.
    const { regulationExtractionSchema } =
      await import("@/features/regulation-extraction/schemas");
    const unstated = extraction({ validFrom: null });
    expect(regulationExtractionSchema.safeParse(unstated).success).toBe(true);
    const result = resolve(unstated);
    expect(result.limits[0]!.validFrom).toBeNull();
    expect(codes(result.limits[0]!.issues)).toEqual(["date_missing"]);
  });

  it("reads the fictional sample with the offline rules", () => {
    const sample = FICTIONAL_REGULATION_SAMPLE_TEXT.split("\f");
    const prompt = sample
      .map((text, index) => `[PAGE ${index + 1}]\n${text}`)
      .join("\n");
    expect(splitPromptPages(prompt)).toEqual(sample);
    const draft = demoExtractRegulation(sample);
    expect(draft.regulation).toMatchObject({
      adoptedOn: { page: 1, value: "2026-03-15" },
      canonicalName: "DEMO ONLY — Fictional Brazil Non-road Stage B",
      citationCode: "DEMO-BRA-NR-B",
      effectiveFrom: { page: 1, value: "2028-01-01" },
      status: "adopted",
    });
    expect(draft.limits).toHaveLength(4);
    const resolved = resolveRegulationExtraction(
      draft,
      { directory, jurisdiction: brazil, pages: sample },
      selection,
      true,
    );
    expect(resolved.regulation?.issues).toEqual([]);
    expect(resolved.limits.flatMap(({ issues }) => issues)).toEqual([]);
    expect(demoExtractRegulation(["Minutes of a sales meeting."])).toEqual({
      limits: [],
      regulation: null,
    });
  });
});

/** A PDF with one text line per page, so each page has its own text layer. */
function buildPdf(pageTexts: readonly string[]): Uint8Array {
  const fontObject = 3 + pageTexts.length * 2;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Kids[${pageTexts.map((_, index) => `${3 + index * 2} 0 R`).join(" ")}]/Count ${pageTexts.length}>>`,
  ];
  for (const [index, text] of pageTexts.entries()) {
    const content = `BT /F1 12 Tf 10 50 Td (${text}) Tj ET`;
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 500 100]/Contents ${4 + index * 2} 0 R/Resources<</Font<</F1 ${fontObject} 0 R>>>>>>`,
      `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    );
  }
  objects.push("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

function fixedModel(value: RegulationExtraction, prompts: unknown[] = []) {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      return {
        content: [
          {
            input: JSON.stringify(value),
            toolCallId: "r1",
            toolName: "record_regulation",
            type: "tool-call",
          },
        ],
        finishReason: { raw: undefined, unified: "tool-calls" },
        usage: {
          inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 1, total: 1 },
          outputTokens: { reasoning: 0, text: 1, total: 1 },
        },
        warnings: [],
      };
    },
  });
}

/** The record as a person would confirm it, unchanged from the preview. */
function confirmable(
  preview: RegulationExtractionPreview,
): RegulationConfirmRequest {
  const header = preview.regulation!;
  const dated = (
    field: "proposedOn" | "adoptedOn" | "effectiveFrom" | "effectiveTo",
  ) => {
    const value = header[field];
    return value
      ? { page: value.page, quote: value.quote, value: value.value }
      : null;
  };
  return {
    limits: preview.limits.map((limit) => ({
      applicationScope: limit.applicationScope as "construction",
      limitValue: limit.limitValue,
      page: limit.page,
      pollutantCode: limit.pollutantCode as "NOX",
      powerMaxKw: limit.powerMaxKw,
      powerMinKw: limit.powerMinKw,
      quote: limit.quote,
      section: limit.section,
      testCycleCode: limit.testCycleCode,
      unitCode: limit.unitCode as "g/kWh",
      // The fictional sample states every start date.
      validFrom: limit.validFrom!,
      validTo: limit.validTo,
    })),
    limitsUnavailable: false,
    note: null,
    regulation: {
      adoptedOn: dated("adoptedOn"),
      canonicalName: header.canonicalName,
      citationCode: header.citationCode,
      effectiveFrom: dated("effectiveFrom"),
      effectiveTo: dated("effectiveTo"),
      namePage: header.namePage,
      nameQuote: header.nameQuote,
      proposedOn: dated("proposedOn"),
      status: header.status,
      summary: null,
    },
    selection: preview.selection,
  };
}

describe("AI regulation drafts through governance", () => {
  const originalDatabaseMode = process.env.DATABASE_MODE;
  beforeAll(() => {
    process.env.DATABASE_MODE = "pglite-demo";
  });
  afterAll(() => {
    if (originalDatabaseMode === undefined) delete process.env.DATABASE_MODE;
    else process.env.DATABASE_MODE = originalDatabaseMode;
  });
  const creator = {
    email: "reg-creator@example.test",
    role: "reviewer" as const,
  };
  const otherReviewer = {
    email: "reg-reviewer@example.test",
    role: "reviewer" as const,
  };
  const editor = { email: "reg-editor@example.test", role: "editor" as const };
  const sample = {
    bytes: new TextEncoder().encode(FICTIONAL_REGULATION_SAMPLE_TEXT),
    name: "sample.txt",
  };

  it("sniffs documents by their bytes and bounds pages", async () => {
    const { classifyRegulationDocument, readRegulationPages } =
      await import("@/server/services/regulation-extraction-service");
    expect(classifyRegulationDocument(buildPdf(["x"]))).toBe("pdf");
    expect(classifyRegulationDocument(new TextEncoder().encode("Text"))).toBe(
      "text",
    );
    expect(() =>
      classifyRegulationDocument(new Uint8Array([0x4d, 0x5a, 0x90, 0xff])),
    ).toThrow(/PDF 或 UTF-8/u);
    await expect(
      readRegulationPages({
        bytes: new TextEncoder().encode(
          Array.from({ length: 41 }, () => "page").join("\f"),
        ),
        name: "long.txt",
      }),
    ).rejects.toThrow(/40 页/u);
    await expect(
      readRegulationPages({ bytes: new Uint8Array(), name: "empty.txt" }),
    ).rejects.toThrow(/请上传/u);
  });

  it("keeps PDF page numbers so quotes are checked on their own page", async () => {
    const { extractRegulationDraft } =
      await import("@/server/services/regulation-extraction-service");
    const prompts: unknown[] = [];
    const preview = await extractRegulationDraft(
      {
        dataSourceId: selection.dataSourceId,
        document: {
          bytes: buildPdf([
            "Resolution X-1: Stage B, in force from 1 January 2028.",
            "56 kW to 130 kW: NOx 3.3 g/kWh",
          ]),
          name: "official.pdf",
        },
        jurisdictionId: selection.jurisdictionId,
      },
      editor,
      {
        model: fixedModel(
          {
            limits: [
              {
                applicationScope: "construction",
                limitValue: "3.3",
                page: 2,
                pollutantCode: "NOX",
                powerMaxKw: 130,
                powerMinKw: 56,
                quote: "56 kW to 130 kW: NOx 3.3 g/kWh",
                section: null,
                testCycleCode: null,
                unitCode: "g/kWh",
                validFrom: "2028-01-01",
                validTo: null,
              },
              {
                applicationScope: "construction",
                limitValue: "3.3",
                page: 1,
                pollutantCode: "NOX",
                powerMaxKw: 130,
                powerMinKw: 56,
                quote: "56 kW to 130 kW: NOx 3.3 g/kWh",
                section: null,
                testCycleCode: null,
                unitCode: "g/kWh",
                validFrom: "2028-01-01",
                validTo: null,
              },
            ],
            regulation: {
              adoptedOn: null,
              canonicalName: "Stage B",
              citationCode: "X-1",
              effectiveFrom: {
                page: 1,
                quote: "in force from 1 January 2028",
                value: "2028-01-01",
              },
              effectiveTo: null,
              jurisdictionMention: null,
              nameEvidence: { page: 1, quote: "Resolution X-1: Stage B" },
              proposedOn: null,
              status: "effective",
            },
          },
          prompts,
        ),
      },
    );
    expect(preview.pageCount).toBe(2);
    expect(JSON.stringify(prompts)).toContain("[PAGE 2]");
    expect(JSON.stringify(prompts)).toContain("unverified");
    expect(preview.limits.map(({ quoteVerified }) => quoteVerified)).toEqual([
      true,
      false,
    ]);
    expect(codes(preview.regulation!.issues)).toEqual([
      "jurisdiction_not_stated",
    ]);
    expect(preview.isDemo).toBe(true);
    // One-line test pages fall below the minimum, so both are flagged and the
    // reviewer sees the warning in the change reason.
    expect(preview.lowTextPages).toEqual([1, 2]);
    const { confirmRegulationDraft } =
      await import("@/server/services/regulation-extraction-service");
    const { getGovernanceDashboard } =
      await import("@/server/services/governance-service");
    await confirmRegulationDraft(
      { batchId: preview.batchId, request: confirmable(preview) },
      editor,
    );
    const draft = (await getGovernanceDashboard(editor)).drafts.find((row) =>
      row.changeReason.includes(preview.selection.dataSourceId),
    );
    expect(draft?.changeReason).toContain(
      "; little readable text on page(s) 1, 2, check the original",
    );
  });

  it("drafts, refuses self-approval and lets a different reviewer publish", async () => {
    const { confirmRegulationDraft, extractRegulationDraft } =
      await import("@/server/services/regulation-extraction-service");
    const {
      getGovernanceDashboard,
      publishGovernanceDraft,
      reviewGovernanceDraft,
    } = await import("@/server/services/governance-service");
    const { getDemoDatabase } = await import("@/server/db/demo-client");
    const { regulations, regulationLimits } =
      await import("@/server/db/schema");

    const preview = await extractRegulationDraft(
      { ...selection, document: sample },
      creator,
      { model: createRegulationDemoModel() },
    );
    expect(preview.regulation?.issues).toEqual([]);
    expect(preview.limits).toHaveLength(4);

    const request = confirmable(preview);
    await expect(
      confirmRegulationDraft(
        {
          batchId: preview.batchId,
          request: {
            ...request,
            selection: {
              ...request.selection,
              jurisdictionId: demoIds.jurisdiction.china,
            },
          },
        },
        creator,
      ),
    ).rejects.toThrow(/选择不一致/u);
    await expect(
      confirmRegulationDraft(
        { batchId: preview.batchId, request },
        otherReviewer,
      ),
    ).rejects.toThrow(/不属于你/u);
    await expect(
      confirmRegulationDraft({ batchId: preview.batchId, request }, creator),
    ).resolves.toEqual({
      createdDrafts: 1,
      status: "committed",
      unresolvedChecks: 0,
    });
    await expect(
      confirmRegulationDraft({ batchId: preview.batchId, request }, creator),
    ).rejects.toThrow(/已经确认/u);

    const draft = (await getGovernanceDashboard(otherReviewer)).drafts.find(
      (row) =>
        row.entityType === "regulation" &&
        row.payload.canonicalName === request.regulation.canonicalName,
    );
    expect(draft).toMatchObject({
      createdBy: creator.email,
      workflowStatus: "draft",
    });
    expect(draft?.changeReason).toBe(
      `AI-drafted from source ${selection.dataSourceId}, pages 1, 2, confirmed by editor`,
    );
    expect(draft?.payload).toMatchObject({
      dataSourceId: selection.dataSourceId,
      isDemo: true,
      jurisdictionId: selection.jurisdictionId,
      status: "adopted",
    });
    const limits = draft?.payload.limits as {
      measurementBasis: string;
      pollutantCode: string;
    }[];
    expect(limits.map(({ measurementBasis }) => measurementBasis)).toEqual([
      "p.2, Table 1",
      "p.2, Table 1",
      "p.2, Table 1",
      "p.2, Table 1",
    ]);

    // Nothing is published until a different reviewer reviews and publishes.
    const database = await getDemoDatabase();
    const published = () =>
      database
        .select({ id: regulations.id })
        .from(regulations)
        .where(eq(regulations.id, draft!.entityKey));
    expect(await published()).toEqual([]);

    const reason = { reason: "Checked every quote against the source." };
    await expect(
      reviewGovernanceDraft({ actor: creator, draftId: draft!.id, ...reason }),
    ).rejects.toThrow(/own draft/u);
    await expect(
      reviewGovernanceDraft({ actor: editor, draftId: draft!.id, ...reason }),
    ).rejects.toThrow(/reviewer/u);
    await reviewGovernanceDraft({
      actor: otherReviewer,
      draftId: draft!.id,
      ...reason,
    });
    await expect(
      publishGovernanceDraft({ actor: creator, draftId: draft!.id, ...reason }),
    ).rejects.toThrow(/creator cannot publish/u);
    expect(await published()).toEqual([]);

    await publishGovernanceDraft({
      actor: otherReviewer,
      draftId: draft!.id,
      ...reason,
    });
    expect(await published()).toHaveLength(1);
    const storedLimits = await database
      .select({
        isDemo: regulationLimits.isDemo,
        measurementBasis: regulationLimits.measurementBasis,
      })
      .from(regulationLimits)
      .where(eq(regulationLimits.regulationId, draft!.entityKey));
    expect(storedLimits).toHaveLength(4);
    expect(storedLimits.every(({ isDemo }) => isDemo)).toBe(true);
  });

  it("records rewritten quotes as unresolved checks in the change reason", async () => {
    const { confirmRegulationDraft, extractRegulationDraft } =
      await import("@/server/services/regulation-extraction-service");
    const { getGovernanceDashboard } =
      await import("@/server/services/governance-service");
    const preview = await extractRegulationDraft(
      { ...selection, document: sample },
      editor,
      { model: createRegulationDemoModel() },
    );
    const request = confirmable(preview);
    request.regulation.canonicalName = "DEMO ONLY — Edited Stage B";
    request.regulation.citationCode = "DEMO-BRA-NR-B-EDITED";
    request.limits[0] = {
      ...request.limits[0]!,
      limitValue: "4.5",
      quote: "NOx 4.5 g/kWh (typed by a person)",
    };
    await expect(
      confirmRegulationDraft(
        {
          batchId: preview.batchId,
          request: { ...request, note: "Value corrected." },
        },
        editor,
      ),
    ).resolves.toEqual({
      createdDrafts: 1,
      status: "committed",
      unresolvedChecks: 3,
    });
    const draft = (await getGovernanceDashboard(editor)).drafts.find(
      (row) => row.payload.citationCode === "DEMO-BRA-NR-B-EDITED",
    );
    expect(draft?.changeReason).toMatch(
      /confirmed by editor; 3 check\(s\) unresolved\. Value corrected\.$/u,
    );
    expect(draft?.workflowStatus).toBe("draft");
  });
});
