/** Rejects when `work` has not settled in time, so an unreachable database cannot hold a request open for ever. */
export async function deadline<T>(work: PromiseLike<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/** fetch for the Supabase clients: Auth calls give up instead of hanging. */
export const authFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(8000) });
