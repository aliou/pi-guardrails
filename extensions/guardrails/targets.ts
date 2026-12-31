import { basename } from "node:path";
import { parse, type Word } from "@aliou/sh";
import { expandHomePath } from "../../src/core/paths";
import {
  isFdDuplicationRedirect,
  isHeredocRedirect,
  takesNoFileOperands,
  walkCommands,
  wordHasExpansion,
  wordToGlob,
  wordToString,
} from "../../src/core/shell";
import {
  expandGlob,
  globMatchesDotfiles,
  globNamesFile,
  hasGlobChars,
  listFiles,
} from "../../src/shared/glob";
import type { CompiledPolicy } from "./rules";
import { candidateTargetForms, normalizeTarget } from "./rules";

/** A path extracted from a tool invocation, ready for policy matching. */
export interface ExtractedTarget {
  path: string;
  /**
   * Whether the path still contains an unexpanded shell expansion (e.g.
   * `$VAR`, `$(...)`). When true the real path is unknown, so the file can be
   * neither normalized away nor proven non-existent.
   */
  unresolved: boolean;
}

export async function extractTargets(
  event: { toolName: string; input: Record<string, unknown> },
  cwd: string,
  policies: CompiledPolicy[],
): Promise<ExtractedTarget[]> {
  if (
    ["read", "write", "edit", "grep", "find", "ls"].includes(event.toolName)
  ) {
    const target = String(
      event.input.file_path ?? event.input.path ?? "",
    ).trim();
    return target ? [{ path: target, unresolved: false }] : [];
  }

  if (event.toolName !== "bash") return [];
  const command = String(event.input.command ?? "");
  const targets = new Map<string, boolean>();
  let cwdFiles: Promise<string[]> | undefined;

  const resolveCandidate = async (
    candidate: string,
    glob: string | undefined,
  ): Promise<string[]> => {
    if (!hasGlobChars(candidate)) return [candidate];
    const matches = glob ? await expandGlob(expandHomePath(glob), cwd) : [];
    if (globNamesFile(candidate)) {
      cwdFiles ??= listFiles(cwd);
      const files = await cwdFiles;
      matches.push(
        ...files.filter((file) =>
          globMatchesDotfiles(basename(file), candidate),
        ),
      );
    }
    return matches.length > 0 ? matches : [candidate];
  };

  const maybeAdd = async (
    candidate: string,
    unresolved: boolean,
    glob: string | undefined,
  ) => {
    if (!candidate || candidate.startsWith("-")) return;
    for (const file of await resolveCandidate(candidate, glob)) {
      const forms = unresolved
        ? [normalizeTarget(file, cwd)]
        : candidateTargetForms(file, cwd);
      if (
        policies.some((policy) =>
          policy.patterns.some((pattern) =>
            forms.some((form) => pattern.test(form)),
          ),
        )
      ) {
        // If the same path surfaces both resolved and unresolved, treat it as
        // unresolved — the safe direction for a guardrail.
        targets.set(file, targets.get(file) || unresolved);
      }
    }
  };

  const addWord = (word: Word) =>
    maybeAdd(wordToString(word), wordHasExpansion(word), wordToGlob(word));

  const addRawTokens = async () => {
    const tokenRegex = /"([^"]+)"|'([^']+)'|`([^`]+)`|([^\s"'`<>|;&]+)/g;
    for (const match of command.matchAll(tokenRegex)) {
      const token = match[1] ?? match[2] ?? match[3] ?? match[4] ?? "";
      await maybeAdd(token, false, match[4]);
    }
  };

  try {
    const { ast, errors } = parse(command, { recoverErrors: true });
    const pending: Promise<void>[] = [];
    walkCommands(
      ast,
      (cmd, redirects) => {
        const words = cmd?.words ?? [];
        // Commands with no file operands (`echo`, `printf`, `tr` — a set closed
        // by their POSIX grammars) take their argv as pure text: a protected
        // file name passed as data, e.g. `printf '%s\n' '.env'`, is not file
        // access. Redirects on the same command still surface below.
        const commandName = words[0] ? wordToString(words[0]) : "";
        if (!takesNoFileOperands(commandName)) {
          for (const word of words.slice(1)) {
            pending.push(addWord(word));
          }
        }
        for (const redir of redirects ?? []) {
          // Fd duplications (`2>&1`) have no filesystem target.
          if (isFdDuplicationRedirect(redir)) continue;
          // Heredoc delimiters and here-strings are text, not file targets.
          if (isHeredocRedirect(redir)) continue;
          pending.push(addWord(redir.target));
        }
        return false;
      },
      { includeSubstitutions: true },
    );
    await Promise.all(pending);
    if (errors?.length) await addRawTokens();
  } catch {
    await addRawTokens();
  }

  return [...targets.entries()].map(([path, unresolved]) => ({
    path,
    unresolved,
  }));
}
