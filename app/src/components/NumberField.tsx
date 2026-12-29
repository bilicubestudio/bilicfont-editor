import { useEffect, useState } from "react";

interface Props {
  label?: string;
  value: number | null;
  onCommit: (v: number) => void;
  className?: string;
  title?: string;
  disabled?: boolean;
}

/** Numeric field that commits on Enter or blur and reverts on Escape. */
export default function NumberField({ label, value, onCommit, className, title, disabled }: Props) {
  const shown = value == null ? "" : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const done = () => {
    const v = Number(text);
    if (text.trim() !== "" && !Number.isNaN(v) && v !== value) onCommit(v);
    else setText(shown);
  };
  const input = (
    <input
      className={`num${className ? ` ${className}` : ""}`}
      value={text}
      title={title}
      disabled={disabled}
      aria-label={label ?? title}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(shown);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
  if (!label) return input;
  return (
    <label className="bar-field">
      {label}
      {input}
    </label>
  );
}
