import { describe, expect, it } from "vitest";
import {
  BUILTIN_MATCHERS,
  checkDangerousCommand,
  compileCommandPatterns,
  findDangerousCommandSpans,
  matchDangerousCommand,
} from "./dangerous";

/**
 * Helper to run all matchers against a command string.
 * Returns the first match description, or undefined if none match.
 */
function findMatch(words: string[]): string | undefined {
  for (const matcher of BUILTIN_MATCHERS) {
    const result = matcher(words);
    if (result) return result;
  }
  return undefined;
}

describe("rm matcher", () => {
  it("matches rm -rf", () => {
    expect(findMatch(["rm", "-rf", "/tmp/test"])).toBe(
      "recursive force delete",
    );
  });

  it("matches rm -fr (reversed flags)", () => {
    expect(findMatch(["rm", "-fr", "/tmp/test"])).toBe(
      "recursive force delete",
    );
  });

  it("matches rm -r -f (separate flags)", () => {
    expect(findMatch(["rm", "-r", "-f", "/tmp/test"])).toBe(
      "recursive force delete",
    );
  });

  it("matches rm --recursive --force (long options)", () => {
    expect(findMatch(["rm", "--recursive", "--force", "/tmp/test"])).toBe(
      "recursive force delete",
    );
  });

  it("matches rm --force --recursive (reversed long options)", () => {
    expect(findMatch(["rm", "--force", "--recursive", "/tmp/test"])).toBe(
      "recursive force delete",
    );
  });

  it("matches rm -Rfv (grouped with extra flags)", () => {
    expect(findMatch(["rm", "-Rfv", "/tmp/test"])).toBe(
      "recursive force delete",
    );
  });

  it("does not match rm -r (no force)", () => {
    expect(findMatch(["rm", "-r", "/tmp/test"])).toBeUndefined();
  });

  it("does not match rm -f (no recursive)", () => {
    expect(findMatch(["rm", "-f", "/tmp/test"])).toBeUndefined();
  });

  it("does not match echo rm -rf", () => {
    expect(findMatch(["echo", "rm", "-rf", "/"])).toBeUndefined();
  });
});

describe("sudo matcher", () => {
  it("matches sudo", () => {
    expect(findMatch(["sudo", "apt", "update"])).toBe("superuser command");
  });

  it("matches sudo at start only", () => {
    expect(findMatch(["echo", "sudo", "something"])).toBeUndefined();
  });
});

describe("doas matcher", () => {
  it("matches doas", () => {
    expect(findMatch(["doas", "pkg_add", "vim"])).toBe(
      "privileged command execution",
    );
  });
});

describe("pkexec matcher", () => {
  it("matches pkexec", () => {
    expect(findMatch(["pkexec", "apt", "install", "firefox"])).toBe(
      "privileged command execution",
    );
  });
});

describe("dd matcher", () => {
  it("matches dd with of= (output file)", () => {
    expect(findMatch(["dd", "if=/dev/zero", "of=/dev/sda"])).toBe(
      "disk write operation",
    );
  });

  it("matches dd with of= in any order", () => {
    expect(findMatch(["dd", "of=/dev/sda", "if=/dev/zero"])).toBe(
      "disk write operation",
    );
  });

  it("matches dd with progress and of=", () => {
    expect(
      findMatch(["dd", "status=progress", "of=/dev/sdb", "if=image.img"]),
    ).toBe("disk write operation");
  });

  it("matches dd writing to /dev/null", () => {
    expect(findMatch(["dd", "if=/dev/sda", "of=/dev/null"])).toBe(
      "disk write operation",
    );
  });

  it("does not match dd with only if= (read-only)", () => {
    expect(findMatch(["dd", "if=/dev/sda"])).toBeUndefined();
  });
});

