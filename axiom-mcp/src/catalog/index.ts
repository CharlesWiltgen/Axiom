import type { Skill, Agent } from '../loader/parser.js';
import { SUB_SKILL_SEPARATOR } from '../loader/parser.js';

/**
 * Map annotation category slugs to human-readable catalog labels.
 * This is the single source of truth for slug → label mapping.
 */
export const SLUG_TO_LABEL: Record<string, string> = {
  'build': 'Build & Environment',
  'ui': 'UI & Design',
  'data': 'Data & Persistence',
  'concurrency': 'Concurrency & Async',
  'performance': 'Performance',
  'networking': 'Networking',
  'integration': 'System Integration',
  'media': 'Media',
  'accessibility': 'Accessibility',
  'ai': 'Apple Intelligence',
  'ml': 'Machine Learning',
  'vision': 'Computer Vision',
  'graphics': 'Graphics & Metal',
  'games': 'Games',
  'testing': 'Testing',
  'shipping': 'Shipping & Distribution',
  'security': 'Security & Privacy',
  'payments': 'Payments & Wallet',
  'health': 'Health & Fitness',
  'swift': 'Swift Language',
  'macos': 'macOS',
  'watchos': 'watchOS',
  'tools': 'Tools & Docs',
  'general': 'General',
};

/**
 * The catalog category of every skill suite, as a SLUG_TO_LABEL slug. The single source
 * for a sub-skill's category: the annotation generator writes it into each entry, and
 * catalogCategoryLabel falls back to it for a sub-skill not yet annotated. Guessing from
 * suite names filed 64 sub-skills under "General" (Axiom-59x1). A new suite fails the
 * annotation generator until it is added here.
 */
export const SUITE_CATEGORY_SLUGS: Record<string, string> = {
  'axiom-accessibility': 'accessibility',
  'axiom-ai': 'ai',
  'axiom-apple-docs': 'tools',
  'axiom-build': 'build',
  'axiom-concurrency': 'concurrency',
  'axiom-data': 'data',
  'axiom-design': 'ui',
  'axiom-games': 'games',
  'axiom-graphics': 'graphics',
  'axiom-health': 'health',
  'axiom-integration': 'integration',
  'axiom-location': 'integration',
  'axiom-macos': 'macos',
  'axiom-media': 'media',
  'axiom-networking': 'networking',
  'axiom-payments': 'payments',
  'axiom-performance': 'performance',
  'axiom-security': 'security',
  'axiom-shipping': 'shipping',
  'axiom-swift': 'swift',
  'axiom-swiftui': 'ui',
  'axiom-testing': 'testing',
  'axiom-tools': 'tools',
  'axiom-uikit': 'ui',
  'axiom-vision': 'vision',
  'axiom-watchos': 'watchos',
  'axiom-xcode-mcp': 'build',
};

/** Catalog label → slug, so search accepts either (Axiom-59x1). */
export const LABEL_TO_SLUG: Record<string, string> = Object.fromEntries(
  Object.entries(SLUG_TO_LABEL).map(([slug, label]) => [label, slug]),
);

interface CatalogCategory {
  label: string;
  skills: { name: string; description: string; skillType: string; source: string }[];
}

export interface CatalogResult {
  categories: Record<string, CatalogCategory>;
  agents: { name: string; description: string }[];
  totalSkills: number;
  totalAgents: number;
}

/**
 * Map Apple doc filename patterns (loaded from Xcode at runtime) to existing categories.
 */
const APPLE_DOC_CATEGORIES: Record<string, string> = {
  'swiftui': 'UI & Design',
  'uikit': 'UI & Design',
  'appkit': 'UI & Design',
  'widgetkit': 'System Integration',
  'swift-concurrency': 'Concurrency & Async',
  'swift-inlinearray': 'Performance',
  'swiftdata': 'Data & Persistence',
  'storekit': 'System Integration',
  'foundationmodels': 'Apple Intelligence',
  'appintents': 'System Integration',
  'mapkit': 'System Integration',
  'swift-charts': 'UI & Design',
  'implementing-visual': 'Computer Vision',
  'implementing-assistive': 'Accessibility',
  'widgets-for-visionos': 'System Integration',
  'foundation-attributedstring': 'UI & Design',
  'alarmkit': 'System Integration',
  'webkit': 'UI & Design',
  'toolbar': 'UI & Design',
  'styled-text': 'UI & Design',
  'liquid-glass': 'UI & Design',
};

/**
 * Infer a category from a skill's name: Apple docs, and skills outside any suite.
 */
