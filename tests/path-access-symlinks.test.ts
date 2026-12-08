import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, vi } from "vitest";
import { compilePolicies, createPolicyRules } from "../extensions/guardrails/rules";
import {
  checkPathAccess,
  type PathAccessState,
} from "../src/core/paths/access";
import { tmpdirTest } from "./utils/tmpdir";

vi.unmock("node:fs");
vi.unmock("node:fs/promises");

async function symlinkFixture(tmpdir: string) {
  const cwd = join(tmpdir, "project");
  const secrets = join(tmpdir, "secrets");
  await mkdir(cwd);
  await mkdir(secrets);
  await Promise.all([
    writeFile(join(cwd, "README.md"), "hi"),
    writeFile(join(secrets, "id_ed25519"), "secret"),
  ]);
  await symlink(secrets, join(cwd, "notes"), "dir");
  await symlink(join(secrets, "id_ed25519"), join(cwd, "key"), "file");
  await symlink(join(cwd, "README.md"), join(cwd, "readme-link"), "file");
  return { cwd, secrets };
}

describe("path access on a real filesystem", () => {
  tmpdirTest("enforces resolved paths through symlinks", async ({ tmpdir }) => {
    const { cwd, secrets } = await symlinkFixture(tmpdir);
    const state: PathAccessState = {
      cwd,
      mode: "block",
      allowedPaths: [],
      hasUI: false,
    };

    expect(
      checkPathAccess(join(cwd, "readme-link"), "readme-link", state).kind,
    ).toBe("allow");
    for (const path of ["notes/id_ed25519", "key", "notes/new"]) {
      expect(checkPathAccess(join(cwd, path), path, state).kind).toBe("deny");
    }

    const decision = checkPathAccess(join(cwd, "key"), "key", {
      ...state,
      mode: "ask",
      hasUI: true,
    });
    expect(decision).toMatchObject({
      kind: "ask",
      absolutePath: join(secrets, "id_ed25519"),
      displayPath: join(secrets, "id_ed25519"),
    });
  });

  tmpdirTest("matches policies against resolved paths", async ({ tmpdir }) => {
    const { cwd, secrets } = await symlinkFixture(tmpdir);
    const [rule] = createPolicyRules(
      compilePolicies([
        {
          id: "secrets",
          patterns: [{ pattern: join(secrets, "**") }],
          protection: "noAccess",
        },
      ]),
      cwd,
    );

    await expect(
      rule.check({ kind: "file", path: join(cwd, "notes/id_ed25519") }),
    ).resolves.toMatchObject({
      kind: "match",
      metadata: { path: join(secrets, "id_ed25519") },
    });
  });
});
