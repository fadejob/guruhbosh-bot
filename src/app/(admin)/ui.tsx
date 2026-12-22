"use client";
import { useFormStatus } from "react-dom";

/** Submit button that cannot be pressed twice. */
export function Submit({ children, className = "", name, value }: { children: React.ReactNode; className?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={`btn ${className}`} name={name} value={value} disabled={pending} formNoValidate={value === "delete"}>
      {children}
    </button>
  );
}

/** An action that cannot be undone: the first press only opens the question. */
export function Ask({ label, question, yes, action }: { label: string; question: string; yes: string; action: () => Promise<void> }) {
  return (
    <details className="ask">
      <summary className="btn line">{label}</summary>
      <form action={action}>
        <p>{question}</p>
        <Submit className="red">{yes}</Submit>
      </form>
    </details>
  );
}
