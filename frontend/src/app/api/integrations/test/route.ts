import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TestResult = {
  ok: boolean;
  message: string;
};

const TIMEOUT_MS = 9000;

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

async function request(
  url: string,
  init: RequestInit,
): Promise<{ response: Response } | { error: string }> {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { response };
  } catch (cause) {
    if (
      cause instanceof Error &&
      (cause.name === "TimeoutError" || cause.name === "AbortError")
    ) {
      return { error: "The provider did not respond within 9 seconds." };
    }
    return {
      error: "Could not reach the provider. Check the network or the endpoint URL.",
    };
  }
}

function statusMessage(label: string, response: Response): string {
  if (response.ok) return `${label} accepted the credentials.`;
  if (response.status === 401 || response.status === 403) {
    return `${label} rejected the credentials (HTTP ${response.status}).`;
  }
  if (response.status === 404) {
    return `${label} returned HTTP 404. Check the URL and permissions.`;
  }
  if (response.status === 429) {
    return `${label} returned HTTP 429 (rate limited). Try again shortly.`;
  }
  return `${label} returned HTTP ${response.status}.`;
}

async function runTest(
  providerId: string,
  publicValues: Record<string, string>,
  secretValues: Record<string, string>,
): Promise<TestResult> {
  const pub = (key: string) => (publicValues[key] ?? "").trim();
  const sec = (key: string) => (secretValues[key] ?? "").trim();

  switch (providerId) {
    case "supabase": {
      const base = pub("url").replace(/\/+$/, "");
      if (!isHttpUrl(base)) {
        return { ok: false, message: "Enter a valid Supabase project URL." };
      }
      const key = pub("anonKey") || sec("serviceRoleKey");
      if (!key) {
        return { ok: false, message: "Enter the anon / public key." };
      }
      const outcome = await request(`${base}/rest/v1/?apikey=${encodeURIComponent(key)}`, {
        method: "GET",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
      });
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: statusMessage("Supabase", outcome.response),
      };
    }
    case "openai": {
      const token = sec("apiKey");
      if (!token) return { ok: false, message: "Enter the OpenAI API key." };
      const outcome = await request("https://api.openai.com/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: statusMessage("OpenAI", outcome.response),
      };
    }
    case "anthropic": {
      const token = sec("apiKey");
      if (!token) return { ok: false, message: "Enter the Anthropic API key." };
      const outcome = await request("https://api.anthropic.com/v1/models", {
        method: "GET",
        headers: {
          "x-api-key": token,
          "anthropic-version": "2023-06-01",
        },
      });
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: statusMessage("Anthropic", outcome.response),
      };
    }
    case "gemini": {
      const token = sec("apiKey");
      if (!token) return { ok: false, message: "Enter the Google AI API key." };
      const outcome = await request(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(token)}`,
        { method: "GET" },
      );
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: statusMessage("Google AI", outcome.response),
      };
    }
    case "groq": {
      const token = sec("apiKey");
      if (!token) return { ok: false, message: "Enter the Groq API key." };
      const outcome = await request("https://api.groq.com/openai/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: statusMessage("Groq", outcome.response),
      };
    }
    case "github": {
      const token = sec("token");
      if (!token) return { ok: false, message: "Enter the GitHub personal access token." };
      const outcome = await request("https://api.github.com/user", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "mind-preview",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      });
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: statusMessage("GitHub", outcome.response),
      };
    }
    case "custom": {
      const endpoint = pub("endpoint");
      if (!isHttpUrl(endpoint)) {
        return { ok: false, message: "Enter a valid endpoint URL." };
      }
      const authType = pub("authType") || "bearer";
      const headers: Record<string, string> = {};
      let url = endpoint;
      if (authType === "bearer") {
        const token = sec("token");
        if (!token) return { ok: false, message: "Enter the bearer token." };
        headers.Authorization = `Bearer ${token}`;
      } else if (authType === "header") {
        const name = pub("headerName");
        const value = sec("headerValue");
        if (!name || !value) {
          return { ok: false, message: "Enter the header name and value." };
        }
        if (!/^[A-Za-z0-9-]+$/.test(name)) {
          return { ok: false, message: "Header names may only use letters, numbers, and hyphens." };
        }
        headers[name] = value;
      } else if (authType === "basic") {
        const username = pub("username");
        const password = sec("password");
        if (!username || !password) {
          return { ok: false, message: "Enter the username and password." };
        }
        headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
      } else if (authType === "query") {
        const name = pub("queryParam");
        const value = sec("queryValue");
        if (!name || !value) {
          return { ok: false, message: "Enter the query parameter name and value." };
        }
        try {
          const parsed = new URL(endpoint);
          parsed.searchParams.set(name, value);
          url = parsed.toString();
        } catch {
          return { ok: false, message: "Enter a valid endpoint URL." };
        }
      }
      const outcome = await request(url, { method: "GET", headers });
      if ("error" in outcome) return { ok: false, message: outcome.error };
      return {
        ok: outcome.response.ok,
        message: outcome.response.ok
          ? `Endpoint responded with HTTP ${outcome.response.status}.`
          : `Endpoint returned HTTP ${outcome.response.status}.`,
      };
    }
    default:
      return { ok: false, message: "Unknown provider." };
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request body.");
  }
  if (!body || typeof body !== "object") {
    return fail("Invalid request body.");
  }
  const data = body as {
    providerId?: unknown;
    publicValues?: unknown;
    secretValues?: unknown;
  };
  if (typeof data.providerId !== "string") {
    return fail("Provider is required.");
  }
  if (
    !data.publicValues ||
    typeof data.publicValues !== "object" ||
    Array.isArray(data.publicValues) ||
    !data.secretValues ||
    typeof data.secretValues !== "object" ||
    Array.isArray(data.secretValues)
  ) {
    return fail("Credentials are missing.");
  }
  const publicValues = Object.fromEntries(
    Object.entries(data.publicValues as Record<string, unknown>)
      .filter(([, value]) => typeof value === "string")
      .map(([key, value]) => [key, value as string]),
  );
  const secretValues = Object.fromEntries(
    Object.entries(data.secretValues as Record<string, unknown>)
      .filter(([, value]) => typeof value === "string")
      .map(([key, value]) => [key, value as string]),
  );

  const result = await runTest(data.providerId, publicValues, secretValues);
  // Never log the request body or credentials.
  return NextResponse.json(result);
}
