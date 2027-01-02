"use client";

import { motion, useReducedMotion } from "motion/react";
import { ArchitectureMap } from "@/components/architecture-map";
import { ArrowDown, ArrowUpRight } from "@/components/icons";
import { cx, EASE_OUT } from "@/components/ui";

const LINES = [
  [
    { text: "Think", muted: false },
    { text: "in", muted: false },
    { text: "systems.", muted: false },
  ],
  [
    { text: "Build", muted: true },
    { text: "with", muted: true },
    { text: "clarity.", muted: true },
  ],
];

export function Hero({ onGetStarted }: { onGetStarted: () => void }) {
  const reduce = useReducedMotion();

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="section-pad hero-pad">
        <motion.div
          className="hero-meta"
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
        >
          <span className="hero-meta-item">
            <span className="status-square" aria-hidden="true" />
            SYSTEM PLANNING ENVIRONMENT
          </span>
          <span className="hero-meta-item hero-meta-right">
            PRIVATE PREVIEW / v0.1
          </span>
        </motion.div>

        <h1 className="hero-title" id="hero-title">
          <span className="sr-only">Think in systems. Build with clarity.</span>
          <motion.span
            aria-hidden="true"
            className="hero-title-visual"
            initial={reduce ? false : "hidden"}
            animate="visible"
            variants={{
              hidden: {},
              visible: {
                transition: { staggerChildren: 0.065, delayChildren: 0.1 },
              },
            }}
          >
            {LINES.map((line, lineIndex) => (
              <span
                key={lineIndex}
                className={cx("hero-line", line[0].muted && "is-muted")}
              >
                {line.map((word) => (
                  <span className="hero-word" key={word.text}>
                    <motion.span
                      className="hero-word-inner"
                      variants={{
                        hidden: { y: "115%" },
                        visible: {
                          y: "0%",
                          transition: { duration: 1.05, ease: EASE_OUT },
                        },
                      }}
                    >
                      {word.text}
                    </motion.span>
                  </span>
                ))}
              </span>
            ))}
          </motion.span>
        </h1>

        <div className="hero-support">
          <motion.p
            className="hero-lede"
            initial={reduce ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.55, ease: EASE_OUT }}
          >
            Turn ideas into structured architectures, engineering blueprints, and
            implementation-ready context. One workspace for thinking through the
            systems you build.
          </motion.p>

          <motion.div
            className="hero-actions"
            initial={reduce ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.65, ease: EASE_OUT }}
          >
            <button type="button" className="button button-light" onClick={onGetStarted}>
              Get started
              <ArrowUpRight />
            </button>
            <a className="button button-ghost" href="#method">
              Explore Mind
              <ArrowDown />
            </a>
          </motion.div>
        </div>

        <motion.div
          className="hero-capabilities"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.85, ease: EASE_OUT }}
          aria-label="Mind covers architecture, schema, APIs, auth, and infrastructure"
        >
          <span>ARCHITECTURE</span>
          <span>SCHEMA</span>
          <span>APIs</span>
          <span>AUTH</span>
          <span>INFRASTRUCTURE</span>
        </motion.div>
      </div>

      <motion.div
        className="section-pad hero-map-wrap"
        initial={reduce ? false : { opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1, delay: 0.8, ease: EASE_OUT }}
      >
        <ArchitectureMap />
      </motion.div>
    </section>
  );
}
