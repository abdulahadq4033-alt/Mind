"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { AuthError } from "@/lib/auth-service";
import { isValidEmail } from "@/lib/format";

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function GoogleButton({
  busy,
  disabled,
  onClick,
}: {
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="auth-google"
      onClick={onClick}
      disabled={disabled}
    >
      {busy ? <Spinner /> : <Icon name="google" size={17} />}
      {busy ? "Connecting…" : "Continue with Google"}
    </button>
  );
}

function AuthBanner({
  tone,
  children,
}: {
  tone: "error" | "info";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cx("auth-banner", tone === "info" && "is-info")}
      role={tone === "error" ? "alert" : "status"}
    >
      <Icon name={tone === "error" ? "alert" : "lock"} size={15} />
      <span>{children}</span>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  error,
  helper,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder?: string;
  error?: string;
  helper?: string;
  disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const describedBy = error ? `${id}-error` : helper ? `${id}-helper` : undefined;

  return (
    <div className="form-field">
      <label className="form-label" htmlFor={id}>
        {label}
      </label>
      <div className={cx("form-input-wrap", error && "has-error")}>
        <input
          id={id}
          className="form-input has-action"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        <button
          type="button"
          className="form-reveal"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          disabled={disabled}
          tabIndex={-1}
        >
          <Icon name={visible ? "eye-off" : "eye"} size={17} />
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      ) : helper ? (
        <p id={`${id}-helper`} className="field-helper">
          {helper}
        </p>
      ) : null}
    </div>
  );
}

