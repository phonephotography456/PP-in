/**
 * Structured server logging: one JSON line per event on stdout/stderr, for whatever collects the container's output.
 * No dependency and no provider. Error text is scrubbed because it can carry personal data (Drizzle puts the query
 * parameters in the message). Never pass request bodies, headers, cookies or form values as fields.
 */
const SECRETS: [RegExp, string][] = [
  [/\b(postgres(?:ql)?:\/\/)[^\s/]*@/gi, "$1[redacted]@"],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]"],
  [/\bBearer\s+\S+/gi, "Bearer [token]"],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]"],
  [/(?<![\w-])\+?\d{10,13}(?![\w-])/g, "[number]"],
];

export function scrub(text: string) {
  // Drizzle: "Failed query: <sql>\nparams: <values>". Nothing after "params:" may be kept.
  return SECRETS.reduce((s, [re, to]) => s.replace(re, to), text.replace(/\bparams:[\s\S]*/, "params: [redacted]")).slice(0, 500);
}

export function errorFields(e: unknown) {
  const err = (e ?? {}) as { name?: string; message?: string; code?: string; status?: number; digest?: string; stack?: string; cause?: { message?: string; code?: string } };
  return {
    error: err.name,
    // The database's own message (the cause) says what went wrong; the wrapper repeats the query.
    message: scrub(err.cause?.message ?? err.message ?? String(e)),
    code: err.cause?.code ?? err.code,
    status: err.status,
    digest: err.digest,
    stack: err.stack?.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 8).map((l) => l.trim()),
  };
}

const write = (level: "info" | "warn" | "error", event: string, fields: object) =>
  console[level](JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));

export const log = {
  info: (event: string, fields: object = {}) => write("info", event, fields),
  warn: (event: string, fields: object = {}) => write("warn", event, fields),
  error: (event: string, e?: unknown, fields: object = {}) => write("error", event, { ...fields, ...(e === undefined ? {} : errorFields(e)) }),
};
