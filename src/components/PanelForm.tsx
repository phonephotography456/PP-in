"use client";
import { createContext, startTransition, use, useActionState, useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import type { Result } from "@/app/photographer/(panel)/actions";

type Action = (prev: Result, fd: FormData) => Promise<Result>;
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Field name -> error message, for <FieldError> under each box. */
const FieldErrors = createContext<Record<string, string>>({});
/** A control is keyed by its name; a nameless one (e.g. the banner file input) by data-field. */
const keyOf = (el: Control) => el.name || el.dataset.field || "";

/** Red message under one box. Renders nothing outside a PanelForm or when the field is valid. */
export function FieldError({ name }: { name: string }) {
  const msg = use(FieldErrors)[name];
  return msg ? <p role="alert" className="mt-1 text-xs font-semibold text-danger-strong">{msg}</p> : null;
}

/**
 * Like AdminForm, but submits via onSubmit so React does not reset the fields after the action:
 * a validation error keeps what the photographer typed. Errors show under the box they belong to, and that box turns
 * red: browser checks (required, pattern, type) and server errors that name a `field`.
 */
export function PanelForm({ action, children, submit, className = "grid gap-4", submitClass = "btn-primary", clearOnSuccess = false, onSuccess, busy = false }: {
  action: Action; children: ReactNode; submit: string; className?: string; submitClass?: string; clearOnSuccess?: boolean;
  /** Runs once after each successful save (client wrappers only). */
  onSuccess?: (result: NonNullable<Result>) => void | Promise<void>; busy?: boolean;
}) {
  const [result, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (clearOnSuccess && result?.ok) ref.current?.reset(); }, [clearOnSuccess, result]);
  const done = useRef<Result>(null);
  useEffect(() => { if (result?.ok && done.current !== result) { done.current = result; void onSuccess?.(result); } }, [result, onSuccess]);

  const [browserErrors, setBrowserErrors] = useState<Record<string, string>>({});
  const [dismissed, setDismissed] = useState<Result>(null); // server result whose field error was edited away
  const serverField = result?.field && result.error && dismissed !== result ? result.field : null;
  const errors = serverField ? { ...browserErrors, [serverField]: result!.error! } : browserErrors;

  // Red border: aria-invalid on every control that has an error (styled by the .input utility).
  useEffect(() => {
    for (const el of Array.from(ref.current?.elements ?? []) as Control[]) {
      if (errors[keyOf(el)]) el.setAttribute("aria-invalid", "true");
      else el.removeAttribute("aria-invalid");
    }
  });
  // Server field error: bring that box into view.
  useEffect(() => {
    if (!serverField) return;
    const el = ref.current?.querySelector<HTMLElement>(`[name="${CSS.escape(serverField)}"]`);
    if (el && el.getAttribute("type") !== "hidden") el.focus();
  }, [serverField, result]);

  const focusedFirst = useRef(false);
  function onInvalid(e: SyntheticEvent) {
    e.preventDefault(); // our message replaces the browser bubble
    const el = e.target as Control;
    const msg = "validity" in el && el.validity.patternMismatch && el.title ? el.title : el.validationMessage;
    setBrowserErrors((cur) => ({ ...cur, [keyOf(el)]: msg }));
    if (!focusedFirst.current) {
      focusedFirst.current = true;
      el.focus();
      requestAnimationFrame(() => { focusedFirst.current = false; });
    }
  }
  function onEdit(e: SyntheticEvent) {
    const key = keyOf(e.target as Control);
    if (browserErrors[key]) setBrowserErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== key)));
    if (key === serverField) setDismissed(result);
  }

  return (
    <form
      ref={ref}
      onInvalidCapture={onInvalid}
      onChangeCapture={onEdit}
      onSubmit={(e) => {
        e.preventDefault();
        setBrowserErrors({});
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
      className={className}
    >
      <FieldErrors value={errors}>{children}</FieldErrors>
      <div>
        <button type="submit" disabled={pending || busy} className={`${submitClass} disabled:opacity-60`}>{pending || busy ? "Saving…" : submit}</button>
        {Object.keys(errors).length > 0
          ? <p role="alert" className="mt-1 text-xs font-semibold text-danger-strong">Please fix the fields marked in red.</p>
          : result?.error && !result.field && <p role="alert" className="mt-1 text-xs font-semibold text-danger-strong">{result.error}</p>}
        {result?.ok && <p role="status" className="mt-1 text-xs text-success">{result.ok}</p>}
      </div>
    </form>
  );
}
