import { and, asc, eq, isNull } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import * as schema from "@/server/db/schema";
import {
  dataSources,
  jurisdictions,
  marketImportBatches,
} from "@/server/db/schema";

const jurisdictionColumns = {
  code: jurisdictions.code,
  countryIso3: jurisdictions.countryIso3,
  id: jurisdictions.id,
  isDemo: jurisdictions.isDemo,
  name: jurisdictions.name,
};
const sourceColumns = {
  id: dataSources.id,
  isDemo: dataSources.isDemo,
  publisher: dataSources.publisher,
  title: dataSources.title,
};

/** Reads for the AI regulation draft flow (ADR-282); writes go through governance. */
export function createRegulationExtractionRepository<
  TQueryResult extends PgQueryResultHKT,
>(database: PgDatabase<TQueryResult, typeof schema>) {
  return {
    async listActiveJurisdictions() {
      return database
        .select(jurisdictionColumns)
        .from(jurisdictions)
        .where(isNull(jurisdictions.archivedAt))
        .orderBy(asc(jurisdictions.name), asc(jurisdictions.id));
    },

    async listActiveSources() {
      return database
        .select(sourceColumns)
        .from(dataSources)
        .where(isNull(dataSources.archivedAt))
        .orderBy(asc(dataSources.title), asc(dataSources.id));
    },

    async getActiveJurisdiction(id: string) {
      const [row] = await database
        .select(jurisdictionColumns)
        .from(jurisdictions)
        .where(and(eq(jurisdictions.id, id), isNull(jurisdictions.archivedAt)))
        .limit(1);
      return row ?? null;
    },

    async getActiveSource(id: string) {
      const [row] = await database
        .select(sourceColumns)
        .from(dataSources)
        .where(and(eq(dataSources.id, id), isNull(dataSources.archivedAt)))
        .limit(1);
      return row ?? null;
    },

    /** Only the person who created a still-open preview may confirm it. */
    async getPreviewedRegulationBatch(input: {
      actorEmail: string;
      batchId: string;
    }) {
      const [batch] = await database
        .select({
          id: marketImportBatches.id,
          previewRows: marketImportBatches.previewRows,
        })
        .from(marketImportBatches)
        .where(
          and(
            eq(marketImportBatches.id, input.batchId),
            eq(marketImportBatches.createdBy, input.actorEmail),
            eq(marketImportBatches.status, "previewed"),
            eq(marketImportBatches.entityType, "regulation"),
          ),
        )
        .limit(1);
      return batch ?? null;
    },
  };
}
