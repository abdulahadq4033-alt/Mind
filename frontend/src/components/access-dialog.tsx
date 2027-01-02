"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CloseIcon } from "@/components/icons";
import { useAuth } from "@/lib/auth-context";

export function AccessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { enterDemoWorkspace } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setEmail("");
      setError("");
      setBusy(false);
      dialog.showModal();
      document.documentElement.classList.add("dialog-open");
      window.setTimeout(() => emailRef.current?.focus(), 60);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const onClose = () => {
      document.documentElement.classList.remove("dialog-open");
      onOpenChange(false);
    };

    dialog.addEventListener("close", onClose);
    return () => {
      dialog.removeEventListener("close", onClose);
      document.documentElement.classList.remove("dialog-open");
    };
  }, [onOpenChange]);

  const close = () => {
    if (!busy) dialogRef.current?.close();
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const value = email.trim();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

    if (!valid) {
      setError("Enter a valid email address.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await enterDemoWorkspace(value);
      dialogRef.current?.close();
      router.push("/app");
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : "Could not start demo workspace. Ensure the Mind backend is running.",
      );
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="access-dialog"
      aria-labelledby="access-title"
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
    >
      <div className="access-panel">
        <div className="access-top">
          <span className="mono-label">LIVE DEMONSTRATION / 2026</span>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            disabled={busy}
            aria-label="Close access dialog"
          >
            <CloseIcon />
          </button>
        </div>

        <p className="eyebrow">DEMO WORKSPACE</p>
        <h2 id="access-title">Explore Mind in a private demo workspace.</h2>
        <p className="access-copy">
          Enter your email to access an interactive demonstration of Mind. No account creation required.
        </p>

        <form className="access-form" onSubmit={submit} noValidate>
          <label htmlFor="access-email">Email</label>
          <input
            ref={emailRef}
            id="access-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            disabled={busy}
            onChange={(event) => {
              setEmail(event.target.value);
              if (error) setError("");
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "access-error" : "access-note"}
          />
          {error && (
            <p id="access-error" className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="button button-light" disabled={busy}>
            {busy ? "Entering demo workspace…" : error ? "Try again" : "Enter demo workspace"}
            <ArrowUpRight />
          </button>
        </form>

        <p id="access-note" className="access-note">
          Isolated demo session with sample projects. Changes do not affect production accounts.
        </p>

        <div className="access-foot">
          <span>MIND / SYSTEM PLANNING</span>
          <span>v0.1</span>
        </div>
      </div>
    </dialog>
  );
}
