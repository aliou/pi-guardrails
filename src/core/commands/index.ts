export type {
  CommandPattern,
  CommandSpan,
  CompiledCommandPattern,
  DangerousCommandCheckOptions,
  DangerousCommandMatch,
  StructuralMatcher,
} from "./dangerous";
export {
  BUILTIN_KEYWORD_PATTERNS,
  BUILTIN_MATCHERS,
  checkDangerousCommand,
  compileCommandPattern,
  compileCommandPatterns,
  findDangerousCommandSpans,
  matchDangerousCommand,
} from "./dangerous";
