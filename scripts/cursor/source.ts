import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { parseAgentTools } from "../inline-auditors.ts";
import { readPluginTreeSync } from "../../axiom-mcp/src/loader/plugin-tree.ts";
import type { PluginTree } from "../../axiom-mcp/src/loader/plugin-tree.ts";
import { compareCursorPaths } from "./compare.ts";
import {
  CURSOR_ALLOWED_AGENT_FIELDS,
  CURSOR_INJECTED_ROUTER,
  assertCursorCapabilityInventory,
} from "./contract.ts";
import type {
  CursorSource,
  SourceAgent,
  SourceCommand,
  SourceHookEntry,
  SourceSkill,
  VirtualFile,
} from "./types.ts";

// Also Axiom's router frontmatter policy for every harness: pre-deploy relies on the Cursor
// render (check 12r) to refuse any other field, as docs-lint.ts lintPluginMarkdown notes, so widening this widens it.
export const CURSOR_ALLOWED_SKILL_FIELDS = new Set(["name", "description", "license"]);
export const CURSOR_ALLOWED_COMMAND_FIELDS = new Set([
  "name",
  "description",
  "argument-hint",
  "argument",
  "disable-model-invocation",
  "allowed-tools",
]);

const RUNTIME_FILES = [
  "hooks/posttool-bash-hints.py",
  "hooks/pretool-crash-route.py",
  "hooks/project_detect.py",
  "hooks/subagent-start.py",
  "hooks/swift-guardrails.py",
  "hooks/user-prompt-submit.py",
  "hooks/version_context.py",
  "hooks/xcode_path.py",
];

function assertSafeRelativePath(relativePath: string): void {
  const normalized = relativePath.replaceAll("\\", "/");
  if (!normalized || path.posix.isAbsolute(normalized) || normalized.split("/").includes("..")) {
    throw new Error(`unsafe source path: ${relativePath}`);
  }
}

function readRegularFile(filename: string, executableForbidden = false): string {
  const stat = fs.lstatSync(filename);
  if (stat.isSymbolicLink()) throw new Error(`symlinked canonical input: ${filename}`);
  if (!stat.isFile()) throw new Error(`canonical input is not a regular file: ${filename}`);
  if (executableForbidden && (stat.mode & 0o111) !== 0) {
    throw new Error(`executable router resource: ${filename}`);
  }
  return fs.readFileSync(filename, "utf8");
}

function parseMarkdown(filename: string, allowedFields: ReadonlySet<string>): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const parsed = matter(readRegularFile(filename));
  const frontmatter = parsed.data as Record<string, unknown>;
  for (const field of Object.keys(frontmatter)) {
    if (!allowedFields.has(field)) {
      throw new Error(`unknown frontmatter field in ${path.basename(filename)}: ${field}`);
    }
  }
  return { frontmatter, body: parsed.content };
}

// Skills, sub-skills and agents come from the plugin-tree reader, which every tool shares;
// the checks below are Cursor's own, on what it is about to generate.
function loadSkills(pluginRoot: string, tree: PluginTree): { skills: SourceSkill[]; excludedMirrors: number } {
  let excludedMirrors = 0;
  const skills = tree.suites.map((suite) => {
    const { frontmatter, body } = parseMarkdown(suite.skillFile, CURSOR_ALLOWED_SKILL_FIELDS);
    if (frontmatter.name !== suite.name) {
      throw new Error(`skill frontmatter name must match directory: ${suite.name}`);
    }
    // Generated auditor mirrors are agents in Cursor, so they are counted, not shipped.
    excludedMirrors += suite.generatedCopies.length;
    const resources: VirtualFile[] = suite.subSkills.map((sub) => {
      const relative = path.relative(pluginRoot, sub.path).split(path.sep).join("/");
      assertSafeRelativePath(relative);
      return { path: relative, content: readRegularFile(sub.path, true), mode: 0o644 };
    });
    return {
      name: suite.name,
      relativeDir: `skills/${suite.name}`,
      frontmatter,
      body,
      resources: resources.sort((left, right) => compareCursorPaths(left.path, right.path)),
    };
  });
  return { skills, excludedMirrors };
}

function loadAgents(tree: PluginTree): SourceAgent[] {
  return tree.agents.map((agent) => {
    const { frontmatter, body } = parseMarkdown(agent.path, CURSOR_ALLOWED_AGENT_FIELDS);
    if (frontmatter.name !== agent.name) throw new Error(`agent frontmatter name must match filename: ${agent.file}`);
    const parsedTools = parseAgentTools(readRegularFile(agent.path));
    if (parsedTools.kind !== "ok") throw new Error(`unparseable agent tools: ${agent.file}`);
    return { name: agent.name, filename: agent.file, frontmatter, body, tools: parsedTools.tools };
  });
}

