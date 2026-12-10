/**
 * Tool-hook logic ported from Axiom's Claude Code hooks. Pure functions so
 * they're unit-testable; the Pi wiring in index.ts feeds them tool I/O.
 *
 *  - crashFileHint ← pretool-crash-route.py (route crash Reads to axsym)
 *
 * Pi sends the hint as an advisory message before the read; it never blocks.
 */

type CrashKind =
  | "ips"
  | "crash_text"
  | "xccrashpoint_bundle_root"
  | "xccrashpoint_inner_crash"
  | "xccrashpoint_inner_other"
  | "";

/** Categorize a path so the caller can pick the right crash hint. */
export function classifyCrashPath(path: string): CrashKind {
  if (!path) return "";
  const p = path.toLowerCase(); // macOS volumes are case-insensitive: App.IPS is an .ips file
  if (p.endsWith(".xccrashpoint") || p.endsWith(".xccrashpoint/")) return "xccrashpoint_bundle_root";
  if (p.includes(".xccrashpoint/")) {
    return p.endsWith(".crash") ? "xccrashpoint_inner_crash" : "xccrashpoint_inner_other";
  }
  if (p.endsWith(".ips")) return "ips";
  if (p.endsWith(".crash")) return "crash_text";
  return "";
}

const CRASH_HINTS: Record<Exclude<CrashKind, "">, (p: string) => string> = {
  ips: (p) =>
    `This is an .ips crash report. Before reading it as text, run ` +
    `\`axsym crash --format=summary "${p}"\` — it symbolicates against local ` +
    `dSYMs and tags the crash pattern. Analyze the JSON output, not the raw .ips. ` +
    `See the axiom-tools skill (axsym-ref).`,
  crash_text: (p) =>
    `This is an Apple legacy .crash text file. Run ` +
    `\`axsym crash --format=summary "${p}"\` first — axsym parses the legacy ` +
    `format, symbolicates via dSYM discovery, and surfaces pattern_tag + crashed frames.`,
  xccrashpoint_inner_crash: (p) =>
    `This is a .crash inside an .xccrashpoint bundle. Pass it directly to ` +
    `\`axsym crash --format=summary "${p}"\`. Prefer a \`LocallySymbolicated/\` ` +
    `sibling with the same timestamp if present.`,
  xccrashpoint_bundle_root: (p) =>
    `This is an .xccrashpoint bundle (a directory). axsym needs a .crash file ` +
    `inside it — they live at \`${p}/Filters/*/Logs/*.crash\`. List the directory, ` +
    `then pass the right one to \`axsym crash\`.`,
  xccrashpoint_inner_other: () =>
    `This file is inside an .xccrashpoint bundle but isn't the crash payload. ` +
    `For crash analysis, route \`Filters/*/Logs/*.crash\` under the bundle root to ` +
    `\`axsym crash --format=summary\`.`,
};

/** Advisory hint when a crash file is read, or null when the path isn't a crash. */
export function crashFileHint(p: string): string | null {
  const kind = classifyCrashPath(p);
  return kind ? CRASH_HINTS[kind](p) : null;
}

export function inputPath(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const rec = input as Record<string, unknown>;
  const p = rec.path ?? rec.filePath;
  return typeof p === "string" ? p : undefined;
}
