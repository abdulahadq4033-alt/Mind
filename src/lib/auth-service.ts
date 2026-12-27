import { DEMO_PASSWORD, DEMO_USER } from "@/lib/seed";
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

type StoredUser = User & { passwordHash: string };
type SessionRecord = { userId: string; at: string };

const USERS_KEY = "mind.preview.auth.users";
const LOCAL_SESSION_KEY = "mind.preview.auth.session";
const SESSION_STORAGE_KEY = "mind.preview.session";
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function hasStorage(): boolean {
  return typeof window !== "undefined";
}

function readUsers(): StoredUser[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
  } catch {
    return [];
  }
}

function writeUsers(users: StoredUser[]) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    throw new AuthError(
      "This browser blocked local storage. Accounts cannot be saved.",
      "storage_unavailable",
    );
  }
}

async function hashPassword(password: string): Promise<string> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const data = new TextEncoder().encode(`mind-preview:${password}`);
      const digest = await crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // A non-cryptographic fallback keeps this preview usable without Web Crypto.
  }
  let hash = 2166136261;
  const input = `mind-preview:${password}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fallback-${(hash >>> 0).toString(16)}`;
}

function publicUser(user: StoredUser): User {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

async function ensureDemoUser(): Promise<StoredUser[]> {
  const users = readUsers();
  if (users.some((user) => user.id === DEMO_USER.id)) return users;
  const demo: StoredUser = {
    ...DEMO_USER,
    passwordHash: await hashPassword(DEMO_PASSWORD),
  };
  const next = [demo, ...users];
  writeUsers(next);
  return next;
}

function writeSession(userId: string, remember: boolean) {
  if (!hasStorage()) return;
  const payload: SessionRecord = { userId, at: new Date().toISOString() };
  try {
    if (remember) {
      window.localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(payload));
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
      window.localStorage.removeItem(LOCAL_SESSION_KEY);
    }
  } catch {
    throw new AuthError(
      "This browser blocked local storage. The session cannot be saved.",
      "storage_unavailable",
    );
  }
}

function readSession(): SessionRecord | null {
  if (!hasStorage()) return null;
  const stores = [window.localStorage, window.sessionStorage];
  const keys = [LOCAL_SESSION_KEY, SESSION_STORAGE_KEY];
  for (let index = 0; index < stores.length; index += 1) {
    try {
      const raw = stores[index].getItem(keys[index]);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<SessionRecord>;
      if (typeof parsed.userId === "string") {
        return { userId: parsed.userId, at: parsed.at ?? "" };
      }
    } catch {
      // Ignore a corrupted session and try the next storage area.
    }
  }
  return null;
}

function clearSession() {
  if (!hasStorage()) return;
  try {
    window.localStorage.removeItem(LOCAL_SESSION_KEY);
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Nothing else to clear when storage is blocked.
  }
}

export const authService = {
  isRemoteConfigured: false,

  async getSession(): Promise<User | null> {
    if (!hasStorage()) return null;
    const session = readSession();
    if (!session) return null;
    let users: StoredUser[];
    try {
      users = await ensureDemoUser();
    } catch {
      return null;
    }
    const user = users.find((entry) => entry.id === session.userId);
    if (!user) {
      clearSession();
      return null;
    }
    return publicUser(user);
  },

  async signIn(email: string, password: string, remember: boolean): Promise<User> {
    await wait(420);
    const users = await ensureDemoUser();
    const normalized = email.trim().toLowerCase();
    const match = users.find((user) => user.email.toLowerCase() === normalized);
    if (!match) {
      throw new AuthError("Email or password is incorrect.", "invalid_credentials");
    }
    const passwordHash = await hashPassword(password);
    if (match.passwordHash !== passwordHash) {
      throw new AuthError("Email or password is incorrect.", "invalid_credentials");
    }
    writeSession(match.id, remember);
    return publicUser(match);
  },

  async signUp(name: string, email: string, password: string): Promise<User> {
    await wait(520);
    const users = await ensureDemoUser();
    const normalized = email.trim().toLowerCase();
    if (users.some((user) => user.email.toLowerCase() === normalized)) {
      throw new AuthError(
        "An account with this email already exists. Sign in instead.",
        "email_taken",
      );
    }
    const created: StoredUser = {
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? `user-${crypto.randomUUID().slice(0, 8)}`
          : `user-${Date.now().toString(36)}`,
      name: name.trim(),
      email: normalized,
      createdAt: new Date().toISOString(),
      passwordHash: await hashPassword(password),
    };
    writeUsers([created, ...users]);
    writeSession(created.id, true);
    return publicUser(created);
  },

  async signInWithGoogle(): Promise<User> {
    await wait(360);
    throw new AuthError(
      "Google sign-in is not configured in this preview. Add an OAuth provider to enable it.",
      "provider_unavailable",
    );
  },

  async requestPasswordReset(_email: string): Promise<{ delivered: false }> {
    await wait(360);
    return { delivered: false };
  },

  async updateProfile(userId: string, patch: { name: string }): Promise<User> {
    await wait(260);
    const users = await ensureDemoUser();
    const index = users.findIndex((user) => user.id === userId);
    if (index === -1) {
      throw new AuthError("Your session has ended. Sign in again.", "validation");
    }
    const nextName = patch.name.trim();
    if (nextName.length < 2) {
      throw new AuthError("Enter your name.", "validation");
    }
    const updated: StoredUser = { ...users[index], name: nextName };
    const next = [...users];
    next[index] = updated;
    writeUsers(next);
    return publicUser(updated);
  },

  async signOut(): Promise<void> {
    await wait(120);
    clearSession();
    /* Do not report success when the stored session is still present. */
    const remaining = readSession();
    if (remaining) {
      throw new AuthError(
        "Mind could not end this session because the browser blocked storage changes. Close the tab or allow site storage, then try again.",
        "storage_unavailable",
      );
    }
  },
};
