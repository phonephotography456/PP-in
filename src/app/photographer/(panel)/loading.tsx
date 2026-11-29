// Suspense boundary below the shared photographer panel layout: panel pages read the photographer's own data (never
// cached), so navigating between them shows this at once while the page streams in, instead of blocking on the DB.
export default function PhotographerLoading() {
  return <p role="status" className="text-sm text-muted">Loading…</p>;
}
