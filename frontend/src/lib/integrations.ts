export type IntegrationProviderId =
  | "supabase"
  | "openai"
  | "anthropic"
  | "gemini"
  | "groq"
  | "github"
  | "custom";

export type IntegrationScope =
  | { kind: "account" }
  | { kind: "project"; projectId: string };

export type IntegrationScopeKind = "account" | "project";

export type IntegrationField = {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  type: "text" | "url" | "password" | "select";
  placeholder?: string;
  helper?: string;
  options?: Array<{ value: string; label: string }>;
  defaultValue?: string;
  onlyWhen?: { field: string; equals: string[] };
};

export type IntegrationProvider = {
  id: IntegrationProviderId;
  name: string;
  category: string;
  description: string;
  note?: string;
  fields: IntegrationField[];
};

export const INTEGRATION_PROVIDERS: IntegrationProvider[] = [
  {
    id: "supabase",
    name: "Supabase",
    category: "Database",
    description: "Postgres database, auth, and storage for your project.",
    fields: [
      {
        key: "url",
        label: "Project URL",
        secret: false,
        required: true,
        type: "url",
        placeholder: "https://your-project.supabase.co",
        helper: "Find this in Supabase: Project Settings → API.",
      },
      {
        key: "anonKey",
        label: "Anon / public key",
        secret: false,
        required: true,
        type: "text",
        placeholder: "eyJhbGciOi...",
        helper:
          "Safe for the browser. Access is limited by row-level security.",
      },
      {
        key: "serviceRoleKey",
        label: "Service role key",
        secret: true,
        required: false,
        type: "password",
        placeholder: "Optional",
        helper:
          "Optional. Only needed for server-side admin tasks. It bypasses row-level security, so never expose it in a browser.",
      },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    category: "AI",
    description: "Models for generation, reasoning, and embeddings.",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        secret: true,
        required: true,
        type: "password",
        placeholder: "sk-...",
        helper: "Create a project key at platform.openai.com.",
      },
    ],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    category: "AI",
    description: "Claude models for long-context reasoning and coding.",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        secret: true,
        required: true,
        type: "password",
        placeholder: "sk-ant-...",
        helper: "Create a key in the Anthropic Console.",
      },
    ],
  },
  {
    id: "gemini",
    name: "Google AI / Gemini",
    category: "AI",
    description: "Gemini models through the Google AI API.",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        secret: true,
        required: true,
        type: "password",
        placeholder: "AIza...",
        helper: "Create a key in Google AI Studio.",
      },
    ],
  },
  {
    id: "groq",
    name: "Groq",
    category: "AI",
    description: "Fast inference for open-weight models.",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        secret: true,
        required: true,
        type: "password",
        placeholder: "gsk_...",
        helper: "Create a key in the Groq Cloud console.",
      },
    ],
  },
  {
    id: "github",
    name: "GitHub",
    category: "Source control",
    description: "Read repositories, issues, and pull requests.",
    note: "OAuth apps need a server-side callback, so they are not configured in this preview. Use a personal access token.",
    fields: [
      {
        key: "token",
        label: "Personal access token",
        secret: true,
        required: true,
        type: "password",
        placeholder: "github_pat_... or ghp_...",
        helper: "Use a fine-grained token with read access to the repositories you need.",
      },
    ],
  },
  {
    id: "custom",
    name: "Other / Custom API",
    category: "Custom",
    description: "Connect any HTTP endpoint with your own auth scheme.",
    note: "Connection test sends a GET request to the endpoint.",
    fields: [
      {
        key: "endpoint",
        label: "Endpoint URL",
        secret: false,
        required: true,
        type: "url",
        placeholder: "https://api.example.com/v1/health",
        helper: "Mind sends a GET request to this URL to test the connection.",
      },
      {
        key: "authType",
        label: "Authentication type",
        secret: false,
        required: true,
        type: "select",
        defaultValue: "bearer",
        options: [
          { value: "bearer", label: "Bearer token" },
          { value: "header", label: "Custom header" },
          { value: "basic", label: "Basic auth (username + password)" },
          { value: "query", label: "Query parameter" },
          { value: "none", label: "No auth" },
        ],
      },
      {
        key: "token",
        label: "Bearer token",
        secret: true,
        required: true,
        type: "password",
        placeholder: "Token",
        onlyWhen: { field: "authType", equals: ["bearer"] },
      },
      {
        key: "headerName",
        label: "Header name",
        secret: false,
        required: true,
        type: "text",
        placeholder: "X-API-Key",
        onlyWhen: { field: "authType", equals: ["header"] },
      },
      {
        key: "headerValue",
        label: "Header value",
        secret: true,
        required: true,
        type: "password",
        placeholder: "Value",
        onlyWhen: { field: "authType", equals: ["header"] },
      },
      {
        key: "username",
        label: "Username",
        secret: false,
        required: true,
        type: "text",
        placeholder: "Username",
        onlyWhen: { field: "authType", equals: ["basic"] },
      },
      {
        key: "password",
        label: "Password",
        secret: true,
        required: true,
        type: "password",
        placeholder: "Password",
        onlyWhen: { field: "authType", equals: ["basic"] },
      },
      {
        key: "queryParam",
        label: "Query parameter name",
        secret: false,
        required: true,
        type: "text",
        placeholder: "api_key",
        onlyWhen: { field: "authType", equals: ["query"] },
      },
      {
        key: "queryValue",
        label: "Query parameter value",
        secret: true,
        required: true,
        type: "password",
        placeholder: "Value",
        onlyWhen: { field: "authType", equals: ["query"] },
      },
    ],
  },
];

