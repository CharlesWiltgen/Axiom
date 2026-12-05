/**
 * Owns the artifacts derived from SKILL.md frontmatter.
 *
 * Three committed files are generated from frontmatter rather than hand-written:
 *
 *   - the `skills[]` array in `claude-code.json`,
 *   - `commands/ask.md`, built from that array plus the agents on disk, and
 *   - the router and command tables in the plugin README (between markers).
 *
 * Both used to live inline in `set-version.js`, which meant the only way to
 * regenerate a *content* derivation was to run a *version* script — and that
 * script refuses to run without a version argument. On 2026-09-17 a one-line
 * description edit that way sat stale through a green local gate and four red CI
 * runs, and the failing check's own message pointed at the version script.
 *
 * Keeping the generation here gives it a name that says what it does, and lets
 * both callers share one definition instead of diverging copies:
 * `scripts/build-manifest.js` for a content-only regeneration, and
 * `scripts/set-version.js` for a release (which must also stamp versions).
 */

import fs from "node:fs";
import path from "node:path";
import { parseAgentDescription } from "./audit-parity.ts";
import { manifestSkillsFromDisk, readShippedListing } from "./skill-listing.ts";
import type { PluginTree } from "../axiom-mcp/src/loader/plugin-tree.ts";

export interface ListingSkill {
  name: string;
  description: string;
}

export interface ManifestUpdate {
  path: string;
  content: string;
  label: string;
}

/**
 * The /axiom:ask section for each router. Explicit rather than matched: a substring
 * match on name and description filed axiom-games, axiom-macos and axiom-shipping under
 * "Build & Environment" ("building ANY 2D or 3D game") and axiom-ai under "Testing"
 * (Axiom-kb0u). A new router fails generation until it is given a section here.
 */
export const SKILL_CATEGORIES: Record<string, string> = {
  "axiom-apple-docs": "Utility",
  "axiom-build": "Build & Environment",
  "axiom-xcode-mcp": "Build & Environment",
  "axiom-swiftui": "UI & Design",
  "axiom-uikit": "UI & Design",
  "axiom-design": "UI & Design",
  "axiom-accessibility": "UI & Design",
  "axiom-swift": "Code Quality",
  "axiom-concurrency": "Code Quality",
  "axiom-performance": "Debugging & Performance",
  "axiom-data": "Persistence & Storage",
  "axiom-integration": "Integration",
  "axiom-networking": "Integration",
  "axiom-media": "Integration",
  "axiom-location": "Integration",
  "axiom-health": "Integration",
  "axiom-payments": "Integration",
  "axiom-security": "Integration",
  "axiom-ai": "AI, Vision & Graphics",
  "axiom-vision": "AI, Vision & Graphics",
  "axiom-graphics": "AI, Vision & Graphics",
  "axiom-games": "AI, Vision & Graphics",
  "axiom-macos": "Platforms",
  "axiom-watchos": "Platforms",
  "axiom-testing": "Testing",
  "axiom-shipping": "Shipping",
};

export const CATEGORY_ORDER = [
  "Utility",
  "Build & Environment",
  "UI & Design",
  "Code Quality",
  "Debugging & Performance",
  "Persistence & Storage",
  "Integration",
  "AI, Vision & Graphics",
  "Platforms",
  "Testing",
  "Shipping",
];

/** Problems with SKILL_CATEGORIES against the manifest's skill names. */
export function validateSkillCategories(
  names: string[],
  categories: Record<string, string> = SKILL_CATEGORIES,
  order: readonly string[] = CATEGORY_ORDER,
): string[] {
  const errors: string[] = [];
  for (const name of names) {
    const category = Object.hasOwn(categories, name) ? categories[name] : undefined;
    if (!category) errors.push(`${name} has no section in SKILL_CATEGORIES`);
    else if (!order.includes(category)) {
      errors.push(`${name} is in section "${category}", which is not in CATEGORY_ORDER, so it would vanish from /axiom:ask`);
    }
  }
  for (const name of Object.keys(categories)) {
    if (!names.includes(name)) errors.push(`${name} has a section in SKILL_CATEGORIES but is not a manifest skill`);
  }
  return errors;
}

