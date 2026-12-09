import type { Instrumentation } from "next";
import { log } from "@/lib/log";
import * as Sentry from "@sentry/nextjs";

/** Runs once when the server starts, not during the build. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    (await import("./instrumentation-node")).validateEnv();
    await import("./sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

/** Every uncaught server error (render, route handler, Server Action, proxy). No headers, body or query string. */
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  log.error("request failed", err, { method: request.method, path: request.path.split("?")[0], route: context.routePath, type: context.routeType });
  Sentry.captureRequestError(err, request, context);
};