export const PROVIDER_MAP = new Map<IntegrationProviderId, IntegrationProvider>(
  INTEGRATION_PROVIDERS.map((provider) => [provider.id, provider]),
);

export function providerById(id: string): IntegrationProvider | undefined {
  return PROVIDER_MAP.get(id as IntegrationProviderId);
}

export type IntegrationState = "not_connected" | "connected" | "needs_key";

export type IntegrationTestResult = {
  ok: boolean;
  message: string;
  at: string;
};

export type IntegrationView = {
  providerId: IntegrationProviderId;
  scope: IntegrationScopeKind;
  state: IntegrationState;
  hasMetadata: boolean;
  publicValues: Record<string, string>;
  maskedSecrets: Record<string, string>;
  lastVerifiedAt: string | null;
  lastTest: IntegrationTestResult | null;
  updatedAt: string | null;
};

export type ResolutionMode = "project" | "account" | "none";

export type EffectiveIntegration = {
  mode: ResolutionMode;
  view: IntegrationView;
};

export class IntegrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrationError";
  }
}

type StoredConnection = {
  publicValues: Record<string, string>;
  secretKeys: string[];
  maskedSecrets: Record<string, string>;
  lastVerifiedAt: string | null;
  lastTest: IntegrationTestResult | null;
  updatedAt: string;
};

type IntegrationStore = Record<
  string,
  Record<string, Record<string, StoredConnection>>
>;

const META_KEY = "mind.preview.integrations.v1";

/**
 * Browser preview vault. Secrets live only in this module's memory. They are
 * never written to localStorage or sessionStorage and are cleared on reload.
 *
 * Production boundary: replace these functions with a server-side vault that
 * encrypts credentials at rest and scopes each record to userId + scope. The
 * UI only ever receives masked values.
 */
const secretVault = new Map<string, Record<string, string>>();

function hasStorage(): boolean {
  return typeof window !== "undefined";
}

function readStore(): IntegrationStore {
  if (!hasStorage()) return {};
  try {
    const raw = window.localStorage.getItem(META_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as IntegrationStore) : {};
  } catch {
    return {};
  }
}

function writeStore(store: IntegrationStore) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(store));
  } catch {
    throw new IntegrationError(
      "This browser blocked local storage. Connection details cannot be saved.",
    );
  }
}

function scopeKey(scope: IntegrationScope): string {
  return scope.kind === "account" ? "account" : `project:${scope.projectId}`;
}

function vaultKey(
  userId: string,
  scope: IntegrationScope,
  providerId: IntegrationProviderId,
): string {
  return `${userId}|${scopeKey(scope)}|${providerId}`;
}

