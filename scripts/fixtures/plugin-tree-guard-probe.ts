/**
 * Fixture for scripts/plugin-tree-guard.test.ts: repo code that lists what its arguments
 * name, so the tripwire sees an Axiom caller. Never run outside that test.
 *
 *   node --import scripts/plugin-tree-guard.ts <this> <operation> <path> [copy-destination]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";

const [operation, target, destination] = process.argv.slice(2);
if (operation === "readdirSync") fs.readdirSync(target);
else if (operation === "readdir") await fsp.readdir(target);
else if (operation === "recursive") fs.readdirSync(target, { recursive: true });
else if (operation === "cpSync") fs.cpSync(target, destination, { recursive: true });
else if (operation === "globSync") fs.globSync(target);
else if (operation === "reader") (await import("../../axiom-mcp/src/loader/plugin-tree.ts")).readPluginTreeSync(target);
else if (operation === "child") execFileSync(process.execPath, [import.meta.filename, "readdirSync", target], { stdio: "inherit" });
else throw new Error(`unknown operation: ${operation}`);
