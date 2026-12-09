"use client";

import { useEffect } from "react";
import { reportToSentry } from "@/lib/report-error";

/** Shown when a page cannot be rendered (for example the database is unreachable). No technical detail. */
export function ErrorScreen({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => reportToSentry(error), [error]);
  return (
    <div role="alert" className="mx-auto max-w-lg px-4 py-24 text-center">
      <h1 className="text-2xl font-extrabold">This page is temporarily unavailable</h1>
      <p className="mt-3 text-muted">We could not load it just now. Please try again in a minute.</p>
      <button type="button" onClick={() => location.reload()} className="btn-primary mt-6">Try again</button>
    </div>
  );
}
