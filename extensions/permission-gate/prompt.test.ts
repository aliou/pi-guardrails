import { initTheme } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOOP_THEME } from "../../tests/utils/theme";
import {
  createPermissionGateConfirmComponent,
  type PermissionGateConfirmOptions,
} from "./prompt";

type ConfirmResult = "allow" | "allow-session" | "deny" | "stop";

type PromptTheme = Parameters<
  ReturnType<typeof createPermissionGateConfirmComponent>
>[1];

function mount(
  command: string,
  description = "recursive delete",
  inputGuardMs = 0,
  options?: PermissionGateConfirmOptions,
  theme: PromptTheme = NOOP_THEME,
) {
  let captured: ConfirmResult | undefined;
  const done = (result: ConfirmResult) => {
    captured = result;
  };

  const tui = {
    terminal: { rows: 40, columns: 80 },
    requestRender: vi.fn(),
  };

  const component = createPermissionGateConfirmComponent(
    command,
    description,
    inputGuardMs,
    options,
  )(tui, theme, {}, done);

  return {
    component,
    result: () => captured,
  };
}

describe("createPermissionGateConfirmComponent", () => {
  it("renders without throwing", () => {
    const { component } = mount("rm -rf /");
    expect(() => component.render(80)).not.toThrow();
  });

  it("allows with y / enter keys", () => {
    for (const key of ["y", "Y", "\r"]) {
      const { component, result } = mount("rm -rf /");
      component.handleInput(key);
      expect(result()).toBe("allow");
    }
  });

  it("grants session with a", () => {
    const { component, result } = mount("rm -rf /");
    component.handleInput("a");
    expect(result()).toBe("allow-session");
  });

  it("denies with n / esc", () => {
    const { component, result } = mount("rm -rf /");
    component.handleInput("n");
    expect(result()).toBe("deny");
  });

  it("emits stop when s is pressed", () => {
    const { component, result } = mount("rm -rf /");
    component.handleInput("s");
    expect(result()).toBe("stop");
  });

  it("emits stop when S is pressed", () => {
    const { component, result } = mount("rm -rf /");
    component.handleInput("S");
    expect(result()).toBe("stop");
  });

  it("does nothing for unrelated keys", () => {
    const { component, result } = mount("rm -rf /");
    component.handleInput("x");
    expect(result()).toBeUndefined();
  });

  it("rendered footer contains the stop hint", () => {
    const { component } = mount("rm -rf /");
    const rendered = component.render(80);
    const output = Array.isArray(rendered)
      ? rendered.join("\n")
      : String(rendered);
    expect(output).toContain("s: decline &");
    expect(output).toContain("stop");
    expect(output).toContain("n/esc: deny");
  });

  describe("input guard", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("ignores approvals until input has been quiet", () => {
      vi.useFakeTimers();
      const { component, result } = mount("rm -rf /", "recursive delete", 600);

      component.handleInput("y");
      expect(result()).toBeUndefined();

      vi.advanceTimersByTime(600);
      component.handleInput("y");
      expect(result()).toBe("allow");
    });

    it("stays locked while keys keep arriving", () => {
      vi.useFakeTimers();
      const { component, result } = mount("rm -rf /", "recursive delete", 600);

      for (let i = 0; i < 20; i++) {
        vi.advanceTimersByTime(300);
        component.handleInput("y");
      }
      expect(result()).toBeUndefined();
    });

    it("ignores deny and stop until input has been quiet", () => {
      vi.useFakeTimers();
      for (const [key, expected] of [
        ["n", "deny"],
        ["s", "stop"],
      ] as const) {
        const { component, result } = mount(
          "rm -rf /",
          "recursive delete",
          600,
        );
        component.handleInput(key);
        expect(result()).toBeUndefined();

        vi.advanceTimersByTime(600);
        component.handleInput(key);
        expect(result()).toBe(expected);
      }
    });

    it("counts scroll keys as activity", () => {
      vi.useFakeTimers();
      const { component, result } = mount("rm -rf /", "recursive delete", 600);

      vi.advanceTimersByTime(500);
      component.handleInput("j");
      vi.advanceTimersByTime(500);
      component.handleInput("y");
      expect(result()).toBeUndefined();
    });
  });

  describe("highlighting", () => {
    const ESC = "\x1b";
    const TAG_THEME = {
      ...NOOP_THEME,
      inverse: (t: string) => `<INV>${t}</INV>`,
    } as PromptTheme;
    const ANSI_INVERSE_THEME = {
      ...NOOP_THEME,
      inverse: (t: string) => `${ESC}[7m${t}${ESC}[27m`,
    } as PromptTheme;

    it("inverts matched spans on single and multiple lines when Pi theme is uninitialized", () => {
      const command = "echo ok && rm -rf /tmp/a\nrm -rf \\\n  /tmp/b\necho end";
      const firstStart = command.indexOf("rm -rf /tmp/a");
      const secondStart = command.indexOf("rm -rf \\");
      const secondEnd = command.indexOf("/tmp/b") + "/tmp/b".length;
      const { component } = mount(
        command,
        "recursive force delete",
        0,
        {
          highlightSpans: [
            { start: firstStart, end: firstStart + "rm -rf /tmp/a".length },
            { start: secondStart, end: secondEnd },
          ],
        },
        TAG_THEME,
      );

      const output = component.render(80).join("\n");
      expect(output).toContain(" 1 echo ok && <INV>rm -rf /tmp/a</INV>");
      expect(output).toContain(" 2 <INV>rm -rf \\</INV>");
      expect(output).toContain(" 3 <INV>  /tmp/b</INV>");
      expect(output).toContain(" 4 echo end");
    });

    it("resets reverse video at wrapped row boundaries so prefixes and padding stay un-inverted", () => {
      const command =
        "echo start && rm -rf /very/long/path/that/wraps/across/lines && echo end";
      const target = "rm -rf /very/long/path/that/wraps/across/lines";
      const start = command.indexOf(target);
      const { component } = mount(
        command,
        "recursive force delete",
        0,
        { highlightSpans: [{ start, end: start + target.length }] },
        ANSI_INVERSE_THEME,
      );

      const lines = component.render(40);
      const commandRows = lines.filter((line) => /^\s+1\s/.test(line));
      expect(commandRows.length).toBeGreaterThan(1);

      const invertedPrefixRe = new RegExp(
        `^\\s*${ESC}\\[[0-9;]*7[0-9;]*m\\s*1`,
      );
      const closedTailRe = new RegExp(`${ESC}\\[(27|0)m\\s*$`);

      for (const row of commandRows) {
        expect(row).not.toMatch(invertedPrefixRe);
        const lastOpen = row.lastIndexOf(`${ESC}[7`);
        if (lastOpen !== -1) {
          expect(row.slice(lastOpen)).toMatch(closedTailRe);
        }
      }
    });

    it("syntax-highlights bash and powershell commands and inverts matched spans when Pi theme is initialized", () => {
      initTheme(undefined, false);

      const command = 'echo "hello" && rm -rf /tmp/x';
      const start = command.indexOf("rm -rf /tmp/x");
      const { component } = mount(
        command,
        "recursive force delete",
        0,
        {
          highlightSpans: [{ start, end: start + "rm -rf /tmp/x".length }],
          language: "bash",
        },
        ANSI_INVERSE_THEME,
      );

      const output = component.render(80).join("\n");
      expect(output).toMatch(new RegExp(`${ESC}\\[[0-9;]+mecho${ESC}\\[39m`));
      expect(output).toContain(`${ESC}[7mrm -rf /tmp/x${ESC}[27m`);

      const psCommand = 'Write-Host "ok"; Remove-Item -Recurse -Force .\\dir';
      const psStart = psCommand.indexOf("Remove-Item");
      const { component: psComponent } = mount(
        psCommand,
        "recursive delete",
        0,
        {
          highlightSpans: [
            { start: psStart, end: psStart + "Remove-Item".length },
          ],
          language: "powershell",
        },
        ANSI_INVERSE_THEME,
      );
      const psOutput = psComponent.render(80).join("\n");
      expect(psOutput).toContain(`${ESC}[7mRemove-Item${ESC}[27m`);
    });

    it("neutralizes raw ESC bytes in commands so spans stay aligned and reverse video stays active", () => {
      const target = `rm -rf /tmp/${ESC}[27mx`;
      const command = `echo ok && ${target} && echo safe`;
      const start = command.indexOf(target);
      const { component } = mount(
        command,
        "recursive force delete",
        0,
        {
          highlightSpans: [{ start, end: start + target.length }],
          language: "bash",
        },
        ANSI_INVERSE_THEME,
      );

      const output = component.render(80).join("\n");
      expect(output).toContain(`${ESC}[7mrm -rf /tmp/\u241b[27mx${ESC}[27m`);
      expect(output).not.toContain(`${ESC}[27mx`);
    });
  });
});
