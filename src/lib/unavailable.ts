import "server-only";
import { captureException } from "@sentry/nextjs";
import { log } from "@/lib/log";

export const unavailable = () => Response.json(
  { error: "This service is temporarily unavailable. Please try again in a minute." },
  { status: 503, headers: { "Retry-After": "30" } },
);

/** Supabase Auth could not be reached or failed itself: not the same thing as a wrong password or code. */
export const outage = (error: { status?: number } | null) => !!error && (!error.status || error.status >= 500);

/** Route handler wrapper: a database or Auth outage answers 503 with a plain message instead of a bare 500. */
export const guarded = (handler: (req: Request) => Promise<Response>) => async (req: Request) => {
  try {
    return await handler(req);
  } catch (e) {
    log.error("auth request failed", e);
    captureException(e);
    return unavailable();
  }
};
