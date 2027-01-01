#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { EFFECTS } = require('../packages/shared/dist/index.js')

const DATA_PATH = path.resolve('packages/shared/src/content/packs/base/professions.json')
const OUT_PATH = path.resolve('docs/effects-review.md')
const KIND_ORDER = { events: 0, rewrite: 1, inspect: 2, manual: 3 }

const professions = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'))

const groups = new Map()
for (const prof of professions) {
  for (const tier of Object.keys(prof.abilities)) {
    const ability = prof.abilities[tier]
    if (!ability?.effect) continue
    if (!groups.has(ability.effect)) groups.set(ability.effect, [])
    groups.get(ability.effect).push({
      profession: prof.name,
      tier,
      name: ability.name,
      description: ability.description
    })
  }
}

const sorted = [...groups.entries()].sort(
  ([a], [b]) =>
    (KIND_ORDER[EFFECTS[a[0]]?.kind] ?? 99) - (KIND_ORDER[EFFECTS[b[0]]?.kind] ?? 99) || a[0].localeCompare(b[0])
)

const kindTotals = { events: 0, rewrite: 0, inspect: 0, manual: 0 }
const codeTotals = { events: 0, rewrite: 0, inspect: 0, manual: 0 }
for (const [code, items] of groups) {
  const kind = EFFECTS[code]?.kind ?? 'unknown'
  if (kindTotals[kind] === undefined) continue
  kindTotals[kind] += items.length
  codeTotals[kind] += 1
}

const lines = []
lines.push('# Таксономия эффектов: сводка по base/professions.json', '')
lines.push(`Способностей в base: ${professions.reduce((n, p) => n + Object.keys(p.abilities).length, 0)}`)
lines.push('Сортировка: events → rewrite → inspect → manual.')
lines.push('')
lines.push('## Распределение по kind')
lines.push('')
lines.push('| kind | способностей | кодов |')
lines.push('| --- | ---: | ---: |')
for (const kind of ['events', 'rewrite', 'inspect', 'manual']) {
  lines.push(`| ${kind} | ${kindTotals[kind]} | ${codeTotals[kind]} |`)
}
lines.push('')
lines.push('## Коды эффектов')
lines.push('')
for (const [code, items] of sorted) {
  const meta = EFFECTS[code]
  lines.push(`### ${code} — ${meta?.kind ?? 'unknown'} (${items.length})`)
  lines.push('')
  lines.push(`Текст: ${meta?.label ?? 'нет в таксономии'}`)
  lines.push('')
  for (const item of items.slice(0, 2)) {
    lines.push(`- ${item.profession} — ${item.name} (${item.tier})`)
    lines.push(`  ${item.description}`)
  }
  if (items.length > 2) lines.push(`- … ещё ${items.length - 2} способностей`)
  lines.push('')
}

lines.push('## Сироты в таксономии')
lines.push('')
const dataCodes = new Set(groups.keys())
const orphans = Object.keys(EFFECTS).filter((code) => !dataCodes.has(code))
if (orphans.length === 0) {
  lines.push('Нет.')
} else {
  lines.push(orphans.join(', '))
}
lines.push('')

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true })
fs.writeFileSync(OUT_PATH, lines.join('\n'), 'utf8')
console.log(lines.join('\n'))
console.log(`\nSaved to ${path.relative(process.cwd(), OUT_PATH)}`)