describe("mkfs matcher", () => {
  it("matches mkfs.ext4", () => {
    expect(findMatch(["mkfs.ext4", "/dev/sda1"])).toBe("filesystem format");
  });

  it("matches mkfs.xfs", () => {
    expect(findMatch(["mkfs.xfs", "/dev/sdb1"])).toBe("filesystem format");
  });

  it("matches plain mkfs", () => {
    expect(findMatch(["mkfs", "/dev/sda1"])).toBe("filesystem format");
  });

  it("matches mkfs.vfat", () => {
    expect(findMatch(["mkfs.vfat", "/dev/sdc1"])).toBe("filesystem format");
  });
});

describe("shred matcher", () => {
  it("matches shred", () => {
    expect(findMatch(["shred", "-u", "secret.txt"])).toBe(
      "secure file overwrite",
    );
  });
});

describe("wipefs matcher", () => {
  it("matches wipefs", () => {
    expect(findMatch(["wipefs", "-a", "/dev/sda"])).toBe(
      "filesystem signature wipe",
    );
  });
});

describe("blkdiscard matcher", () => {
  it("matches blkdiscard", () => {
    expect(findMatch(["blkdiscard", "/dev/nvme0n1"])).toBe(
      "block device discard",
    );
  });
});

describe("fdisk matcher", () => {
  it("matches fdisk", () => {
    expect(findMatch(["fdisk", "/dev/sda"])).toBe("disk partitioning");
  });

  it("matches sfdisk", () => {
    expect(findMatch(["sfdisk", "/dev/sda"])).toBe("disk partitioning");
  });

  it("matches cfdisk", () => {
    expect(findMatch(["cfdisk", "/dev/sda"])).toBe("disk partitioning");
  });
});

describe("parted matcher", () => {
  it("matches parted", () => {
    expect(findMatch(["parted", "/dev/sda"])).toBe("disk partitioning");
  });

  it("matches sgdisk", () => {
    expect(findMatch(["sgdisk", "-l", "/dev/sda"])).toBe("disk partitioning");
  });
});

describe("chmod matcher", () => {
  it("matches chmod -R 777", () => {
    expect(findMatch(["chmod", "-R", "777", "/tmp"])).toBe(
      "insecure recursive permissions",
    );
  });

  it("matches chmod --recursive 777", () => {
    expect(findMatch(["chmod", "--recursive", "777", "/tmp"])).toBe(
      "insecure recursive permissions",
    );
  });

  it("matches chmod -R 0777", () => {
    expect(findMatch(["chmod", "-R", "0777", "/tmp"])).toBe(
      "insecure recursive permissions",
    );
  });

  it("matches chmod -R a+rwx", () => {
    expect(findMatch(["chmod", "-R", "a+rwx", "/tmp"])).toBe(
      "insecure recursive permissions",
    );
  });

  it("matches chmod -R ugo+rwx", () => {
    expect(findMatch(["chmod", "-R", "ugo+rwx", "/tmp"])).toBe(
      "insecure recursive permissions",
    );
  });

  it("does not match chmod 755 (not world-writable)", () => {
    expect(findMatch(["chmod", "755", "file"])).toBeUndefined();
  });

  it("does not match chmod -R 755 (not world-writable)", () => {
    expect(findMatch(["chmod", "-R", "755", "/tmp"])).toBeUndefined();
  });
});

describe("chown matcher", () => {
  it("matches chown -R", () => {
    expect(findMatch(["chown", "-R", "user:group", "/tmp"])).toBe(
      "recursive ownership change",
    );
  });

  it("matches chown --recursive", () => {
    expect(findMatch(["chown", "--recursive", "user", "/tmp"])).toBe(
      "recursive ownership change",
    );
  });

  it("does not match chown without -R", () => {
    expect(findMatch(["chown", "user:group", "/tmp/file"])).toBeUndefined();
  });
});

