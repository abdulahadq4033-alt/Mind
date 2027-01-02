"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Icon, type IconName } from "@/components/icon";
import { cx, EASE_OUT, PixelMark } from "@/components/ui";

const NAV: Array<{ label: string; href: string; icon: IconName }> = [
  { label: "Home", href: "/app", icon: "home" },
  { label: "Projects", href: "/app/projects", icon: "folder" },
  { label: "Templates", href: "/app/templates", icon: "template" },
  { label: "Explore", href: "/app/explore", icon: "compass" },
  { label: "Integrations", href: "/app/integrations", icon: "plug" },
  { label: "Settings", href: "/app/settings", icon: "settings" },
];

export function CommandShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const rail = (
    <div className="cc-rail-inner">
      <Link
        href="/app"
        className="cc-rail-brand"
        aria-label="Mind command center"
        data-tip="Mind"
        data-tip-pos="right"
      >
        <PixelMark />
      </Link>

      <nav className="cc-nav" aria-label="Workspace">
        <ul>
          {NAV.map((item) => {
            const active =
              item.href === "/app"
                ? pathname === "/app"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cx("cc-nav-link", active && "is-active")}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  data-tip={item.label}
                  data-tip-pos="right"
                  onClick={() => setMobileOpen(false)}
                >
                  <Icon name={item.icon} size={18} />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <button
        type="button"
        className="icon-button cc-side-close"
        onClick={() => setMobileOpen(false)}
        aria-label="Close navigation"
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );

  return (
    <div className="cc-shell">
      <aside className="cc-sidebar" aria-label="Primary">
        {rail}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.button
              type="button"
              className="cc-scrim"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: 0.2 }}
            />
            <motion.aside
              className="cc-sidebar is-mobile is-open"
              aria-label="Primary"
              initial={reduce ? false : { x: "-100%" }}
              animate={{ x: 0 }}
              exit={reduce ? undefined : { x: "-100%" }}
              transition={{ duration: 0.32, ease: EASE_OUT }}
            >
              {rail}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="cc-main">
        <header className="cc-mobilebar">
          <Link href="/app" className="brand" aria-label="Mind command center">
            <PixelMark />
            <span className="brand-word">mind</span>
          </Link>
          <button
            type="button"
            className="icon-button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
          >
            <Icon name="menu" size={18} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
