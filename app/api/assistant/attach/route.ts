import { BoardError } from "@/lib/board";
import { signPendingWrite } from "@/lib/assistant/confirm";
import { loadIecAdapter } from "@/lib/assistant/iec";
import { parseSpreadsheetBuffer } from "@/lib/iecImport";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const iec = await loadIecAdapter();
    if (!iec?.previewPipelineImport) throw new BoardError("IEC tools are not available on this site yet.");
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new BoardError("Attach a CSV or XLSX file.");
    const name = file.name || "upload.csv";
    if (!/\.(csv|xlsx|xls)$/i.test(name)) throw new BoardError("Attach a CSV or XLSX file.");
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > 2_000_000) throw new BoardError("That file is too large.");
    const rows = parseSpreadsheetBuffer(buffer, name);
    const preview = await iec.previewPipelineImport(rows);
    const pending = {
      id: `${Date.now()}-import`,
      tool: "propose_import_iec_pipeline",
      args: { rows, priorSubmit: preview.previouslySubmitted.length > 0 },
      title: "Import pipeline spreadsheet",
      summary: `Add ${preview.adds.length} people to the IEC pipeline.`,
      details: [
        `Adds: ${preview.adds.length}`,
        `Duplicates skipped: ${preview.duplicates.length}`,
        `Needs fixing: ${preview.needsFixing.length}`,
        `previously submitted: ${preview.previouslySubmitted.length}`,
        ...preview.previouslySubmitted.slice(0, 8).map((row) => `Previously submitted: ${row.firstName} ${row.phone}`),
        ...preview.adds.slice(0, 8).map((row) => `Add ${row.firstName} ${row.lastName ?? ""} ${row.phone}`.trim()),
        ...preview.needsFixing.slice(0, 8).map((row) => `Needs fixing, row ${row.row}: ${row.error}`),
        "Import never sends a text.",
      ],
      exp: Date.now() + 15 * 60 * 1000,
    };
    return ok({
      confirmation: {
        token: signPendingWrite(pending),
        title: pending.title,
        summary: pending.summary,
        details: pending.details,
      },
      preview,
    });
  } catch (error) {
    return fail(error);
  }
}