describe("container matcher (docker/podman)", () => {
  describe("docker", () => {
    it("matches docker run --privileged", () => {
      expect(findMatch(["docker", "run", "--privileged", "alpine"])).toBe(
        "container with privileged mode",
      );
    });

    it("matches docker run --pid=host", () => {
      expect(findMatch(["docker", "run", "--pid=host", "alpine"])).toBe(
        "container with host PID namespace",
      );
    });

    it("matches docker run --network=host", () => {
      expect(findMatch(["docker", "run", "--network=host", "alpine"])).toBe(
        "container with host network",
      );
    });

    it("matches docker run --userns=host", () => {
      expect(findMatch(["docker", "run", "--userns=host", "alpine"])).toBe(
        "container with host user namespace",
      );
    });

    it("matches docker run --uts=host", () => {
      expect(findMatch(["docker", "run", "--uts=host", "alpine"])).toBe(
        "container with host UTS namespace",
      );
    });

    it("matches docker run --ipc=host", () => {
      expect(findMatch(["docker", "run", "--ipc=host", "alpine"])).toBe(
        "container with host IPC",
      );
    });

    it("matches docker run with root mount", () => {
      expect(findMatch(["docker", "run", "-v/:/host", "alpine"])).toBe(
        "container with root filesystem mount",
      );
    });

    it("matches docker run with docker socket", () => {
      expect(
        findMatch([
          "docker",
          "run",
          "-v",
          "/var/run/docker.sock:/var/run/docker.sock",
          "alpine",
        ]),
      ).toBe("container with docker socket access");
    });

    it("does not match docker build", () => {
      expect(
        findMatch(["docker", "build", "-t", "myimage", "."]),
      ).toBeUndefined();
    });

    it("does not match docker run without dangerous flags", () => {
      expect(
        findMatch(["docker", "run", "alpine", "echo", "hello"]),
      ).toBeUndefined();
    });
  });

  describe("podman", () => {
    it("matches podman run --privileged", () => {
      expect(findMatch(["podman", "run", "--privileged", "alpine"])).toBe(
        "container with privileged mode",
      );
    });

    it("matches podman create --privileged", () => {
      expect(findMatch(["podman", "create", "--privileged", "alpine"])).toBe(
        "container with privileged mode",
      );
    });
  });
});

