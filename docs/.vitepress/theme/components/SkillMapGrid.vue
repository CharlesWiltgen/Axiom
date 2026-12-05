<template>
  <div class="skill-map-grid">
    <a
      v-for="domain in domains"
      :key="domain.suite"
      :href="withBase(domain.link)"
      class="domain-card"
      :style="{ borderLeftColor: domain.color }"
    >
      <div class="domain-name">{{ domain.name }}</div>
      <div class="domain-counts">
        <span v-for="(line, i) in domain.counts" :key="i" class="count-line">{{ line }}</span>
      </div>
    </a>
  </div>
</template>

<script setup>
import { withBase } from 'vitepress'
// Generated from the plugin by `npm run build:skill-map`; pre-deploy fails when it is stale.
import cards from '../skill-map.json'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const domains = cards.map((card) => ({
  suite: card.suite,
  name: card.title,
  link: card.link,
  color: card.color,
  counts: [
    card.discipline && `${card.discipline} discipline`,
    card.reference && `${card.reference} reference`,
    card.diagnostic && `${card.diagnostic} diagnostic`,
    card.agents && plural(card.agents, 'agent'),
  ].filter(Boolean),
}))
</script>

<style scoped>
.skill-map-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  margin: 24px 0;
}

.domain-card {
  display: block;
  padding: 16px 20px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  border-left: 4px solid;
  border-radius: 8px;
  text-decoration: none;
  color: inherit;
  transition: all 0.25s ease;
}

.domain-card:hover {
  border-color: var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

.domain-name {
  font-size: 16px;
  font-weight: 600;
  color: var(--vp-c-text-1);
  margin-bottom: 6px;
}

.domain-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.count-line {
  font-size: 13px;
  color: var(--vp-c-text-2);
  white-space: nowrap;
}

@media (min-width: 640px) {
  .skill-map-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (min-width: 960px) {
  .skill-map-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>
