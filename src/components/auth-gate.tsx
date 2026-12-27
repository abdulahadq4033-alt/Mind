"use client";

import { useEffect, type ReactNode } from "react";
import { PixelMark } from "@/components/ui";
import { authService } from "@/lib/auth-service";
import { useAuth } from "@/lib/auth-context";

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading || user) return;
    /* Full navigation drops cached client state and protected history entries. */
    window.location.replace("/login");
  }, [loading, user]);

  useEffect(() => {
    /* A page restored from the back-forward cache must re-check the session. */
    const redirectIfSignedOut = () => {
      void authService.getSession().then((session) => {
        if (!session) window.location.replace("/login");
      });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) redirectIfSignedOut();
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("popstate", redirectIfSignedOut);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("popstate", redirectIfSignedOut);
    };
  }, []);

  if (loading || !user) {
    return (
      <div className="app-boot" role="status" aria-live="polite">
        <PixelMark />
        <span>{loading ? "Opening Mind…" : "Ending session…"}</span>
      </div>
    );
  }

  return <>{children}</>;
}
