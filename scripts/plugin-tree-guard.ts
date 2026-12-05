/**
 * A runtime tripwire for the plugin-tree rule (Axiom-zxvh): the plugin's skills/, agents/
 * and commands/ are listed only by axiom-mcp/src/loader/plugin-tree.ts. Loaded with
 * `node --import` by npm test, predeploy and test:full, it makes Axiom code that lists,
 * recursively lists, copies or globs those folders from anywhere else throw. Child node
 * processes inherit it; tools outside the repo or in node_modules (claude, pnpm, VitePress)
 * read the plugin legitimately and are left alone. The rules are in
 * scripts/plugin-tree-guard-rules.ts.
 *
 * It sees only code that runs; scripts/listing-calls.test.ts counts the listing calls in
 * the source to cover the rest.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import module from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { policedCaller, touchedGuardedPath } from "./plugin-tree-guard-rules.ts";

const root = path.join(import.meta.dirname, "..");

function check(api: string, args: unknown[]): void {
  const touched = touchedGuardedPath(api, args, root);
  if (touched === undefined) return;
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 50;
  const stack = new Error().stack ?? "";
  Error.stackTraceLimit = limit;
  if (!policedCaller(stack, root)) return;
  throw new Error(
    `${api}(${path.relative(root, touched)}) lists the plugin's content outside axiom-mcp/src/loader/plugin-tree.ts; ` +
      `read it through the plugin tree instead (scripts/plugin-tree-guard.ts)\n${stack}`,
  );
}

type AnyFunction = (...args: unknown[]) => unknown;
function wrap(target: Record<string, unknown>, name: string, label: string): void {
  const original = target[name];
  if (typeof original !== "function") return;
  target[name] = function guardedCall(this: unknown, ...args: unknown[]) {
    check(label, args);
    return (original as AnyFunction).apply(this, args);
  };
}

const fsApi = fs as unknown as Record<string, unknown>;
const promisesApi = fsp as unknown as Record<string, unknown>;
for (const name of ["readdirSync", "readdir", "opendirSync", "opendir", "cpSync", "cp", "globSync", "glob"]) wrap(fsApi, name, name);
for (const name of ["readdir", "opendir", "cp", "glob"]) wrap(promisesApi, name, name);
module.syncBuiltinESMExports();

// Child node processes (pre-deploy runs several) load the tripwire too.
const self = `--import=${pathToFileURL(import.meta.filename).href}`;
if (!(process.env.NODE_OPTIONS ?? "").includes(self)) {
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${self}`.trim();
}
