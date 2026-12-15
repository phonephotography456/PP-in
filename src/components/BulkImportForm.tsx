"use client";
import { startTransition, useActionState, useRef } from "react";
import { importPhotographers, type ImportResult } from "@/app/admin/photographers/import-actions";
import type { PreviewRow } from "@/lib/bulk-import";

const STATUS: Record<PreviewRow["status"], { label: string; cls: string }> = {
  valid: { label: "Valid", cls: "text-success" },
  exists: { label: "Already exists", cls: "text-muted" },
  error: { label: "Error", cls: "text-danger-strong" },
  imported: { label: "Imported", cls: "text-success" },
  waiting: { label: "Not processed", cls: "text-muted" },
};

/**
 * Upload the filled Excel template. Step 1 "Check file" writes nothing and lists every photographer as Valid, Already
 * exists or Error; step 2 imports only the valid ones.
 */
export function BulkImportForm() {
  const [result, action, pending] = useActionState<ImportResult, FormData>(importPhotographers, null);
  const form = useRef<HTMLFormElement>(null);
  // Submitted by hand (not as the form's action) so React does not clear the chosen file between the check and the import.
  const send = (mode: "check" | "import") => {
    const fd = new FormData(form.current!);
    fd.set("mode", mode);
    startTransition(() => action(fd));
  };
  const report = result && !("fatal" in result) ? result : null;
  return (
    <section className="card mb-4 p-4">
      <h2 className="mb-1 text-sm font-semibold">Bulk import from Excel</h2>
      <p className="mb-3 text-xs text-muted">
        Every photographer needs all the mandatory fields, at least one valid service, one smartphone and one package. Choose the file and click Check file: nothing is imported until you confirm, and only the valid photographers are imported. Imported photographers stay pending and packages stay draft until you approve and publish them. Download the sample, replace its example rows with your own data (keep the headers), then upload it.
      </p>
      <a href="/api/admin/import-template" download="photographer-import-sample.xlsx" className="btn-outline btn-sm mb-3 inline-block">Download sample Excel</a>
      <form ref={form} onSubmit={(e) => { e.preventDefault(); send("check"); }} className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input type="file" name="file" required accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="input sm:max-w-sm" />
        <button className="btn-primary btn-sm" disabled={pending}>{pending ? "Working…" : "Check file"}</button>
      </form>
      {result && "fatal" in result && <p role="alert" className="mt-3 text-xs font-semibold text-danger-strong">{result.fatal}</p>}
      {report && (
        <div role="status" className="mt-3 text-sm">
          {report.rows.length === 0 ? (
            <p className="font-semibold text-danger-strong">The file could not be read. Fix the problems below and upload it again.</p>
          ) : report.preview ? (
            <p className="font-semibold">
              Checked {report.rows.length} photographers: {report.awaiting} valid, {report.skipped} already exist (skipped), {report.failed} with errors. Nothing has been imported yet.
            </p>
          ) : (
            <p className="font-semibold">{report.imported} imported, {report.skipped} already existed (skipped), {report.failed} not imported.</p>
          )}
          {report.preview && report.awaiting > 0 && (
            <button type="button" className="btn-primary btn-sm mt-2" disabled={pending} onClick={() => send("import")}>
              Import the {report.awaiting} valid photographer{report.awaiting === 1 ? "" : "s"}
            </button>
          )}
          {report.preview && report.awaiting === 0 && report.rows.length > 0 && <p className="mt-1 text-xs text-muted">No photographer is valid. Fix the file and check it again.</p>}
          {report.deferred > 0 && <p className="mt-1 font-semibold">{report.deferred} photographers were not processed because the time limit was reached. Upload the same file again to continue; the ones already imported are skipped.</p>}
          {report.rows.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead><tr><th className="pr-3">Row</th><th className="pr-3">Photographer</th><th className="pr-3">Status</th><th>Details</th></tr></thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.row} className="align-top">
                      <td className="py-1 pr-3">{r.row}</td>
                      <td className="py-1 pr-3"><span className="font-semibold">{r.name || "(no name)"}</span><div className="text-muted">{r.email}</div></td>
                      <td className={`py-1 pr-3 font-semibold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</td>
                      <td className="py-1">{r.messages.length ? r.messages.map((m, i) => <div key={i}>{m}</div>) : <span className="text-muted">Will be imported as a draft.</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {report.other.length > 0 && (
            <div className="mt-3 text-xs">
              <p className="font-semibold text-danger-strong">{report.rows.length === 0 ? "Problems" : "Other problems"}</p>
              {report.other.map((e, i) => <div key={i}>{e.sheet} row {e.row}, {e.column}: {e.message}</div>)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
