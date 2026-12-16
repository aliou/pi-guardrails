import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { Action, Rule } from "../../src/core";
import { expandHomePath, resolvePathWithSymlinks } from "../../src/core/paths";
import type { PolicyRule, Protection } from "../../src/shared/config";
import {
  type CompiledPattern,
  compileFilePatterns,
  normalizeFilePath,
} from "../../src/shared/matching";

export type PolicyMeta = {
  ruleId: string;
  protection: Protection;
  path: string;
};

export type CompiledPolicy = {
  id: string;
  protection: Protection;
  patterns: CompiledPattern[];
  allowedPatterns: CompiledPattern[];
  onlyIfExists: boolean;
  respectCwd: boolean;
  blockMessage?: string;
};

const DEFAULT_BLOCK_MESSAGES: Record<Protection, string> = {
  noAccess:
    "Accessing {file} is not allowed. This file is protected. Ask the user if changes are needed.",
  readOnly:
    "Writing to {file} is not allowed. This file is read-only. Use the read tool to inspect it instead.",
  none: "",
};

export const BLOCKED_TOOLS: Record<Protection, Set<string>> = {
  noAccess: new Set(["read", "write", "edit", "bash", "grep", "find", "ls"]),
  readOnly: new Set(["write", "edit", "bash"]),
  none: new Set(),
};

export function compilePolicies(rules: PolicyRule[]): CompiledPolicy[] {
  return rules
    .filter((rule) => rule.enabled ?? true)
    .filter((rule) => rule.id.trim() && rule.patterns.length > 0)
    .map((rule) => ({
      id: rule.id,
      protection: rule.protection,
      patterns: compileFilePatterns(rule.patterns),
      allowedPatterns: compileFilePatterns(rule.allowedPatterns ?? []),
      onlyIfExists: rule.onlyIfExists ?? true,
      respectCwd: rule.respectCwd ?? true,
      blockMessage: rule.blockMessage,
    }));
}

export function protectionRank(protection: Protection): number {
  if (protection === "noAccess") return 2;
  if (protection === "readOnly") return 1;
  return 0;
}

export function normalizeTarget(filePath: string, cwd: string): string {
  if (filePath === "~" || filePath.startsWith("~/")) {
    return normalizeFilePath(filePath);
  }

  const expanded = expandHomePath(filePath);
  const absolute = resolvePathWithSymlinks(resolve(cwd, expanded));
  const rel = relative(cwd, absolute);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    return normalizeFilePath(rel || ".");
  }

  const normalizedHome = normalizeFilePath(expandHomePath("~"));
  const normalizedAbsolute = normalizeFilePath(absolute);

  if (normalizedAbsolute.startsWith(`${normalizedHome}/`)) {
    return normalizeFilePath(`~/${relative(expandHomePath("~"), absolute)}`);
  }

  return normalizeFilePath(absolute);
}

export function candidateTargetForms(filePath: string, cwd: string): string[] {
  const absolute = normalizeFilePath(resolve(cwd, expandHomePath(filePath)));
  const forms = new Set<string>();
  const home = normalizeFilePath(expandHomePath("~"));

  for (const target of new Set([
    absolute,
    normalizeFilePath(resolvePathWithSymlinks(absolute)),
  ])) {
    const rel = normalizeFilePath(relative(cwd, target));
    if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
      forms.add(rel || ".");
    }

    if (target === home) {
      forms.add("~");
    } else if (target.startsWith(`${home}/`)) {
      forms.add(`~/${target.slice(home.length + 1)}`);
    }

    forms.add(target);
  }

  return [...forms];
}

/** Glob patterns anchored to an absolute location (`~` or `/`). */
function isLocationAnchored(pattern: CompiledPattern): boolean {
  if (pattern.source.regex) return false;
  const value = normalizeFilePath(pattern.source.pattern);
  return value === "~" || value.startsWith("~/") || value.startsWith("/");
}

function isWithinCwd(filePath: string, cwd: string): boolean {
  const absolute = resolvePathWithSymlinks(
    resolve(cwd, expandHomePath(filePath)),
  );
  const rel = relative(cwd, absolute);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function fileExists(filePath: string, cwd: string): Promise<boolean> {
  try {
    await stat(resolve(cwd, expandHomePath(filePath)));
    return true;
  } catch {
    return false;
  }
}

export function createPolicyRules(
  policies: CompiledPolicy[],
  cwd: string,
): Rule<PolicyMeta>[] {
  return policies.map((policy) => ({
    key: `policies.${policy.id}`,
    async check(action: Action) {
      if (action.kind !== "file") return { kind: "pass" };
      const path = normalizeTarget(action.path, cwd);
      const anchoredInPlay =
        !policy.respectCwd ||
        action.unresolved ||
        !isWithinCwd(action.path, cwd);
      // Unresolved shell expansions keep full enforcement.
      const patterns = anchoredInPlay
        ? policy.patterns
        : policy.patterns.filter((pattern) => !isLocationAnchored(pattern));
      const forms =
        anchoredInPlay && !action.unresolved
          ? candidateTargetForms(action.path, cwd)
          : [path];
      const anyMatch = (compiled: CompiledPattern[]) =>
        compiled.some((pattern) => forms.some((form) => pattern.test(form)));
      if (!anyMatch(patterns)) {
        return { kind: "pass" };
      }
      if (anyMatch(policy.allowedPatterns)) {
        return { kind: "pass" };
      }
      if (policy.onlyIfExists && !action.unresolved) {
        const pathExists = await fileExists(path, cwd);
        if (!pathExists) {
          return { kind: "pass" };
        }
      }
      if (policy.protection === "none") return { kind: "pass" };
      const message =
        policy.blockMessage ??
        (action.origin === "bash" && policy.protection === "readOnly"
          ? "Commands naming {file} are not allowed: {file} is read-only. Inspect it with the read tool."
          : DEFAULT_BLOCK_MESSAGES[policy.protection]);
      return {
        kind: "match",
        reason: message.replace("{file}", path),
        metadata: { ruleId: policy.id, protection: policy.protection, path },
      };
    },
  }));
}
