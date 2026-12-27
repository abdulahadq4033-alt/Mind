import type { User } from "@/lib/types";

export interface AuthProviderAdapter {
  readonly name: "demo" | "supabase";
  getSession(): Promise<User | null>;
  signIn(email: string, password: string, remember: boolean): Promise<User>;
  signInDemo(): Promise<User>;
  signUp(name: string, email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
  updateProfile(userId: string, patch: { name: string }): Promise<User>;
}

export class SupabaseAuthProvider implements AuthProviderAdapter {
  readonly name = "supabase" as const;

  async getSession(): Promise<User | null> {
    throw new Error("SupabaseAuthProvider is not yet integrated.");
  }

  async signIn(): Promise<User> {
    throw new Error("SupabaseAuthProvider is not yet integrated.");
  }

  async signInDemo(): Promise<User> {
    throw new Error("Demo login is not used when SupabaseAuthProvider is active.");
  }

  async signUp(): Promise<User> {
    throw new Error("SupabaseAuthProvider is not yet integrated.");
  }

  async signOut(): Promise<void> {
    throw new Error("SupabaseAuthProvider is not yet integrated.");
  }

  async updateProfile(): Promise<User> {
    throw new Error("SupabaseAuthProvider is not yet integrated.");
  }
}
