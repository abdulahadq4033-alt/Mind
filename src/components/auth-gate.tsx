"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PixelMark } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router, pathname]);

  if (loading || !user) {
    return (
      <div className="app-boot" role="status" aria-live="polite">
        <PixelMark />
        <span>Opening Mind…</span>
      </div>
    );
  }

  return <>{children}</>;
}
