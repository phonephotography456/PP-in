import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry";

Sentry.init({
  // No runtime module hooks: they slowed every import at start-up. Errors are still captured; only automatic spans for
  // libraries such as Express are lost (this app uses none), Next's own tracing is unchanged.
  enableRuntimeChannelInjection: false,
  ...sentryOptions,
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  // Capture 100% of traces in dev, 10% in production.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
