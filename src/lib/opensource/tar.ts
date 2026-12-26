import { gunzipSync } from "node:zlib";

/* ------------------------------------------------------------------ */
/* Minimal, read-only tar.gz reader for GitHub repository tarballs.    */
/* No files are written to disk. Everything stays inside the request.  */
/* ------------------------------------------------------------------ */

export type TarEntry = {
  path: string;
  data: Buffer;
  size: number;
};

export type TarLimits = {
  maxFiles: number;
  maxTotalBytes: number;
  maxFileBytes: number;
};

export type TarResult = {
  entries: TarEntry[];
  truncated: boolean;
  skippedByLimit: number;
  /** Total uncompressed bytes met during the scan. */
  scannedBytes: number;
};

function readString(buffer: Buffer, start: number, length: number): string {
  const slice = buffer.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString("utf8");
}

function readSize(buffer: Buffer, start: number): number {
  const first = buffer[start];
  if (first !== undefined && (first & 0x80) !== 0) {
    /* Base-256 size encoding. */
    let value = 0;
    for (let index = start + 1; index < start + 12; index += 1) {
      value = value * 256 + buffer[index];
    }
    return value;
  }
  const raw = readString(buffer, start, 12).trim();
  if (!raw) return 0;
  const parsed = parseInt(raw, 8);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizePath(raw: string): string | null {
  const cleaned = raw
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
  if (!cleaned) return null;
  const parts = cleaned.split("/").filter((part) => part && part !== ".");
  if (parts.some((part) => part === "..")) return null;
  return parts.join("/");
}

function parsePaxPath(data: Buffer): string | null {
  const text = data.toString("utf8");
  for (const line of text.split("\n")) {
    const match = /^\d+ path=(.*)$/.exec(line);
    if (match) return match[1];
  }
  return null;
}

/** Remove the single top-level folder GitHub adds to tarballs. */
function stripRoot(path: string, roots: Set<string>): string {
  const slash = path.indexOf("/");
  const head = slash === -1 ? path : path.slice(0, slash);
  roots.add(head);
  if (roots.size === 1 && slash !== -1) return path.slice(slash + 1);
  return path;
}

export function extractTarGz(
  gzBuffer: Buffer,
  limits: TarLimits,
  isWanted: (path: string) => boolean,
): TarResult {
  const tar = gunzipSync(gzBuffer, { maxOutputLength: 96 * 1024 * 1024 });
  const entries: TarEntry[] = [];
  const roots = new Set<string>();
  let offset = 0;
  let totalSaved = 0;
  let skippedByLimit = 0;
  let truncated = false;
  let nextName: string | null = null;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const rawName = readString(header, 0, 100);
    const size = readSize(header, 124);
    const type = String.fromCharCode(header[156] || 48);
    const prefix = readString(header, 345, 155);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) {
      truncated = true;
      break;
    }
    const data = tar.subarray(dataStart, dataEnd);
    offset = dataStart + Math.ceil(size / 512) * 512;

    if (type === "L") {
      nextName = readString(data, 0, data.length).replace(/\0+$/, "");
      continue;
    }
    if (type === "x") {
      const pax = parsePaxPath(data);
      if (pax) nextName = pax;
      continue;
    }
    if (type === "g") continue;

    const name = normalizePath(nextName ?? (prefix ? `${prefix}/${rawName}` : rawName));
    nextName = null;
    if (!name) continue;
    if (type !== "0" && type !== "7" && type !== "\0") continue;

    const path = stripRoot(name, roots);
    if (!path || path.endsWith("/")) continue;
    if (!isWanted(path)) continue;

    if (size > limits.maxFileBytes) {
      skippedByLimit += 1;
      continue;
    }
    if (entries.length >= limits.maxFiles) {
      skippedByLimit += 1;
      truncated = true;
      continue;
    }
    if (totalSaved + size > limits.maxTotalBytes) {
      skippedByLimit += 1;
      truncated = true;
      continue;
    }
    /* Copy because `tar` is a view into a larger buffer. */
    entries.push({ path, data: Buffer.from(data), size });
    totalSaved += size;
  }

  return {
    entries,
    truncated,
    skippedByLimit,
    scannedBytes: totalSaved,
  };
}

export function looksBinary(data: Buffer): boolean {
  const check = Math.min(data.length, 8000);
  for (let index = 0; index < check; index += 1) {
    if (data[index] === 0) return true;
  }
  return false;
}