export function LoginForm() {
  const router = useRouter();
  const { user, loading: authLoading, signIn, signInDemo, signInWithGoogle } = useAuth();
  const ids = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [banner, setBanner] = useState<{
    tone: "error" | "info";
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState<"email" | "google" | "demo" | null>(null);

  useEffect(() => {
    if (!authLoading && user) router.replace("/app");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const oauthError = new URLSearchParams(window.location.search).get("error");
    if (oauthError) {
      setBanner({ tone: "error", message: oauthError });
    }
  }, []);

  const validate = () => {
    const next: { email?: string; password?: string } = {};
    if (!email.trim()) next.email = "Enter your email address.";
    else if (!isValidEmail(email)) next.email = "Enter a valid email address.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBanner(null);
    if (!validate()) return;
    setBusy("email");
    try {
      await signIn(email, password, remember);
      router.replace("/app");
    } catch (error) {
      if (error instanceof AuthError) {
        setBanner({ tone: "error", message: error.message });
      } else {
        setBanner({
          tone: "error",
          message: "Sign-in failed. Try again in a moment.",
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const handleGoogle = async () => {
    setBanner(null);
    setBusy("google");
    try {
      await signInWithGoogle();
      router.replace("/app");
    } catch (error) {
      if (error instanceof AuthError) {
        setBanner({ tone: "info", message: error.message });
      } else {
        setBanner({
          tone: "info",
          message: "Google sign-in is not available in this preview.",
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const handleDemo = async () => {
    setBanner(null);
    setBusy("demo");
    try {
      await signInDemo();
      router.replace("/app");
    } catch (error) {
      if (error instanceof AuthError) {
        setBanner({ tone: "error", message: error.message });
      } else {
        setBanner({
          tone: "error",
          message: "Demo sign-in is unavailable. Ensure the Mind backend is running.",
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const fillDemo = () => {
    setEmail("demo@mind.local");
    setPassword("MindDemo123!");
    setErrors({});
    setBanner(null);
  };

  return (
    <>
      <div className="auth-head">
        <p className="eyebrow">WELCOME BACK</p>
        <h1 className="auth-title">Welcome back.</h1>
        <p className="auth-lede">Sign in to your engineering workspace.</p>
      </div>

      <GoogleButton
        busy={busy === "google"}
        disabled={busy !== null}
        onClick={handleGoogle}
      />

      <button
        type="button"
        className="auth-google"
        onClick={handleDemo}
        disabled={busy !== null}
      >
        {busy === "demo" ? <Spinner /> : <Icon name="lock" size={16} />}
        {busy === "demo" ? "Entering demo…" : "Continue with Demo Account"}
      </button>

      {banner && <AuthBanner tone={banner.tone}>{banner.message}</AuthBanner>}

      <div className="auth-divider" role="separator">
        <span>or continue with email</span>
      </div>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor={`${ids}-email`}>
            Email
          </label>
          <div className={cx("form-input-wrap", errors.email && "has-error")}>
            <input
              id={`${ids}-email`}
              className="form-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
                if (banner) setBanner(null);
              }}
              disabled={busy !== null}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? `${ids}-email-error` : undefined}
            />
          </div>
          {errors.email && (
            <p id={`${ids}-email-error`} className="field-error" role="alert">
              {errors.email}
            </p>
          )}
        </div>

        <PasswordField
          id={`${ids}-password`}
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
            if (banner) setBanner(null);
          }}
          autoComplete="current-password"
          placeholder="Enter your password"
          error={errors.password}
          disabled={busy !== null}
        />

        <div className="auth-row">
          <label className="auth-check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              disabled={busy !== null}
            />
            <span>Remember me</span>
          </label>
          <Link className="auth-link" href="/forgot-password">
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          className="button button-light auth-submit"
          disabled={busy !== null}
        >
          {busy === "email" ? (
            <>
              <Spinner />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <Icon name="arrow-right" size={16} />
            </>
          )}
        </button>
      </form>

      <div className="auth-demo">
        <div>
          <span className="mono-label">DEMO ACCOUNT (DEV ONLY)</span>
          <p>
            demo@mind.local · MindDemo123!
          </p>
        </div>
        <button
          type="button"
          className="text-button auth-demo-fill"
          onClick={fillDemo}
          disabled={busy !== null}
        >
          Fill details
        </button>
      </div>

      <p className="auth-switch">
        New to Mind? <Link href="/register">Create an account</Link>
      </p>

      <p className="auth-footnote">
        <Icon name="lock" size={13} />
        Development session sign-in backed by Mind API.
      </p>
    </>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const { user, loading: authLoading, signUp, signInWithGoogle } = useAuth();
  const ids = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
    confirm?: string;
  }>({});
  const [banner, setBanner] = useState<{
    tone: "error" | "info";
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState<"email" | "google" | null>(null);

  useEffect(() => {
    if (!authLoading && user) router.replace("/app");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const oauthError = new URLSearchParams(window.location.search).get("error");
    if (oauthError) {
      setBanner({ tone: "error", message: oauthError });
    }
  }, []);

  const validate = () => {
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = "Enter your name.";
    if (!email.trim()) next.email = "Enter your email address.";
    else if (!isValidEmail(email)) next.email = "Enter a valid email address.";
    if (!password) next.password = "Enter a password.";
    else if (password.length < 8) next.password = "Use at least 8 characters.";
    if (!confirm) next.confirm = "Confirm your password.";
    else if (confirm !== password) next.confirm = "Passwords do not match.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBanner(null);
    if (!validate()) return;
    setBusy("email");
    try {
      await signUp(name, email, password);
      router.replace("/app");
    } catch (error) {
      if (error instanceof AuthError) {
        if (error.code === "email_taken") {
          setErrors((current) => ({ ...current, email: error.message }));
        } else {
          setBanner({ tone: "error", message: error.message });
        }
      } else {
        setBanner({
          tone: "error",
          message: "Could not create the account. Try again in a moment.",
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const handleGoogle = async () => {
    setBanner(null);
    setBusy("google");
    try {
      await signInWithGoogle();
      router.replace("/app");
    } catch (error) {
      if (error instanceof AuthError) {
        setBanner({ tone: "info", message: error.message });
      } else {
        setBanner({
          tone: "info",
          message: "Google sign-in is not available in this preview.",
        });
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="auth-head">
        <p className="eyebrow">GET STARTED</p>
        <h1 className="auth-title">Create your account.</h1>
        <p className="auth-lede">Start planning systems with clarity.</p>
      </div>

      <GoogleButton
        busy={busy === "google"}
        disabled={busy !== null}
        onClick={handleGoogle}
      />

      {banner && <AuthBanner tone={banner.tone}>{banner.message}</AuthBanner>}

      <div className="auth-divider" role="separator">
        <span>or continue with email</span>
      </div>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor={`${ids}-name`}>
            Name
          </label>
          <div className={cx("form-input-wrap", errors.name && "has-error")}>
            <input
              id={`${ids}-name`}
              className="form-input"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
                if (banner) setBanner(null);
              }}
              disabled={busy !== null}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${ids}-name-error` : undefined}
            />
          </div>
          {errors.name && (
            <p id={`${ids}-name-error`} className="field-error" role="alert">
              {errors.name}
            </p>
          )}
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor={`${ids}-email`}>
            Email
          </label>
          <div className={cx("form-input-wrap", errors.email && "has-error")}>
            <input
              id={`${ids}-email`}
              className="form-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
                if (banner) setBanner(null);
              }}
              disabled={busy !== null}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? `${ids}-email-error` : undefined}
            />
          </div>
          {errors.email && (
            <p id={`${ids}-email-error`} className="field-error" role="alert">
              {errors.email}
            </p>
          )}
        </div>

        <PasswordField
          id={`${ids}-password`}
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
            if (banner) setBanner(null);
          }}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          error={errors.password}
          helper={errors.password ? undefined : "At least 8 characters."}
          disabled={busy !== null}
        />

        <PasswordField
          id={`${ids}-confirm`}
          label="Confirm password"
          value={confirm}
          onChange={(value) => {
            setConfirm(value);
            if (errors.confirm) setErrors((current) => ({ ...current, confirm: undefined }));
            if (banner) setBanner(null);
          }}
          autoComplete="new-password"
          placeholder="Repeat your password"
          error={errors.confirm}
          disabled={busy !== null}
        />

        <button
          type="submit"
          className="button button-light auth-submit"
          disabled={busy !== null}
        >
          {busy === "email" ? (
            <>
              <Spinner />
              Creating account…
            </>
          ) : (
            <>
              Create account
              <Icon name="arrow-right" size={16} />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch">
        Already have an account? <Link href="/login">Sign in</Link>
      </p>

      <p className="auth-footnote">
        <Icon name="lock" size={13} />
        Preview accounts stay in this browser.
      </p>
    </>
  );
}

export function ForgotForm() {
  const ids = useId();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValidEmail(email)) {
      setError(email.trim() ? "Enter a valid email address." : "Enter your email address.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await fetchReset(email);
      setSent(true);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="auth-success" role="status">
        <p className="eyebrow">PASSWORD RESET</p>
        <h1 className="auth-title">Reset request received.</h1>
        <p className="auth-lede">
          If an account exists for {email.trim()}, a reset link would be sent. Email
          delivery is not configured in this preview, so no email was sent.
        </p>
        <Link className="button button-light auth-submit" href="/login">
          Back to sign in
          <Icon name="arrow-right" size={16} />
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="auth-head">
        <p className="eyebrow">PASSWORD RESET</p>
        <h1 className="auth-title">Reset your password.</h1>
        <p className="auth-lede">Enter your email to request a reset link.</p>
      </div>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor={`${ids}-email`}>
            Email
          </label>
          <div className={cx("form-input-wrap", error && "has-error")}>
            <input
              id={`${ids}-email`}
              className="form-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (error) setError("");
              }}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${ids}-email-error` : `${ids}-email-note`}
            />
          </div>
          {error ? (
            <p id={`${ids}-email-error`} className="field-error" role="alert">
              {error}
            </p>
          ) : (
            <p id={`${ids}-email-note`} className="field-helper">
              Email delivery is not connected in this preview.
            </p>
          )}
        </div>

        <button
          type="submit"
          className="button button-light auth-submit"
          disabled={busy}
        >
          {busy ? (
            <>
              <Spinner />
              Checking…
            </>
          ) : (
            <>
              Send reset link
              <Icon name="arrow-right" size={16} />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch">
        <Link href="/login">Back to sign in</Link>
      </p>
    </>
  );
}

async function fetchReset(email: string) {
  const { authService } = await import("@/lib/auth-service");
  await authService.requestPasswordReset(email);
}
