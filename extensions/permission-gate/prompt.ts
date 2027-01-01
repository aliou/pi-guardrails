import { truncateToWidth } from "@aliou/pi-utils-ui";
import { DynamicBorder, highlightCode } from "@earendil-works/pi-coding-agent";
import {
  Container,
  Key,
  matchesKey,
  Spacer,
  Text,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import type { CommandSpan } from "../../src/core/commands";
import { createInputGuard } from "../../src/shared/input-guard";

interface MinimalTheme {
  fg(color: string, text: string): string;
  bg(color: string, text: string): string;
  bold(text: string): string;
  inverse(text: string): string;
}

export interface PermissionGateConfirmOptions {
  highlightSpans?: readonly CommandSpan[];
  language?: string;
}

interface NumberedWrappedRow {
  logicalLineNumber: number;
  rendered: string;
}

interface CommandViewportState {
  maxScrollOffset: number;
  pinnedRows: NumberedWrappedRow[];
  scrollWindowLines: number;
  scrollableRows: NumberedWrappedRow[];
}

const COMMAND_VIEWPORT_LINES = 12;
const ESC = "\x1b";
const DISPLAY_ESC = "\u241b";

function highlightSegment(
  text: string,
  language: string,
  theme: Pick<MinimalTheme, "fg">,
): string {
  try {
    return highlightCode(text, language)[0] ?? "";
  } catch {
    return theme.fg("text", text);
  }
}

function buildStyledLogicalLines(
  command: string,
  theme: Pick<MinimalTheme, "fg" | "inverse">,
  options?: PermissionGateConfirmOptions,
): string[] {
  const safeCommand = command.replaceAll(ESC, DISPLAY_ESC);
  const rawLines = safeCommand.split("\n");
  const language = options?.language ?? "bash";
  const spans = options?.highlightSpans ?? [];

  const result: string[] = [];
  let lineStart = 0;

  for (const rawLine of rawLines) {
    const lineEnd = lineStart + rawLine.length;
    let rendered = "";
    let cursor = 0;

    for (const span of spans) {
      if (span.end <= lineStart) continue;
      if (span.start >= lineEnd) break;
      const start = Math.max(0, span.start - lineStart);
      const end = Math.min(rawLine.length, span.end - lineStart);
      if (end <= start) continue;

      if (start > cursor) {
        rendered += highlightSegment(
          rawLine.slice(cursor, start),
          language,
          theme,
        );
      }
      rendered += theme.inverse(rawLine.slice(start, end));
      cursor = end;
    }

    if (cursor < rawLine.length) {
      rendered += highlightSegment(rawLine.slice(cursor), language, theme);
    }

    result.push(rendered);
    lineStart = lineEnd + 1;
  }

  return result;
}

function buildNumberedWrappedLines(
  styledLines: readonly string[],
  contentWidth: number,
  theme: Pick<MinimalTheme, "fg">,
): NumberedWrappedRow[] {
  const lineNumberWidth = Math.max(2, String(styledLines.length).length);
  const prefixSpacing = 1;
  const textWidth = Math.max(1, contentWidth - lineNumberWidth - prefixSpacing);
  const rows: Array<{ logicalLineNumber: number; rendered: string }> = [];

  for (const [index, styledLine] of styledLines.entries()) {
    const lineNumber = index + 1;
    const wrapped = wrapTextWithAnsi(styledLine, textWidth);
    const wrappedLines = wrapped.length > 0 ? wrapped : [""];
    const prefix = theme.fg(
      "dim",
      String(lineNumber).padStart(lineNumberWidth),
    );

    for (const line of wrappedLines) {
      const closedLine = line.includes(`${ESC}[`) ? `${line}${ESC}[0m` : line;
      rows.push({
        logicalLineNumber: lineNumber,
        rendered: `${prefix} ${closedLine}`,
      });
    }
  }

  return rows;
}

function getCommandViewportState(
  styledLines: readonly string[],
  contentWidth: number,
  theme: Pick<MinimalTheme, "fg">,
): CommandViewportState {
  const numberedRows = buildNumberedWrappedLines(
    styledLines,
    contentWidth,
    theme,
  );
  const pinnedRows = numberedRows.filter((row) => row.logicalLineNumber === 1);
  const scrollableRows = numberedRows.filter(
    (row) => row.logicalLineNumber !== 1,
  );
  const scrollWindowLines = Math.max(
    0,
    COMMAND_VIEWPORT_LINES - pinnedRows.length,
  );

  return {
    maxScrollOffset: Math.max(0, scrollableRows.length - scrollWindowLines),
    pinnedRows,
    scrollWindowLines,
    scrollableRows,
  };
}

function getInitialScrollOffset(
  command: string,
  firstMatch: CommandSpan | undefined,
  styledLines: readonly string[],
  contentWidth: number,
  theme: Pick<MinimalTheme, "fg">,
): number {
  if (!firstMatch) return 0;
  const safeCommand = command.replaceAll(ESC, DISPLAY_ESC);
  const nextSpace = safeCommand.slice(firstMatch.start).search(/\s|$/);
  const linesToMatch = safeCommand
    .slice(0, firstMatch.start + nextSpace)
    .split("\n");
  const { scrollableRows, scrollWindowLines } = getCommandViewportState(
    [...linesToMatch, ...styledLines.slice(linesToMatch.length)],
    contentWidth,
    theme,
  );
  const matchRow =
    scrollableRows.filter((row) => row.logicalLineNumber <= linesToMatch.length)
      .length - 1;
  return matchRow < scrollWindowLines ? 0 : matchRow;
}

function buildRightAlignedBorder(
  width: number,
  themeLine: (s: string) => string,
  label: string,
): string {
  const safeWidth = Math.max(1, width);
  const truncatedLabel = truncateToWidth(label, safeWidth);
  const remaining = safeWidth - visibleWidth(truncatedLabel);
  return themeLine("─".repeat(Math.max(0, remaining)) + truncatedLabel);
}

export function createPermissionGateConfirmComponent(
  command: string,
  description: string,
  inputGuardMs?: number,
  options?: PermissionGateConfirmOptions,
) {
  return (
    tui: { terminal: { rows: number; columns: number }; requestRender(): void },
    theme: MinimalTheme,
    _kb: unknown,
    onResult: (result: "allow" | "allow-session" | "deny" | "stop") => void,
  ) => {
    const tick = createInputGuard(inputGuardMs);
    let armed = false;
    const done: typeof onResult = (result) => {
      if (armed) onResult(result);
    };
    const styledLines = buildStyledLogicalLines(command, theme, options);
    const container = new Container();
    const redBorder = (s: string) => theme.fg("error", s);
    const dimBorder = (s: string) => theme.fg("dim", s);
    let scrollOffset = getInitialScrollOffset(
      command,
      options?.highlightSpans?.[0],
      styledLines,
      Math.max(1, tui.terminal.columns - 4),
      theme,
    );

    container.addChild(new DynamicBorder(redBorder));
    container.addChild(
      new Text(
        theme.fg("error", theme.bold("Dangerous Command Detected")),
        1,
        0,
      ),
    );
    container.addChild(new Spacer(1));
    container.addChild(
      new Text(
        theme.fg("warning", `This command contains ${description}:`),
        1,
        0,
      ),
    );
    container.addChild(new Spacer(1));
    const commandTopBorder = new Text("", 0, 0);
    container.addChild(commandTopBorder);
    const commandText = new Text("", 1, 0);
    container.addChild(commandText);
    const commandBottomBorder = new Text("", 0, 0);
    container.addChild(commandBottomBorder);
    container.addChild(new Spacer(1));
    container.addChild(new Text(theme.fg("text", "Allow execution?"), 1, 0));
    container.addChild(new Spacer(1));
    container.addChild(
      new Text(
        theme.fg(
          "dim",
          "↑/↓ or j/k: scroll • y/enter: allow • a: session • n/esc: deny • s: decline & stop",
        ),
        1,
        0,
      ),
    );
    container.addChild(new DynamicBorder(redBorder));

    return {
      render: (width: number) => {
        const contentWidth = Math.max(1, width - 4);
        const {
          maxScrollOffset,
          pinnedRows,
          scrollWindowLines,
          scrollableRows,
        } = getCommandViewportState(styledLines, contentWidth, theme);
        scrollOffset = Math.max(0, Math.min(scrollOffset, maxScrollOffset));

        const visibleScrollableRows = scrollableRows.slice(
          scrollOffset,
          scrollOffset + scrollWindowLines,
        );
        const visibleRows = [...pinnedRows, ...visibleScrollableRows];
        const linesBelow = Math.max(
          0,
          scrollableRows.length - (scrollOffset + visibleScrollableRows.length),
        );

        commandTopBorder.setText(
          buildRightAlignedBorder(
            width,
            dimBorder,
            scrollOffset > 0 ? `↑ ${scrollOffset} more` : "",
          ),
        );
        commandText.setText(visibleRows.map((row) => row.rendered).join("\n"));
        commandBottomBorder.setText(
          buildRightAlignedBorder(
            width,
            dimBorder,
            linesBelow > 0 ? `↓ ${linesBelow} more` : "",
          ),
        );
        return container.render(width);
      },
      invalidate: () => container.invalidate(),
      handleInput: (data: string) => {
        armed = tick();
        const contentWidth = Math.max(1, tui.terminal.columns - 4);
        const { maxScrollOffset } = getCommandViewportState(
          styledLines,
          contentWidth,
          theme,
        );

        if (matchesKey(data, Key.up) || data === "k") {
          scrollOffset = Math.max(0, scrollOffset - 1);
          tui.requestRender();
        } else if (matchesKey(data, Key.down) || data === "j") {
          scrollOffset = Math.min(maxScrollOffset, scrollOffset + 1);
          tui.requestRender();
        } else if (
          matchesKey(data, Key.enter) ||
          data === "y" ||
          data === "Y"
        ) {
          done("allow");
        } else if (data === "a" || data === "A") {
          done("allow-session");
        } else if (
          matchesKey(data, Key.escape) ||
          data === "n" ||
          data === "N"
        ) {
          done("deny");
        } else if (data === "s" || data === "S") {
          done("stop");
        }
      },
    };
  };
}
