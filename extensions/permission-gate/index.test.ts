import type {
  BashToolCallEvent,
  ExtensionAPI,
  ExtensionContext,
  ExtensionHandler,
  PowerShellToolCallEvent,
  ReadToolCallEvent,
  ToolCallEvent,
  ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import {
  createMock,
  type DeepMocked,
  type PartialFuncReturn,
} from "@golevelup/ts-vitest";
import { assert, beforeEach, describe, expect, it, vi } from "vitest";
import { configLoader, type ResolvedConfig } from "../../src/shared/config";
import {
  GUARDRAILS_ACTION_BLOCKED_EVENT,
  GUARDRAILS_FEATURE_REGISTER_EVENT,
  GUARDRAILS_FEATURE_REQUEST_EVENT,
  GUARDRAILS_PROMPT_CLOSED_EVENT,
  GUARDRAILS_PROMPT_OPENED_EVENT,
  type GuardrailsPromptOpenedPayload,
} from "../../src/shared/events";
import { NOOP_THEME } from "../../tests/utils/theme";
import permissionGate from "./index";

function makeConfig(overrides: Record<string, unknown> = {}): ResolvedConfig {
  // Partial on purpose: the hook under test only reads the fields below.
  return {
    enabled: true,
    features: { permissionGate: true, policies: true, pathAccess: true },
    delegation: { timeoutMs: 1000 },
    prompts: { inputGuardMs: 0 },
    permissionGate: {
      patterns: [{ pattern: "dangerous-cmd", description: "test danger" }],
      useBuiltinMatchers: false,
      requireConfirmation: true,
      allowedPatterns: [],
      autoDenyPatterns: [],
      ...overrides,
    },
  } as unknown as ResolvedConfig;
}

// Control the config the hook sees without touching the real config loader.
vi.mock("../../src/shared/config", () => {
  return {
    configLoader: {
      load: vi.fn().mockResolvedValue(undefined),
      getConfig: vi.fn(() => makeConfig()),
    },
  };
});

type ToolCallHandler = ExtensionHandler<ToolCallEvent, ToolCallEventResult>;

function registeredToolCallHandler(pi: DeepMocked<ExtensionAPI>) {
  const calls: unknown[][] = pi.on.mock.calls;
  return calls.find(([event]) => event === "tool_call")?.[1] as
    | ToolCallHandler
    | undefined;
}

function createCtx(overrides: PartialFuncReturn<ExtensionContext> = {}) {
  return createMock<ExtensionContext>({
    hasUI: true,
    mode: "tui",
    ui: {
      custom: vi.fn().mockResolvedValue(undefined),
      select: vi.fn().mockResolvedValue(undefined),
      notify: vi.fn(),
    },
    abort: vi.fn(),
    ...overrides,
  });
}

const DANGEROUS_EVENT = {
  type: "tool_call",
  toolCallId: "dangerous-call",
  toolName: "bash",
  input: { command: "dangerous-cmd" },
} satisfies BashToolCallEvent;

describe("permissionGate extension hook", () => {
  let pi: DeepMocked<ExtensionAPI>;
  let toolCallHandler: ToolCallHandler | undefined;

  beforeEach(async () => {
    vi.mocked(configLoader.getConfig).mockImplementation(() => makeConfig());
    pi = createMock<ExtensionAPI>();
    await permissionGate(pi);
    toolCallHandler = registeredToolCallHandler(pi);
  });

  it("registers the permissionGate feature on request", async () => {
    const registration = pi.events.on.mock.calls.find(
      ([event]) => event === GUARDRAILS_FEATURE_REQUEST_EVENT,
    );

    assert(registration, "feature request handler should be registered");
    registration[1](undefined);
    expect(pi.events.emit).toHaveBeenCalledWith(
      GUARDRAILS_FEATURE_REGISTER_EVENT,
      expect.objectContaining({
        feature: { id: "permissionGate" },
      }),
    );
  });

  it("returns undefined for safe commands", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const result = await toolCallHandler(
      {
        type: "tool_call",
        toolCallId: "safe-call",
        toolName: "bash",
        input: { command: "echo hello" },
      } satisfies BashToolCallEvent,
      createCtx(),
    );
    expect(result).toBeUndefined();
  });

  it("returns undefined for non-bash tools", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const result = await toolCallHandler(
      {
        type: "tool_call",
        toolCallId: "read-call",
        toolName: "read",
        input: { path: "dangerous-cmd" },
      } satisfies ReadToolCallEvent,
      createCtx(),
    );
    expect(result).toBeUndefined();
  });

  it("checks dangerous PowerShell tool commands", async () => {
    vi.mocked(configLoader.getConfig).mockReturnValue(
      makeConfig({
        patterns: [{ pattern: "Remove-Item", description: "recursive delete" }],
      }),
    );
    assert(toolCallHandler, "tool_call handler should be registered");

    const ctx = createCtx({
      ui: { custom: vi.fn().mockResolvedValue("deny"), select: vi.fn() },
    });
    const result = await toolCallHandler(
      {
        type: "tool_call",
        toolCallId: "powershell-call",
        toolName: "powershell",
        input: { command: "Remove-Item -Recurse -Force .\\dir" },
      } satisfies PowerShellToolCallEvent,
      ctx,
    );

    expect(result).toEqual({
      block: true,
      reason: "User denied dangerous command",
    });
    expect(ctx.ui.custom).toHaveBeenCalledOnce();
  });

  it("auto-deny returns terminate: true when the pattern opts in", async () => {
    vi.mocked(configLoader.getConfig).mockReturnValue(
      makeConfig({
        autoDenyPatterns: [
          {
            pattern: "sleep-wait",
            description: "do not sleep-wait",
            terminate: true,
          },
        ],
      }),
    );

    assert(toolCallHandler, "tool_call handler should be registered");
    const result = await toolCallHandler(
      {
        type: "tool_call",
        toolCallId: "sleep-call",
        toolName: "bash",
        input: { command: "echo sleep-wait" },
      } satisfies BashToolCallEvent,
      createCtx(),
    );

    expect(result).toEqual({
      block: true,
      reason: "Command auto-denied: do not sleep-wait",
      terminate: true,
    });
  });

  it("auto-deny without terminate keeps today's result shape", async () => {
    vi.mocked(configLoader.getConfig).mockReturnValue(
      makeConfig({
        autoDenyPatterns: [{ pattern: "sleep-wait", description: "no" }],
      }),
    );

    assert(toolCallHandler, "tool_call handler should be registered");
    const result = await toolCallHandler(
      {
        type: "tool_call",
        toolCallId: "sleep-call",
        toolName: "bash",
        input: { command: "echo sleep-wait" },
      } satisfies BashToolCallEvent,
      createCtx(),
    );

    expect(result).toEqual({
      block: true,
      reason: "Command auto-denied: no",
    });
    expect(result).not.toHaveProperty("terminate");
  });

  it("deny returns { block: true } without aborting the turn", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const ctx = createCtx({
      ui: { custom: vi.fn().mockResolvedValue("deny"), select: vi.fn() },
    });

    const result = await toolCallHandler(DANGEROUS_EVENT, ctx);

    expect(result).toEqual({
      block: true,
      reason: "User denied dangerous command",
    });
    expect(ctx.abort).not.toHaveBeenCalled();
    expect(pi.events.emit).toHaveBeenCalledWith(
      GUARDRAILS_ACTION_BLOCKED_EVENT,
      expect.objectContaining({
        block: expect.objectContaining({ source: "user" }),
      }),
    );
  });

  it("stop calls ctx.abort() and returns { block: true } with user-stop source", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const ctx = createCtx({
      ui: { custom: vi.fn().mockResolvedValue("stop"), select: vi.fn() },
    });

    const result = await toolCallHandler(DANGEROUS_EVENT, ctx);

    expect(result).toEqual({
      block: true,
      reason: "User declined and stopped dangerous command",
    });
    expect(ctx.abort).toHaveBeenCalledTimes(1);
    expect(pi.events.emit).toHaveBeenCalledWith(
      GUARDRAILS_ACTION_BLOCKED_EVENT,
      expect.objectContaining({
        block: expect.objectContaining({ source: "user-stop" }),
      }),
    );
  });

  it("allow once returns undefined and does not abort", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const ctx = createCtx({
      ui: { custom: vi.fn().mockResolvedValue("allow"), select: vi.fn() },
    });

    const result = await toolCallHandler(DANGEROUS_EVENT, ctx);
    expect(result).toBeUndefined();
    expect(ctx.abort).not.toHaveBeenCalled();

    const opened = pi.events.emit.mock.calls.find(
      ([event]) => event === GUARDRAILS_PROMPT_OPENED_EVENT,
    )?.[1] as GuardrailsPromptOpenedPayload | undefined;
    assert(opened, "prompt opened event should be emitted");
    expect(pi).toHaveEmitted(
      GUARDRAILS_PROMPT_CLOSED_EVENT,
      expect.objectContaining({ prompt: { id: opened.prompt.id } }),
    );
  });

  it("closes the prompt when its UI throws", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const ctx = createCtx({
      ui: {
        custom: vi.fn().mockRejectedValue(new Error("UI failed")),
        select: vi.fn(),
      },
    });

    await expect(toolCallHandler(DANGEROUS_EVENT, ctx)).rejects.toThrow(
      "UI failed",
    );

    const opened = pi.events.emit.mock.calls.find(
      ([event]) => event === GUARDRAILS_PROMPT_OPENED_EVENT,
    )?.[1] as GuardrailsPromptOpenedPayload | undefined;
    assert(opened, "prompt opened event should be emitted");
    expect(pi).toHaveEmitted(
      GUARDRAILS_PROMPT_CLOSED_EVENT,
      expect.objectContaining({ prompt: { id: opened.prompt.id } }),
    );
  });

  it("RPC fallback exposes 'Decline and stop' and maps it to stop", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const select = vi.fn().mockResolvedValue("Decline and stop");
    const ctx = createCtx({
      ui: { custom: vi.fn().mockResolvedValue(undefined), select },
    });

    const result = await toolCallHandler(DANGEROUS_EVENT, ctx);

    expect(select).toHaveBeenCalledWith(
      expect.stringContaining("test danger"),
      expect.arrayContaining([
        "Allow once",
        "Allow for session",
        "Deny",
        "Decline and stop",
      ]),
    );
    expect(result).toEqual({
      block: true,
      reason: "User declined and stopped dangerous command",
    });
    expect(ctx.abort).toHaveBeenCalledTimes(1);
  });

  it("RPC fallback title shows the command, indented on every line", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const select = vi.fn().mockResolvedValue("Deny");
    const ctx = createCtx({
      ui: { custom: vi.fn().mockResolvedValue(undefined), select },
    });

    await toolCallHandler(
      { ...DANGEROUS_EVENT, input: { command: "dangerous-cmd \\\n  --force" } },
      ctx,
    );

    const [title] = select.mock.calls[0] ?? [];
    expect(title).toBe(
      "Dangerous command: test danger\n\n    dangerous-cmd \\\n      --force",
    );
  });

  it("non-interactive (no UI) blocks with nonInteractive source and does not abort", async () => {
    assert(toolCallHandler, "tool_call handler should be registered");

    const ctx = createCtx({ hasUI: false });
    const result = await toolCallHandler(DANGEROUS_EVENT, ctx);

    expect(result).toEqual({
      block: true,
      reason: expect.stringContaining("no UI to confirm"),
    });
    expect(ctx.abort).not.toHaveBeenCalled();
    expect(pi.events.emit).toHaveBeenCalledWith(
      GUARDRAILS_ACTION_BLOCKED_EVENT,
      expect.objectContaining({
        block: expect.objectContaining({ source: "nonInteractive" }),
      }),
    );
  });
});