function inferCategoryFromName(name: string): string {
  // Apple diagnostics go to Build & Environment
  if (name.startsWith('apple-diag-')) return 'Build & Environment';

  // Apple guides: match against known patterns
  if (name.startsWith('apple-guide-')) {
    for (const [pattern, category] of Object.entries(APPLE_DOC_CATEGORIES)) {
      if (name.includes(pattern)) return category;
    }
    return 'General';
  }

  if (name.includes('build') || name.includes('xcode') || name.includes('spm') || name.includes('asc-mcp')) return 'Build & Environment';
  if (name.includes('swiftui') || name.includes('uikit') || name.includes('layout') || name.includes('liquid-glass') || name.includes('hig') || name.includes('typography') || name.includes('textkit') || name.includes('animation') || name.includes('ui-recording') || name.includes('ui-testing') || name.includes('sf-symbols') || name.includes('tvos') || name.includes('pencilkit') || name.includes('paperkit')) return 'UI & Design';
  if (name.includes('data') || name.includes('sqlite') || name.includes('grdb') || name.includes('realm') || name.includes('codable') || name.includes('cloud') || name.includes('storage') || name.includes('migration') || name.includes('icloud')) return 'Data & Persistence';
  if (name.includes('concurrency') || name.includes('async') || name.includes('synchroniz') || name.includes('isolated')) return 'Concurrency & Async';
  if (name.includes('performance') || name.includes('energy') || name.includes('memory') || name.includes('profil') || name.includes('hang') || name.includes('display')) return 'Performance';
  if (name.includes('network') || name.includes('url')) return 'Networking';
  if (name.includes('accessibility')) return 'Accessibility';
  if (name.includes('test') || name.includes('xctest') || name.includes('xctrace') || name.includes('axe')) return 'Testing';
  if (name.includes('camera') || name.includes('photo') || name.includes('haptic') || name.includes('now-playing') || name.includes('shazamkit') || name.includes('avfoundation') || name.includes('musickit') || name.includes('carplay') || name.includes('dockkit')) return 'Media';
  if (name.includes('vision')) return 'Computer Vision';
  if (name.includes('foundation-model') || name.includes('intelligence') || name.includes('coreml') || name === 'speech') return 'Apple Intelligence';
  if (name.includes('metal') || name.includes('graphics')) return 'Graphics & Metal';
  if (name.includes('spritekit') || name.includes('scenekit') || name.includes('game')) return 'Games';
  if (name.includes('debug')) return 'Build & Environment';
  if (name.includes('triage') || name.includes('app-store-connect')) return 'Build & Environment';
  if (name.includes('intent') || name.includes('shortcut') || name.includes('widget') || name.includes('extension') || name.includes('storekit') || name.includes('iap') || name.includes('localization') || name.includes('spotlight') || name.includes('privacy') || name.includes('deep-link') || name.includes('app-store') || name.includes('background-process') || name.includes('shipping') || name.includes('push-notif') || name.includes('timer-pattern') || name.includes('eventkit') || name.includes('contacts') || name.includes('alarmkit') || name.includes('live-activit') || name.includes('accessorysetupkit') || name.includes('weatherkit') || name.includes('callkit') || name.includes('app-clip')) return 'System Integration';
  if (name.includes('docs-research') || name.includes('getting-started')) return 'General';
  return 'General';
}

/**
 * A skill's catalog label: its annotation, else its suite's category, else a guess from its
 * name (Apple docs). The catalog and the search index both use it, so a category filter
 * returns the same skills in both.
 */
export function catalogCategoryLabel(name: string, skill: Pick<Skill, 'category'>): string {
  const annotationLabel = skill.category && Object.hasOwn(SLUG_TO_LABEL, skill.category) ? SLUG_TO_LABEL[skill.category] : undefined;
  const suite = name.includes(SUB_SKILL_SEPARATOR) ? name.split(SUB_SKILL_SEPARATOR)[0] : undefined;
  const suiteSlug = suite && Object.hasOwn(SUITE_CATEGORY_SLUGS, suite) ? SUITE_CATEGORY_SLUGS[suite] : undefined;
  return annotationLabel || (suiteSlug ? SLUG_TO_LABEL[suiteSlug] : undefined) || inferCategoryFromName(name);
}

/**
 * Build a structured catalog from skills and agents.
 * Router skills are excluded from the catalog output.
 */
export function buildCatalog(
  skills: Map<string, Skill>,
  agents: Map<string, Agent>,
  filterCategory?: string,
): CatalogResult {
  const categories: Record<string, CatalogCategory> = {};
  let totalSkills = 0;
  // Accept a slug ("security") as well as a label, as search does.
  const wantedLabel = filterCategory && Object.hasOwn(SLUG_TO_LABEL, filterCategory) ? SLUG_TO_LABEL[filterCategory] : filterCategory;

  for (const [name, skill] of skills) {
    // Exclude routers and meta skills from catalog
    if (skill.skillType === 'router' || skill.skillType === 'meta') continue;

    const category = catalogCategoryLabel(name, skill);
    if (wantedLabel && category !== wantedLabel) continue;

    if (!categories[category]) {
      categories[category] = { label: category, skills: [] };
    }

    categories[category].skills.push({
      name: skill.name,
      description: skill.description,
      skillType: skill.skillType,
      source: skill.source || 'axiom',
    });
    totalSkills++;
  }

  // Sort skills within each category by name
  for (const cat of Object.values(categories)) {
    cat.skills.sort((a, b) => a.name.localeCompare(b.name));
  }

  const agentList = Array.from(agents.values())
    .map(a => ({ name: a.name, description: a.description }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    categories,
    agents: filterCategory ? [] : agentList,
    totalSkills,
    totalAgents: agents.size,
  };
}
