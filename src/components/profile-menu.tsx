"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Icon } from "@/components/icon";
import { cx, EASE_OUT } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { initials } from "@/lib/format";

/**
 * The single account control for Mind. Used in the Command Center header and
 * in the workspace top bar, always at the top right.
 */
export function ProfileMenu({ className }: { className?: string }) {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        rootRef.current &&
        !rootRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      router.replace("/login");
    } finally {
      setSigningOut(false);
      setOpen(false);
    }
  };

  return (
    <div className={cx("pm", className)} ref={rootRef}>
      <button
        type="button"
        className={cx("pm-trigger", open && "is-open")}
        onClick={() => setOpen((value) => !value)}
        aria-label={`Account menu for ${user.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Account"
      >
        <span className="pm-avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="pm-pop"
            role="menu"
            aria-label="Account"
            initial={reduce ? false : { opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
          >
            <div className="pm-head">
              <span className="pm-avatar is-lg" aria-hidden="true">
                {initials(user.name)}
              </span>
              <div className="pm-head-copy">
                <strong>{user.name}</strong>
                <span>{user.email}</span>
              </div>
            </div>
            <div className="pm-list">
              <Link
                href="/app/settings"
                role="menuitem"
                className="pm-item"
                onClick={() => setOpen(false)}
              >
                <Icon name="user" size={15} />
                <span>Account settings</span>
              </Link>
              <Link
                href="/app/settings#preferences"
                role="menuitem"
                className="pm-item"
                onClick={() => setOpen(false)}
              >
                <Icon name="sliders" size={15} />
                <span>Preferences</span>
              </Link>
              <Link
                href="/app/integrations"
                role="menuitem"
                className="pm-item"
                onClick={() => setOpen(false)}
              >
                <Icon name="plug" size={15} />
                <span>Integrations</span>
              </Link>
            </div>
            <div className="pm-foot">
              <button
                type="button"
                role="menuitem"
                className="pm-item is-danger"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
              >
                <Icon name="logout" size={15} />
                <span>{signingOut ? "Signing out…" : "Sign out"}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
