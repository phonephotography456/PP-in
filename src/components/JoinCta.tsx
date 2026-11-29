import Link from "next/link";

/** "Become a Photographer" call-to-action. One source for the homepage and the service / location pages. */
export function JoinCta() {
  return (
    <div className="flex flex-col items-start justify-between gap-4 rounded-3xl bg-brand-soft p-8 sm:flex-row sm:items-center sm:p-10">
      <div>
        <h2 className="text-xl font-bold sm:text-2xl">Shoot on a smartphone? Join as a photographer.</h2>
        <p className="mt-1 text-muted">Create your profile, list packages and get enquiries on WhatsApp.</p>
      </div>
      <Link href="/photographer/register" className="btn-primary shrink-0">Become a Photographer</Link>
    </div>
  );
}