function readConnection(
  store: IntegrationStore,
  userId: string,
  scope: IntegrationScope,
  providerId: IntegrationProviderId,
): StoredConnection | null {
  return store[userId]?.[scopeKey(scope)]?.[providerId] ?? null;
}

function writeConnection(
  store: IntegrationStore,
  userId: string,
  scope: IntegrationScope,
  providerId: IntegrationProviderId,
  connection: StoredConnection | null,
) {
  if (!store[userId]) store[userId] = {};
  const key = scopeKey(scope);
  if (!store[userId][key]) store[userId][key] = {};
  if (connection === null) {
    delete store[userId][key][providerId];
    if (Object.keys(store[userId][key]).length === 0) {
      delete store[userId][key];
    }
    if (Object.keys(store[userId]).length === 0) {
      delete store[userId];
    }
  } else {
    store[userId][key][providerId] = connection;
  }
  writeStore(store);
}

function maskSecret(value: string): string {
  const last = value.slice(-4);
  return `••••••••${value.length > 4 ? last : ""}`;
}

export function activeFields(
  provider: IntegrationProvider,
  values: Record<string, string>,
): IntegrationField[] {
  return provider.fields.filter(
    (field) =>
      !field.onlyWhen ||
      field.onlyWhen.equals.includes(values[field.onlyWhen.field] ?? ""),
  );
}

function publicValuesFor(
  provider: IntegrationProvider,
  stored: StoredConnection | null,
): Record<string, string> {
  const values: Record<string, string> = {};
  provider.fields.forEach((field) => {
    if (field.secret) return;
    if (field.type === "select" && field.defaultValue) {
      values[field.key] = field.defaultValue;
    } else {
      values[field.key] = "";
    }
    if (stored && typeof stored.publicValues[field.key] === "string") {
      values[field.key] = stored.publicValues[field.key];
    }
  });
  return values;
}

function computeView(
  provider: IntegrationProvider,
  scope: IntegrationScopeKind,
  stored: StoredConnection | null,
  vault: Record<string, string> | undefined,
): IntegrationView {
  const publicValues = publicValuesFor(provider, stored);
  const fields = activeFields(provider, publicValues);
  const maskedSecrets: Record<string, string> = {};
  fields.forEach((field) => {
    if (!field.secret) return;
    const hasLive = Boolean(vault && vault[field.key]);
    const wasSaved = Boolean(stored?.secretKeys.includes(field.key));
    if (hasLive) {
      maskedSecrets[field.key] = maskSecret(vault![field.key]);
    } else if (wasSaved && stored?.maskedSecrets[field.key]) {
      maskedSecrets[field.key] = stored.maskedSecrets[field.key];
    }
  });

  let state: IntegrationState = "not_connected";
  if (stored) {
    const requiredOk = fields.every((field) => {
      if (!field.required) return true;
      if (field.secret) return Boolean(vault && vault[field.key]);
      return Boolean(publicValues[field.key]?.trim());
    });
    // A saved secret missing from the preview vault after a reload must not
    // show as connected. Ask for the secret again.
    const missingSaved = fields.some(
      (field) =>
        field.secret &&
        stored.secretKeys.includes(field.key) &&
        !(vault && vault[field.key]),
    );
    state = requiredOk && !missingSaved ? "connected" : "needs_key";
  }

  return {
    providerId: provider.id,
    scope,
    state,
    hasMetadata: Boolean(stored),
    publicValues,
    maskedSecrets,
    lastVerifiedAt: stored?.lastVerifiedAt ?? null,
    lastTest: stored?.lastTest ?? null,
    updatedAt: stored?.updatedAt ?? null,
  };
}

function emptyView(
  provider: IntegrationProvider,
  scope: IntegrationScopeKind,
): IntegrationView {
  return computeView(provider, scope, null, undefined);
}

