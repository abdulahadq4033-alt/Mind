"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, useScroll } from "motion/react";
import { ArrowUpRight } from "@/components/icons";
import { cx, EASE_OUT, PixelMark } from "@/components/ui";

const LINKS = [
  { label: "Method", href: "#method" },
  { label: "Workspace", href: "#workspace" },
  { label: "Graph", href: "#graph" },
  { label: "Handoff", href: "#handoff" },
];

export function SiteHeader({ onGetStarted }: { onGetStarted: () => void }) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 14);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const closeOnDesktop = () => {
      if (window.matchMedia("(min-width: 861px)").matches) setMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", closeOnDesktop);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", closeOnDesktop);
    };
  }, []);

  const start = () => {
    setMenuOpen(false);
    onGetStarted();
  };

  return (
    <header className={cx("site-header", scrolled && "is-scrolled")} data-site-header>
      <div className="site-header-inner">
        <a
          className="brand"
          href="#top"
          aria-label="Mind, back to top"
          onClick={() => setMenuOpen(false)}
        >
          <PixelMark />
          <span className="brand-word">mind</span>
        </a>

        <nav className="site-nav" aria-label="Primary">
          <ul>
            {LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="site-header-actions">
          <Link href="/login" className="header-signin">
            Sign in
          </Link>
          <button
            type="button"
            className="button button-light header-cta"
            onClick={start}
          >
            Get started
            <ArrowUpRight />
          </button>
          <button
            type="button"
            className={cx("menu-toggle", menuOpen && "is-open")}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((value) => !value)}
          >
            <span />
            <span />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {menuOpen && (
          <motion.nav
            id="mobile-nav"
            className="mobile-nav"
            aria-label="Mobile"
            initial={reduce ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
          >
            <ul>
              {LINKS.map((link, index) => (
                <li key={link.href}>
                  <a href={link.href} onClick={() => setMenuOpen(false)}>
                    <span>{`0${index + 1}`}</span>
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
            <Link
              href="/login"
              className="mobile-nav-signin"
              onClick={() => setMenuOpen(false)}
            >
              Sign in
            </Link>
            <button type="button" className="button button-light" onClick={start}>
              Get started
              <ArrowUpRight />
            </button>
            <p className="mobile-nav-meta">PRIVATE PREVIEW / v0.1</p>
          </motion.nav>
        )}
      </AnimatePresence>

      <motion.div
        className="scroll-progress"
        style={{ scaleX: scrollYProgress }}
        aria-hidden="true"
      />
    </header>
  );
}
