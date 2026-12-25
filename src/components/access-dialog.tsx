"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, CloseIcon } from "@/components/icons";

const STORAGE_KEY = "mind.preview.requests";

export function AccessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setEmail("");
      setError("");
      setSuccess(false);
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

  const close = () => dialogRef.current?.close();

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = email.trim();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

    if (!valid) {
      setError("Enter a valid email address.");
      return;
    }

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      const requests = Array.isArray(parsed) ? parsed : [];
      if (!requests.some((item) => item?.email === value)) {
        requests.push({ email: value, at: new Date().toISOString() });
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(requests));
      }
      setError("");
      setSuccess(true);
    } catch {
      setError("This browser blocked local storage. Nothing was saved.");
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
          <span className="mono-label">PRIVATE PREVIEW / 2026</span>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label="Close access dialog"
          >
            <CloseIcon />
          </button>
        </div>

        {success ? (
          <div className="access-success" role="status">
            <div className="success-mark" aria-hidden="true">
              {Array.from({ length: 25 }).map((_, index) => (
                <span key={index} className={index % 3 === 0 ? "is-empty" : ""} />
              ))}
            </div>
            <p className="eyebrow">REQUEST SAVED</p>
            <h2 id="access-title">A clearer system starts here.</h2>
            <p className="access-copy">
              Your request is stored on this device. No email was sent.
            </p>
            <div className="access-actions">
              <a className="button button-light" href="#workspace" onClick={close}>
                Explore the workspace
                <ArrowDown />
              </a>
              <button type="button" className="text-button" onClick={close}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="eyebrow">EARLY ACCESS</p>
            <h2 id="access-title">Start with a plan.</h2>
            <p className="access-copy">
              Mind is in private preview. Leave your email to request access.
            </p>

            <form className="access-form" onSubmit={submit} noValidate>
              <label htmlFor="access-email">Work email</label>
              <input
                ref={emailRef}
                id="access-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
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
              <button type="submit" className="button button-light">
                Request access
                <ArrowUpRight />
              </button>
            </form>

            <p id="access-note" className="access-note">
              Preview form only. Your request stays in this browser.
            </p>
          </>
        )}

        <div className="access-foot">
          <span>MIND / SYSTEM PLANNING</span>
          <span>v0.1</span>
        </div>
      </div>
    </dialog>
  );
}
