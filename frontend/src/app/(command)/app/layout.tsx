import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthGate } from "@/components/auth-gate";
import { CommandShell } from "@/components/command-shell";

export const metadata: Metadata = {
  title: "Command Center — Mind",
};

export default function CommandLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <CommandShell>{children}</CommandShell>
    </AuthGate>
  );
}