describe("checkDangerousCommand", () => {
  describe("executable substitutions", () => {
    const patterns = [
      { pattern: "rm -rf", description: "recursive force delete" },
    ];

    it.each([
      'echo "$(rm -rf ./scratch)"',
      "echo `rm -rf ./scratch`",
      "cat <(rm -rf ./scratch)",
      "echo ok > >(rm -rf ./scratch)",
      'echo "$(echo "$(rm -rf ./scratch)")"',
      'echo ok <<< "$(rm -rf ./scratch)"',
      "value=$(rm -rf ./scratch)",
      "export value=$(rm -rf ./scratch)",
    ])("matches the inner command structurally in %j", (command) => {
      expect(
        checkDangerousCommand({
          command,
          patterns: compileCommandPatterns(patterns),
          useBuiltinMatchers: true,
          fallbackPatterns: patterns,
        }),
      ).toEqual({
        description: "recursive force delete",
        pattern: "(structural)",
      });
    });

    it.each([
      "echo '$(rm -rf ./scratch)'",
      "echo '`rm -rf ./scratch`'",
      "cat <<'EOF'\n$(rm -rf ./scratch)\nEOF\n",
      "cat <<$(rm -rf ./scratch)\nbody\n$(rm -rf ./scratch)\n",
    ])("does not interpret literal text as a command in %j", (command) => {
      expect(
        checkDangerousCommand({
          command,
          patterns: compileCommandPatterns(patterns),
          useBuiltinMatchers: true,
          fallbackPatterns: patterns,
        }),
      ).toBeUndefined();
    });
  });

  it("matches built-in dangerous commands structurally", () => {
    const result = checkDangerousCommand({
      command: "rm -rf /tmp/example",
      patterns: compileCommandPatterns([
        { pattern: "rm -rf", description: "recursive force delete" },
      ]),
      useBuiltinMatchers: true,
      fallbackPatterns: [
        { pattern: "rm -rf", description: "recursive force delete" },
      ],
    });

    expect(result).toEqual({
      description: "recursive force delete",
      pattern: "(structural)",
    });
  });

  it("skips built-in substring matches after a successful parse", () => {
    const result = checkDangerousCommand({
      command: "echo 'rm -rf /tmp/example'",
      patterns: compileCommandPatterns([
        { pattern: "rm -rf", description: "recursive force delete" },
      ]),
      useBuiltinMatchers: true,
      fallbackPatterns: [
        { pattern: "rm -rf", description: "recursive force delete" },
      ],
    });

    expect(result).toBeUndefined();
  });

  it("uses configured regex patterns", () => {
    const result = checkDangerousCommand({
      command: "terraform apply -auto-approve",
      patterns: compileCommandPatterns([
        {
          pattern: "terraform\\s+apply",
          description: "terraform apply",
          regex: true,
        },
      ]),
      useBuiltinMatchers: false,
      fallbackPatterns: [],
    });

    expect(result).toEqual({
      description: "terraform apply",
      pattern: "terraform\\s+apply",
    });
  });

  it("ignores invalid regex patterns", () => {
    const result = checkDangerousCommand({
      command: "anything",
      patterns: compileCommandPatterns([
        { pattern: "[", description: "invalid", regex: true },
      ]),
      useBuiltinMatchers: false,
      fallbackPatterns: [],
    });

    expect(result).toBeUndefined();
  });

  it("uses configured patterns when built-in matchers are disabled", () => {
    const result = checkDangerousCommand({
      command: "deploy production",
      patterns: compileCommandPatterns([
        { pattern: "deploy production", description: "production deploy" },
      ]),
      useBuiltinMatchers: false,
      fallbackPatterns: [],
    });

    expect(result).toEqual({
      description: "production deploy",
      pattern: "deploy production",
    });
  });

  it("falls back to raw patterns when parsing fails", () => {
    const result = checkDangerousCommand({
      command: "if then rm -rf /tmp/example",
      patterns: [],
      useBuiltinMatchers: true,
      fallbackPatterns: [
        { pattern: "rm -rf", description: "recursive force delete" },
      ],
    });

    expect(result).toEqual({
      description: "recursive force delete",
      pattern: "rm -rf",
    });
  });

  it("matches dangerous commands that follow a heredoc", () => {
    // @aliou/sh 0.2.x folded the statement after a heredoc body into the
    // heredoc command's words, so `rm -rf …` never surfaced as its own
    // SimpleCommand and the structural matcher missed it.
    const result = checkDangerousCommand({
      command: "cat <<EOF\nbody\nEOF\nrm -rf /tmp/example\n",
      patterns: [],
      useBuiltinMatchers: true,
      fallbackPatterns: [],
    });

    expect(result).toEqual({
      description: "recursive force delete",
      pattern: "(structural)",
    });
  });

  it.each([
    ["multiple heredocs", "cat <<A <<B\nfoo\nA\nbar\nB\nrm -rf /tmp/x\n"],
    ["heredoc before a pipe", "cat <<EOF | wc -l\nbody\nEOF\nrm -rf /tmp/x\n"],
  ])("matches dangerous commands after %s", (_label, command) => {
    const result = checkDangerousCommand({
      command,
      patterns: [],
      useBuiltinMatchers: true,
      fallbackPatterns: [],
    });

    expect(result).toEqual({
      description: "recursive force delete",
      pattern: "(structural)",
    });
  });

  it.each([
    ["logical command", "echo ok && sudo true", "superuser command"],
    ["pipeline", "echo ok | sudo tee /tmp/out", "superuser command"],
    ["subshell", "(sudo true)", "superuser command"],
  ])(
    "matches dangerous commands nested in a %s",
    (_label, command, description) => {
      const result = checkDangerousCommand({
        command,
        patterns: [],
        useBuiltinMatchers: true,
        fallbackPatterns: [],
      });

      expect(result).toEqual({ description, pattern: "(structural)" });
    },
  );

  it.each([
    "/bin/rm -rf build",
    "env FOO=1 rm -rf build",
    "command rm -rf build",
    "nice rm -rf build",
    "timeout 5 rm -rf build",
    "exec rm -rf build",
    "find . -name build | xargs rm -rf",
    "bash -c 'rm -rf build'",
    'sh -c "rm -rf build"',
    "eval 'rm -rf build'",
    "/usr/bin/sudo whoami",
    "env sudo whoami",
  ])("matches dangerous command %j", (command) => {
    const result = checkDangerousCommand({
      command,
      patterns: [],
      useBuiltinMatchers: true,
      fallbackPatterns: [],
    });

    expect(result).toBeDefined();
  });

  it("stops parsing deeply nested shell programs", () => {
    let command = "rm -rf build";
    for (let i = 0; i < 5; i++) {
      command = `sh -c '${command.replace(/'/g, "'\"'\"'")}'`;
    }

    const result = checkDangerousCommand({
      command,
      patterns: [],
      useBuiltinMatchers: true,
      fallbackPatterns: [],
    });

    expect(result).toBeUndefined();
  });

  describe("error recovery", () => {
    it("matches structurally when the parse recovers with a partial AST", () => {
      // Strict parsing throws on the unterminated `if`; recovery preserves
      // the rm statement, and structural matching must still run on it.
      const result = checkDangerousCommand({
        command: "rm -r -f /tmp/x\nif",
        patterns: [],
        useBuiltinMatchers: true,
        fallbackPatterns: [],
      });

      expect(result).toEqual({
        description: "recursive force delete",
        pattern: "(structural)",
      });
    });

    it("still runs fallback patterns when recovery yields no statements", () => {
      // The unclosed quote leaves recovery with an empty AST; the fallback
      // scan must behave exactly as it did when parsing threw.
      const result = checkDangerousCommand({
        command: "dd of=/dev/sda 'unterminated",
        patterns: [],
        useBuiltinMatchers: true,
        fallbackPatterns: [
          { pattern: "dd of=", description: "disk write operation" },
        ],
      });

      expect(result).toEqual({
        description: "disk write operation",
        pattern: "dd of=",
      });
    });

    it("matches an unterminated-heredoc command that bash executes with a warning", () => {
      // bash runs this after a `here-document delimited by end-of-file`
      // warning. @aliou/sh 0.4.1 preserves the heredoc command during
      // recovery, so the structural matcher sees the rm statement despite
      // the parse error.
      const result = checkDangerousCommand({
        command: "rm -r -f /important <<$EOF\nx\nEOF\n",
        patterns: [],
        useBuiltinMatchers: true,
        fallbackPatterns: [],
      });

      expect(result).toEqual({
        description: "recursive force delete",
        pattern: "(structural)",
      });
    });

    it("does not run fallback patterns on a clean parse", () => {
      // A clean parse means the structural matchers saw everything; the
      // fallback scan stays reserved for non-clean parses.
      const result = checkDangerousCommand({
        command: "rm -rf /tmp/example",
        patterns: [],
        useBuiltinMatchers: true,
        fallbackPatterns: [
          { pattern: "never-matches-anyway", description: "nope" },
        ],
      });

      expect(result).toEqual({
        description: "recursive force delete",
        pattern: "(structural)",
      });
    });
  });
});

