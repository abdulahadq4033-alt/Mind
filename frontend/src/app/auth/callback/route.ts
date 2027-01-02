import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function safeRedirectPath(nextParam: string | null): string {
  if (!nextParam || !nextParam.startsWith("/") || nextParam.startsWith("//")) {
    return "/app";
  }
  return nextParam;
}

function resolveBrowserOrigin(request: Request, requestUrl: URL): string {
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    return configuredSiteUrl.replace(/\/+$/, "");
  }

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = forwardedHost || request.headers.get("host")?.trim();
  const protoHeader = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = protoHeader ? `${protoHeader}:` : requestUrl.protocol;

  if (hostHeader) {
    const normalizedHost = hostHeader.replace(/^0\.0\.0\.0(?=:|$)/, "localhost");
    return `${protocol}//${normalizedHost}`;
  }

  const fallbackOrigin = requestUrl.origin.replace(
    /^(https?:\/\/)0\.0\.0\.0(?=:|$)/,
    "$1localhost",
  );
  return fallbackOrigin;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = resolveBrowserOrigin(request, url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");
  const nextPath = safeRedirectPath(url.searchParams.get("next"));

  if (error) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set(
      "error",
      errorDescription || "Google sign-in was cancelled or denied.",
    );
    return NextResponse.redirect(loginUrl);
  }

  if (!code) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", "Missing OAuth authorization code.");
    return NextResponse.redirect(loginUrl);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set(
      "error",
      "Supabase Auth is not configured on this server.",
    );
    return NextResponse.redirect(loginUrl);
  }

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set(
      "error",
      exchangeError.message || "Could not complete Google sign-in.",
    );
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.redirect(new URL(nextPath, origin));
}
