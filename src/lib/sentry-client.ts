import { breadcrumbsIntegration, captureException, init } from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry";

// Loaded only through import(), so no page downloads the SDK before it is idle. Errors only: no replay, feedback
// widget or browser tracing. DOM and console breadcrumbs are off: they can hold names and form content.
init({
  ...sentryOptions,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  integrations: [breadcrumbsIntegration({ dom: false })],
  beforeBreadcrumb: (crumb) => (crumb.category === "console" ? null : sentryOptions.beforeBreadcrumb(crumb)),
});

export const capture = (error: unknown) => void captureException(error);
