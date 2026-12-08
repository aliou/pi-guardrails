import type { Action, Rule } from "../../src/core";
import {
  checkPathAccess,
  isProcessDevicePath,
  normalizeForDisplay,
  type PathAccessState,
} from "../../src/core/paths";

export type PathAccessMeta = {
  absolutePath: string;
  displayPath: string;
};

export function createPathAccessRule(
  state: PathAccessState,
): Rule<PathAccessMeta> {
  return {
    key: "path-access.outside-workspace",
    check(action: Action) {
      if (action.kind !== "file") return { kind: "pass" };
      if (action.origin === "bash" && isProcessDevicePath(action.path)) {
        return { kind: "pass" };
      }
      const displayPath = normalizeForDisplay(action.path, state.cwd);
      const decision = checkPathAccess(action.path, displayPath, state);
      if (decision.kind === "allow") return { kind: "pass" };
      if (decision.kind === "deny") {
        return {
          kind: "match",
          reason: decision.reason,
          metadata: { absolutePath: action.path, displayPath },
        };
      }

      return {
        kind: "match",
        reason: `Access to ${decision.displayPath} requires confirmation.`,
        metadata: {
          absolutePath: decision.absolutePath,
          displayPath: decision.displayPath,
        },
      };
    },
  };
}
