import { Act } from "@/components/AdminForm";
import { PageTitle } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { getContactMessages, getNewContactCount, pageOf } from "@/lib/admin-data";
import { deleteContactMessage, markContactRead } from "../actions";

export const metadata = { title: "Contact" };

export default async function ContactAdmin({ searchParams }: PageProps<"/admin/contact">) {
  const sp = await searchParams;
  const page = pageOf(sp.page);
  const [{ rows: messages, hasNext }, fresh] = await Promise.all([getContactMessages(page), getNewContactCount()]);
  return (
    <>
      <PageTitle title="Contact" sub={`Messages from the Contact Us form. ${fresh} new.`} />
      {messages.length === 0 ? <p className="card p-5 text-sm text-muted">{page > 1 ? "No more messages." : "No messages yet."}</p> : (
        <ul className="space-y-4">
          {messages.map((m) => (
            <li key={m.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {m.subject}
                    {!m.isRead && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 align-middle text-xs font-bold text-white">New</span>}
                  </p>
                  <p className="mt-0.5 break-words text-sm text-muted">
                    {m.name} · <a href={`mailto:${m.email}`} className="hover:underline">{m.email}</a>
                    {m.phone && <> · <a href={`tel:${m.phone}`} className="hover:underline">{m.phone}</a></>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{m.createdAt.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</p>
                </div>
                <div className="flex gap-2">
                  {!m.isRead && <Act action={markContactRead} fields={{ id: m.id }} label="Mark as read" />}
                  <Act action={deleteContactMessage} fields={{ id: m.id }} label="Delete" variant="danger" confirm={`Delete the message from ${m.name}?`} />
                </div>
              </div>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm">{m.message}</p>
            </li>
          ))}
        </ul>
      )}
      <Pager path="/admin/contact" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
