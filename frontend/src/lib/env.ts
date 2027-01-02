export type FrontendEnv = {
  apiUrl: string;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
};

const DEFAULT_API_URL = "http://127.0.0.1:8000";

function normalizeHttpUrl(value: string | undefined, name: string): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    throw new Error(`${name} must start with http:// or https://.`);
  }
  return trimmed.replace(/\/+$/, "");
}

export function getFrontendEnv(): FrontendEnv {
  const apiUrl =
    normalizeHttpUrl(process.env.NEXT_PUBLIC_API_URL, "NEXT_PUBLIC_API_URL") ??
    normalizeHttpUrl(process.env.NEXT_PUBLIC_API_BASE_URL, "NEXT_PUBLIC_API_BASE_URL") ??
    DEFAULT_API_URL;

  const supabaseUrl = normalizeHttpUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    "NEXT_PUBLIC_SUPABASE_URL",
  );
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || null;

  return {
    apiUrl,
    supabaseUrl,
    supabaseAnonKey,
  };
}
