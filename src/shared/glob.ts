import { existsSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, matchesGlob, parse } from "node:path";

const TIMEOUT_MS = 2000;
const LIST_DEPTH = 3;

async function readEntries(directory: string) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

export function hasGlobChars(s: string): boolean {
  return /[*?[\]]/.test(s);
}

export function globNamesFile(glob: string): boolean {
  return /\w/.test(glob.replace(/\[[^\]]*\]/g, ""));
}

export function globMatchesDotfiles(name: string, glob: string): boolean {
  return matchesGlob(`_${name}`, `_${glob}`);
}

async function expandSegment(
  directory: string,
  segment: string,
): Promise<string[]> {
  if (!hasGlobChars(segment)) return [join(directory, segment)];
  const entries = await readEntries(directory);
  return entries
    .filter((entry) => matchesGlob(entry.name, segment))
    .map((entry) => join(directory, entry.name));
}

export async function expandGlob(glob: string, cwd: string): Promise<string[]> {
  const deadline = Date.now() + TIMEOUT_MS;
  const { root } = parse(glob);
  let paths = [root || cwd];
  for (const segment of glob.slice(root.length).split("/").filter(Boolean)) {
    const expanded: string[] = [];
    for (const path of paths) {
      if (Date.now() > deadline) return [];
      const matches = await expandSegment(path, segment);
      expanded.push(...matches);
    }
    paths = expanded;
  }
  const existing = paths.filter((path) => existsSync(path));
  if (!glob.endsWith("/")) return existing;
  return existing.filter((path) => statSync(path).isDirectory());
}

export async function listFiles(cwd: string): Promise<string[]> {
  const deadline = Date.now() + TIMEOUT_MS;
  const files: string[] = [];
  let directories = [cwd];
  for (let depth = 0; depth < LIST_DEPTH; depth++) {
    const nested: string[] = [];
    for (const directory of directories) {
      if (Date.now() > deadline) return files;
      for (const entry of await readEntries(directory)) {
        const path = join(directory, entry.name);
        (entry.isDirectory() ? nested : files).push(path);
      }
    }
    directories = nested;
  }
  return files;
}
