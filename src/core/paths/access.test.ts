import { join } from "node:path";
import { fs, vol } from "memfs";
import { assert, beforeEach, describe, expect, it } from "vitest";
import {
  checkPathAccess,
  isPathAllowed,
  isProcessDevicePath,
  type PathAccessState,
} from "./access";

describe("isProcessDevicePath", () => {
  it.each([
    "/dev/stdin",
    "/dev/stdout",
    "/dev/stderr",
    "/dev/tty",
    "/dev/fd/0",
    "/dev/fd/1",
    "/dev/fd/2",
  ])("matches %s", (path) => {
    expect(isProcessDevicePath(path)).toBe(true);
  });

  it.each(["/dev/fd/3", "/dev/null", "/dev/urandom", "/dev/tty/child"])(
    "does not match %s",
    (path) => {
      expect(isProcessDevicePath(path)).toBe(false);
    },
  );
});

describe("isPathAllowed", () => {
  describe("when allowedPaths is empty", () => {
    it("returns false", () => {
      expect(isPathAllowed("/foo/bar", [])).toBe(false);
    });
  });

  describe("when entry is an exact file grant", () => {
    it.each([
      { desc: "matches the exact file", path: "/foo/bar", expected: true },
      {
        desc: "does not match a sibling file",
        path: "/foo/other",
        expected: false,
      },
      {
        desc: "does not match the containing directory",
        path: "/foo",
        expected: false,
      },
    ])("$desc", ({ path, expected }) => {
      expect(isPathAllowed(path, [{ kind: "file", path: "/foo/bar" }])).toBe(
        expected,
      );
    });
  });

  describe("when entry is a directory grant", () => {
    it.each([
      {
        desc: "matches the directory itself",
        path: "/foo/bar",
        expected: true,
      },
      { desc: "matches a direct child", path: "/foo/bar/baz", expected: true },
      {
        desc: "matches a grandchild",
        path: "/foo/bar/baz/qux",
        expected: true,
      },
      {
        desc: "does not match a prefix-collision path like /foo/barbaz",
        path: "/foo/barbaz",
        expected: false,
      },
    ])("$desc", ({ path, expected }) => {
      expect(
        isPathAllowed(path, [{ kind: "directory", path: "/foo/bar" }]),
      ).toBe(expected);
    });
  });

  describe("when allowedPaths has multiple entries", () => {
    it("returns true if any entry matches", () => {
      expect(
        isPathAllowed("/b", [
          { kind: "file", path: "/a" },
          { kind: "file", path: "/b" },
        ]),
      ).toBe(true);
    });

    it.each([
      { path: "/foo/file.ts", expected: true },
      { path: "/bar/anything", expected: true },
      { path: "/foo/other.ts", expected: false },
      { path: "/baz", expected: false },
    ])(
      "with mixed file + directory grants, returns $expected for $path",
      ({ path, expected }) => {
        expect(
          isPathAllowed(path, [
            { kind: "file", path: "/foo/file.ts" },
            { kind: "directory", path: "/bar" },
          ]),
        ).toBe(expected);
      },
    );
  });
});