describe("permissionGate auto-deny vs allowed patterns", () => {
  it("auto-deny still blocks when an allowed pattern matches too", async () => {
    vi.mocked(configLoader.getConfig).mockReturnValue(
      makeConfig({
        allowedPatterns: [{ pattern: "git push" }],
        autoDenyPatterns: [
          { pattern: "push --force", description: "no force push" },
        ],
      }),
    );
    const pi = createMock<ExtensionAPI>();
    await permissionGate(pi);
    const handler = registeredToolCallHandler(pi);
    assert(handler, "tool_call handler should be registered");

    const result = await handler(
      {
        type: "tool_call",
        toolCallId: "force-push",
        toolName: "bash",
        input: { command: "git push --force origin main" },
      } as unknown as BashToolCallEvent,
      createCtx(),
    );

    expect(result).toEqual({
      block: true,
      reason: "Command auto-denied: no force push",
    });
  });
});

describe("permissionGate prompt highlighting integration", () => {
  it("highlights the matched dangerous command inside the custom prompt component", async () => {
    vi.mocked(configLoader.getConfig).mockReturnValue(
      makeConfig({
        patterns: [
          { pattern: "rm -rf", description: "recursive force delete" },
        ],
        useBuiltinMatchers: true,
      }),
    );

    const pi = createMock<ExtensionAPI>();
    await permissionGate(pi);
    const handler = registeredToolCallHandler(pi);
    assert(handler, "tool_call handler should be registered");

    let rendered = "";
    const tagTheme = {
      ...NOOP_THEME,
      inverse: (t: string) => `<INV>${t}</INV>`,
    };
    const ctx = createCtx({
      ui: {
        custom: vi.fn().mockImplementation(async (factory) => {
          const component = factory(
            { terminal: { rows: 40, columns: 80 }, requestRender: vi.fn() },
            tagTheme,
            {},
            vi.fn(),
          );
          rendered = component.render(80).join("\n");
          return "deny";
        }),
        select: vi.fn(),
      },
    });

    await handler(
      {
        type: "tool_call",
        toolCallId: "highlight-call",
        toolName: "bash",
        input: { command: "echo safe && rm -rf /tmp/build && echo done" },
      } satisfies BashToolCallEvent,
      ctx,
    );

    expect(rendered).toContain("<INV>rm -rf /tmp/build</INV>");
    expect(rendered).not.toContain("<INV>echo safe");
  });
});
