import { z } from "zod";

import {
  applicationScopeSchema,
  applicationScopes,
  isoDateSchema,
} from "@/features/database/schemas";

/**
 * ADR-282: an AI reads one official document and drafts a regulation record
 * for a person to check. These schemas are shared by the extraction tool, the
 * server checks and the admin review form.
 */
export const REGULATION_EXTRACTION_SCHEMA_VERSION = "regulation-draft-v1";

export const MAX_REGULATION_SOURCE_PAGES = 40;
export const MAX_EXTRACTED_LIMITS = 60;
const MAX_QUOTE_CHARACTERS = 600;

/** Pollutant codes already used by published limits. */
export const regulationPollutantCodes = [
  "CO",
  "HC",
  "HC+NOx",
  "HCNM",
  "NH3",
  "NMHC",
  "NOX",
  "NOX+NMHC",
  "OPACITY",
  "PM",
  "PN",
  "THC",
] as const;
export const regulationPollutantCodeSchema = z.enum(regulationPollutantCodes);

/** Unit codes already used by published limits (PN is stored as e9/kWh). */
export const regulationUnitCodes = [
  "g/kWh",
  "mg/kWh",
  "e9/kWh",
  "g/bhp-hr",
  "g/hp-hr",
  "ppm",
  "m-1",
  "%",
] as const;
export const regulationUnitCodeSchema = z.enum(regulationUnitCodes);

export const regulationStatuses = [
  "proposed",
  "adopted",
  "effective",
  "superseded",
] as const;
export const regulationStatusSchema = z.enum(regulationStatuses);

export const regulationDateFields = [
  "proposedOn",
  "adoptedOn",
  "effectiveFrom",
  "effectiveTo",
] as const;
export type RegulationDateField = (typeof regulationDateFields)[number];

const pageSchema = z
  .number()
  .int()
  .min(1)
  .max(MAX_REGULATION_SOURCE_PAGES)
  .describe("1-based page number of the uploaded document the quote is on.");
const quoteSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_QUOTE_CHARACTERS)
  .describe("Words copied exactly, character for character, from that page.");

const datedEvidenceSchema = z
  .object({
    value: isoDateSchema.describe(
      "The date as YYYY-MM-DD. The full day, month and year must be written in the quote.",
    ),
    page: pageSchema,
    quote: quoteSchema,
  })
  .strict();

const extractionLimitSchema = z
  .object({
    applicationScope: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .describe(`One of: ${applicationScopes.join(", ")}.`),
    pollutantCode: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .describe(`One of: ${regulationPollutantCodes.join(", ")}.`),
    limitValue: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .describe(
        "The limit exactly as written, in decimal notation, e.g. 0.40.",
      ),
    unitCode: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .describe(`One of: ${regulationUnitCodes.join(", ")}.`),
    powerMinKw: z
      .number()
      .nonnegative()
      .nullable()
      .describe("Lower power bound in kW as written; null when none."),
    powerMaxKw: z
      .number()
      .positive()
      .nullable()
      .describe("Upper power bound in kW as written; null when none."),
    testCycleCode: z.string().trim().min(1).max(50).nullable(),
    validFrom: isoDateSchema
      .nullable()
      .describe(
        "First day the limit applies, YYYY-MM-DD, only when the document states it; null otherwise.",
      ),
    validTo: isoDateSchema.nullable(),
    page: pageSchema,
    section: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .nullable()
      .describe(
        "Caption of the table, article or annex holding the limit, as written.",
      ),
    quote: quoteSchema,
  })
  .strict();

/** The single `record_regulation` tool input; it mirrors the regulation draft payload. */
export const regulationExtractionSchema = z
  .object({
    regulation: z
      .object({
        canonicalName: z.string().trim().min(1).max(300),
        citationCode: z.string().trim().min(1).max(120).nullable(),
        status: regulationStatusSchema,
        jurisdictionMention: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .nullable()
          .describe("Issuing authority or country exactly as written."),
        nameEvidence: z
          .object({ page: pageSchema, quote: quoteSchema })
          .strict()
          .describe("A quote that contains the name (and citation code)."),
        proposedOn: datedEvidenceSchema.nullable(),
        adoptedOn: datedEvidenceSchema.nullable(),
        effectiveFrom: datedEvidenceSchema.nullable(),
        effectiveTo: datedEvidenceSchema.nullable(),
      })
      .strict()
      .nullable()
      .describe("Null when the document does not contain a regulation."),
    limits: z.array(extractionLimitSchema).max(MAX_EXTRACTED_LIMITS),
  })
  .strict();
export type RegulationExtraction = z.infer<typeof regulationExtractionSchema>;
export type RegulationExtractionLimit = z.infer<typeof extractionLimitSchema>;

export const regulationExtractionIssueCodes = [
  "quote_not_on_page",
  "value_not_in_quote",
  "power_not_in_quote",
  "date_not_in_quote",
  "date_missing",
  "name_not_in_quote",
  "invalid_pollutant",
  "invalid_unit",
  "invalid_scope",
  "invalid_value",
  "invalid_power_range",
  "invalid_date_range",
  "jurisdiction_mismatch",
  "jurisdiction_not_stated",
  "selection_mismatch",
  "no_limits",
] as const;
export const regulationExtractionIssueSchema = z
  .object({
    code: z.enum(regulationExtractionIssueCodes),
    message: z.string(),
  })
  .strict();
export type RegulationExtractionIssue = z.infer<
  typeof regulationExtractionIssueSchema
>;

