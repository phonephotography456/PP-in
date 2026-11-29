// Suspense boundary below the setup layout: each step reads the photographer's own data (never cached), so moving
// between steps shows this at once while the step streams in, instead of blocking on the DB.
export default function SetupLoading() {
  return <p role="status" className="text-center text-sm text-muted">Loading…</p>;
}
