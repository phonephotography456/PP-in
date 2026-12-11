import { Act, AdminForm } from "@/components/AdminForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { actingSetupTarget } from "@/lib/photographer";
import SetupPage from "@/app/photographer/setup/page";
import { createPhotographer, exitAddPhotographer } from "../../actions";

export const metadata = { title: "Add photographer" };

/** Admin adds a photographer: account details first, then the same setup steps a photographer sees. Finishing approves it. */
export default async function AddPhotographer({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await actingSetupTarget())) {
    return (
      <>
        <PageTitle title="Add photographer" />
        <section className="card max-w-xl p-5 sm:p-6">
          <p className="mb-4 text-sm text-muted">Create the login, then fill in the profile through the same steps a photographer sees. The photographer is approved when you finish.</p>
          <AdminForm action={createPhotographer} submit="Create and continue" className="grid gap-4">
            <Field label="Name"><input name="name" required maxLength={150} className="input" autoComplete="off" /></Field>
            <Field label="Email"><input name="email" type="email" required maxLength={255} className="input" autoComplete="off" /></Field>
            <Field label="Password (8-72 characters)"><input name="password" type="text" required minLength={8} maxLength={72} className="input" autoComplete="off" /></Field>
          </AdminForm>
        </section>
      </>
    );
  }
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3 border border-line bg-surface px-4 py-3 text-sm">
        <span>Adding a photographer. The profile is approved when you finish the last step.</span>
        <Act action={exitAddPhotographer} fields={{}} label="Leave without finishing" />
      </div>
      <SetupPage params={Promise.resolve({})} searchParams={searchParams} />
    </div>
  );
}
