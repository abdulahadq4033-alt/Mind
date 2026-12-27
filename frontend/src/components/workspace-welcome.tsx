"use client";

import { useEffect, useRef, useState } from "react";
import { bootstrapAiWorkspace } from "@/lib/workspace-bootstrap";
import type { PlanningProposal } from "@/lib/workspaces";
import type { Project } from "@/lib/types";

const PIXELS = [
  { top: "8%", left: "16%", size: 5 },
  { top: "21%", left: "80%", size: 4 },
  { top: "38%", left: "6%", size: 6 },
  { top: "66%", left: "88%", size: 4 },
  { top: "80%", left: "22%", size: 5 },
  { top: "90%", left: "72%", size: 4 },
  { top: "12%", left: "62%", size: 3 },
  { top: "74%", left: "10%", size: 5 },
];

/**
 * Full-screen transition shown while a real project is created from an
 * approved proposal. Only the orbital loader, the exact welcome text, and a
 * thin indeterminate indicator are visible. Errors are minimal and retryable.
 */
export function WorkspaceWelcome({
  proposal,
  userId,
  onReady,
  onExit,
}: {
  proposal: PlanningProposal;
  userId: string;
  onReady: (project: Project) => void;
  onExit: () => void;
}) {
  const [phase, setPhase] = useState<"running" | "leaving" | "error">("running");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  useEffect(() => {
    let active = true;
    const timers: number[] = [];
    let project: Project | null = null;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const minDuration = reduce ? 700 : 2600;
    const exitDuration = reduce ? 80 : 460;
    const started = Date.now();

    setPhase("running");
    setError("");
    document.documentElement.classList.add("welcome-open");

    bootstrapAiWorkspace(userId, proposal, () => undefined)
      .then((created) => {
        if (!active) return;
        project = created;
        const wait = Math.max(0, minDuration - (Date.now() - started));
        timers.push(
          window.setTimeout(() => {
            if (!active) return;
            setPhase("leaving");
            timers.push(
              window.setTimeout(() => {
                if (!active) return;
                document.documentElement.classList.remove("welcome-open");
                if (project) readyRef.current(project);
              }, exitDuration),
            );
          }, wait),
        );
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "The workspace could not be prepared. Try again.",
        );
        setPhase("error");
      });

    return () => {
      active = false;
      for (const timer of timers) window.clearTimeout(timer);
      document.documentElement.classList.remove("welcome-open");
    };
  }, [attempt, proposal, userId]);

  return (
    <div
      className={`welcome${phase === "leaving" ? " is-leaving" : ""}${
        phase === "error" ? " is-error" : ""
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to your workspace"
      data-welcome-phase={phase}
    >
      <span className="sr-only" role="status">
        {phase === "error" ? "Workspace setup failed" : "Setting up your workspace"}
      </span>
      <div className="welcome-core">
        <div className="welcome-orbit" aria-hidden="true">
          <span className="welcome-ring welcome-ring-dash" />
          <span className="welcome-ring welcome-ring-main">
            <span className="welcome-ring-dot" />
          </span>
          <svg className="welcome-star" viewBox="0 0 64 64" width="54" height="54">
            <path d="M32 2c1.8 16.6 11.4 26.2 28 28-16.6 1.8-26.2 11.4-28 28-1.8-16.6-11.4-26.2-28-28C20.6 28.2 30.2 18.6 32 2Z" />
          </svg>
          {PIXELS.map((pixel, index) => (
            <span
              key={index}
              className="welcome-px"
              style={{
                top: pixel.top,
                left: pixel.left,
                width: pixel.size,
                height: pixel.size,
                animationDelay: `${index * 0.34}s`,
              }}
            />
          ))}
        </div>
        {phase === "error" ? (
          <div className="welcome-error" role="alert">
            <p>{error}</p>
            <div className="welcome-error-actions">
              <button
                type="button"
                className="welcome-btn is-primary"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Retry
              </button>
              <button type="button" className="welcome-btn" onClick={onExit}>
                Back to Command Center
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="welcome-text" aria-hidden="true">
              <span>Welcome</span>{" "}
              <span className="is-muted">to your workspace</span>
            </p>
            <div className="welcome-indicator" aria-hidden="true">
              <span />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
