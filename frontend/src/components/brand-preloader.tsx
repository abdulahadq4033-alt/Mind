"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const SEEN_KEY = "mind.brand.preloader.v1";
const MIN_MOTION_MS = 2200;
const MIN_REDUCED_MS = 500;
const MAX_WAIT_MS = 5200;
const EXIT_MS = 520;
const EXIT_REDUCED_MS = 80;

let memorySeen = false;

function hasSeen(): boolean {
  if (memorySeen) return true;
  try {
    if (window.sessionStorage.getItem(SEEN_KEY) === "1") {
      memorySeen = true;
      return true;
    }
  } catch {
    /* Session storage can be blocked. */
  }
  return false;
}

function markSeen() {
  memorySeen = true;
  try {
    window.sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* Session storage can be blocked. */
  }
}

/**
 * Brand preloader for the public landing page. It shows once per browser tab
 * session, coordinates with page readiness, respects reduced motion, and can
 * never block the page for longer than MAX_WAIT_MS.
 */
export function BrandPreloader() {
  const [phase, setPhase] = useState<"visible" | "leaving" | "gone">("visible");
  const [reduced, setReduced] = useState(false);
  const startedRef = useRef(false);

  // Sync preloader state before first paint after hydration to avoid SSR/DOM mismatches.
  useLayoutEffect(() => {
    if (hasSeen()) {
      document.documentElement.dataset.preloader = "seen";
      setPhase("gone");
    }
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    // Already seen in this tab session: remove before the first paint.
    if (hasSeen()) {
      document.documentElement.dataset.preloader = "seen";
      setPhase("gone");
      return;
    }
    markSeen();
    document.documentElement.classList.add("preloader-open");

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const isReduced = reduceQuery.matches;
    setReduced(isReduced);

    const start = Date.now();
    const minDuration = isReduced ? MIN_REDUCED_MS : MIN_MOTION_MS;
    const exitDuration = isReduced ? EXIT_REDUCED_MS : EXIT_MS;
    let exited = false;
    let ready = document.readyState === "complete";
    let goneTimer = 0;

    const exit = () => {
      if (exited) return;
      exited = true;
      window.clearInterval(interval);
      window.clearTimeout(hardCap);
      window.removeEventListener("load", onLoad);
      setPhase("leaving");
      goneTimer = window.setTimeout(() => {
        document.documentElement.classList.remove("preloader-open");
        document.documentElement.dataset.preloader = "seen";
        setPhase("gone");
      }, exitDuration);
    };

    const tryExit = () => {
      if (!ready || exited) return;
      if (Date.now() - start >= minDuration) exit();
    };

    const onLoad = () => {
      ready = true;
      tryExit();
    };

    window.addEventListener("load", onLoad);
    // Fonts make the word render in its final face. Failure here is ignored.
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready?.then(() => undefined).catch(() => undefined);

    const interval = window.setInterval(tryExit, 120);
    const hardCap = window.setTimeout(exit, MAX_WAIT_MS);

    return () => {
      window.removeEventListener("load", onLoad);
      window.clearInterval(interval);
      window.clearTimeout(hardCap);
      window.clearTimeout(goneTimer);
      document.documentElement.classList.remove("preloader-open");
    };
  }, []);

  if (phase === "gone") return null;

  return (
    <div
      className={`brand-preloader${reduced ? " is-reduced" : ""}${
        phase === "leaving" ? " is-leaving" : ""
      }`}
      role="status"
      aria-label="Loading Mind"
      data-preloader-phase={phase}
    >
      <span className="sr-only">Loading Mind</span>
      <div className="bp-grid" aria-hidden="true" />
      <span className="bp-crosshair bp-crosshair-x" aria-hidden="true" />
      <span className="bp-crosshair bp-crosshair-y" aria-hidden="true" />
      <div className="bp-core" aria-hidden="true">
        <div className="bp-mark-wrap">
          <svg
            className="bp-mark"
            viewBox="0 0 120 100"
            width="132"
            height="110"
            focusable="false"
          >
            <polygon className="bp-frag bp-frag-1" points="0,0 18,0 18,100 0,100" />
            <polygon className="bp-frag bp-frag-2" points="102,0 120,0 120,100 102,100" />
            <polygon className="bp-frag bp-frag-3" points="20,0 40,0 60,50 60,68 46,68 20,18" />
            <polygon className="bp-frag bp-frag-4" points="100,0 80,0 60,50 60,68 74,68 100,18" />
          </svg>
          <span className="bp-pixel bp-pixel-1" />
          <span className="bp-pixel bp-pixel-2" />
          <span className="bp-pixel bp-pixel-3" />
          <span className="bp-pixel bp-pixel-4" />
          <span className="bp-pixel bp-pixel-5" />
          <span className="bp-pixel bp-pixel-6" />
          <span className="bp-pixel bp-pixel-7" />
          <span className="bp-pixel bp-pixel-8" />
        </div>
        <div className="bp-word">M I N D</div>
        <div className="bp-indicator">
          <span />
        </div>
      </div>
    </div>
  );
}
