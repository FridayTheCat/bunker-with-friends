#!/usr/bin/env node
/**
 * Импорт новых полей контента из форка в base-пак.
 *
 * Источник: форк martitrofan/bunker-with-friends, коммит
 * 00aa89a07e43ac5ea859b1604b635c671216a401 (можно переопределить аргументом).
 *
 * Переносятся только данные: profession.skills, abilities.effect,
 * poolEntry.skill, poolEntry.consumable и description (только если у нас
 * пусто, а в форке непусто). Игровой код, mini-пак, specialCards и
 * catastrophes не трогаются.
 *
 * Запуск из корня репо:
 *   node scripts/import-fork-content.mjs [sha]
 *
 * Требует, чтобы коммит форка был доступен локально (git fetch fork).
 * Скрипт идемпотентен: повторный прогон не меняет уже импортированное.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const args = process.argv.slice(2)
const REWRITE = args.includes('--rewrite')
const FORK_SHA = args.find((a) => !a.startsWith('--')) ?? '00aa89a07e43ac5ea859b1604b635c671216a401'
const BASE_DIR = resolve('packages/shared/src/content/packs/base')
const FORK_DIR = 'packages/shared/src/content/packs/base'

const TIER_LABELS = {
  amateur: 'Любитель',
  experienced: 'Опытный',
  professional: 'Профессионал',
  expert: 'Эксперт'
}

const EFFECT_GROUPS = {
  a: new Set('ease cure cureTwo calm group harvest garden fix repair upgrade find salvage audit teachSelf'.split(' ')),
  b: new Set('inspect inspectFact readFear investigate'.split(' ')),
  c: new Set(
    'help master rally coach inspire diagnose peek peekType choose predictFood rescue guard saveObject saveFood saveEither escort'.split(
      ' '
    )
  )
}

const GROUP_LABELS = {
  a: '(а) исполнимо ведущим руками',
  b: '(б) требует «тайный просмотр»',
  c: '(в) ждёт механик очков/событий',
  unknown: 'неизвестно (не угадывать)'
}

const SECTIONS = [
  { key: 'professions', file: 'professions.json', kind: 'professions' },
  { key: 'hobbies', file: 'hobbies.json', kind: 'pool' },
  { key: 'diagnoses', file: 'diagnoses.json', kind: 'pool' },
  { key: 'phobias', file: 'phobias.json', kind: 'pool' },
  { key: 'traits', file: 'traits.json', kind: 'pool' },
  { key: 'orientations', file: 'orientations.json', kind: 'pool' },
  { key: 'builds', file: 'builds.json', kind: 'pool' },
  { key: 'backpack', file: 'backpack.json', kind: 'pool' },
  { key: 'bigInventory', file: 'bigInventory.json', kind: 'pool' },
  { key: 'facts', file: 'facts.json', kind: 'pool' }
]

const BUNKER_SECTIONS = [
  { key: 'locations', file: 'bunker.json', kind: 'pool', path: 'bunker.locations' },
  { key: 'contents', file: 'bunker.json', kind: 'pool', path: 'bunker.contents' },
  { key: 'features', file: 'bunker.json', kind: 'pool', path: 'bunker.features' }
]

const NL = (() => {
  const sample = readFileSync(resolve(BASE_DIR, 'professions.json'), 'utf8')
  return sample.includes('\r\n') ? '\r\n' : '\n'
})()

const stringify = (value) => JSON.stringify(value, null, 2).replace(/\n/g, NL) + NL

const clone = (v) => JSON.parse(JSON.stringify(v))

function gitShow(path) {
  return execFileSync('git', ['show', `${FORK_SHA}:${path}`], { encoding: 'utf8' })
}

function readOurs(file) {
  return JSON.parse(readFileSync(resolve(BASE_DIR, file), 'utf8'))
}

function readFork(file) {
  return JSON.parse(gitShow(`${FORK_DIR}/${file}`))
}

function isStubAbility(prof, tier, ab) {
  return ab.name === `тестовое название - ${prof.name}` || ab.description === `тестовое описание - ${TIER_LABELS[tier]}`
}

function isAllStubs(prof) {
  const tiers = Object.keys(prof.abilities)
  return tiers.length > 0 && tiers.every((tier) => isStubAbility(prof, tier, prof.abilities[tier]))
}

function fillDescription(ours, fork) {
  if (typeof ours.description === 'string' && ours.description.trim() !== '') return ours
  if (typeof fork.description === 'string' && fork.description.trim() !== '') {
    return { ...ours, description: fork.description }
  }
  return ours
}

function importPoolEntry(ours, fork) {
  let next = fillDescription(ours, fork)
  let updated = next.description !== ours.description

  if (!Object.prototype.hasOwnProperty.call(next, 'skill') && typeof fork.skill === 'string') {
    next.skill = fork.skill
    updated = true
  }
  if (!Object.prototype.hasOwnProperty.call(next, 'consumable') && typeof fork.consumable === 'boolean') {
    next.consumable = fork.consumable
    updated = true
  }

  return { item: next, updated }
}

function importProfession(ours, fork) {
  let next = fillDescription(ours, fork)
  let updated = next.description !== ours.description

  const forkAbilities = fork.abilities ?? {}
  const oursAbilities = ours.abilities ?? {}

  if (isAllStubs(ours) && Object.keys(oursAbilities).every((tier) => forkAbilities[tier])) {
    next.abilities = clone(forkAbilities)
    updated = true
  } else {
    const merged = clone(oursAbilities)
    for (const tier of Object.keys(merged)) {
      const fab = forkAbilities[tier]
      if (!fab) continue
      if (isStubAbility(ours, tier, merged[tier])) {
        merged[tier] = clone(fab)
        updated = true
      } else if (!merged[tier].effect && fab.effect) {
        merged[tier] = { ...merged[tier], effect: fab.effect }
        updated = true
      }
    }
    next.abilities = merged
  }

  if (!Array.isArray(next.skills) && Array.isArray(fork.skills)) {
    next.skills = clone(fork.skills)
    updated = true
  }

  return { item: next, updated }
}

function verifySection(before, after, kind, label) {
  const problems = []
  if (before.length !== after.length) {
    problems.push(`${label}: длина ${before.length} -> ${after.length}`)
    return problems
  }
  for (let i = 0; i < before.length; i++) {
    const b = before[i]
    const a = after[i]
    if (b.id !== a.id) problems.push(`${label}[${i}].id: ${b.id} -> ${a.id}`)
    if (b.name !== a.name) problems.push(`${label}[${i}].name: ${b.name} -> ${a.name}`)
    if (typeof b.description === 'string' && b.description.trim() !== '' && a.description !== b.description) {
      problems.push(`${label}[${i}].description изменён у непустого`)
    }
    if (kind === 'professions') {
      if (!isAllStubs(b) && JSON.stringify(b.abilities) !== JSON.stringify(a.abilities)) {
        problems.push(`${label}[${i}].abilities изменены у не-заглушки`)
      }
    } else {
      for (const [k, v] of Object.entries(b)) {
        if (JSON.stringify(a[k]) !== JSON.stringify(v)) {
          problems.push(`${label}[${i}].${k} изменён/удалён`)
        }
      }
    }
  }
  return problems
}

const report = {
  forkSha: FORK_SHA,
  sections: [],
  unmatched: [],
  descriptionsFilled: { diagnoses: 0, phobias: 0, total: 0 },
  effectCounts: new Map(),
  verifyProblems: []
}

for (const section of SECTIONS) {
  const before = readOurs(section.file)
  const fork = readFork(section.file)
  const forkById = new Map(fork.map((item) => [item.id, item]))
  const after = []
  let updatedCount = 0
  let fileChanged = false
  const unmatched = []

  for (const oursItem of before) {
    const source = clone(oursItem)
    const forkItem = forkById.get(source.id)
    if (!forkItem) {
      unmatched.push(source.id)
      after.push(source)
      continue
    }
    const { item, updated } =
      section.kind === 'professions' ? importProfession(source, forkItem) : importPoolEntry(source, forkItem)
    if (updated) {
      updatedCount++
      fileChanged = true
    }
    after.push(item)
  }

  report.sections.push({
    key: section.key,
    kind: section.kind,
    ours: before.length,
    fork: fork.length,
    updated: updatedCount,
    unmatched
  })
  for (const id of unmatched) report.unmatched.push(`${section.key}: ${id}`)

  const problems = verifySection(before, after, section.kind, section.key)
  report.verifyProblems.push(...problems)

  if (section.key === 'diagnoses') {
    report.descriptionsFilled.diagnoses = after.filter(
      (item) => typeof item.description === 'string' && item.description.trim() !== ''
    ).length
  }
  if (section.key === 'phobias') {
    report.descriptionsFilled.phobias = after.filter(
      (item) => typeof item.description === 'string' && item.description.trim() !== ''
    ).length
  }
  report.descriptionsFilled.total += after.filter(
    (item) => typeof item.description === 'string' && item.description.trim() !== ''
  ).length

  // effect counts из итоговых профессий
  if (section.kind === 'professions') {
    for (const item of after) {
      for (const ab of Object.values(item.abilities ?? {})) {
        if (typeof ab.effect === 'string') {
          report.effectCounts.set(ab.effect, (report.effectCounts.get(ab.effect) ?? 0) + 1)
        }
      }
    }
  }

  if (fileChanged || REWRITE) {
    writeFileSync(resolve(BASE_DIR, section.file), stringify(after), 'utf8')
  }
}

// bunker.json — три массива в одном файле
{
  const beforeFile = readOurs('bunker.json')
  const forkFile = JSON.parse(gitShow(`${FORK_DIR}/bunker.json`))
  const afterFile = clone(beforeFile)
  let updatedTotal = 0
  let bunkerChanged = false
  const unmatched = []
  const perArray = []

  for (const section of BUNKER_SECTIONS) {
    const before = beforeFile[section.key]
    const fork = forkFile[section.key]
    const forkById = new Map(fork.map((item) => [item.id, item]))
    const target = afterFile[section.key]
    const after = []
    let updatedCount = 0
    const arrayUnmatched = []
    for (const oursItem of target) {
      const forkItem = forkById.get(oursItem.id)
      if (!forkItem) {
        arrayUnmatched.push(oursItem.id)
        after.push(oursItem)
        continue
      }
      const { item, updated } = importPoolEntry(oursItem, forkItem)
      if (updated) {
        updatedCount++
        bunkerChanged = true
      }
      after.push(item)
    }
    afterFile[section.key] = after
    updatedTotal += updatedCount
    perArray.push({
      key: section.key,
      ours: before.length,
      fork: fork.length,
      updated: updatedCount,
      unmatched: arrayUnmatched
    })
    for (const id of arrayUnmatched) unmatched.push(`bunker.${section.key}: ${id}`)
  }

  report.sections.push({
    key: 'bunker',
    kind: 'bunker',
    ours: beforeFile.locations.length + beforeFile.contents.length + beforeFile.features.length,
    fork: forkFile.locations.length + forkFile.contents.length + forkFile.features.length,
    updated: updatedTotal,
    unmatched,
    perArray
  })
  report.verifyProblems.push(...verifySection(beforeFile.locations, afterFile.locations, 'pool', 'bunker.locations'))
  report.verifyProblems.push(...verifySection(beforeFile.contents, afterFile.contents, 'pool', 'bunker.contents'))
  report.verifyProblems.push(...verifySection(beforeFile.features, afterFile.features, 'pool', 'bunker.features'))

  if (bunkerChanged || REWRITE) {
    writeFileSync(resolve(BASE_DIR, 'bunker.json'), stringify(afterFile), 'utf8')
  }
}

const updatedTotal = report.sections.reduce((sum, s) => sum + s.updated, 0)
const effectEntries = [...report.effectCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))

const groupTotals = { a: 0, b: 0, c: 0, unknown: 0 }
for (const [effect, count] of report.effectCounts) {
  const group = EFFECT_GROUPS.a.has(effect)
    ? 'a'
    : EFFECT_GROUPS.b.has(effect)
      ? 'b'
      : EFFECT_GROUPS.c.has(effect)
        ? 'c'
        : 'unknown'
  groupTotals[group] += count
}

console.log(`=== Импорт контента форка ${FORK_SHA} ===`)
console.log('База: packages/shared/src/content/packs/base')
console.log('')
console.log('-- Записи по секциям --')
for (const s of report.sections) {
  const extra =
    s.key === 'professions'
      ? ' (skills + abilities)'
      : s.key === 'hobbies'
        ? ' (skill)'
        : s.key === 'backpack' || s.key === 'bigInventory'
          ? ' (skill + consumable, если есть в форке)'
          : s.key === 'bunker'
            ? ' (skill у contents; features/locations у форка без skill)'
            : s.key === 'diagnoses' || s.key === 'phobias'
              ? ' (description, если непустая в форке)'
              : ''
  console.log(`${s.key}: ${s.updated}/${s.ours} обновлено, ${s.unmatched.length} несопоставлено${extra}`)
  if (s.perArray) {
    for (const p of s.perArray) {
      console.log(`  bunker.${p.key}: ${p.updated}/${p.ours} обновлено, ${p.unmatched.length} несопоставлено`)
    }
  }
}
console.log('')
console.log(`Итого записей обновлено: ${updatedTotal}`)
console.log(`Несопоставленные id: ${report.unmatched.length === 0 ? 'нет' : report.unmatched.length}`)
if (report.unmatched.length) console.log(report.unmatched.map((x) => '  - ' + x).join('\n'))
console.log('')
console.log('-- Описания --')
const diagSection = report.sections.find((s) => s.key === 'diagnoses')
const phobiaSection = report.sections.find((s) => s.key === 'phobias')
console.log(
  `diagnoses: ${report.descriptionsFilled.diagnoses}/${diagSection?.ours ?? 0} заполнено, phobias: ${report.descriptionsFilled.phobias}/${phobiaSection?.ours ?? 0} заполнено, всего: ${report.descriptionsFilled.total}`
)
console.log('(описания заполняются только если в форке непустые, а у нас пустые)')
console.log('')
console.log('-- effect: все значения с количеством --')
console.log(
  `Всего значений: ${[...report.effectCounts.values()].reduce((a, b) => a + b, 0)}, различных: ${report.effectCounts.size}`
)
for (const [effect, count] of effectEntries) {
  const group = EFFECT_GROUPS.a.has(effect)
    ? 'a'
    : EFFECT_GROUPS.b.has(effect)
      ? 'b'
      : EFFECT_GROUPS.c.has(effect)
        ? 'c'
        : 'unknown'
  console.log(`${group.padEnd(7)} ${effect.padEnd(16)} ${count}`)
}
console.log('')
console.log('-- Классификация effect --')
for (const g of ['a', 'b', 'c', 'unknown']) {
  const list = effectEntries
    .filter(([effect]) => {
      const grp = EFFECT_GROUPS.a.has(effect)
        ? 'a'
        : EFFECT_GROUPS.b.has(effect)
          ? 'b'
          : EFFECT_GROUPS.c.has(effect)
            ? 'c'
            : 'unknown'
      return grp === g
    })
    .map(([effect, count]) => `${effect} (${count})`)
  console.log(`${GROUP_LABELS[g]}: ${list.length ? list.join(', ') : 'нет'} [${groupTotals[g]}]`)
}
console.log('')
console.log('-- Неизвестные коды (не угадывать) --')
const unknownEffects = effectEntries.filter(
  ([effect]) => !EFFECT_GROUPS.a.has(effect) && !EFFECT_GROUPS.b.has(effect) && !EFFECT_GROUPS.c.has(effect)
)
console.log(unknownEffects.length ? unknownEffects.map(([e, n]) => `${e} (${n})`).join(', ') : 'нет')
console.log('')
console.log('-- Сверка до/после --')
if (report.verifyProblems.length === 0) {
  console.log('OK: ids, names, порядок элементов и непустые description не изменились; исходные поля не удалены')
} else {
  console.log('ПРОБЛЕМЫ СВЕРКИ:')
  for (const p of report.verifyProblems) console.log('  - ' + p)
  process.exitCode = 1
}
