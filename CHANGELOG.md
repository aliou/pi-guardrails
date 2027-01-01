# @aliou/pi-guardrails

## 0.26.0

### Minor Changes

- 4b91eee: Open the permission prompt at the first dangerous line of a long command.

## 0.25.0

### Minor Changes

- 8e7c887: - Highlight the dangerous part of a command in the permission prompt.
  - Show the rest of the command with syntax colors.

### Patch Changes

- 00da568: - Stop blocking commands that only pass a bare `*`, such as `curl --noproxy '*'`, in folders with a protected file.
  - Check globs that include a folder, such as `config/*.json`, against file policies.
- 9137d3f: Stop blocking commands that only mention a protected file name after a numeric comparison in `[[ ]]`.

## 0.24.3

### Patch Changes

- e897f9d: Fix file policies not applying to some bash commands, such as those with numeric comparisons in `[[ ]]`.

## 0.24.2

### Patch Changes

- 3baf8fb: Ensure auto-deny patterns take precedence over allowed command patterns.
- 84cb659: Detect dangerous commands behind wrappers, path-qualified executables, and nested shell programs.
- bd93156: Include the tool name and complete shell command in path-access RPC approval prompts.
- f919747: Resolve symlinks when enforcing path access and file policies, including paths that do not exist yet.
- eee83cd: Word readOnly refusals of bash commands as command blocks instead of writes.

## 0.24.1

### Patch Changes

- 69f9135: Register the `guardrails:decision` entry renderer from the guardrails entry only, instead of from both the path-access and permission-gate entries. Removes the duplicate renderer registration that name-conflict checks flag.

## 0.24.0

### Minor Changes

- c2e479c: - Add a configurable quiet period before permission-gate and path-access prompts accept answers, preventing keys typed for the editor from accidentally approving, denying, or stopping an action.
  - Restart the quiet period on every keypress while keeping prompt scrolling available. The default is 1000 ms; set `prompts.inputGuardMs` to `0` to disable it.
  - Configure `prompts.inputGuardMs` directly in the Guardrails config, or open `/guardrails:settings` and use **Prompts → Input guard (ms)**.

### Patch Changes

- b714096: Tighten short force-push flag matching in the command example.

## 0.23.0

### Minor Changes

