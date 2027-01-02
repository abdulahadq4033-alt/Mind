import { getFrontendEnv } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly isNetworkError: boolean;
  readonly details?: unknown;

  constructor(
    message: string,
    options: {
      status: number;
      code?: string;
      isNetworkError?: boolean;
      details?: unknown;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code ?? "api_error";
    this.isNetworkError = options.isNetworkError ?? false;
    this.details = options.details;
  }
}

export interface ApiRequestOptions<TBody = unknown> {
  method?: HttpMethod;
  body?: TBody;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  retries?: number;
  skipAuthRedirect?: boolean;
}

export interface HealthStatus {
  status: string;
  environment: string;
}

export function getApiBaseUrl(): string {
  const configured = getFrontendEnv().apiUrl;
  if (typeof window !== "undefined") {
    try {
      const target = new URL(configured);
      const isLocalBackend =
        target.hostname === "127.0.0.1" || target.hostname === "localhost";
      if (isLocalBackend) {
        return "";
      }
    } catch {
      /* Fall back to configured URL. */
    }
  }
  return configured;
}

type UnauthorizedHandler = () => void;
const unauthorizedHandlers = new Set<UnauthorizedHandler>();

export function onUnauthorizedResponse(handler: UnauthorizedHandler): () => void {
  unauthorizedHandlers.add(handler);
  return () => {
    unauthorizedHandlers.delete(handler);
  };
}

function notifyUnauthorized(): void {
  for (const handler of unauthorizedHandlers) {
    try {
      handler();
    } catch {
      // Ignore listener errors during auth state cleanup.
    }
  }
}

function normalizeErrorPayload(
  status: number,
  payload: unknown,
): { message: string; code: string; details?: unknown } {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (typeof record.detail === "string" && record.detail.trim()) {
      return {
        message: record.detail,
        code: typeof record.code === "string" ? record.code : `http_${status}`,
        details: payload,
      };
    }
    if (record.error && typeof record.error === "object") {
      const err = record.error as Record<string, unknown>;
      return {
        message:
          typeof err.message === "string" && err.message.trim()
            ? err.message
            : `Request failed with status ${status}`,
        code: typeof err.code === "string" ? err.code : `http_${status}`,
        details: err.details ?? payload,
      };
    }
    if (typeof record.message === "string" && record.message.trim()) {
      return {
        message: record.message,
        code: typeof record.code === "string" ? record.code : `http_${status}`,
        details: payload,
      };
    }
  }
  return {
    message: `Request failed with status ${status}.`,
    code: `http_${status}`,
    details: payload,
  };
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
    }
  });
}

function getCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

export async function apiRequest<TResponse, TBody = unknown>(
  path: string,
  options: ApiRequestOptions<TBody> = {},
): Promise<TResponse> {
  const method = options.method ?? "GET";
  const maxRetries = options.retries ?? (method === "GET" ? 1 : 0);
  const url = `${getApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers ?? {}),
  };

  if (method !== "GET" && !headers["X-CSRF-Token"]) {
    const csrfToken = getCookieValue("mind_csrf");
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }

  if (!headers["Authorization"] && typeof window !== "undefined") {
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      if (data.session?.access_token) {
        headers["Authorization"] = `Bearer ${data.session.access_token}`;
      }
    }
  }

  let bodyPayload: BodyInit | undefined;
  if (options.body !== undefined) {
    if (typeof FormData !== "undefined" && options.body instanceof FormData) {
      bodyPayload = options.body;
    } else {
      headers["Content-Type"] = "application/json";
      bodyPayload = JSON.stringify(options.body);
    }
  }

  let attempt = 0;
  while (true) {
    try {
      const response = await fetch(url, {
        method,
        headers,
        body: bodyPayload,
        credentials: "include",
        cache: "no-store",
        signal: options.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";
      const isJson = contentType.includes("application/json");
      const parsedBody: unknown =
        response.status === 204
          ? undefined
          : isJson
            ? await response.json().catch(() => undefined)
            : await response.text().catch(() => undefined);

      if (!response.ok) {
        if (response.status === 401 && !options.skipAuthRedirect) {
          notifyUnauthorized();
        }
        const normalized = normalizeErrorPayload(response.status, parsedBody);
        const error = new ApiError(normalized.message, {
          status: response.status,
          code: normalized.code,
          details: normalized.details,
        });
        if (method === "GET" && response.status >= 500 && attempt < maxRetries) {
          attempt += 1;
          await sleep(250 * attempt, options.signal);
          continue;
        }
        throw error;
      }

      return parsedBody as TResponse;
    } catch (cause) {
      if (cause instanceof ApiError) {
        throw cause;
      }
      if (cause instanceof DOMException && cause.name === "AbortError") {
        throw cause;
      }
      if (method === "GET" && attempt < maxRetries) {
        attempt += 1;
        await sleep(250 * attempt, options.signal);
        continue;
      }
      throw new ApiError(
        `Cannot reach Mind backend at ${getApiBaseUrl() || "the local API proxy"}. Ensure FastAPI is running.`,
        {
          status: 0,
          code: "backend_unreachable",
          isNetworkError: true,
          details: cause instanceof Error ? cause.message : String(cause),
        },
      );
    }
  }
}

export async function checkBackendHealth(signal?: AbortSignal): Promise<HealthStatus> {
  return apiRequest<HealthStatus>("/health", {
    method: "GET",
    signal,
    retries: 0,
    skipAuthRedirect: true,
  });
}
