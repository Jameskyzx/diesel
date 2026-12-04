import { NextResponse } from "next/server";

import { handleAdminRoute } from "@/server/http/admin-route";
import { listRegulationDraftOptions } from "@/server/services/regulation-extraction-service";

export const runtime = "nodejs";

/** Active jurisdictions and sources an AI regulation draft may be attached to. */
export async function GET(request: Request): Promise<Response> {
  return handleAdminRoute(
    request,
    "editor",
    "/api/admin/regulation-drafts/options",
    async (principal) =>
      NextResponse.json(await listRegulationDraftOptions(principal)),
  );
}