- 22ae3a2: Add decision delegation: before permission-gate or path-access prompts, registered delegates can allow, block, or escalate the action (any block blocks, every delegate must allow, anything else prompts). Each decision is recorded as a `[guardrails]` session entry. Runnable delegate examples live in [`examples/delegates/`](https://github.com/aliou/pi-guardrails/tree/main/examples/delegates).

### Patch Changes

- 48b6d33: Inspect Pi's built-in PowerShell tool with path-access and permission-gate.
- d5ca339: Keep builtin dangerous-command matching working when shell parsing only partially recovers. `checkDangerousCommand` now parses with `recoverErrors` and runs the structural matchers on any recovered AST, while the raw fallback patterns keep running for every parse that did not come back clean — a recovered AST can only add detections, never replace the fallbacks. Together with `@aliou/sh` 0.4.1, dangerous commands cut short by an unterminated heredoc that bash still executes are structurally matched again.
- fd711a6: Fix builtin dangerous-command matching silently dropping arguments quoted with ANSI-C (`$'...'`) or locale (`$"..."`) strings after the `@aliou/sh` 0.4.0 AST change, and detect expansions hidden inside locale strings, extglob patterns, and expanding heredoc bodies during substitution traversal.

## 0.22.0

### Minor Changes

- 82a314d: Approval prompts report `blocked` program status. The permission-gate confirmation and the path-access prompt now report pi as blocked on user input (OSC 7501, kind `permission`) through the `blocked` option of `ctx.ui.custom()` (pi >= 1.5.0), so terminals that support program status, such as Rex, show blocked instead of working while an approval waits.

### Patch Changes

- add9316: Ship `CHANGELOG.md` in the npm tarball so pi can show the changelog when the extension updates.
- 35fc154: Stop treating `git grep` search patterns and `git log -L` / `git blame -L` line ranges as paths. `git grep -n "/transition" -- src` and `git log -L '/def foo/,/^def bar/:backend/x.py'` no longer prompt for (or get blocked on) a path at the top of the filesystem. The file named in a `git log -L` range, and every other argument, is still checked.
- e15ab4f: Follow `cd` inside `( ... )` subshells and `{ ...; }` groups when resolving relative paths in bash commands. `(cd packages/dashboard && bun dev > ../../.pi/tmp/dev.log 2>&1 &)` now resolves the log path against `packages/dashboard`, so it no longer prompts for (or gets blocked on) a path outside the workspace. A `cd` inside a subshell still does not change the directory for commands after it; a `cd` inside a `{ ...; }` group does, as in bash.
- 7ade1b8: Apply project settings only in trusted folders. Disable project-scoped persistent grants and preset destinations until trust is granted, while retaining global protections and session grants.

## 0.21.0

### Minor Changes

- 8d38528: Add `terminate` pattern option for permission-gate auto-deny rules (pi >= 0.84.1). Patterns can set `terminate: true` so a blocked call ends the agent's turn instead of yielding back to the model, preventing retry loops (e.g. sleep-polling). The turn only ends when every finalized blocked result in the batch sets the flag.

  Also bumps dev dependencies to `@earendil-works/pi-coding-agent` / `@earendil-works/pi-tui` 1.4.0. Peer dependencies remain `"*"`.

### Patch Changes

- b2677af: Resolve relative paths in bash commands against `cd` targets instead of always the session working directory. `cd .pi && cat ../README.md` now reports the path the command actually reads, so monorepo workflows such as `cd frontend && pnpm build > ../.pi/build.log` no longer prompt for (or get blocked on) paths outside the workspace that the command never touches.

  `cd` targets are tracked through sequential commands and `&&` chains. A `cd` inside a pipeline arm, subshell, background statement, coproc, command substitution, or function body only affects paths within that scope. Targets that cannot be tracked or do not exist (`cd -`, variable or glob targets, missing directories) fall back to the session-cwd resolution. A `cd` with more than one operand fails in bash, so it leaves the tracked directory unchanged.

- ef3febe: The built-in `/dev/null` path-access allowance now applies by default instead of being dropped during config merge. Previously it only reached users via a config migration gated on `mode: "ask"`, so block-mode users had every `2>/dev/null` denied with no prompt. It is enabled whenever built-in defaults are on, layers under user-allowed paths, and is deduped by `kind:path`.
- 1a218f9: path-access: allow bash commands to use their own standard streams and terminal (`/dev/stdin`, `/dev/stdout`, `/dev/stderr`, `/dev/tty`, `/dev/fd/0`–`/dev/fd/2`) without a prompt. Other `/dev/*` paths still follow the normal rules.
- d60d256: pathAccess: stop reporting math and string fragments from `node -e` / `python -c` code (like `/1.055`, `/package.json` from `p + "/package.json"`, or `/api/items` from `spec["paths"]["/api/items"]`) as top-level paths. Only quoted string literals count, and fragments glued to `+` concatenations or used as subscript keys are skipped.
- 4b1e0fb: pathAccess: stop treating grep/egrep/fgrep/rg search patterns that start with `/` (e.g. `grep -rn "/transition" tests`) as top-level paths. The first positional is the pattern, not a file; real path operands after it are still reported.

## 0.20.0

### Minor Changes

- b9871b8: Add `pathAccess.alwaysScope` option (`"local"` | `"global"`, default `"local"`) controlling where "Allow … always" grants from the path-access prompt are persisted. The default keeps the current behavior of writing grants to the project config; set it to `"global"` to save grants to the user-wide config (`~/.pi/agent/extensions/guardrails.json`) so they apply in every project. Session grants still go to memory and "allow once" grants are never persisted. Also configurable via `/guardrails:settings` under Path Access → Always-grant scope.
- eb1a8f6: Add `pathAccess.applyTo` (`"all"` or `"write"`, default `"all"`) to control which operations the outside-workspace gate covers. With `"write"`, read-only tools (`read`, `grep`, `find`, `ls`) can access paths outside the project — skill files, configs — without a grant, while writes and bash commands are still gated. Also configurable through `/guardrails:settings` (Path Access → Applies to).
- 5b878c0: Rework the path-access outside-path prompt options. Options now render as a single-column list in the same order they navigate, instead of a two-column grid whose linear arrow navigation zig-zagged visually (↓ from "Allow once" landed on "Allow file this session", then → moved sideways on the same row). Each option now also has a single-key shortcut shown on its row (`o`/`f`/`F`/`d`/`D`).

  Directory grant options ("Allow directory this session/always") are no longer offered when the directory is not grantable — the filesystem root or the home directory — instead of being shown and then rejected after selection. This applies to both the TUI prompt and the RPC select fallback.

  Also fix `isGrantTooBroad` never matching the filesystem root: trailing-separator stripping reduced `/` to an empty string before comparison, so selecting "Allow directory always" for `/` silently persisted a useless empty-path grant with no "too broad" warning.

### Patch Changes

- 0abc1ff: Anchored policy patterns (`~/…`- or `/`-prefixed globs) are now matched against every equivalent spelling of a target — cwd-relative, `~/…`, and absolute — so a `~/…`-anchored rule holds regardless of where the session starts or how the tool input spelled the path. Previously, a target under `$HOME` that was also inside the session cwd was normalized to its cwd-relative form, and an anchored pattern never saw the home-anchored form.
- 4d0ce8a: Inspect executable command and process substitutions in built-in dangerous-command checks, file policies, and path-access extraction. Inner commands such as `echo "$(rm -rf ./scratch)"` and `echo "$(cat .env)"` now reach the existing checks without treating literal text or text-only command arguments as file access. Traversal is limited to executable nodes exposed by the shell parser; raw heredoc bodies and raw expansion operands remain out of scope.
- ef2d46d: Add RPC-mode fallback to the path-access outside-path prompt. In RPC mode, `ctx.ui.custom()` resolves to `undefined`, so the prompt now falls back to a plain `ctx.ui.select()` with the same options as the TUI prompt, letting RPC users grant or deny access to paths outside the working directory.
- a71c1f7: Show the command in the permission-gate RPC fallback. RPC clients only receive the `select` title, which named the danger ("Dangerous command: recursive force delete") but not the command, so users had to approve a command they could not see. The title now ends with the command, indented four spaces per line so Markdown clients render it as a code block.
- cdb6457: Stop treating single-quoted `$` as an unexpanded shell reference in path-access extraction. A command such as `sed -n '/pat/,$p' file` no longer produces an outside-workspace candidate from the sed range, which removes false "Outside Workspace Access" prompts in interactive sessions and hard blocks in sessions without a UI. Whether a word contains an expansion is now decided from the AST word parts instead of the flattened token text, so real expansions (`"$HOME/x"`, `$(cmd)`, backticks) are still reported.

## 0.19.0

### Minor Changes

- ef9db31: Merge Permission Gate pattern arrays (`patterns`, `allowedPatterns`, `autoDenyPatterns`) across config scopes instead of a project config replacing global entries. Previously, defining one of these arrays in `.pi/extensions/guardrails.json` silently dropped every global pattern, including auto-deny rules. Affected configs print a one-time notice on next load.
- 585841e: Add per-rule `respectCwd` option (default `true`) so path-tree `readOnly`/`noAccess` policies no longer neuter the session working directory. Location-anchored patterns (`~`- or `/`-prefixed globs like `~/work/**`) are skipped for targets inside the cwd, while basename globs, relative path globs, and regex patterns keep applying, so secrets stay protected everywhere. Set `respectCwd: false` on a rule to restore strict enforcement. Fixes #100.

### Patch Changes

- 1aacdb1: Path extraction no longer treats non-file text as file access. Heredoc delimiters and here-strings (`cat <<'EOF'`) are skipped instead of surfacing the delimiter as a path; tokens that collapse to the filesystem root (`cat //`) are dropped; and `#` comments written after `|`, `&&` or `||` parse as the line continuations they are (via `@aliou/sh` 0.3.3, aliou/sh#24), so comment text and paths mentioned in it never surface as candidates or false policy blocks.
- 1aacdb1: Remote command argv no longer reads as local filesystem access. Path extraction drops ssh argv entirely — nothing in it is reliably a local path (`-i` identity files stay unprompted as a consequence) — and drops the kubectl tail after `--`, which kubectl passes to the container command per its CLI contract. `ssh user@host 'cat /etc/passwd'` and `kubectl exec -it pod/one -- ls /app` no longer prompt for `/etc/passwd` or `/app` as local paths.
- ac36ad9: Stop blocking bash commands when a protected file name is passed as pure text. `echo`, `printf`, and `tr` take no file operands by their POSIX grammars, so `printf '%s\n' '.env'` or `echo .env` no longer trigger the protected-file policy. Actual file operands keep working: reading `.env` with `cat`, or redirecting to it (`printf … > .env`), stays blocked.

## 0.18.1

### Patch Changes

- c6a7be7: Treat `>& file` as a file redirect instead of file-descriptor duplication.
- 101d143: Match session command grants against the exact command that was approved.

## 0.18.0

### Minor Changes

- 92efa3d: Upgrade `@aliou/sh` to 0.3.1 and adapt the AST walker to its compound-redirect model.

  **Fixed**

  - **Heredoc command evasion** (permission gate): a dangerous command placed after a heredoc body (`cat <<EOF\n…\nEOF\nrm -rf …`) was folded into the heredoc command's words by `@aliou/sh` 0.2.x, so the structural matcher never saw it. 0.3.1 emits it as its own `SimpleCommand`, and the gate now matches it.
  - **Compound-redirect extraction** (path access, guardrails targets): `@aliou/sh` 0.3.x attaches trailing redirects (`{ …; } > out`, `( … ) > out`, `while … done < in`, `if … fi > out`) to the compound node instead of an anonymous `SimpleCommand`. `walkCommands` now reports those redirects via an optional second callback argument, and both path extractors consume them — without this, upgrading would have silently stopped protecting compound-command redirect targets.
  - **Fd-duplication noise**: `2>&1`, `3<&0`, `>&-` and friends target file descriptors, not files. New `isFdDuplicationRedirect` helper skips them during path extraction, so `echo hi 2>&1` no longer produces a bogus `./1` candidate. `&>`/`&>>` still resolve to a real file and are kept.

  **Compatibility**

  - `walkCommands` now passes `undefined` as the command for compound-redirect callbacks, so existing single-argument callbacks need a `cmd` guard before reading `cmd.words`.

### Patch Changes

- 31b466c: Bump `@aliou/sh` from 0.2.2 to 0.3.2. Picks up parser fixes for redirects on compound commands and named fd redirects; keeps the Node.js >=22 engine requirement.

## 0.17.1

### Patch Changes

- 0f5d007: Fix path-access filtering for interpreter arguments so API-style paths passed to scripts are not treated as outside-workspace filesystem access while inline interpreter code remains guarded.

## 0.17.0

### Minor Changes

- ffc7ca7: path-access: filter non-path bash arguments by shape and filesystem
  plausibility instead of per-command allow-lists.

  Arguments that look like paths but are not (Context7 library IDs such as
  `/websites/apisix`, Go package patterns like `./...`, URLs, `user@host:` remote
  targets, `docker -v /src:/dst` volume specs) no longer trigger outside-workspace
  prompts, for every CLI rather than an enumerated list.

  Filtering never applies to redirect targets, interpreter programs, commands
  that create missing parent directories, or tokens holding an unexpanded shell
  reference, so real outside-workspace access is still surfaced.

  The `awk`, `sed`, `grep`, `jq`, and `go` classifiers are removed as redundant.
  Interpreter, `find`, and delimiter (`cut`/`sort`/`tr`) handling is unchanged.

### Patch Changes

- dcd815b: Make Pi documentation path grants optional so the extension loads in Oh My Pi.

  `extensions/path-access/dynamic-resources.ts` no longer statically imports named `getReadmePath`, `getDocsPath`, and `getExamplesPath` helpers from `@earendil-works/pi-coding-agent`. When those helpers are unavailable (e.g. under Oh My Pi), documentation grants are skipped instead of failing extension validation.

- ad2c8d7: Adopt @aliou/pi-utils-settings 0.19.1 and switch migrations to package semver versions.
- 0a15f3f: Fix secret-files (and other `onlyIfExists`) policies being bypassed when a bash
  target path contains an unexpanded shell expansion such as `$VAR`, `${VAR}`,
  `$(...)`, `$((...))`, or process substitution.

  Previously, a command like `head "$SC/.env"` extracted the literal target
  `$SC/.env`. The `.env` basename matched the policy, but the policy's
  `onlyIfExists` check then `stat()`'d `<cwd>/$SC/.env` — a path that never
  exists — and let the read through.

  Target extraction now marks such paths as unresolved, and the policy check no
  longer applies `onlyIfExists` to them: a path we can't resolve can't be used to
  prove a file doesn't exist. This follows ShellCheck's stance that shell
  indirection is "known to be unsolvable in the most general case" — unresolved
  references are treated conservatively rather than optimistically.

## 0.16.2

### Patch Changes

- b9d319c: Fix bogus "Outside Workspace Access" prompts on Windows for `find <dir> \( ... \) | xargs grep ...` commands (#79). Escaped parens in find expressions produced a lone `\` token that resolved to the drive root (`D:\`) on Windows, and grep patterns passed through `xargs` were treated as paths. Requires @aliou/sh ^0.2.2, which fixes backslash escape tokenization.

## 0.16.1

### Patch Changes

- 79ce17b: Show bash commands inside path-access prompts, with a toggle for truncated commands.
- a64c8b4: Reduce path-access prompt height by grouping approval actions when space allows.

## 0.16.0

### Minor Changes

- fff80de: Add correlated prompt lifecycle events and report active approval prompts to Herdr.

## 0.15.0

### Minor Changes

- 9f0d736: Add a "decline and stop" option to the permission-gate prompt. Choosing it (press `s`, or select "Decline and stop" in the RPC fallback) blocks the dangerous command, emits a `guardrails:action:blocked` event with the new `user-stop` block source, and aborts the current agent turn so the assistant does not keep going.

### Patch Changes

- 09934f0: Update AGENTS.md to reflect the current three-extension layout and remove the unused, broken test harness.

## 0.14.1

### Patch Changes

- 86aa055: Fix repeated guardrails startup warnings caused by allowed path migrations re-running on current `{ kind, path }` entries.

## 0.14.0

### Minor Changes

- e012ea0: Migrate `pathAccess.allowedPaths` from a flat `string[]` (trailing-slash convention) to an explicit `{ kind, path }` discriminated array.

  - `file` grants match the exact path; `directory` grants match the directory and its descendants.
  - Removes the implicit trailing-slash convention from config, storage, and runtime access matching.
  - Fixes skill `baseDir` grants being matched as exact files instead of directory boundaries.
  - Adds migration `010-allowed-paths-objects` to convert existing string entries; `009` made format-agnostic so it no longer re-runs on migrated configs.
  - Settings UI `Allowed paths` editor now toggles kind per entry (Tab) instead of relying on trailing slashes.
  - Regenerates `schema.json` with the new `AllowedPath` definition.
  - Bumps `@aliou/pi-utils-settings` to `^0.17.0` and switches migrations to its built-in `Migration.message` field. Migration warnings now flow through `ConfigLoader.drainMessages()` instead of guardrails' manual `addPendingWarning` queue (which is retained only for non-migration warnings like invalid regex patterns). The `001` config-backup failure path drops to `console.error`.

### Patch Changes

- a7f2980: Bump `@aliou/pi-utils-settings` to `^0.17.0` and switch migration warnings to its built-in `Migration.message` field.

  - Migration warnings now flow through `ConfigLoader.drainMessages()` (drained and rendered in the `session_start` handler) instead of guardrails' manual `addPendingWarning` queue.
  - The `001` config-backup failure path drops to `console.error` (it fires on an error path, not a successful run, so it cannot use the `message` field).
  - Removes the now-unused `src/shared/warnings.ts` module. Invalid-regex handling in pattern compilation silently matches nothing for now (TODO: surface via `ctx.ui.notify` once compilation is pre-cached at setup).

## 0.13.3

### Patch Changes

- 9674ac5: Stamp guardrails config saves with the current schema version.

  This prevents newly-created partial configs from being mistaken for legacy v0 configs on reload.

- 17ae843: Use regex for git force-push example to catch the flag at any position.

## 0.13.2

### Patch Changes

- 22f51a9: Fix feature and permission gate toggles storing display strings instead of booleans

  Toggling `features.*` or `permissionGate.requireConfirmation` in the settings command stored the raw display string ("enabled"/"disabled", "on"/"off") instead of converting to `true`/`false`. Since any non-empty string is truthy, features appeared stuck "on" when toggled to "disabled" or "off".

- 8a1996a: Make onboarding status toggleable in global settings

  Onboarding status was a read-only label with no way to reset it. Now toggleable between "completed" and "pending" so users can re-run onboarding after a Pi reload.

## 0.13.1

### Patch Changes

- b8e1fac: Loosen Pi core peer dependency ranges so guardrails can install with newer Pi versions.

## 0.13.0

### Minor Changes

- 0f4f478: Add `guardrails:action:prompted` event that fires when guardrails shows an interactive prompt to the user, before the user has responded. This complements the existing `guardrails:action:blocked` (post-decision) and `guardrails:risk:detected` events.

## 0.12.1

### Patch Changes

- 6c149e5: Fix go package wildcards (./...) incorrectly treated as file paths, blocking commands like `go test ./...`

## 0.12.0

### Minor Changes

- bd90cdf: Remove the permission gate command explainer and its subagent runtime.
- 5cef4eb: Split Guardrails into separate policy, path-access, and permission-gate extensions backed by shared config, generated JSON schema support, and refreshed README documentation.

  Breaking: renamed public event bus events to `guardrails:action:blocked`, `guardrails:risk:detected`, `guardrails:feature:request`, and `guardrails:feature:register`. Blocked and risk events now use core `Action` and `Safety` payload shapes.

### Patch Changes

- 7b01ab4: Move config migrations into shared modules and only show onboarding when no guardrails config exists.
- 5d76145: Update settings utilities to the latest version.

## 0.11.2

### Patch Changes

- 3a37eab: Avoid treating regex-like command arguments as filesystem paths in shell guardrails.

## 0.11.1

### Patch Changes

- 562e90f: Fix path access allowed paths settings to read and write string arrays, and migrate configs written with pattern objects.

## 0.11.0

### Minor Changes

- 11e88c0: Fix dd pattern (if= to of=) and expand dangerous command detection

  Fixed the dd pattern to check for of= (output file) instead of if= (input file),
  as of= is the actual dangerous write operation. Also extracted dangerous command
  matchers to a separate module and added new patterns for:

  - Privilege escalation: doas, pkexec
  - Secure destruction: shred, wipefs, blkdiscard
  - Disk partitioning: fdisk, sfdisk, cfdisk, parted, sgdisk
  - Container escapes: docker/podman run with --privileged, --pid=host,
    --network=host, --userns=host, root mounts, docker socket mounts

  Improved existing matchers to handle long options like --recursive,
  --force, etc.

  Fixes #22

- ba06d72: Add path access feature: restrict tool access to current working directory with allow/ask/block modes. Grants can be file-level (exact match) or directory-level (trailing slash convention). Session grants persist in memory, project grants persist in local config.

### Patch Changes

- 2db56c2: Fix permission gate bypass in RPC mode: deny-by-default when `ctx.ui.custom()` returns undefined, with fallback to `ctx.ui.select()`.

## 0.10.0

### Minor Changes

- 6356335: Add command-based onboarding for new users.

  - add `/guardrails:onboarding` command and session-start hint when setup is pending
  - replace auto-open onboarding with explicit overlay flow
  - add onboarding completion marker for config compatibility and first-run state
  - improve onboarding wizard copy and defaults/recap UX

### Patch Changes

- 828c019: Fix dangerous command confirmation UI scrolling for long multi-line commands.
- 97597c2: Fix home-directory default policy rules so `~`-based patterns match correctly and expand to the current user's home directory during blocking and existence checks.

## 0.9.5

### Patch Changes

- da0f0b7: chore: update Pi peer and dev package versions to 0.61.0

  - update `@mariozechner/pi-agent-core`, `@mariozechner/pi-ai`, `@mariozechner/pi-coding-agent`, and `@mariozechner/pi-tui` to `0.61.0`
  - verify the extension against Pi 0.61.0 changelogs and docs
  - confirm no source-level migration was needed for namespaced keybinding ids or tool wrapper execute signatures

## 0.9.4

### Patch Changes

- d5047c5: fix: update `@aliou/pi-utils-settings` to 0.10.1 for nested wizard Ctrl+S handling

  - pulls in the `pi-utils-settings` fix that lets nested settings submenus receive `Ctrl+S` before the top-level settings screen intercepts save
  - fixes the add-policy flow so the review step can submit with `Ctrl+S`

## 0.9.3

### Patch Changes

- f20cce2: Add Homebrew and Docker secret command examples to the permission gate presets in the Examples tab.
- ae512a6: Add more policy and command examples in settings UI

  File policy presets:

  - SSH keys (_.pem, _\_rsa, \*\_ed25519)
  - AWS credentials (.aws/credentials, .aws/config)
  - Database files (_.db, _.sqlite, \*.sqlite3) - read-only
  - Kubernetes secrets (.kube/config, _kubeconfig_)
  - Certificates (_.crt, _.key, \*.p12)

  Dangerous command presets:

  - terraform apply/destroy
  - kubectl delete
  - docker system prune
  - git push --force
  - npm/yarn/pnpm publish
  - DROP DATABASE/TABLE

## 0.9.2

### Patch Changes

- 9cd0054: bump @aliou/pi-utils-settings to ^0.10.0 (local scope fix)

## 0.9.1

### Patch Changes

- a01452d: Fix policy file glob matching for nested paths like `drizzle/**/*.sql` by using native Node glob matching on normalized relative targets.

  This keeps basename matching for simple patterns (for backward compatibility), while allowing patterns with `/` to match full relative paths as users expect.

## 0.9.0

### Minor Changes

- 78f640d: Improve settings UX with guided policy creation and top-level examples tab.

  - Add a real wizard flow for creating a new policy in settings (name, protection, patterns, review), then open the policy editor.
  - Move policy examples into a dedicated top-level `Examples` tab using `extraTabs`.
  - Ask target scope each time an example is applied; do not persist last selected scope.
  - Upgrade `@aliou/pi-utils-settings` to `^0.8.0` to use `extraTabs` and combined settings theme support.
  - Keep pattern editor compact while preserving `Ctrl+R` regex toggle in form mode.

## 0.8.0

### Minor Changes

- e8eea2f: Redesign file protection from legacy `envFiles` to a new `policies` system with per-rule protection levels (`noAccess`, `readOnly`, `none`), add migration from old config fields, and replace the old env hook with a general policies hook.
- e762afc: Add opt-in LLM command explanations to the permission gate dialog with configurable model and timeout settings, plus graceful fallback when model resolution or explanation calls fail.

### Patch Changes

- e4a8438: Update docs and migration semantics for config schema versioning. Bump `@aliou/pi-utils-settings` to latest `0.5.x`, clarify fallback behavior in README/AGENTS, ignore `.pi/settings.json`, and ensure migrated configs write the current schema version without lexicographic version comparisons.
- d9f91cd: Harden permission-gate command explanation prompt handling, fix dangerous-pattern matching flow after successful AST parses, and improve policy enforcement by skipping empty rules and resolving onlyIfExists checks relative to session cwd. Also refresh README/AGENTS docs for the policies-based architecture.

## 0.7.7

### Patch Changes

- 0b5ab5b: Move `@mariozechner/pi-tui` to peer dependencies to avoid bundling the SDK alongside the extension.
- 3ea037a: Replace all `console.error`/`console.warn` calls with a module-level warnings queue. Warnings collected during config loading, migration, and pattern compilation are now drained and reported via `ctx.ui.notify` at `session_start`.

## 0.7.6

### Patch Changes

- 31ae8f0: mark pi SDK peer deps as optional to prevent koffi OOM in Gondolin VMs

## 0.7.5

### Patch Changes

- 6c5b699: Move to standalone repository

## 0.7.4

### Patch Changes

- Updated dependencies [7df01a2]
  - @aliou/pi-utils-settings@0.4.0

## 0.7.3

### Patch Changes

- 024c9a4: Fix false positives in permission gate when dangerous keywords appear inside command arguments (e.g. "sudo" in a git commit message). When structural AST matching succeeds, skip the redundant substring match on the raw command string.

## 0.7.2

### Patch Changes

- 9ba0cb9: Add "allow for session" option to permission gate confirmation dialog. Pressing `a` saves the command as an allowed pattern in the memory scope, bypassing future prompts for the same command in the current session.
- Updated dependencies [756552a]
  - @aliou/pi-utils-settings@0.3.0

## 0.7.1

### Patch Changes

- 2d9a958: update README documentation to match current implementation

## 0.7.0

### Minor Changes

- 7a3f659: Add memory scope for ephemeral settings overrides

## 0.6.2

### Patch Changes

- Updated dependencies [06e7e0c]
  - @aliou/pi-utils-settings@0.2.0

## 0.6.1

### Patch Changes

- 3471b6c: Explicitly add deps to root package.json
- d73dadb: Reorganize file structure: move commands to commands/, components to components/, utils to utils/. Merge config-schema types into config.ts.

## 0.6.0

### Minor Changes

- 29b61a5: Remove toolchain features (preventBrew, preventPython, enforcePackageManager) -- moved to @aliou/pi-toolchain. Replace custom config loader and settings UI with @aliou/pi-utils-settings.

## 0.5.4

### Patch Changes

- b5c4cd1: Update demo video and image URLs for the Pi package browser.

## 0.5.3

### Patch Changes

- dccbf2d: Add preview video to package.json for the pi package browser.

## 0.5.2

### Patch Changes

- 7736c67: Update pi peerDependencies to 0.51.0. Reorder tool execute parameters to match new signature.

## 0.5.1

### Patch Changes

- a1638b9: Add .env.production, .env.prod and .dev.vars to default protected patterns

## 0.5.0

### Minor Changes

- cb97920: Add enforce-package-manager guardrail

  - New `enforcePackageManager` feature (disabled by default)
  - Supports npm, pnpm, and bun (npm is default)
  - Blocks commands using non-selected package managers
  - Configurable via `packageManager.selected` setting
  - Also documents the existing `preventPython` feature

## 0.4.1

### Patch Changes

- dcaa485: Type-safe feature settings: derive settings UI items from a typed record keyed by config feature keys. Adding a new feature without updating the settings UI now causes a type error.

## 0.4.0

### Minor Changes

- 9916f1f: Add preventPython guardrail to block Python tools.

  - Block python, python3, pip, pip3, poetry, pyenv, virtualenv, and venv commands.
  - Recommend using uv for Python package management instead.
  - Disabled by default, configurable via settings.
  - Provides helpful guidance on using uv as a replacement.

## 0.3.0

### Minor Changes

- fe26e11: Configurable rules, settings UI, and event-based architecture.

  - Config system with global (~/.pi/agent/extensions/guardrails.json) and project (.pi/extensions/guardrails.json) scoped files.
  - /guardrails:settings command with sectioned tabbed UI (Local/Global).
  - All hooks configurable: feature toggles, patterns, allow/deny lists.
  - Emit guardrails:blocked and guardrails:dangerous events (presenter handles sound/notifications).
  - Array and pattern editors with add, edit, and delete support.
  - preventBrew disabled by default.

## 0.2.1

### Patch Changes

- c267b5b: Bump to Pi v0.50.0.

## 0.2.0

### Minor Changes

- ce481f5: Initial release of guardrails extension. Security hooks to prevent potentially dangerous operations: blocks Homebrew commands, protects .env files, prompts for confirmation on dangerous commands.
