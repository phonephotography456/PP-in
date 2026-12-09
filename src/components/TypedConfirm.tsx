"use client";

/** Text box for "type the word to confirm" steps: pasting and dropping text are blocked, so the word must be typed. */
export function TypedConfirm({ name, required }: { name: string; required?: boolean }) {
  const block = (e: { preventDefault: () => void }) => e.preventDefault();
  return (
    <input
      name={name} required={required} className="input" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
      onPaste={block} onDrop={block} onCopy={block}
    />
  );
}
