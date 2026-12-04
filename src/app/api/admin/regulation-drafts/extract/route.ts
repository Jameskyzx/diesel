import { NextResponse } from "next/server";

import {
  handleAdminRoute,
  readAdminFormDataRequest,
} from "@/server/http/admin-route";
import { FeedbackInputError } from "@/server/services/feedback-errors";
import {
  extractRegulationDraft,
  MAX_REGULATION_UPLOAD_REQUEST_BYTES,
} from "@/server/services/regulation-extraction-service";

export const runtime = "nodejs";

/** AI-drafts one regulation from an official document; writes a preview batch only. */
export async function POST(request: Request): Promise<Response> {
  return handleAdminRoute(
    request,
    "editor",
    "/api/admin/regulation-drafts/extract",
    async (principal) => {
      const formData = await readAdminFormDataRequest(
        request,
        MAX_REGULATION_UPLOAD_REQUEST_BYTES,
      );
      const files = formData
        .getAll("file")
        .filter((value): value is File => value instanceof File);
      if (files.length !== 1)
        throw new FeedbackInputError(
          "INVALID_FILE",
          "请上传且只上传一份官方文件（PDF 或 UTF-8 文本）。",
        );
      const [file] = files as [File];
      return NextResponse.json(
        await extractRegulationDraft(
          {
            dataSourceId: formData.get("dataSourceId"),
            document: {
              bytes: new Uint8Array(await file.arrayBuffer()),
              name: file.name,
            },
            jurisdictionId: formData.get("jurisdictionId"),
          },
          principal,
          { signal: request.signal },
        ),
      );
    },
  );
}
