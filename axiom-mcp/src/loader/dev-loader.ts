import { readFile, watch } from 'fs/promises';
import { join } from 'path';
import { parseSkill, parseCommand, parseAgent, parseReferenceFile, applyAnnotations, filterSkillSections } from './parser.js';
import { scanPluginTree } from './plugin-tree.js';
import type { PluginTreeScan } from './plugin-tree.js';
import { resolveSkillName } from './skill-names.js';
import type { Skill, Command, Agent, SkillSection, SkillAnnotations } from './parser.js';
import type { Config, Logger } from '../config.js';
import type { Loader } from './types.js';
import { buildIndex, search } from '../search/index.js';
import type { SearchIndex, SearchResult } from '../search/index.js';
import { buildCatalog } from '../catalog/index.js';
import type { CatalogResult } from '../catalog/index.js';
import { detectXcode, loadAppleDocs } from './xcode-docs.js';

export type ChangeKind = 'skills' | 'commands' | 'agents' | null;

export function classifyChange(relativePath: string): ChangeKind {
  if (/^skills\//.test(relativePath)) return 'skills';
  if (/^commands\//.test(relativePath)) return 'commands';
  if (/^agents\//.test(relativePath)) return 'agents';
  return null;
}

/**
 * Development mode loader - reads live files from Claude Code plugin directory
 */
export class DevLoader implements Loader {
  private skillsCache = new Map<string, Skill>();
  private commandsCache = new Map<string, Command>();
  private agentsCache = new Map<string, Agent>();
  private searchIndex: SearchIndex | null = null;

  constructor(
    private pluginPath: string,
    private logger: Logger,
    private config?: Config,
  ) {}

  private loggedProblems = '';

  /**
   * The plugin tree, from the reader every tool shares. The bundler refuses a layout
   * problem; a live dev server logs each one (once, until they change) and serves the
   * valid rest, so one stray link or folder never takes every skill down. No skills/ at
   * all means the plugin path is wrong, which fails as it always has.
   */
  private async scanTree(): Promise<PluginTreeScan> {
    const scan = await scanPluginTree(this.pluginPath);
    const skillsRoot = scan.problems.find((p) => p.startsWith('skills/: ') || p.startsWith('skills: '));
    if (skillsRoot) {
      throw new Error(`Can't read the plugin at ${this.pluginPath} (${skillsRoot}); set AXIOM_DEV_PATH to the plugin folder`);
    }
    const problems = scan.problems.join('\n');
    if (problems !== this.loggedProblems) {
      for (const problem of scan.problems) this.logger.warn(`Plugin layout: ${problem}`);
      this.loggedProblems = problems;
    }
    return scan;
  }

  /**
   * Load MCP annotations from skill-annotations.json (co-located with axiom-mcp/)
   */
  private async loadAnnotations(): Promise<SkillAnnotations> {
    // Try multiple resolution strategies for skill-annotations.json
    const candidates = [
      join(this.pluginPath, '..', '..', 'axiom-mcp', 'skill-annotations.json'),
      join(process.cwd(), 'skill-annotations.json'),
    ];

    for (const annotationsPath of candidates) {
      try {
        const content = await readFile(annotationsPath, 'utf-8');
        this.logger.debug(`Loaded annotations from: ${annotationsPath}`);
        return JSON.parse(content) as SkillAnnotations;
      } catch {
        // Try next candidate
      }
    }

    this.logger.debug('No skill-annotations.json found, using defaults');
    return {};
  }

  /**
   * Load all skills from the plugin directory
   * Skills live in subdirectories: skills/<name>/SKILL.md
   */
  async loadSkills(): Promise<Map<string, Skill>> {
    const skillsDir = join(this.pluginPath, 'skills');
    this.logger.debug(`Loading skills from: ${skillsDir}`);

    // Invalidate search index so it rebuilds with the new skill set
    this.searchIndex = null;

    try {
      const annotations = await this.loadAnnotations();
      let loadedCount = 0;

      for (const suite of (await this.scanTree()).suites) {
        let skillLoaded = false;
        try {
          const skill = applyAnnotations(parseSkill(await readFile(suite.skillFile, 'utf-8'), suite.name), annotations);
          this.skillsCache.set(skill.name, skill);
          this.logger.debug(`Loaded skill: ${skill.name}`);
          loadedCount++;
          skillLoaded = true;
        } catch (err) {
          this.logger.warn(`Failed to parse skill ${suite.name}: ${(err as Error).message}`);
        }
        if (!skillLoaded) continue;
        // The tree keeps generated auditor copies apart: MCP ships each auditor as a
        // first-class agent and the bundler drops the copies, so dev mode serves the same set.
        for (const sub of suite.subSkills) {
          try {
            const refSkill = applyAnnotations(
              parseReferenceFile(await readFile(sub.path, 'utf-8'), sub.file, suite.name),
              annotations,
            );
            this.skillsCache.set(refSkill.name, refSkill);
            this.logger.debug(`Loaded reference: ${refSkill.name}`);
            loadedCount++;
          } catch (refErr) {
            this.logger.warn(`Failed to parse reference ${suite.name}/skills/${sub.file}: ${(refErr as Error).message}`);
          }
        }
      }

      this.logger.info(`Found ${loadedCount} skills`);

      // Load Apple docs from Xcode (runtime, not bundled)
      if (this.config?.enableAppleDocs !== false) {
        await this.loadAppleDocsIntoCache();
      }

      return this.skillsCache;
    } catch (error) {
      this.logger.error(`Failed to load skills:`, error);
      throw error;
    }
  }

  private async loadAppleDocsIntoCache(): Promise<void> {
    const xcodeConfig = await detectXcode(this.config?.xcodePath);
    if (!xcodeConfig) {
      this.logger.info('Xcode not found, skipping Apple docs');
      return;
    }

    const appleDocs = await loadAppleDocs(xcodeConfig, this.logger);
    for (const [name, skill] of appleDocs) {
      this.skillsCache.set(name, skill);
    }
    this.logger.info(`Loaded ${appleDocs.size} Apple docs from Xcode`);
  }

  /**
   * Load all commands from the plugin directory
   */
  async loadCommands(): Promise<Map<string, Command>> {
    const commandsDir = join(this.pluginPath, 'commands');
    this.logger.debug(`Loading commands from: ${commandsDir}`);

    try {
      const commandFiles = (await this.scanTree()).commands;

      this.logger.info(`Found ${commandFiles.length} command files`);

      for (const { file, path: filePath } of commandFiles) {
        try {
          const content = await readFile(filePath, 'utf-8');
          const command = parseCommand(content, file);
          this.commandsCache.set(command.name, command);
          this.logger.debug(`Loaded command: ${command.name}`);
        } catch (err) {
          this.logger.warn(`Failed to parse command ${file}, skipping`);
        }
      }

      return this.commandsCache;
    } catch (error) {
      this.logger.error(`Failed to load commands:`, error);
      throw error;
    }
  }

  /**
   * Load all agents from the plugin directory
   */
  async loadAgents(): Promise<Map<string, Agent>> {
    const agentsDir = join(this.pluginPath, 'agents');
    this.logger.debug(`Loading agents from: ${agentsDir}`);

    try {
      const agentFiles = (await this.scanTree()).agents;

      this.logger.info(`Found ${agentFiles.length} agent files`);

      for (const { file, path: filePath } of agentFiles) {
        try {
          const agent = parseAgent(await readFile(filePath, 'utf-8'), file);
          this.agentsCache.set(agent.name, agent);
          this.logger.debug(`Loaded agent: ${agent.name}`);
        } catch (err) {
          this.logger.warn(`Failed to parse agent ${file}, skipping: ${(err as Error).message}`);
        }
      }

      return this.agentsCache;
    } catch (error) {
      this.logger.error(`Failed to load agents:`, error);
      throw error;
    }
  }

  async getNames(): Promise<{ skills: string[]; agents: string[] }> {
    if (this.skillsCache.size === 0) await this.loadSkills();
    if (this.agentsCache.size === 0) await this.loadAgents();
    return { skills: [...this.skillsCache.keys()], agents: [...this.agentsCache.keys()] };
  }

  async getSkill(name: string): Promise<Skill | undefined> {
    if (this.skillsCache.size === 0) {
      await this.loadSkills();
    }
    const resolved = resolveSkillName(name, this.skillsCache);
    return resolved === undefined ? undefined : this.skillsCache.get(resolved);
  }

  async getCommand(name: string): Promise<Command | undefined> {
    if (this.commandsCache.size === 0) {
      await this.loadCommands();
    }
    return this.commandsCache.get(name);
  }

  async getAgent(name: string): Promise<Agent | undefined> {
    if (this.agentsCache.size === 0) {
      await this.loadAgents();
    }
    const resolved = resolveSkillName(name, this.agentsCache);
    return resolved === undefined ? undefined : this.agentsCache.get(resolved);
  }

  async getSkillSections(
    name: string,
    sectionNames?: string[],
  ): Promise<{ skill: Skill; content: string; sections: SkillSection[] } | undefined> {
    const skill = await this.getSkill(name);
    if (!skill) return undefined;

    return filterSkillSections(skill, sectionNames);
  }

  async searchSkills(
    query: string,
    options?: { limit?: number; skillType?: string; category?: string; source?: string },
  ): Promise<SearchResult[]> {
    if (this.skillsCache.size === 0) {
      await this.loadSkills();
    }

    if (!this.searchIndex) {
      this.logger.debug('Building search index');
      this.searchIndex = buildIndex(this.skillsCache);
      this.logger.info(`Search index built: ${this.searchIndex.docCount} documents`);
    }

    return search(this.searchIndex, query, options, this.skillsCache);
  }

  async getCatalog(category?: string): Promise<CatalogResult> {
    if (this.skillsCache.size === 0) {
      await this.loadSkills();
    }
    if (this.agentsCache.size === 0) {
      await this.loadAgents();
    }

    return buildCatalog(this.skillsCache, this.agentsCache, category);
  }

  private watchAbort: AbortController | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingKinds = new Set<Exclude<ChangeKind, null>>();
  private onChangeCallback: ((kind: ChangeKind) => void) | null = null;

  onChange(callback: (kind: ChangeKind) => void): void {
    this.onChangeCallback = callback;
  }

  startWatching(): void {
    if (this.watchAbort) return;

    this.watchAbort = new AbortController();
    const signal = this.watchAbort.signal;

    this.logger.info(`Watching for file changes in: ${this.pluginPath}`);

    (async () => {
      try {
        const watcher = watch(this.pluginPath, { recursive: true, signal });
        for await (const event of watcher) {
          if (!event.filename) continue;
          const kind = classifyChange(event.filename);
          if (!kind) continue;

          // Accumulate changed kinds during debounce window
          this.pendingKinds.add(kind);
          if (this.debounceTimer) clearTimeout(this.debounceTimer);
          this.debounceTimer = setTimeout(() => {
            for (const k of this.pendingKinds) {
              this.invalidate(k);
            }
            this.pendingKinds.clear();
          }, 200);
        }
      } catch (err: any) {
        if (err.name === 'AbortError') return;
        this.logger.error('File watcher error:', err);
      }
    })();
  }

  stopWatching(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingKinds.clear();
    if (this.watchAbort) {
      this.watchAbort.abort();
      this.watchAbort = null;
    }
  }

  private invalidate(kind: Exclude<ChangeKind, null>): void {
    this.logger.info(`Invalidating ${kind} cache`);

    switch (kind) {
      case 'skills':
        this.skillsCache.clear();
        this.searchIndex = null;
        break;
      case 'commands':
        this.commandsCache.clear();
        break;
      case 'agents':
        this.agentsCache.clear();
        break;
    }

    this.onChangeCallback?.(kind);
  }
}

/**
 * The SDK's stdio transport ignores the end of its input, and the watcher keeps the process
 * alive, so a client that exits without killing the server would leak it. A pipe ends with
 * 'end'; a reset socket emits only 'close'. Only the watcher stops: exiting here would drop
 * responses still in flight. stopWatching is idempotent.
 */
export function stopWatchingWhenInputCloses(input: NodeJS.EventEmitter, loader: { stopWatching(): void }): void {
  input.on('end', () => loader.stopWatching());
  input.on('close', () => loader.stopWatching());
}