const reviewedDateSchema = z
  .object({
    value: isoDateSchema,
    page: pageSchema,
    quote: quoteSchema,
    quoteVerified: z.boolean(),
    issues: z.array(regulationExtractionIssueSchema),
  })
  .strict();

export const regulationDraftLimitItemSchema = z
  .object({
    applicationScope: z.string(),
    pollutantCode: z.string(),
    limitValue: z.string(),
    unitCode: z.string(),
    powerMinKw: z.number().nullable(),
    powerMaxKw: z.number().nullable(),
    testCycleCode: z.string().nullable(),
    validFrom: isoDateSchema.nullable(),
    validTo: isoDateSchema.nullable(),
    page: pageSchema,
    section: z.string().nullable(),
    quote: z.string(),
    quoteVerified: z.boolean(),
    issues: z.array(regulationExtractionIssueSchema),
  })
  .strict();
export type RegulationDraftLimitItem = z.infer<
  typeof regulationDraftLimitItemSchema
>;

export const regulationDraftHeaderSchema = z
  .object({
    canonicalName: z.string(),
    citationCode: z.string().nullable(),
    status: regulationStatusSchema,
    jurisdictionMention: z.string().nullable(),
    namePage: pageSchema,
    nameQuote: z.string(),
    nameQuoteVerified: z.boolean(),
    proposedOn: reviewedDateSchema.nullable(),
    adoptedOn: reviewedDateSchema.nullable(),
    effectiveFrom: reviewedDateSchema.nullable(),
    effectiveTo: reviewedDateSchema.nullable(),
    issues: z.array(regulationExtractionIssueSchema),
  })
  .strict();
export type RegulationDraftHeader = z.infer<typeof regulationDraftHeaderSchema>;

export const regulationSelectionSchema = z
  .object({
    jurisdictionId: z.uuid(),
    dataSourceId: z.uuid(),
  })
  .strict();
export type RegulationSelection = z.infer<typeof regulationSelectionSchema>;

/** What the preview batch stores and what the review form shows. */
export const regulationExtractionResultSchema = z
  .object({
    selection: regulationSelectionSchema,
    isDemo: z.boolean(),
    pageCount: z.number().int().positive(),
    regulation: regulationDraftHeaderSchema.nullable(),
    limits: z.array(regulationDraftLimitItemSchema),
    /** PDF pages with little readable text: likely images or scans. */
    lowTextPages: z
      .array(pageSchema)
      .max(MAX_REGULATION_SOURCE_PAGES)
      .default([]),
  })
  .strict();
export type RegulationExtractionResult = z.infer<
  typeof regulationExtractionResultSchema
>;

export const regulationExtractionPreviewSchema =
  regulationExtractionResultSchema
    .extend({
      batchId: z.uuid(),
      schemaVersion: z.literal(REGULATION_EXTRACTION_SCHEMA_VERSION),
      extractionModel: z.string(),
      fileName: z.string(),
      jurisdictionLabel: z.string(),
      sourceLabel: z.string(),
    })
    .strict();
export type RegulationExtractionPreview = z.infer<
  typeof regulationExtractionPreviewSchema
>;

const confirmDateSchema = z
  .object({ value: isoDateSchema, page: pageSchema, quote: quoteSchema })
  .strict()
  .nullable();

export const regulationConfirmLimitSchema = z
  .object({
    applicationScope: applicationScopeSchema,
    pollutantCode: regulationPollutantCodeSchema,
    limitValue: z.string().trim().min(1).max(40),
    unitCode: regulationUnitCodeSchema,
    powerMinKw: z.number().finite().nonnegative().nullable(),
    powerMaxKw: z.number().finite().positive().nullable(),
    testCycleCode: z.string().trim().min(1).max(50).nullable(),
    validFrom: isoDateSchema,
    validTo: isoDateSchema.nullable(),
    page: pageSchema,
    section: z.string().trim().min(1).max(120).nullable(),
    quote: quoteSchema,
  })
  .strict();
export type RegulationConfirmLimit = z.infer<
  typeof regulationConfirmLimitSchema
>;

/** The record a person checked; the server rebuilds the governed draft from it. */
export const regulationConfirmRequestSchema = z
  .object({
    selection: regulationSelectionSchema,
    regulation: z
      .object({
        canonicalName: z.string().trim().min(1).max(300),
        citationCode: z.string().trim().min(1).max(120).nullable(),
        status: regulationStatusSchema,
        summary: z.string().trim().min(1).max(2_000).nullable(),
        namePage: pageSchema,
        nameQuote: quoteSchema,
        proposedOn: confirmDateSchema,
        adoptedOn: confirmDateSchema,
        effectiveFrom: confirmDateSchema,
        effectiveTo: confirmDateSchema,
      })
      .strict(),
    limits: z.array(regulationConfirmLimitSchema).max(MAX_EXTRACTED_LIMITS),
    limitsUnavailable: z.boolean(),
    note: z.string().trim().min(1).max(500).nullable(),
  })
  .strict();
export type RegulationConfirmRequest = z.infer<
  typeof regulationConfirmRequestSchema
>;

export const regulationConfirmResponseSchema = z
  .object({
    createdDrafts: z.number().int().nonnegative(),
    status: z.enum(["committed", "rejected"]),
    unresolvedChecks: z.number().int().nonnegative(),
  })
  .strict();

const optionSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    isDemo: z.boolean(),
  })
  .strict();

export const regulationDraftOptionsSchema = z
  .object({
    jurisdictions: z.array(optionSchema),
    sources: z.array(optionSchema),
  })
  .strict();
export type RegulationDraftOptions = z.infer<
  typeof regulationDraftOptionsSchema
>;