function loadCommands(pluginRoot: string, manifestCommands: unknown): SourceCommand[] {
  if (!Array.isArray(manifestCommands)) throw new Error("manifest commands must be an array");
  const commandsRoot = path.join(pluginRoot, "commands");
  const commandFiles = manifestCommands.map((entry) => {
    if (typeof entry !== "string") throw new Error("manifest command must be a string");
    const relative = entry.replace(/^\.\//, "");
    assertSafeRelativePath(relative);
    if (!relative.startsWith("commands/") || path.posix.dirname(relative) !== "commands") {
      throw new Error(`invalid manifest command path: ${entry}`);
    }
    return path.posix.basename(relative);
  }).sort();
  if (new Set(commandFiles).size !== commandFiles.length) throw new Error("duplicate manifest command file");
  if (commandFiles.length === 0) throw new Error("manifest declares no commands");
  return commandFiles.map((filename) => {
    const sourcePath = path.join(commandsRoot, filename);
    const { frontmatter, body } = parseMarkdown(sourcePath, CURSOR_ALLOWED_COMMAND_FIELDS);
    const stem = path.basename(filename, ".md");
    // transformCommand emits the file as `axiom-<stem>.md` but the frontmatter name as
    // `axiom-<name>`, so a divergence ships a command whose filename and name disagree.
    // Skills and agents already assert this; commands did not.
    if (typeof frontmatter.name === "string" && frontmatter.name !== stem) {
      throw new Error(`command frontmatter name must match filename: ${filename} declares ${frontmatter.name}`);
    }
    return { name: stem, filename, frontmatter, body };
  });
}

function loadHooks(pluginRoot: string, agents: SourceAgent[]): SourceHookEntry[] {
  const hooksPath = path.join(pluginRoot, "hooks", "hooks.json");
  const hooksDocument = JSON.parse(readRegularFile(hooksPath)) as {
    hooks?: Record<string, Array<{ matcher?: unknown; hooks?: Array<{ command?: unknown }> }>>;
  };
  if (!hooksDocument.hooks || typeof hooksDocument.hooks !== "object") throw new Error("invalid hooks document");
  const entries: SourceHookEntry[] = [];
  for (const event of Object.keys(hooksDocument.hooks).sort()) {
    for (const entry of hooksDocument.hooks[event] ?? []) {
      const matcher = entry.matcher === undefined ? null : entry.matcher;
      if (matcher !== null && typeof matcher !== "string") throw new Error(`invalid hook matcher: ${event}`);
      for (const hook of entry.hooks ?? []) {
        if (typeof hook.command !== "string") throw new Error(`invalid hook command: ${event}`);
        entries.push({ event, matcher, command: hook.command, source: "global", owner: null });
      }
    }
  }
  for (const agent of agents) {
    if (agent.frontmatter.hooks !== undefined) {
      throw new Error(`unsupported plugin agent frontmatter hooks: ${agent.name}`);
    }
  }
  return entries;
}

function assertSkillInventory(skills: SourceSkill[], manifestSkills: unknown): string[] {
  if (!Array.isArray(manifestSkills)) throw new Error("manifest skills must be an array");
  const manifestNames = manifestSkills.map((entry) => {
    const name = (entry as { name?: unknown })?.name;
    if (typeof name !== "string") throw new Error("manifest skill name must be a string");
    return name;
  }).sort();
  const filesystemNames = skills.map((skill) => skill.name).sort();
  const difference = filesystemNames.filter((name) => !manifestNames.includes(name));
  const missing = manifestNames.filter((name) => !filesystemNames.includes(name));
  if (difference.join("\0") !== CURSOR_INJECTED_ROUTER || missing.length > 0) {
    throw new Error("filesystem and manifest skill inventories differ");
  }
  return manifestNames;
}

export function loadCursorSource(root: string): CursorSource {
  const pluginRoot = path.join(root, ".claude-plugin", "plugins", "axiom");
  const manifest = JSON.parse(readRegularFile(path.join(pluginRoot, "claude-code.json"))) as Record<string, unknown>;
  for (const field of ["version", "description", "author", "license"] as const) {
    if (typeof manifest[field] !== "string") throw new Error(`manifest ${field} must be a string`);
  }
  const tree = readPluginTreeSync(pluginRoot);   // a layout the reader cannot represent stops the build here
  const loadedSkills = loadSkills(pluginRoot, tree);
  const skills = loadedSkills.skills;
  const agents = loadAgents(tree);
  const manifestSkillNames = assertSkillInventory(skills, manifest.skills);
  const commands = loadCommands(pluginRoot, manifest.commands);
  assertCursorCapabilityInventory({
    routers: skills.map((skill) => skill.name),
    agents: agents.map((agent) => agent.name),
    commands: commands.map((command) => command.name),
  });
  const runtimeFiles = RUNTIME_FILES.map((relative) => ({
    path: relative,
    content: readRegularFile(path.join(pluginRoot, relative)),
    mode: 0o644 as const,
  }));
  return {
    version: manifest.version as string,
    description: manifest.description as string,
    author: manifest.author as string,
    license: manifest.license as string,
    manifestSkillNames,
    skills,
    excludedMirrors: loadedSkills.excludedMirrors,
    agents,
    commands,
    hooks: loadHooks(pluginRoot, agents),
    logo: typeof manifest.logo === "string" ? manifest.logo : "",
    runtimeFiles,
  };
}