function categorizeSkill(skillName: string): string {
  const category = Object.hasOwn(SKILL_CATEGORIES, skillName) ? SKILL_CATEGORIES[skillName] : undefined;
  if (!category || !CATEGORY_ORDER.includes(category)) {
    throw new Error(`${skillName} has no /axiom:ask section in CATEGORY_ORDER: add it to SKILL_CATEGORIES, or add its section to CATEGORY_ORDER, in scripts/manifest.ts`);
  }
  return category;
}

/**
 * A period that ends a sentence: not after a one-letter word ("e.g.", "i.e.", "U.S.") or
 * "vs". The caller requires whitespace or the end after it, so "6.2" and ".swift" never match.
 * Word edges are spelled out because `\b` is ASCII-only even under the `u` flag: it found a
 * "one-letter word" at the end of "café", "isn't" and "user's".
 */
export const SENTENCE_PERIOD = String.raw`(?<!(?:^|[^\p{L}\p{N}'’])\p{L}|(?:^|[^\p{L}\p{N}])[Vv][Ss])\.`;

/** Group skills by category. */
function categorizeSkills(skills: ListingSkill[]): Record<string, ListingSkill[]> {
  const categories: Record<string, ListingSkill[]> = {};

  for (const skill of skills) {
    const category = categorizeSkill(skill.name);

    if (!categories[category]) {
      categories[category] = [];
    }

    categories[category].push(skill);
  }

  // Sort skills within each category by name
  for (const category of Object.keys(categories)) {
    categories[category].sort((a, b) => a.name.localeCompare(b.name, "en"));
  }

  return categories;
}

/** Generate skills section markdown. */
function generateSkillsSection(categories: Record<string, ListingSkill[]>): string {
  let markdown = "## Skills Reference\n\n";

  for (const category of CATEGORY_ORDER) {
    const skills = categories[category];
    if (!skills || skills.length === 0) continue;

    markdown += `### ${category}\n\n`;

    for (const skill of skills) {
      // Truncate description to first sentence or 120 chars
      let desc = skill.description;
      // The stop must be followed by whitespace or the end: "Swift 6.2" and ".swift" are not sentence ends.
      const firstSentence = desc.match(new RegExp(String.raw`^[\s\S]*?(?:${SENTENCE_PERIOD}|[!?])(?=\s|$)`, "u"));
      if (firstSentence) {
        desc = firstSentence[0];
      } else if (desc.length > 120) {
        desc = desc.substring(0, 120) + "...";
      }

      markdown += `- **${skill.name}** — ${desc}\n`;
    }

    markdown += "\n";
  }

  // The template supplies the blank line after each section.
  return markdown.trimEnd();
}

/**
 * A short label for an agent: its first trigger, or the phrase before the first clause
 * marker. Used only for Codex's `short_description` display label; /axiom:ask shows the
 * whole first sentence (agentFirstSentence), because the model routes on every trigger.
 * Separators inside parentheses, quotes or code spans never cut.
 */
