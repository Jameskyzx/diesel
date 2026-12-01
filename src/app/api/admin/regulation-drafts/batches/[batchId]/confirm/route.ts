import { NextResponse } from "next/server";

import {
  handleAdminRoute,
  readAdminJsonRequest,
} from "@/server/http/admin-route";
import { confirmRegulationDraft } from "@/server/services/regulation-extraction-service";

export const runtime = "nodejs";

/** Saves the checked record as one regulation draft; review and publish stay separate. */
export async function POST(
  request: Request,
  context: { params: Promise<{ batchId: string }> },
): Promise<Response> {
  return handleAdminRoute(
    request,
    "editor",
    "/api/admin/regulation-drafts/batches/:batchId/confirm",
    async (principal) => {
      const { batchId } = await context.params;
      return NextResponse.json(
        await confirmRegulationDraft(
          { batchId, request: await readAdminJsonRequest(request) },
          principal,
        ),
      );
    },
  );
}
