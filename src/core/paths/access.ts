import {
  type AllowedPath,
  isWithinBoundary,
  normalizeForDisplay,
  resolvePathWithSymlinks,
} from "./path";

export type PathDecision =
  | { kind: "allow" }
  | { kind: "deny"; reason: string }
  | { kind: "ask"; absolutePath: string; displayPath: string };

export interface PathAccessState {
  cwd: string;
  mode: "allow" | "ask" | "block";
  allowedPaths: AllowedPath[]; // already resolved to absolute
  hasUI: boolean;
}

const PROCESS_DEVICE_PATHS = new Set([
  "/dev/stdin",
  "/dev/stdout",
  "/dev/stderr",
  "/dev/tty",
  "/dev/fd/0",
  "/dev/fd/1",
  "/dev/fd/2",
]);

export function isProcessDevicePath(absPath: string): boolean {
  return PROCESS_DEVICE_PATHS.has(absPath);
}

/**
 * Check if an absolute path is covered by the allowedPaths list.
 *
 * `directory` grants match the directory itself and any descendant (boundary
 * match). `file` grants match the exact path only.
 */
export function isPathAllowed(
  absPath: string,
  allowedPaths: AllowedPath[],
): boolean {
  const resolvedPath = resolvePathWithSymlinks(absPath);
  for (const entry of allowedPaths) {
    const allowedPath = resolvePathWithSymlinks(entry.path);
    if (entry.kind === "directory") {
      if (isWithinBoundary(resolvedPath, allowedPath)) return true;
    } else {
      if (resolvedPath === allowedPath) return true;
    }
  }
  return false;
}

export function checkPathAccess(
  absolutePath: string,
  displayPath: string,
  state: PathAccessState,
): PathDecision {
  if (state.mode === "allow") return { kind: "allow" };

  const resolvedPath = resolvePathWithSymlinks(absolutePath);
  const resolvedCwd = resolvePathWithSymlinks(state.cwd);

  if (isWithinBoundary(resolvedPath, resolvedCwd)) return { kind: "allow" };

  if (isPathAllowed(resolvedPath, state.allowedPaths)) return { kind: "allow" };

  if (state.mode === "block") {
    return {
      kind: "deny",
      reason: `Access to ${displayPath} is blocked (outside working directory).`,
    };
  }

  // mode === "ask"
  if (!state.hasUI) {
    return {
      kind: "deny",
      reason: `Access to ${displayPath} is blocked (outside working directory, no UI to confirm).`,
    };
  }

  return {
    kind: "ask",
    absolutePath: resolvedPath,
    displayPath: normalizeForDisplay(resolvedPath, resolvedCwd),
  };
}
