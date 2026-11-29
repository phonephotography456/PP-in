// Suspense boundary below the shared admin layout: admin pages read per-admin data (never cached), so navigating
// between them shows this at once while the page streams in, instead of blocking on the DB.
export default function AdminLoading() {
  return <p role="status" className="text-sm text-muted">Loading…</p>;
}