function validateDraft(
  provider: IntegrationProvider,
  values: Record<string, string>,
  existing: Record<string, string> | undefined,
  requireSecrets: boolean,
): { publicValues: Record<string, string>; secretValues: Record<string, string> } {
  const publicValues: Record<string, string> = {};
  provider.fields.forEach((field) => {
    if (field.secret) return;
    const fallback =
      field.type === "select" && field.defaultValue ? field.defaultValue : "";
    publicValues[field.key] = (values[field.key] ?? fallback).trim();
  });
  const fields = activeFields(provider, publicValues);
  const secretValues: Record<string, string> = {};
  for (const field of fields) {
    if (!field.secret) {
      if (field.required && !publicValues[field.key]) {
        throw new IntegrationError(`Enter ${field.label.toLowerCase()}.`);
      }
      if (
        field.type === "url" &&
        publicValues[field.key] &&
        !/^https?:\/\/[^\s]+$/i.test(publicValues[field.key])
      ) {
        throw new IntegrationError(
          `${field.label} must start with http:// or https://.`,
        );
      }
      continue;
    }
    const draft = (values[field.key] ?? "").trim();
    const saved = existing?.[field.key];
    if (draft) {
      secretValues[field.key] = draft;
    } else if (saved) {
      secretValues[field.key] = saved;
    } else if (field.required && requireSecrets) {
      throw new IntegrationError(`Enter ${field.label.toLowerCase()}.`);
    }
  }
  return { publicValues, secretValues };
}