export function agentSummary(description: string): string {
  const prefix = description.match(/^Use (?:this agent )?(when|to|for) (?:the user (?:mentions|wants(?: to)?|has) )?/i);
  const isTriggerList = prefix?.[1].toLowerCase() === "when";
  const text = prefix ? description.slice(prefix[0].length) : description;

  const markers = String.raw` ?—| – | - | including | such as |${SENTENCE_PERIOD}(?=\s)`;
  const clauseMarker = new RegExp(isTriggerList ? `,|${markers}` : markers, "yu");
  // An unpaired backtick is a stray character, not the start of a code span.
  const backticksPair = (text.match(/`/g)?.length ?? 0) % 2 === 0;
  let depth = 0;
  let quoted = false;
  let singleQuoted = false;
  let code = false;
  let end = text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "`" && backticksPair) code = !code;
    else if (code) continue;
    else if (ch === '"') {
      // After a digit a straight quote is an inch mark (13").
      if (quoted) quoted = false;
      else if (!/\d/.test(text[i - 1] ?? "")) quoted = true;
    } else if (ch === "‘") singleQuoted = true;
    else if (ch === "’") {
      // Followed by a letter it is an apostrophe ("don’t", "app’s"), not a closing quote.
      if (!/\p{L}/u.test(text[i + 1] ?? "")) singleQuoted = false;
    } else if (ch === "(" || ch === "“") depth++;
    else if (ch === ")" || ch === "”") depth = Math.max(0, depth - 1);
    else if (depth === 0 && !quoted && !singleQuoted) {
      clauseMarker.lastIndex = i;
      if (clauseMarker.test(text)) {
        end = i;
        break;
      }
    }
  }
  return text.slice(0, end).trim().replace(/\.$/, "");
}

/**
 * The agent's first sentence, with "Use this agent when/to/for" shortened to "Use when/to/for".
 * /axiom:ask routes agents from this text, so it keeps every trigger term (Axiom-ir1f).
 */
export function agentFirstSentence(description: string): string {
  const sentence = description.match(new RegExp(String.raw`^[\s\S]*?${SENTENCE_PERIOD}(?=\s|$)`, "u"))?.[0] ?? description;
  return sentence.trim().replace(/^Use this agent (when|to|for)\b/i, "Use $1");
}

/** Generate agents section markdown. */
function generateAgentsSection(agents: ListingSkill[]): string {
  let markdown = "## Agents Reference\n\n";
  markdown +=
    'When user asks to "audit", "review", "scan", or "check" code, launch the appropriate agent:\n\n';

  // Sort agents by name
  const sortedAgents = [...agents].sort((a, b) => a.name.localeCompare(b.name, "en"));

  for (const agent of sortedAgents) {
    markdown += `- **${agent.name}** — ${agentFirstSentence(agent.description)}\n`;
  }

  return markdown.trimEnd();
}

/**
 * The manifest's `commands[]`: every top-level `commands/*.md`, in the committed
 * order, with new files appended alphabetically. Hand-maintained, it let a command
 * file go unlisted through every gate, and the Cursor build, which reads this
 * array, silently dropped it (Axiom-k05u).
 */
export function manifestCommandsFromDisk(tree: PluginTree, committed: string[]): string[] {
  const onDisk = tree.commands.map((c) => `./commands/${c.file}`);
  const present = new Set(onDisk);
  const kept = committed.filter((c, i) => present.has(c) && committed.indexOf(c) === i);
  const added = onDisk.filter((c) => !kept.includes(c)).sort();
  return [...kept, ...added];
}

// Read agents from disk — name + description from each agent's frontmatter.
//
// Agents are deliberately NOT listed in claude-code.json (see
// .claude/rules/skill-descriptions.md: only router skills go in the
// manifest, to stay under the description budget). Reading
// `claudeCode.agents` therefore always yielded [], so /axiom:ask shipped
// claiming "0 autonomous agents" with an empty Agents Reference — the
// natural-language entry point could not route to any of them.
export function readAgentsFromDisk(tree: PluginTree): ListingSkill[] {
  return tree.agents.map((agent) => {
    // The first non-empty line of the description is the trigger sentence, whether the
    // description is a block scalar or written on one line.
    const description = parseAgentDescription(fs.readFileSync(agent.path, "utf8")) ?? "";
    return { name: agent.name, description: description.split("\n").find((l) => l.trim())?.trim() ?? "" };
  });
}

/** Generate the complete ask.md from the template plus the manifest and agents. */
export function generateAskMd(claudeCode: { skills?: ListingSkill[] }, tree: PluginTree): string {
  const skills = claudeCode.skills || [];
  const agents = readAgentsFromDisk(tree);

  // Group skills by category
  const categories = categorizeSkills(skills);

  // Generate sections
  const skillsSection = generateSkillsSection(categories);
  const agentsSection = generateAgentsSection(agents);

  // Read template and replace placeholders
  const templatePath = path.join(import.meta.dirname, "templates/ask.md.template");
  const template = fs.readFileSync(templatePath, "utf8");

  // Function replacers: a string replacement expands "$&" and friends from the descriptions.
  return template
    .replace("{{skillCount}}", () => String(skills.length))
    .replace("{{agentCount}}", () => String(agents.length))
    .replace("{{skillsSection}}", () => skillsSection)
    .replace("{{agentsSection}}", () => agentsSection);
}

const frontmatterField = (file: string, field: string): string =>
  new RegExp(`^${field}:\\s*(.*)$`, "m").exec(fs.readFileSync(file, "utf8"))?.[1]?.trim() ?? "";
const cell = (text: string) => text.replace(/\|/g, "\\|");

/**
 * The plugin README ships inside every install, and it sat at 0.9.35 for months while
 * the routers and commands changed under it (found 2026-10-13). Its router and command
 * tables are generated from frontmatter between markers; everything else is hand-written.
 */
export function renderPluginReadmeTables(readme: string, tree: PluginTree): string {
  // readShippedListing reads only the frontmatter and refuses a block-scalar description,
  // which a whole-file regex would render as ">".
  const routers = readShippedListing(tree).map(({ name, description }) => {
    const text = description.replace(/^Use when\s+/, "");
    return `| \`${name}\` | ${cell(text.charAt(0).toUpperCase() + text.slice(1))} |`;
  });
  const commands = tree.commands
    .map((c) => `| \`/axiom:${c.name}\` | ${cell(frontmatterField(c.path, "description"))} |`);
  const tables: Record<string, string> = {
    ROUTERS: ["| Router | Use it when |", "|--------|-------------|", ...routers].join("\n"),
    COMMANDS: ["| Command | What it does |", "|---------|--------------|", ...commands].join("\n"),
  };
  for (const key of ["ROUTERS", "COMMANDS"]) {
    for (const edge of ["BEGIN", "END"]) {
      const marker = `<!-- AXIOM_README_${key}_${edge} -->`;
      if (readme.split(marker).length !== 2) throw new Error(`README.md must contain ${marker} exactly once`);
    }
  }
  // Each table must actually be rewritten: markers in the wrong order, or text after one,
  // leave the replace matching nothing, and a stale table would pass as current.
  const rewritten = new Set<string>();
  const out = readme.replace(
    /(<!-- AXIOM_README_(ROUTERS|COMMANDS)_BEGIN -->(\r?\n))(?:[\s\S]*?\r?\n)?(<!-- AXIOM_README_\2_END -->)/g,
    (_m, begin: string, key: string, eol: string, end: string) => {
      rewritten.add(key);
      return `${begin}${tables[key].split("\n").join(eol)}${eol}${end}`;
    },
  );
  for (const key of ["ROUTERS", "COMMANDS"]) {
    if (!rewritten.has(key)) throw new Error(`README.md ${key} table markers are out of order or malformed`);
  }
  return out;
}

/**
 * Regenerate the three frontmatter-derived artifacts: `claude-code.json`'s `skills[]`,
 * `commands/ask.md`, and the plugin README's router and command tables.
 *
 * Mutates `claudeCode.skills` in place (preserving the committed ordering) and
 * returns the write set, so callers can fold it into their own atomic-write pass
 * — `set-version.js` has one, and `build-manifest.js` writes them directly.
 *
 * Version is left untouched: stamping belongs to the caller.
 */
export function manifestUpdates(
  claudeCode: { skills?: ListingSkill[]; commands?: string[] },
  pluginDir: string,
  tree: PluginTree,
): ManifestUpdate[] {
  claudeCode.skills = manifestSkillsFromDisk(
    tree,
    (claudeCode.skills ?? []).map((s) => s.name),
  );
  claudeCode.commands = manifestCommandsFromDisk(tree, claudeCode.commands ?? []);

  // Queue the README only when its tables changed: its prose is hand-written, and
  // set-version --tag refuses a run that would still change a queued file.
  const readmePath = path.join(pluginDir, "README.md");
  const readme = fs.readFileSync(readmePath, "utf8");
  const renderedReadme = renderPluginReadmeTables(readme, tree);

  return [
    {
      path: path.join(pluginDir, "claude-code.json"),
      content: JSON.stringify(claudeCode, null, 2) + "\n",
      label: ".claude-plugin/plugins/axiom/claude-code.json",
    },
    {
      path: path.join(pluginDir, "commands/ask.md"),
      content: generateAskMd(claudeCode, tree),
      label: ".claude-plugin/plugins/axiom/commands/ask.md",
    },
    ...(renderedReadme === readme
      ? []
      : [{ path: readmePath, content: renderedReadme, label: ".claude-plugin/plugins/axiom/README.md" }]),
  ];
}
