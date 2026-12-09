/** Sends a browser error to Sentry, loading the SDK on first use. Does nothing without a DSN. */
export function reportToSentry(error: unknown) {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) void import("@/lib/sentry-client").then((s) => s.capture(error)).catch(() => {});
}
