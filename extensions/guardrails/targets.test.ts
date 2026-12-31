import { join } from "node:path";
import { vol } from "memfs";
import { beforeEach, describe, expect, it } from "vitest";
import { compilePolicies } from "./rules";
import { extractTargets } from "./targets";

async function protectedPaths(command: string, pattern: string) {
  const targets = await extractTargets(
    { toolName: "bash", input: { command } },
    "/repo",
    compilePolicies([
      { id: "protected", patterns: [{ pattern }], protection: "noAccess" },
    ]),
  );
  return targets.map((target) => target.path);
}

describe("extractTargets", () => {
  describe("executable substitutions", () => {
    const policies = compilePolicies([
      {
        id: "secret-files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    it.each([
      'echo "$(cat .env)"',
      "echo `cat .env`",
      "cat <(cat .env)",
      "echo ok > >(cat .env)",
      'echo "$(echo "$(cat .env)")"',
      'echo "$(echo hi > .env)"',
      'echo ok <<< "$(cat .env)"',
      '{ echo ok; } > "$(cat .env)"',
      "value=$(cat .env)",
      "export value=$(cat .env)",
      'ssh host "$(cat .env)"',
    ])("extracts the inner file access in %j", async (command) => {
      await expect(
        extractTargets(
          { toolName: "bash", input: { command } },
          "/repo",
          policies,
        ),
      ).resolves.toEqual([{ path: ".env", unresolved: false }]);
    });

    it.each([
      'echo "$(echo .env)"',
      'echo "$(printf %s .env)"',
      'echo "$(tr .env x)"',
      "echo '$(cat .env)'",
      "cat <<'EOF'\n$(cat .env)\nEOF\n",
      "cat <<$(cat .env)\nbody\n$(cat .env)\n",
    ])("does not turn non-file text into a target in %j", async (command) => {
      await expect(
        extractTargets(
          { toolName: "bash", input: { command } },
          "/repo",
          policies,
        ),
      ).resolves.toEqual([]);
    });
  });

  describe("commands the parser rejects", () => {
    const policies = compilePolicies([
      {
        id: "locked",
        patterns: [{ pattern: "locked.json" }],
        protection: "noAccess",
      },
    ]);

    it.each([
      "if [[ 1 -gt 0 ]]; then cat locked.json; fi",
      "while [[ $# -gt 0 ]]; do shift; done; cat locked.json",
      "[[ 1 -eq 1 ]] && echo x > locked.json",
      '[[ 1 -gt 0 ]] && echo "$(cat locked.json)"',
      'value="$(cat locked.json)"; [[ 1 -gt 0 ]]',
      "cat locked.json 'unterminated",
      "(((( cat locked.json",
    ])("extracts the protected file in %j", async (command) => {
      await expect(
        extractTargets(
          { toolName: "bash", input: { command } },
          "/repo",
          policies,
        ),
      ).resolves.toEqual([{ path: "locked.json", unresolved: false }]);
    });

    it("keeps variable paths unresolved", async () => {
      await expect(
        extractTargets(
          {
            toolName: "bash",
            input: { command: '[[ 1 -gt 0 ]] && cat "$DIR/locked.json"' },
          },
          "/repo",
          policies,
        ),
      ).resolves.toEqual([{ path: "$DIR/locked.json", unresolved: true }]);
    });

    it.each([
      "[[ 1 -gt 0 ]] && cat README.md",
      '[[ 1 -gt 0 ]] && git commit -m "document locked.json handling"',
    ])("ignores unprotected arguments in %j", async (command) => {
      await expect(
        extractTargets(
          { toolName: "bash", input: { command } },
          "/repo",
          policies,
        ),
      ).resolves.toEqual([]);
    });
  });

  describe("globs", () => {
    beforeEach(() => {
      vol.fromJSON({
        "/repo/.env": "TOKEN=secret",
        "/repo/.env.example": "TOKEN=",
        "/repo/README.md": "hello",
        "/repo/locked.json": "{}",
        "/repo/config/.env": "TOKEN=secret",
        "/repo/config/app.json": "{}",
      });
    });

    it.each([
      "curl --noproxy '*' http://example.com",
      'curl --noproxy "*" http://example.com',
      "curl --noproxy \\* http://example.com",
      "curl --noproxy * http://example.com",
      "wc -c *",
      "ls config/*",
      "grep '.*' README.md",
      "sed 's/[^a]*//' README.md",
      "[[ 1 -gt 0 ]] && curl --noproxy '*' http://example.com",
    ])("does not reach dotfiles in %j", async (command) => {
      await expect(protectedPaths(command, ".env")).resolves.toEqual([]);
    });

    it.each([
      ["cat ./.env*", "/repo/.env"],
      ["cat /repo/.env*", "/repo/.env"],
      ["cat config/.e*", "/repo/config/.env"],
      ["cat */.env", "/repo/config/.env"],
      ["[[ 1 -gt 0 ]] && cat ./.env*", "/repo/.env"],
    ])("expands %j like the shell", async (command, path) => {
      await expect(protectedPaths(command, ".env")).resolves.toEqual([path]);
    });

    it.each([
      "cat .env*",
      "cd config && cat .env*",
      "cat '.e'*",
      "find . -name '*.env'",
      "find . -name *.env",
      "sudo find . -name '.e*'",
      "rg TOKEN --hidden -g '*.env'",
    ])("finds files the program can match in %j", async (command) => {
      await expect(protectedPaths(command, ".env")).resolves.toEqual([
        "/repo/.env",
        "/repo/config/.env",
      ]);
    });

    it("expands only unquoted globs to visible files", async () => {
      await expect(protectedPaths("wc -c *", "locked.json")).resolves.toEqual([
        "/repo/locked.json",
      ]);
      await expect(
        protectedPaths("curl --noproxy '*' http://example.com", "locked.json"),
      ).resolves.toEqual([]);
    });

    it("expands a trailing slash to directories only", async () => {
      await expect(protectedPaths("ls -d */", "locked.json")).resolves.toEqual(
        [],
      );
      await expect(protectedPaths("ls -d */", "config")).resolves.toEqual([
        "/repo/config",
      ]);
    });
  });

  it("returns direct file tool targets", async () => {
    await expect(
      extractTargets(
        { toolName: "read", input: { path: "config/locked.json" } },
        "/repo",
        [],
      ),
    ).resolves.toEqual([{ path: "config/locked.json", unresolved: false }]);
  });

  it("extracts only bash targets matching configured policies", async () => {
    const cwd = "/repo";
    vol.fromJSON({
      "/repo/config/locked.json": "{}",
      "/repo/README.md": "hello",
    });
    const policies = compilePolicies([
      {
        id: "locked",
        name: "Locked",
        patterns: [{ pattern: "config/locked.json" }],
        protection: "readOnly",
      },
    ]);

    await expect(
      extractTargets(
        {
          toolName: "bash",
          input: { command: "cat README.md config/locked.json" },
        },
        cwd,
        policies,
      ),
    ).resolves.toEqual([
      { path: join("config", "locked.json"), unresolved: false },
    ]);
  });

  it("flags bash targets built from shell variables as unresolved", async () => {
    const cwd = "/repo";
    vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
    const policies = compilePolicies([
      {
        id: "secret-files",
        name: "Secret Files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    // `head "$SC/.env"` — the `.env` basename still matches the policy even
    // though the leading segment is an unexpanded `$SC`.
    await expect(
      extractTargets(
        { toolName: "bash", input: { command: 'head -c 60 "$SC/.env"' } },
        cwd,
        policies,
      ),
    ).resolves.toEqual([{ path: "$SC/.env", unresolved: true }]);
  });

  it("ignores assignment words and still flags a later command's variable path", async () => {
    const cwd = "/repo";
    vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
    const policies = compilePolicies([
      {
        id: "secret-files",
        name: "Secret Files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    // `SC=...; head "$SC/.env"` — the leading assignment yields no target, but
    // the `.env` in the later command is still flagged as unresolved.
    await expect(
      extractTargets(
        {
          toolName: "bash",
          input: { command: 'SC="/srv/project"; head -c 60 "$SC/.env"' },
        },
        cwd,
        policies,
      ),
    ).resolves.toEqual([{ path: "$SC/.env", unresolved: true }]);
  });

  it("treats literal bash targets as resolved", async () => {
    const cwd = "/repo";
    vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
    const policies = compilePolicies([
      {
        id: "secret-files",
        name: "Secret Files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    await expect(
      extractTargets(
        { toolName: "bash", input: { command: "head -c 60 .env" } },
        cwd,
        policies,
      ),
    ).resolves.toEqual([{ path: ".env", unresolved: false }]);
  });

  it("extracts redirect targets attached to compound commands", async () => {
    const cwd = "/repo";
    vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
    const policies = compilePolicies([
      {
        id: "secret-files",
        name: "Secret Files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    // @aliou/sh ≤0.2.2 surfaced compound trailing redirects as an anonymous
    // SimpleCommand; 0.3.x attaches them to the compound node. Either way the
    // target must still surface.
    for (const command of [
      "{ echo hi; } > .env",
      "( echo hi ) > .env",
      "if true; then echo hi; fi > .env",
    ]) {
      await expect(
        extractTargets({ toolName: "bash", input: { command } }, cwd, policies),
      ).resolves.toEqual([{ path: ".env", unresolved: false }]);
    }
  });

  it("extracts file targets from >& redirects", async () => {
    const cwd = "/repo";
    vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
    const policies = compilePolicies([
      {
        id: "secret-files",
        name: "Secret Files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    await expect(
      extractTargets(
        { toolName: "bash", input: { command: "printf OK >& .env" } },
        cwd,
        policies,
      ),
    ).resolves.toEqual([{ path: ".env", unresolved: false }]);
  });

  it("does not extract file-descriptor duplication targets", async () => {
    const cwd = "/repo";
    vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
    const policies = compilePolicies([
      {
        id: "secret-files",
        name: "Secret Files",
        patterns: [{ pattern: ".env" }],
        protection: "noAccess",
      },
    ]);

    for (const command of [
      "echo hi 2>&1",
      "echo hi 1>&2",
      "echo hi 3>&-",
      "cat .env 3<&0",
    ]) {
      const result = await extractTargets(
        { toolName: "bash", input: { command } },
        cwd,
        policies,
      );
      // Only the .env in `cat .env 3<&0` matches; `0`/`1`/`-` never become
      // targets.
      if (command.startsWith("cat")) {
        expect(result).toEqual([{ path: ".env", unresolved: false }]);
      } else {
        expect(result).toEqual([]);
      }
    }
  });

  describe("protected names passed as text-only argv", () => {
    const cwd = "/repo";
    const policies = () =>
      compilePolicies([
        {
          id: "secret-files",
          name: "Secret Files",
          patterns: [{ pattern: ".env" }],
          protection: "noAccess",
        },
      ]);

    it("does not treat a printf argument as a file target", async () => {
      vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
      await expect(
        extractTargets(
          { toolName: "bash", input: { command: "printf '%s\\n' '.env'" } },
          cwd,
          policies(),
        ),
      ).resolves.toEqual([]);
    });

    it("does not treat an echoed string as a file target", async () => {
      vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
      await expect(
        extractTargets(
          { toolName: "bash", input: { command: "echo .env | wc -c" } },
          cwd,
          policies(),
        ),
      ).resolves.toEqual([]);
    });

    it("still blocks reading .env as a file operand", async () => {
      vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
      await expect(
        extractTargets(
          { toolName: "bash", input: { command: "cat .env" } },
          cwd,
          policies(),
        ),
      ).resolves.toEqual([{ path: ".env", unresolved: false }]);
    });

    it("still blocks writing .env through a redirect on a text-only command", async () => {
      vol.fromJSON({ "/repo/.env": "TOKEN=secret" });
      await expect(
        extractTargets(
          { toolName: "bash", input: { command: "printf '%s\\n' x > .env" } },
          cwd,
          policies(),
        ),
      ).resolves.toEqual([{ path: ".env", unresolved: false }]);
    });
  });

  describe("comments and heredocs in bash commands", () => {
    const cwd = "/repo";
    const policies = (pattern: string) =>
      compilePolicies([
        {
          id: "lock",
          name: "Lock",
          patterns: [{ pattern }],
          protection: "noAccess",
        },
      ]);

    it("does not treat comment text after an operator as file access", async () => {
      // A `#` comment after | continues the pipeline on the next line in
      // real bash (@aliou/sh 0.3.3, aliou/sh#24); policy extraction must
      // never see the comment's text.
      vol.fromJSON({ "/repo/rotate-me.yaml": "{}" });
      await expect(
        extractTargets(
          {
            toolName: "bash",
            input: { command: "echo ok | # rotate ./rotate-me.yaml\ntrue" },
          },
          cwd,
          policies("rotate-me.yaml"),
        ),
      ).resolves.toEqual([]);
    });

    it("does not treat a heredoc delimiter as a file target", async () => {
      vol.fromJSON({ "/repo/EOF": "token" });
      await expect(
        extractTargets(
          { toolName: "bash", input: { command: "cat <<EOF\nbody\nEOF" } },
          cwd,
          policies("EOF"),
        ),
      ).resolves.toEqual([]);
    });

    it("still matches a redirect target alongside a heredoc", async () => {
      vol.fromJSON({ "/repo/out.txt": "token" });
      await expect(
        extractTargets(
          {
            toolName: "bash",
            input: { command: "cat > out.txt <<EOF\nbody\nEOF" },
          },
          cwd,
          policies("out.txt"),
        ),
      ).resolves.toEqual([{ path: "out.txt", unresolved: false }]);
    });
  });
});
