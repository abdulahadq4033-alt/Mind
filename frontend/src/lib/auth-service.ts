import { ApiError, apiRequest } from "@/lib/api-client";
import type { AuthProviderAdapter } from "@/lib/auth-provider";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { User } from "@/lib/types";

export type AuthErrorCode =
  | "invalid_credentials"
  | "email_taken"
  | "provider_unavailable"
  | "storage_unavailable"
  | "validation";

export class AuthError extends Error {
  code: AuthErrorCode;

  constructor(message: string, code: AuthErrorCode) {
    super(message);
    this.name = "AuthError";
    this.code = code;
  }
}

type BackendUserResponse = {
  id: string;
  email: string;
  name: string;
  created_at: string;
  is_demo?: boolean;
  auth_provider?: "demo" | "local" | "supabase";
};

function toUser(payload: BackendUserResponse): User {
  return {
    id: payload.id,
    name: payload.name,
    email: payload.email,
    createdAt: payload.created_at,
    isDemo: Boolean(payload.is_demo),
    authProvider: payload.auth_provider ?? (payload.is_demo ? "demo" : "local"),
  };
}

function mapApiError(cause: unknown, fallbackMessage: string): AuthError {
  if (cause instanceof AuthError) return cause;
  if (cause instanceof ApiError) {
    if (cause.isNetworkError || cause.status >= 500) {
      return new AuthError(cause.message, "provider_unavailable");
    }
    if (cause.status === 401) {
      return new AuthError(cause.message, "invalid_credentials");
    }
    if (cause.status === 409) {
      return new AuthError(cause.message, "email_taken");
    }
    if (cause.status === 400 || cause.status === 422) {
      return new AuthError(cause.message, "validation");
    }
    return new AuthError(cause.message, "provider_unavailable");
  }
  return new AuthError(
    cause instanceof Error ? cause.message : fallbackMessage,
    "provider_unavailable",
  );
}

export const DemoAuthProvider: AuthProviderAdapter & {
  enterDemoWorkspace(email: string): Promise<User>;
  signInWithGoogle(): Promise<User>;
  requestPasswordReset(_email: string): Promise<void>;
} = {
  name: "demo",

  async getSession(): Promise<User | null> {
    try {
      const user = await apiRequest<BackendUserResponse>("/api/v1/auth/me", {
        method: "GET",
        retries: 0,
        skipAuthRedirect: true,
      });
      return toUser(user);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        return null;
      }
      throw mapApiError(cause, "Could not verify session with Mind backend.");
    }
  },

  async signIn(email: string, password: string, remember: boolean): Promise<User> {
    try {
      const user = await apiRequest<BackendUserResponse>("/api/v1/auth/login", {
        method: "POST",
        body: { email, password, remember },
        skipAuthRedirect: true,
      });
      return toUser(user);
    } catch (cause) {
      throw mapApiError(cause, "Sign-in failed.");
    }
  },

  async signInDemo(): Promise<User> {
    try {
      const user = await apiRequest<BackendUserResponse>("/api/v1/auth/demo", {
        method: "POST",
        skipAuthRedirect: true,
      });
      return toUser(user);
    } catch (cause) {
      throw mapApiError(cause, "Demo sign-in failed.");
    }
  },

  async enterDemoWorkspace(email: string): Promise<User> {
    try {
      const res = await apiRequest<{
        success: boolean;
        session_type: string;
        user: BackendUserResponse;
      }>("/api/v1/auth/demo/session", {
        method: "POST",
        body: { email },
        skipAuthRedirect: true,
      });
      return toUser(res.user);
    } catch (cause) {
      throw mapApiError(cause, "Could not start demo workspace session.");
    }
  },

  async signUp(name: string, email: string, password: string): Promise<User> {
    try {
      const user = await apiRequest<BackendUserResponse>("/api/v1/auth/register", {
        method: "POST",
        body: { name, email, password, remember: true },
        skipAuthRedirect: true,
      });
      return toUser(user);
    } catch (cause) {
      throw mapApiError(cause, "Account registration failed.");
    }
  },

  async signInWithGoogle(): Promise<User> {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      throw new AuthError(
        "Supabase Auth is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
        "provider_unavailable",
      );
    }
    const redirectTo =
      typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        ...(redirectTo ? { redirectTo } : {}),
        queryParams: { access_type: "offline", prompt: "consent" },
      },
    });
    if (error) {
      throw new AuthError(error.message, "provider_unavailable");
    }
    // Browser redirects to Google OAuth consent screen.
    return new Promise<User>(() => {});
  },

  async signOut(): Promise<void> {
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut().catch(() => null);
    }
    try {
      await apiRequest<void>("/api/v1/auth/logout", {
        method: "POST",
        skipAuthRedirect: true,
      });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        return;
      }
      throw mapApiError(cause, "Sign-out failed.");
    }
  },

  async updateProfile(_userId: string, patch: { name: string }): Promise<User> {
    try {
      const user = await apiRequest<BackendUserResponse>("/api/v1/auth/me", {
        method: "PATCH",
        body: { name: patch.name },
      });
      return toUser(user);
    } catch (cause) {
      throw mapApiError(cause, "Profile update failed.");
    }
  },

  async requestPasswordReset(_email: string): Promise<void> {
    throw new AuthError(
      "Password reset email delivery is not configured on this server.",
      "provider_unavailable",
    );
  },
};

export const authService = DemoAuthProvider;