export const integrationService = {
  /** Replace this adapter with server-side storage; the UI contract stays. */
  storageMode: "memory" as "memory" | "server",

  async list(userId: string, scope: IntegrationScope): Promise<Record<IntegrationProviderId, IntegrationView>> {
    const store = readStore();
    const result = {} as Record<IntegrationProviderId, IntegrationView>;
    INTEGRATION_PROVIDERS.forEach((provider) => {
      const stored = readConnection(store, userId, scope, provider.id);
      const vault = secretVault.get(vaultKey(userId, scope, provider.id));
      result[provider.id] = computeView(provider, scope.kind, stored, vault);
    });
    return result;
  },

  async resolveForProject(
    userId: string,
    projectId: string,
  ): Promise<Record<IntegrationProviderId, EffectiveIntegration>> {
    const [projectViews, accountViews] = await Promise.all([
      this.list(userId, { kind: "project", projectId }),
      this.list(userId, { kind: "account" }),
    ]);
    const result = {} as Record<IntegrationProviderId, EffectiveIntegration>;
    INTEGRATION_PROVIDERS.forEach((provider) => {
      const projectView = projectViews[provider.id];
      const accountView = accountViews[provider.id];
      if (projectView.hasMetadata) {
        result[provider.id] = { mode: "project", view: projectView };
      } else if (accountView.hasMetadata) {
        result[provider.id] = { mode: "account", view: accountView };
      } else {
        result[provider.id] = {
          mode: "none",
          view: emptyView(provider, "account"),
        };
      }
    });
    return result;
  },

  async saveConfiguration(
    userId: string,
    scope: IntegrationScope,
    providerId: IntegrationProviderId,
    values: Record<string, string>,
  ): Promise<IntegrationView> {
    const provider = PROVIDER_MAP.get(providerId);
    if (!provider) throw new IntegrationError("Unknown provider.");
    const store = readStore();
    const existing = readConnection(store, userId, scope, providerId);
    const key = vaultKey(userId, scope, providerId);
    const existingVault = secretVault.get(key);
    const { publicValues, secretValues } = validateDraft(
      provider,
      values,
      existingVault,
      true,
    );
    const fields = activeFields(provider, publicValues);

    // Keep only secrets that still apply to the active auth scheme.
    const storedSecrets: Record<string, string> = {};
    fields.forEach((field) => {
      if (field.secret && secretValues[field.key]) {
        storedSecrets[field.key] = secretValues[field.key];
      }
    });
    if (Object.keys(storedSecrets).length > 0) {
      secretVault.set(key, storedSecrets);
    } else {
      secretVault.delete(key);
    }

    const changed =
      !existing ||
      JSON.stringify(existing.publicValues) !== JSON.stringify(publicValues) ||
      fields.some(
        (field) =>
          field.secret &&
          Boolean((values[field.key] ?? "").trim()) &&
          existingVault?.[field.key] !== (values[field.key] ?? "").trim(),
      );

    const maskedSecrets: Record<string, string> = {};
    Object.entries(storedSecrets).forEach(([fieldKey, value]) => {
      maskedSecrets[fieldKey] = maskSecret(value);
    });

    const next: StoredConnection = {
      publicValues,
      secretKeys: Object.keys(storedSecrets),
      maskedSecrets,
      lastVerifiedAt: changed ? null : existing?.lastVerifiedAt ?? null,
      lastTest: changed ? null : existing?.lastTest ?? null,
      updatedAt: new Date().toISOString(),
    };
    writeConnection(store, userId, scope, providerId, next);
    return computeView(provider, scope.kind, next, secretVault.get(key));
  },

  async removeSecret(
    userId: string,
    scope: IntegrationScope,
    providerId: IntegrationProviderId,
    fieldKey: string,
  ): Promise<void> {
    const key = vaultKey(userId, scope, providerId);
    const vault = secretVault.get(key);
    if (vault) {
      delete vault[fieldKey];
      if (Object.keys(vault).length === 0) secretVault.delete(key);
    }
    const store = readStore();
    const existing = readConnection(store, userId, scope, providerId);
    if (!existing) return;
    const next: StoredConnection = {
      ...existing,
      secretKeys: existing.secretKeys.filter((entry) => entry !== fieldKey),
      maskedSecrets: Object.fromEntries(
        Object.entries(existing.maskedSecrets).filter(([entry]) => entry !== fieldKey),
      ),
      lastVerifiedAt: null,
      lastTest: null,
      updatedAt: new Date().toISOString(),
    };
    writeConnection(store, userId, scope, providerId, next);
  },

  async disconnect(
    userId: string,
    scope: IntegrationScope,
    providerId: IntegrationProviderId,
  ): Promise<void> {
    secretVault.delete(vaultKey(userId, scope, providerId));
    const store = readStore();
    writeConnection(store, userId, scope, providerId, null);
  },

  async testConnection(
    userId: string,
    scope: IntegrationScope,
    providerId: IntegrationProviderId,
    draftValues?: Record<string, string>,
  ): Promise<IntegrationTestResult> {
    const provider = PROVIDER_MAP.get(providerId);
    if (!provider) throw new IntegrationError("Unknown provider.");
    const store = readStore();
    const existing = readConnection(store, userId, scope, providerId);
    const existingVault = secretVault.get(vaultKey(userId, scope, providerId));

    let payload: {
      publicValues: Record<string, string>;
      secretValues: Record<string, string>;
    };
    if (draftValues) {
      const { publicValues, secretValues } = validateDraft(
        provider,
        draftValues,
        existingVault,
        true,
      );
      payload = { publicValues, secretValues };
    } else {
      if (!existing) {
        throw new IntegrationError("Save the configuration before testing.");
      }
      const publicValues = publicValuesFor(provider, existing);
      const fields = activeFields(provider, publicValues);
      const secretValues: Record<string, string> = {};
      fields.forEach((field) => {
        if (!field.secret) return;
        const value = existingVault?.[field.key];
        if (value) secretValues[field.key] = value;
        else if (field.required) {
          throw new IntegrationError(
            `Re-enter ${field.label.toLowerCase()}. The preview vault clears secrets on reload.`,
          );
        }
      });
      payload = { publicValues, secretValues };
    }

    let result: { ok: boolean; message: string };
    try {
      const response = await fetch("/api/integrations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId, ...payload }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; error?: string }
        | null;
      if (!response.ok || !data) {
        result = {
          ok: false,
          message:
            data?.message ??
            data?.error ??
            "The connection test could not run. Try again.",
        };
      } else {
        result = {
          ok: Boolean(data.ok),
          message: data.message ?? (data.ok ? "Connection verified." : "Connection failed."),
        };
      }
    } catch {
      result = {
        ok: false,
        message: "Could not reach the test endpoint. Check your network.",
      };
    }

    const tested: IntegrationTestResult = {
      ...result,
      at: new Date().toISOString(),
    };

    if (existing) {
      const next: StoredConnection = {
        ...existing,
        lastTest: tested,
        lastVerifiedAt: tested.ok ? tested.at : existing.lastVerifiedAt,
      };
      writeConnection(store, userId, scope, providerId, next);
    }
    return tested;
  },

  /** Forget all in-memory secrets (used when a session ends). */
  clearVault() {
    secretVault.clear();
  },
};
