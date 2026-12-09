import { Act, AdminForm, AdminImageField, Disclose } from "@/components/AdminForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { Photo } from "@/components/Photo";
import { SocialLinksField } from "@/components/SocialLinksField";
import { StatusBadge } from "@/components/StatusBadge";
import { getTeam } from "@/lib/admin-data";
import { socialList } from "@/lib/footer";
import { deleteTeamMember, saveTeamMember } from "../actions";

export const metadata = { title: "Team" };

type Member = Awaited<ReturnType<typeof getTeam>>[number];

function MemberForm({ m }: { m?: Member }) {
  return (
    <AdminForm action={saveTeamMember} submit={m ? "Save member" : "Add member"} keepValues className="grid gap-4 md:grid-cols-2">
      {m && <input type="hidden" name="id" value={m.id} />}
      <Field label="Name"><input name="name" required maxLength={120} defaultValue={m?.name ?? ""} className="input" /></Field>
      <Field label="Role">
        <select name="role" required defaultValue={m?.role ?? "editor"} className="input">
          <option value="editor">Editor</option>
          <option value="moderator">Moderator</option>
        </select>
      </Field>
      <Field label="Photo" className="md:col-span-2"><AdminImageField name="imageUrl" defaultUrl={m?.imageUrl ?? undefined} optional round /></Field>
      <Field label="Short description" className="md:col-span-2"><textarea name="bio" maxLength={600} defaultValue={m?.bio ?? ""} className="input min-h-20" placeholder="Experience, expertise, why readers can trust them" /></Field>
      <Field label="Social media" className="md:col-span-2"><SocialLinksField name="social" defaultLinks={m ? socialList(m.social) : []} /></Field>
      <Field label="Order"><input name="sortOrder" type="number" min={0} max={9999} defaultValue={m?.sortOrder ?? 0} className="input" /></Field>
      <label className="flex items-center gap-2 text-sm md:self-end md:pb-2.5"><input type="checkbox" name="isActive" defaultChecked={m?.isActive ?? true} className="accent-brand" /> Active (shown on posts)</label>
    </AdminForm>
  );
}

export default async function TeamAdmin() {
  const team = await getTeam();
  return (
    <>
      <PageTitle title="Team" sub="Editors and moderators. Pick them as writer and reviewer when you write a blog post: they appear in an author box on the article." />
      <div className="space-y-6">
        <section className="card p-5 sm:p-6">
          <h2 className="font-bold">Add a team member</h2>
          <div className="mt-4"><MemberForm /></div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-bold">Team members</h2>
          {team.length === 0 ? <p className="mt-3 text-sm text-muted">No team members yet.</p> : (
            <ul className="mt-4 divide-y divide-line">
              {team.map((m) => (
                <li key={m.id} className="py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Photo src={m.imageUrl} alt={m.name} sizes="48px" className="h-12 w-12 shrink-0 rounded-full" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{m.name}</p>
                      <p className="text-xs capitalize text-muted">{m.role}</p>
                    </div>
                    <StatusBadge status={m.isActive ? "Active" : "Inactive"} />
                    <Disclose label="Edit"><MemberForm m={m} /></Disclose>
                    <Act action={deleteTeamMember} fields={{ id: m.id }} label="Delete" variant="danger" confirm={`Delete ${m.name}? Posts keep their text; the credit is removed.`} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
