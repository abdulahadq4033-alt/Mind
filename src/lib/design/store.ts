import { promises as fs } from "node:fs";
import path from "node:path";
import type { DesignRecord, DesignSummary } from "@/lib/design/types";

/* ------------------------------------------------------------------ */
/* Project-scoped design persistence.                                  */
/* Records are stored as JSON files on the server under .data/designs, */
/* one file per design, with the project id and owner id inside. An    */
/* in-memory fallback keeps the service usable when the filesystem is  */
/* read-only. Records are filtered by project AND owner on every read. */
/* ------------------------------------------------------------------ */

const DATA_DIR = process.env.MIND_DATA_DIR || path.join(process.cwd(), ".data", "designs");
const holder = globalThis as unknown as { __mindDesignMemory?: Map<string, DesignRecord> };

function memory(): Map<string, DesignRecord> {
  if (!holder.__mindDesignMemory) holder.__mindDesignMemory = new Map();
  return holder.__mindDesignMemory;
}

function safeId(id: string): string | null {
  return /^dsn-[a-z0-9-]{4,60}$/i.test(id) ? id : null;
}

function fileFor(id: string): string {
  return path.join(DATA_DIR, `${id}.json`);
}

export function assetDir(id: string): string {
  return path.join(DATA_DIR, "assets", id);
}

export function assetFile(id: string, name: string): string | null {
  const cleanId = safeId(id);
  if (!cleanId) return null;
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(name) || name.includes("..")) return null;
  return path.join(assetDir(cleanId), name);
}

export async function saveDesign(record: DesignRecord): Promise<void> {
  const id = safeId(record.id);
  if (!id) throw new Error("Invalid design id.");
  memory().set(id, record);
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(fileFor(id), JSON.stringify(record), "utf8");
  } catch {
    /* Read-only filesystem: the in-memory copy still serves this process. */
  }
}

export async function saveAsset(id: string, name: string, data: Buffer): Promise<void> {
  const file = assetFile(id, name);
  if (!file) throw new Error("Invalid asset name.");
  try {
    await fs.mkdir(assetDir(id), { recursive: true });
    await fs.writeFile(file, data);
  } catch {
    /* Assets stay only in the design preview for this process. */
  }
}

export async function readAsset(id: string, name: string): Promise<Buffer | null> {
  const file = assetFile(id, name);
  if (!file) return null;
  try {
    return await fs.readFile(file);
  } catch {
    return null;
  }
}

async function readAll(): Promise<DesignRecord[]> {
  const merged = new Map<string, DesignRecord>();
  try {
    const names = await fs.readdir(DATA_DIR);
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const raw = await fs.readFile(path.join(DATA_DIR, name), "utf8");
        const parsed = JSON.parse(raw) as DesignRecord;
        if (parsed && typeof parsed.id === "string") merged.set(parsed.id, parsed);
      } catch {
        /* Skip a damaged record and keep the rest readable. */
      }
    }
  } catch {
    /* No directory yet. */
  }
  for (const [id, record] of memory()) {
    if (!merged.has(id)) merged.set(id, record);
  }
  return Array.from(merged.values());
}

export async function getDesignForProject(
  id: string,
  projectId: string,
  userId: string,
): Promise<DesignRecord | null> {
  const cleanId = safeId(id);
  if (!cleanId) return null;
  let record: DesignRecord | null = null;
  try {
    const raw = await fs.readFile(fileFor(cleanId), "utf8");
    record = JSON.parse(raw) as DesignRecord;
  } catch {
    record = memory().get(cleanId) ?? null;
  }
  if (!record) return null;
  /* Project isolation: a design is only readable through its own project and owner. */
  if (record.projectId !== projectId || record.userId !== userId) return null;
  return record;
}

export async function listDesigns(
  projectId: string,
  userId: string,
): Promise<DesignSummary[]> {
  const all = await readAll();
  return all
    .filter((record) => record.projectId === projectId && record.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map(toSummary);
}

export async function deleteDesign(
  id: string,
  projectId: string,
  userId: string,
): Promise<DesignRecord | null> {
  const record = await getDesignForProject(id, projectId, userId);
  if (!record) return null;
  memory().delete(record.id);
  try {
    await fs.rm(fileFor(record.id), { force: true });
    await fs.rm(assetDir(record.id), { recursive: true, force: true });
  } catch {
    /* Nothing else to remove. */
  }
  return record;
}

export function toSummary(record: DesignRecord): DesignSummary {
  return {
    id: record.id,
    projectId: record.projectId,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    archived: record.archived,
    status: record.status,
    kind: record.source.kind,
    sourceLabel: record.source.label,
    framework: record.spec.requirements.framework,
    license: {
      spdx: record.source.license.spdx,
      name: record.source.license.name,
      state: record.source.license.state,
    },
    integrationStatus: record.integrationStatus,
    previewKind: record.preview.kind,
    assetUrl:
      record.preview.kind === "image"
        ? `/api/designs/asset?id=${encodeURIComponent(record.id)}&projectId=${encodeURIComponent(record.projectId)}&userId=${encodeURIComponent(record.userId)}&name=${encodeURIComponent(record.preview.imageName)}`
        : undefined,
    componentCount: record.spec.components.length,
    pageCount: record.spec.pages.length,
    overallConfidence: record.spec.confidence.overall,
  };
}