describe("checkPathAccess", () => {
  const cwd = "/work/project";
  const base = (overrides: Partial<PathAccessState> = {}): PathAccessState => ({
    cwd,
    mode: "ask",
    allowedPaths: [],
    hasUI: true,
    ...overrides,
  });

  describe("when mode is allow", () => {
    it("always returns allow, even for paths outside cwd and without UI", () => {
      const state = base({ mode: "allow", hasUI: false, allowedPaths: [] });
      expect(checkPathAccess("/etc/hosts", "/etc/hosts", state).kind).toBe(
        "allow",
      );
      expect(checkPathAccess("/work/project/src", "src", state).kind).toBe(
        "allow",
      );
    });
  });

  describe("when path is inside cwd", () => {
    it.each([{ mode: "block" as const }, { mode: "ask" as const }])(
      "returns allow in $mode mode",
      ({ mode }) => {
        const state = base({ mode });
        expect(
          checkPathAccess("/work/project/src/file", "src/file", state).kind,
        ).toBe("allow");
      },
    );

    it("returns allow when path equals cwd", () => {
      expect(checkPathAccess(cwd, ".", base({ mode: "ask" })).kind).toBe(
        "allow",
      );
    });
  });

  describe("when path is outside cwd and mode is block", () => {
    it("returns deny with the displayPath in the reason", () => {
      const state = base({ mode: "block" });
      const decision = checkPathAccess("/etc/hosts", "/etc/hosts", state);
      assert(decision.kind === "deny", "expected deny decision");
      expect(decision.reason).toContain("/etc/hosts");
    });

    it("returns allow when the path is in allowedPaths", () => {
      const state = base({
        mode: "block",
        allowedPaths: [{ kind: "file", path: "/etc/hosts" }],
      });
      expect(checkPathAccess("/etc/hosts", "/etc/hosts", state).kind).toBe(
        "allow",
      );
    });
  });

  describe("when path is outside cwd and mode is ask", () => {
    it("returns ask with displayPath when UI is available", () => {
      const state = base({ mode: "ask", hasUI: true });
      const decision = checkPathAccess("/etc/hosts", "/etc/hosts", state);
      assert(decision.kind === "ask", "expected ask decision");
      expect(decision.displayPath).toBe("/etc/hosts");
      expect(decision.absolutePath).toBe("/etc/hosts");
    });

    it("returns deny with a 'no UI' reason when UI is unavailable", () => {
      const state = base({ mode: "ask", hasUI: false });
      const decision = checkPathAccess("/etc/hosts", "/etc/hosts", state);
      assert(decision.kind === "deny", "expected deny decision");
      expect(decision.reason).toContain("no UI");
    });

    it("returns allow when the path is in allowedPaths (no prompt)", () => {
      const state = base({
        mode: "ask",
        allowedPaths: [{ kind: "file", path: "/etc/hosts" }],
      });
      expect(checkPathAccess("/etc/hosts", "/etc/hosts", state).kind).toBe(
        "allow",
      );
    });
  });
});

describe("checkPathAccess with symlinks", () => {
  const cwd = "/work/project";
  const secrets = "/home/me/.ssh";

  beforeEach(() => {
    vol.fromJSON({
      [`${secrets}/id_ed25519`]: "secret",
      [`${cwd}/README.md`]: "hi",
    });
    fs.symlinkSync(secrets, `${cwd}/notes`);
    fs.symlinkSync(`${secrets}/id_ed25519`, `${cwd}/key`);
    fs.symlinkSync(`${cwd}/README.md`, `${cwd}/readme-link`);
  });

  const state: PathAccessState = {
    cwd,
    mode: "block",
    allowedPaths: [],
    hasUI: false,
  };

  it("allows a symlink that stays inside cwd", () => {
    expect(
      checkPathAccess(join(cwd, "readme-link"), "readme-link", state).kind,
    ).toBe("allow");
  });

  it.each([
    { desc: "a file under a symlinked directory", path: "notes/id_ed25519" },
    { desc: "a symlinked file", path: "key" },
    { desc: "a missing file under a symlinked directory", path: "notes/new" },
  ])("denies $desc that resolves outside cwd", ({ path }) => {
    expect(checkPathAccess(join(cwd, path), path, state).kind).toBe("deny");
  });

  it("shows the resolved path when prompting", () => {
    const decision = checkPathAccess(join(cwd, "key"), "key", {
      ...state,
      mode: "ask",
      hasUI: true,
    });

    assert(decision.kind === "ask");
    expect(decision.absolutePath).toBe(`${secrets}/id_ed25519`);
    expect(decision.displayPath).toBe(`${secrets}/id_ed25519`);
  });
});
