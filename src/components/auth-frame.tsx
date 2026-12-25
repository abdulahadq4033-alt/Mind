"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { MotionConfig, motion, useReducedMotion } from "motion/react";
import { Icon } from "@/components/icon";
import { MiniArchitecture } from "@/components/mini-architecture";
import { EASE_OUT, PixelMark } from "@/components/ui";
import { getTemplatePreview } from "@/lib/seed";

const PREVIEW = getTemplatePreview("ecommerce");

export function AuthFrame({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const pathname = usePathname();

  return (
    <MotionConfig reducedMotion="user">
      <div className="auth-shell">
        <header className="auth-top">
          <Link href="/" className="brand" aria-label="Mind home">
            <PixelMark />
            <span className="brand-word">mind</span>
          </Link>
          <Link href="/" className="auth-back">
            <Icon name="arrow-left" size={15} />
            Back to home
          </Link>
        </header>

        <main className="auth-main">
          <section className="auth-form-col">
            <motion.div
              key={pathname}
              className="auth-form-wrap"
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: EASE_OUT }}
            >
              {children}
            </motion.div>
          </section>

          <aside className="auth-aside" aria-hidden="true">
            <div className="auth-aside-grid" />
            <div className="auth-aside-inner">
              <div className="auth-aside-meta">
                <span>ENGINEERING SHEET</span>
                <span>TALLOW / v0.4</span>
              </div>
              <div className="auth-aside-visual">
                <MiniArchitecture items={PREVIEW.items} edges={PREVIEW.edges} />
              </div>
              <div className="auth-aside-copy">
                <span className="mono-label">SYSTEM PLANNING ENVIRONMENT</span>
                <p>
                  The developer is the architect.
                  <br />
                  AI is the engineering assistant.
                </p>
              </div>
              <div className="auth-aside-foot">
                <span>{PREVIEW.items.length} COMPONENTS</span>
                <span>{PREVIEW.edges.length} CONNECTIONS</span>
              </div>
            </div>
          </aside>
        </main>
      </div>
    </MotionConfig>
  );
}