describe("matchDangerousCommand", () => {
  it("returns description and pattern for dangerous commands", () => {
    const result = matchDangerousCommand(["sudo", "apt", "update"]);
    expect(result).toEqual({
      description: "superuser command",
      pattern: "sudo",
    });
  });

  it("returns undefined for safe commands", () => {
    expect(matchDangerousCommand(["echo", "hello"])).toBeUndefined();
  });

  it("returns first match when multiple could apply", () => {
    // sudo comes before dd in the matcher list
    const result = matchDangerousCommand(["sudo", "dd", "of=/dev/sda"]);
    expect(result?.pattern).toBe("sudo");
  });
});

describe("findDangerousCommandSpans", () => {
  it.each<{
    label: string;
    command: string;
    patterns?: Array<{
      pattern: string;
      description?: string;
      regex?: boolean;
    }>;
    useBuiltinMatchers?: boolean;
    expected: string[];
  }>([
    {
      label: "single dangerous command in pipe and chain",
      command: "echo ok && rm -rf /tmp/build | tee out.log",
      expected: ["rm -rf /tmp/build"],
    },
    {
      label: "multiple dangerous commands in one chain",
      command: "echo a && rm -rf /tmp/1 && sudo tee /etc/foo",
      expected: ["rm -rf /tmp/1", "sudo tee /etc/foo"],
    },
    {
      label:
        "includes leading env assignment and redirects on dangerous command",
      command: "FOO=1 rm -rf /tmp/x > /dev/null 2>&1",
      expected: ["FOO=1 rm -rf /tmp/x > /dev/null 2>&1"],
    },
    {
      label: "command substitution highlights enclosing command",
      command: "echo ok && echo $(rm -rf /tmp/x) && ls",
      expected: ["echo $(rm -rf /tmp/x)"],
    },
    {
      label: "nested shell script highlights enclosing command",
      command: "echo start && bash -c 'echo \"rm -rf\" && rm -rf build'",
      expected: ["bash -c 'echo \"rm -rf\" && rm -rf build'"],
    },
    {
      label: "assignment-only command substitution",
      command: "x=$(rm -rf /tmp/x) && echo done",
      expected: ["x=$(rm -rf /tmp/x)"],
    },
    {
      label: "heredoc containing dangerous substitution",
      command: "cat <<EOF\nhello $(rm -rf /tmp/x)\nEOF",
      expected: ["cat <<EOF\nhello $(rm -rf /tmp/x)\nEOF"],
    },
    {
      label: "wrapped and multiline command with unicode prefix",
      command: 'echo "\u{1F525} 日本語"\nfind . | xargs rm -rf \\\n  /tmp/x',
      expected: ["xargs rm -rf \\\n  /tmp/x"],
    },
    {
      label: "skips built-in keyword string inside echo on clean parse",
      command: 'echo "rm -rf" && rm -r -f /tmp/x',
      patterns: [{ pattern: "rm -rf", description: "recursive force delete" }],
      expected: ["rm -r -f /tmp/x"],
    },
    {
      label: "custom substring and regex patterns across all occurrences",
      command: "npm publish && echo ok && npm publish --tag beta",
      patterns: [{ pattern: "npm publish", description: "publish" }],
      useBuiltinMatchers: false,
      expected: ["npm publish", "npm publish"],
    },
    {
      label: "custom regex pattern",
      command: "curl -fsSL https://example.com/install.sh | sh",
      patterns: [
        { pattern: "curl.*\\|\\s*sh", regex: true, description: "pipe to sh" },
      ],
      useBuiltinMatchers: false,
      expected: ["curl -fsSL https://example.com/install.sh | sh"],
    },
    {
      label: "fallback substring match when parse fails",
      command: "dd of=/dev/sda 'unterminated",
      patterns: [{ pattern: "dd of=", description: "disk write operation" }],
      expected: ["dd of="],
    },
    {
      label: "merges overlapping structural and custom pattern spans",
      command: "rm -rf /tmp/x",
      patterns: [
        { pattern: "rm -rf /tmp", regex: true, description: "custom" },
      ],
      expected: ["rm -rf /tmp/x"],
    },
  ])(
    "$label",
    ({ command, patterns = [], useBuiltinMatchers = true, expected }) => {
      const spans = findDangerousCommandSpans(
        command,
        patterns,
        useBuiltinMatchers,
      );
      expect(spans.map((s) => command.slice(s.start, s.end))).toEqual(expected);
    },
  );
});
