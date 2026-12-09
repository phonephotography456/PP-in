import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ContactForm } from "@/components/ContactForm";
import { RoleGuard } from "@/components/RoleGuard";
import { panelGate, requirePhotographer } from "@/lib/photographer";
import { logout } from "../(panel)/actions";

export const metadata = { title: "Account deactivated" };

async function Deactivated() {
  if ((await panelGate()) !== "deactivated") redirect("/photographer/dashboard");
  const user = await requirePhotographer();
  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-2xl font-extrabold tracking-tight">Your account is deactivated</h1>
      <p className="mt-2 text-sm text-muted">
        Your profile, packages and portfolio are not shown on the website. To use your account again, send us a message below and our team will
        get back to you.
      </p>
      <div className="mt-6"><ContactForm email={user.email} /></div>
      <form action={logout} className="mt-6"><button className="btn-outline">Log out</button></form>
    </main>
  );
}

export default function DeactivatedPage() {
  return (
    <RoleGuard role="photographer" loginPath="/photographer/login">
      <Suspense><Deactivated /></Suspense>
    </RoleGuard>
  );
}
