/**
 * The rules behind scripts/plugin-tree-guard.ts, with no side effects so they can be tested
 * directly: what counts as touching the plugin's content, and whose calls are policed.
 */
import { Buffer } from "node:buffer";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GUARDED = ["skills", "agents", "commands"];
/** The reader itself, and the leak scan, which reads every shipped file. */
const ALLOWED = [/[\\/]axiom-mcp[\\/](?:src|dist)[\\/]loader[\\/]plugin-tree\.[jt]s$/, /[\\/]scripts[\\/]leak-scan\.ts$/];
/** The tripwire's own files are never the caller it is looking for. */
const OWN = /[\\/]scripts[\\/]plugin-tree-guard(?:-rules)?\.ts$/;
const GLOB_CHARS = /[*?[{]/;

// The volume is case-insensitive by default on macOS, so paths compare case-insensitively.
const fold = (p: string) => path.resolve(p).toLowerCase();
const inside = (child: string, parent: string) => child === parent || child.startsWith(parent + path.sep);
const depthBelow = (child: string, parent: string) => path.relative(parent, child).split(path.sep).length;

function asPath(value: unknown): string | undefined {
  if (value instanceof URL) return fileURLToPath(value);
  if (Buffer.isBuffer(value)) return value.toString();
  return typeof value === "string" ? value : undefined;
}

const optionsAt = (args: unknown[], index: number) =>
  typeof args[index] === "object" && args[index] !== null ? (args[index] as Record<string, unknown>) : {};

/**
 * The guarded folder a filesystem call would read into, or undefined. A recursive listing
 * or copy of a parent folder reads into it too, and a glob reaches it from its cwd.
 */
export function touchedGuardedPath(api: string, args: unknown[], root: string): string | undefined {
  const guarded = GUARDED.map((dir) => fold(path.join(root, ".claude-plugin/plugins/axiom", dir)));
  const reach = (base: string, recursive: boolean, levels = 1) =>
    guarded.find((dir) => inside(base, dir) || (inside(dir, base) && (recursive || levels > depthBelow(dir, base))));

  if (/glob/i.test(api)) {
    const options = optionsAt(args, 1);
    const cwd = asPath(options.cwd) ?? process.cwd();
    const patterns = Array.isArray(args[0]) ? args[0] : [args[0]];
    for (const pattern of patterns) {
      if (typeof pattern !== "string") continue;
      const segments = pattern.split(/[\\/]/);
      const literal = segments.findIndex((segment) => GLOB_CHARS.test(segment));
      // Joined before resolving, so an absolute pattern stays absolute.
      const prefix = segments.slice(0, literal < 0 ? segments.length : literal).join("/");
      const base = fold(path.resolve(cwd, prefix || "."));
      const rest = literal < 0 ? [] : segments.slice(literal);
      const hit = reach(base, rest.includes("**"), rest.length);
      if (hit) return hit;
    }
    return undefined;
  }

  const target = asPath(args[0]);
  if (target === undefined) return undefined;
  const copy = /^cp/.test(api);
  const recursive = optionsAt(args, copy ? 2 : 1).recursive === true;
  // Copying one file lists nothing; only a recursive copy reads a folder's entries.
  if (copy && !recursive) return undefined;
  return reach(fold(target), recursive);
}

/** File paths in a V8 stack trace, top frame first. */
function framePaths(stack: string): string[] {
  const paths: string[] = [];
  for (const line of stack.split("\n").slice(1)) {
    const match = /\((.+?):\d+:\d+\)\s*$/.exec(line) ?? /\bat (?:async )?(.+?):\d+:\d+\s*$/.exec(line);
    if (!match) continue;
    const location = match[1].startsWith("file://") ? fileURLToPath(match[1]) : match[1];
    if (path.isAbsolute(location)) paths.push(location);
  }
  return paths;
}

/**
 * Whether a call with this stack is Axiom's own code going around the reader: some frame is
 * in the repo outside node_modules, and neither the reader nor the leak scan is on the stack.
 */
export function policedCaller(stack: string, root: string): boolean {
  const repo = fold(root);
  const frames = framePaths(stack).filter((file) => !OWN.test(file));
  if (frames.some((file) => ALLOWED.some((allowed) => allowed.test(file)))) return false;
  return frames.some((file) => inside(fold(file), repo) && !/[\\/]node_modules[\\/]/.test(file));
}
