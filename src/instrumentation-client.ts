import { reportToSentry } from "@/lib/report-error";

// The SDK is not part of the page bundle: it is fetched when the browser is idle, or at once if an error happens first.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  const early = (e: ErrorEvent | PromiseRejectionEvent) => reportToSentry("reason" in e ? e.reason : e.error);
  addEventListener("error", early);
  addEventListener("unhandledrejection", early);
  const load = () => void import("@/lib/sentry-client").then(() => {
    // The SDK installs its own global handlers.
    removeEventListener("error", early);
    removeEventListener("unhandledrejection", early);
  }).catch(() => {});
  if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 5000 });
  else setTimeout(load, 3000);
}
