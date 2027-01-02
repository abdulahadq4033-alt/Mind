"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { onUnauthorizedResponse } from "@/lib/api-client";
import { authService } from "@/lib/auth-service";
import { integrationService } from "@/lib/integrations";
import { clearWorkspaceCache } from "@/lib/project-service";
import type { User } from "@/lib/types";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string, remember: boolean) => Promise<User>;
  signInDemo: () => Promise<User>;
  enterDemoWorkspace: (email: string) => Promise<User>;
  signUp: (name: string, email: string, password: string) => Promise<User>;
  signInWithGoogle: () => Promise<User>;
  signOut: () => Promise<void>;
  updateProfile: (patch: { name: string }) => Promise<User>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    authService
      .getSession()
      .then((session) => {
        if (active) setUser(session);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return onUnauthorizedResponse(() => {
      clearWorkspaceCache();
      setUser(null);
    });
  }, []);

  const signIn = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const next = await authService.signIn(email, password, remember);
      setUser(next);
      return next;
    },
    [],
  );

  const signInDemo = useCallback(async () => {
    const next = await authService.signInDemo();
    clearWorkspaceCache();
    setUser(next);
    return next;
  }, []);

  const enterDemoWorkspace = useCallback(async (email: string) => {
    const next = await authService.enterDemoWorkspace(email);
    clearWorkspaceCache();
    setUser(next);
    return next;
  }, []);

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const next = await authService.signUp(name, email, password);
      setUser(next);
      return next;
    },
    [],
  );

  const signInWithGoogle = useCallback(async () => {
    const next = await authService.signInWithGoogle();
    setUser(next);
    return next;
  }, []);

  const signOut = useCallback(async () => {
    await authService.signOut();
    // Ending a session drops every in-memory secret from the preview vault.
    integrationService.clearVault();
    clearWorkspaceCache();
    setUser(null);
  }, []);

  const updateProfile = useCallback(
    async (patch: { name: string }) => {
      if (!user) throw new Error("Not signed in.");
      const next = await authService.updateProfile(user.id, patch);
      setUser(next);
      return next;
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      signIn,
      signInDemo,
      enterDemoWorkspace,
      signUp,
      signInWithGoogle,
      signOut,
      updateProfile,
    }),
    [user, loading, signIn, signInDemo, enterDemoWorkspace, signUp, signInWithGoogle, signOut, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return context;
}
