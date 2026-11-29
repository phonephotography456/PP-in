import { isValidElement, type ReactNode } from "react";
import { FieldError } from "./PanelForm";

export function PageTitle({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-extrabold">{value}</p>
    </div>
  );
}

/** Red star shown after the label of every mandatory field. */
export const RequiredMark = () => <span className="text-danger-strong" aria-hidden> *</span>;

/**
 * Label + control + its error message (inside a PanelForm). The star and the error key come from the direct child
 * control's `required` / `name`; pass `required` / `name` when the control is nested in a custom widget.
 */
export function Field({ label, children, className = "", required = false, name }: {
  label: string; children: ReactNode; className?: string; required?: boolean; name?: string;
}) {
  const child = isValidElement<{ required?: boolean; name?: string }>(children) ? children.props : {};
  const key = name ?? child.name;
  return (
    <div className={className}>
      <label className="label">{label}{(required || child.required) && <RequiredMark />}</label>
      {children}
      {key && <FieldError name={key} />}
    </div>
  );
}

// Scrollable table wrapper for mobile.
export function DataTable({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
          <tr>{head.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3">{children}</tbody>
      </table>
    </div>
  );
}
