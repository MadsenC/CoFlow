"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui";

/** Submit button that disables itself while the form's action runs, so one click sends one email. */
export function SubmitButton({ children, pendingText }: { children: React.ReactNode; pendingText: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} aria-busy={pending} className="py-2.5">
      {pending && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {pending ? pendingText : children}
    </Button>
  );
}
