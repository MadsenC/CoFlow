"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui";

/** Submit button that disables itself while the form's action runs, so one click sends one email. */
export function SubmitButton({ children, pendingText }: { children: React.ReactNode; pendingText: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} aria-busy={pending}>
      {pending ? pendingText : children}
    </Button>
  );
}
