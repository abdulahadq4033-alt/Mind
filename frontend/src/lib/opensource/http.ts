import { NextResponse } from "next/server";
import { GitHubError } from "@/lib/opensource/github";
import type { ProjectProfile } from "@/lib/opensource/types";

export function oseError(cause: unknown) {
  if (cause instanceof GitHubError) {
    const status =
      cause.kind === "invalid"
        ? 400
        : cause.kind === "not-found"
          ? 404
          : cause.kind === "rate-limit"
            ? 429
            : cause.kind === "too-large"
              ? 413
              : 502;
    return NextResponse.json(
      { ok: false, message: cause.message, kind: cause.kind },
      { status },
    );
  }
  const message =
    cause instanceof Error && cause.message
      ? cause.message.slice(0, 240)
      : "The request could not be completed. Try again.";
  return NextResponse.json({ ok: false, message }, { status: 500 });
}

export function oseFail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

function stringList(value: unknown, limit: number, itemLimit = 180): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim().slice(0, itemLimit))
    .slice(0, limit);
}

export function normalizeProfile(raw: unknown): ProjectProfile {
  const data =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    id: typeof data.id === "string" ? data.id.slice(0, 80) : "project",
    name: typeof data.name === "string" ? data.name.slice(0, 120) : "Project",
    description: typeof data.description === "string" ? data.description.slice(0, 600) : "",
    technologies: stringList(data.technologies, 30, 80),
    signals: stringList(data.signals, 80, 80).map((entry) => entry.toLowerCase()),
    nodeNames: stringList(data.nodeNames, 120),
    endpoints: stringList(data.endpoints, 60),
    tables: stringList(data.tables, 60),
    existingPackages: stringList(data.existingPackages, 80),
    clusters: stringList(data.clusters, 40),
  };
}

export function normalizeSelectedIds(raw: unknown): string[] {
  return stringList(raw, 60, 220);
}
