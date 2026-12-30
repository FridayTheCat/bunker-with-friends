import type {
  Catastrophe,
  SpecialCard,
  Character,
  Gender,
  Bunker,
  FoodStatus,
  RevealedFlags,
  HealthSeverity,
  PhobiaDegree,
  Phobia
} from './types'
import type { ExperienceTierKey, ProfessionAbility } from './professions'
import { getProfessionById, getProfessionByName } from './professions'
export { getProfessionById, getProfessionByName } from './professions'
import { BASE_PACK } from './packs/index'
import type { Pack } from './packs/schema'
import { DEFAULT_SETTINGS } from './protocol'

export const HEALTHY_TEXT = 'Идеально здоров'
export const HEALTHY_CHANCE = 0.25

export const ORIENTATIONS = BASE_PACK.orientations.map((o) => o.name)
export const HOBBIES = BASE_PACK.hobbies.map((h) => h.name)
export const TRAITS = BASE_PACK.traits.map((t) => t.name)
export const BUILDS = BASE_PACK.builds.map((b) => b.name)
export const DIAGNOSES = BASE_PACK.diagnoses.map((d) => d.name)
export const ALL_HEALTH_OPTIONS = [HEALTHY_TEXT, ...DIAGNOSES]
export const HEALTH_SEVERITIES = ['лёгкая', 'средняя', 'тяжелая', 'критическая'] as const
export const PHOBIAS = BASE_PACK.phobias.map((p) => p.name)
export const PHOBIA_DEGREES = ['лёгкая', 'выраженная', 'паническая'] as const
export const BIG_INVENTORY = BASE_PACK.bigInventory.map((b) => b.name)
export const BACKPACK = BASE_PACK.backpack.map((b) => b.name)
export const FACTS = BASE_PACK.facts.map((f) => f.name)
export const SPECIAL_CARDS = BASE_PACK.specialCards.map((c) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  voteAffecting: c.voteAffecting
}))
export const CATASTROPHES = BASE_PACK.catastrophes.map((c) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  surfaceDanger: c.surfaceDanger,
  survivalRate: c.survivalRate,
  stayDuration: c.stayDuration
}))
export const BUNKER_LOCATIONS = BASE_PACK.bunker.locations.map((l) => l.name)
export const BUNKER_CONTENTS = BASE_PACK.bunker.contents.map((c) => c.name)
export const BUNKER_FEATURES = BASE_PACK.bunker.features.map((f) => f.name)
export const BUNKER_PREFERRED_CONTENTS: Record<string, string[]> = {}
for (const [catId, contents] of Object.entries(BASE_PACK.bunker.preferredContents)) {
  BUNKER_PREFERRED_CONTENTS[catId] = [...contents]
}

export const SEATS_BY_COUNT: Record<number, number> = {
  4: 2,
  5: 2,
  6: 3,
  7: 3,
  8: 4,
  9: 4,
  10: 5,
  11: 5,
  12: 6,
  13: 6,
  14: 7,
  15: 7
}

export function seatsFor(playerCount: number): number {
  return SEATS_BY_COUNT[playerCount] ?? Math.floor(playerCount / 2)
}

export function getExperienceTier(months: number): ExperienceTierKey {
  if (months <= 3) return 'novice'
  if (months <= 12) return 'trainee'
  if (months <= 24) return 'amateur'
  if (months <= 60) return 'experienced'
  if (months <= 120) return 'professional'
  return 'expert'
}

export function formatProfessionAbility(a: ProfessionAbility | null): string {
  if (!a) return ''
  return `${a.name} · ${a.description}`
}

export function getProfessionAbility(
  professionId: string,
  experienceMonths: number,
  pack: Pack = BASE_PACK
): ProfessionAbility | null {
  const tier = getExperienceTier(experienceMonths)
  if (tier === 'novice' || tier === 'trainee') return null
  const p = getProfessionById(professionId, pack)
  return p?.abilities[tier] ?? null
}

export function experienceLabel(months: number): string {
  if (months <= 3) return 'Новичок'
  if (months <= 12) return 'Стажёр'
  if (months <= 24) return 'Любитель'
  if (months <= 60) return 'Опытный'
  if (months <= 120) return 'Профессионал'
  return 'Эксперт'
}

export function hobbyLabel(months: number): string {
  if (months <= 3) return 'Новичок'
  if (months <= 12) return 'Любитель'
  if (months <= 24) return 'Опытный'
  if (months <= 60) return 'Продвинутый'
  return 'Мастер (гуру)'
}

export type ExperienceLevel = 'Новичок' | 'Стажёр' | 'Любитель' | 'Опытный' | 'Профессионал' | 'Эксперт'

export const EXPERIENCE_LEVELS: ExperienceLevel[] = [
  'Новичок',
  'Стажёр',
  'Любитель',
  'Опытный',
  'Профессионал',
  'Эксперт'
]

export const EXPERIENCE_MONTH_RANGES: Record<ExperienceLevel, [number, number]> = {
  Новичок: [1, 3],
  Стажёр: [4, 12],
  Любитель: [13, 24],
  Опытный: [25, 60],
  Профессионал: [61, 120],
  Эксперт: [121, 180]
}

export const HOBBY_LEVELS = ['Новичок', 'Любитель', 'Опытный', 'Продвинутый', 'Мастер (гуру)'] as const

export function randomExperienceMonths(rng: () => number = Math.random): number {
  const level = randomPick(EXPERIENCE_LEVELS, rng)
  const [min, max] = EXPERIENCE_MONTH_RANGES[level]
  return min + Math.floor(rng() * (max - min + 1))
}

export function randomHobbyLevel(rng: () => number = Math.random): string {
  return randomPick(HOBBY_LEVELS, rng)
}

export function randomExperienceMonthsDifferent(oldMonths: number, rng: () => number = Math.random): number {
  const oldLabel = experienceLabel(oldMonths)
  const others = EXPERIENCE_LEVELS.filter((l) => l !== oldLabel)
  if (others.length === 0) return randomExperienceMonths(rng)
  const level = randomPick(others, rng)
  const [min, max] = EXPERIENCE_MONTH_RANGES[level]
  return min + Math.floor(rng() * (max - min + 1))
}

export function randomPick<T>(arr: readonly T[], rng: () => number = Math.random): T {
  return arr[Math.floor(rng() * arr.length)]!
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function generateCode(rng: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 5; i++) code += alphabet[Math.floor(rng() * alphabet.length)]
  return code
}

export type UsedSets = { professions: Set<string>; hobbies: Set<string>; bigInventory: Set<string> }

function names(section: { name: string }[]): string[] {
  return section.map((s) => s.name)
}

export function generateCharacter(
  used: UsedSets,
  forceHealth?: 'healthy' | 'diagnosis',
  pack: Pack = BASE_PACK,
  rng: () => number = Math.random
): Character {
  const gender: Gender = rng() < 0.5 ? 'm' : 'f'
  const age = 18 + Math.floor(rng() * 63)
  const trait = randomPick(names(pack.traits), rng)

  const professionsPool = pack.professions.filter((p) => !used.professions.has(p.id))
  const professionObj = randomPick(professionsPool.length ? professionsPool : pack.professions, rng)
  used.professions.add(professionObj.id)

  const experienceMonths = randomExperienceMonths(rng)
  const entryId = crypto.randomUUID()
  const professions = [{ entryId, professionId: professionObj.id, experienceMonths }]

  const build = randomPick(names(pack.builds), rng)
  let health: string
  let healthSeverity: HealthSeverity | null = null

  let diagNames: string[]
  if (forceHealth === 'healthy') {
    diagNames = [HEALTHY_TEXT]
  } else if (forceHealth === 'diagnosis') {
    diagNames = [randomPick(names(pack.diagnoses), rng)]
  } else {
    diagNames = [randomPick(ALL_HEALTH_OPTIONS, rng)]
  }

  diagNames = stripHealthyIfDiagnosed(diagNames)

  if (diagNames.length === 1 && diagNames[0] === HEALTHY_TEXT) {
    health = `${HEALTHY_TEXT} · телосложение: ${build}`
  } else {
    health = diagNames.map((d) => `${d} (${randomPick(HEALTH_SEVERITIES, rng)})`).join(', ')
    healthSeverity = randomPick(HEALTH_SEVERITIES, rng)
    health += ` · телосложение: ${build}`
  }

  const hobbiesPool = pack.hobbies.filter((h) => !used.hobbies.has(h.name))
  const hobbyPick = randomPick(hobbiesPool.length ? hobbiesPool : pack.hobbies, rng)
  used.hobbies.add(hobbyPick.name)
  const hobby = `${hobbyPick.name} (${randomHobbyLevel(rng)})`

  const phobia = `${randomPick(names(pack.phobias), rng)} (${randomPick(PHOBIA_DEGREES, rng)})`

  const bigInventoryPool = pack.bigInventory.filter((b) => !used.bigInventory.has(b.name))
  const bigInventoryPick = randomPick(bigInventoryPool.length ? bigInventoryPool : pack.bigInventory, rng)
  used.bigInventory.add(bigInventoryPick.name)
  const bigInventory = bigInventoryPick.name

  const backpack = randomPick(names(pack.backpack), rng)
  const fact = randomPick(names(pack.facts), rng)
  const card = randomPick(pack.specialCards, rng)
  const card2 = randomPick(
    pack.specialCards.filter((c) => c.id !== card.id),
    rng
  )
  const height = 150 + Math.floor(rng() * 51)
  const orientation = randomPick(names(pack.orientations), rng)

  return {
    gender,
    age,
    height,
    orientation,
    trait,
    professions,
    health,
    healthSeverity,
    hobby,
    phobia,
    bigInventory,
    backpack,
    fact,
    specialCardId: card.id,
    specialCardId2: card2.id
  }
}

export function parseHealthString(health: string): { diagnoses: string; bodyBuild: string | null } {
  const marker = ' · телосложение:'
  const idx = health.lastIndexOf(marker)
  if (idx >= 0) {
    return { diagnoses: health.slice(0, idx).trim(), bodyBuild: health.slice(idx + marker.length).trim() }
  }
  return { diagnoses: health.trim(), bodyBuild: null }
}

export function parseHobbyText(text: string): { name: string; level: string; months: number } {
  const m = text.match(/^(.+?)\s*\((.*)\)$/)
  const name = m ? m[1].trim() : text.trim()
  const level = m ? m[2].trim() : 'Новичок'
  const monthByLevel: Record<string, number> = {
    Новичок: 1,
    Любитель: 6,
    Опытный: 18,
    Продвинутый: 36,
    'Мастер (гуру)': 150
  }
  const months = monthByLevel[level] ?? 150
  return { name, level, months }
}

export function parsePhobiaText(text: string): { name: string; degree: PhobiaDegree } {
  const m = text.match(/^(.+?)\s*\(([^)]+)\)$/)
  const name = m ? m[1].trim() : text.trim()
  const degree = m ? (m[2].trim() as PhobiaDegree) : 'лёгкая'
  return { name, degree }
}

function splitEntries(s: string): string[] {
  return splitList(s)
}

export function toPhobiaString(p: string | Phobia): string {
  return typeof p === 'string' ? p : `${p.name} (${p.degree})`
}

export function isPerfectlyHealthy(health: string): boolean {
  const parts = parseHealthString(health || '')
    .diagnoses.split(', ')
    .map((s) => s.trim())
    .filter(Boolean)
  return parts.length > 0 && parts.every((p) => p === HEALTHY_TEXT)
}

export function stripHealthyIfDiagnosed(diagnoses: string[]): string[] {
  const hasHealthy = diagnoses.some((d) => d.trim() === HEALTHY_TEXT)
  const hasDiagnoses = diagnoses.some((d) => d.trim() !== HEALTHY_TEXT)

  if (hasHealthy && hasDiagnoses) {
    return diagnoses.filter((d) => d.trim() !== HEALTHY_TEXT)
  }

  if (hasHealthy && !hasDiagnoses) {
    return [HEALTHY_TEXT]
  }

  return diagnoses
}

export function generateHealthElements(
  count: number,
  pack: Pack = BASE_PACK,
  rng: () => number = Math.random
): string[] {
  const elements: string[] = []
  for (let i = 0; i < count; i++) {
    elements.push(randomPick([HEALTHY_TEXT, ...names(pack.diagnoses)], rng))
  }
  return elements
}

export function sanitizeHealthElements(diagnoses: string[]): string[] {
  return stripHealthyIfDiagnosed(diagnoses)
}

export function regenerateHealth(
  currentHealth: string,
  pack: Pack = BASE_PACK,
  rng: () => number = Math.random
): string {
  const { diagnoses, bodyBuild } = parseHealthString(currentHealth)
  const parts = splitList(diagnoses).filter(Boolean)
  const count = parts.length || 1
  const elements = generateHealthElements(count, pack, rng)
  const clean = sanitizeHealthElements(elements)
  const diag = clean.map((d) => (d === HEALTHY_TEXT ? d : `${d} (${randomPick(HEALTH_SEVERITIES)})`)).join(', ')

  if (clean.length === 1 && clean[0] === HEALTHY_TEXT) {
    return bodyBuild ? `${HEALTHY_TEXT} · телосложение: ${bodyBuild}` : HEALTHY_TEXT
  }

  return bodyBuild ? `${diag} · телосложение: ${bodyBuild}` : diag
}

export function randomDiagnosisValue(pack: Pack = BASE_PACK, rng: () => number = Math.random): string {
  return `${randomPick(names(pack.diagnoses), rng)} (${randomPick(HEALTH_SEVERITIES, rng)})`
}

export function updateHealthSeverities(health: string, severity: HealthSeverity): string {
  const { diagnoses, bodyBuild } = parseHealthString(health)
  const updated = splitEntries(diagnoses).map((e) =>
    e.replace(/\((лёгкая|средняя|тяжелая|критическая)\)/, `(${severity})`)
  )
  const diag = updated.join(', ')
  return bodyBuild ? `${diag} · телосложение: ${bodyBuild}` : diag
}

export function updatePhobiaDegrees(phobia: string, degree: PhobiaDegree): string {
  return splitEntries(phobia)
    .map((e) => e.replace(/\((лёгкая|выраженная|паническая)\)/, `(${degree})`))
    .join(', ')
}

export function randomizeCharacteristic(char: Character, key: string, pack: Pack = BASE_PACK): void {
  const r = () => Math.random()
  switch (key) {
    case 'gender':
      char.gender = r() < 0.5 ? 'm' : 'f'
      break
    case 'age':
      char.age = 18 + Math.floor(r() * 63)
      break
    case 'рост':
      char.height = 150 + Math.floor(r() * 51)
      break
    case 'orientation':
      char.orientation = randomPick(names(pack.orientations), r)
      break
    case 'trait':
      char.trait = randomPick(names(pack.traits), r)
      break
    case 'profession': {
      const used = new Set<string>()
      const entries = char.professions || []
      if (entries.length === 0) {
        const p = randomPick(pack.professions, r)
        used.add(p.id)
        char.professions = [
          { entryId: crypto.randomUUID(), professionId: p.id, experienceMonths: randomExperienceMonths(r) }
        ]
      } else {
        char.professions = entries.map((e: any) => {
          const pool = pack.professions.filter((pr) => !used.has(pr.id))
          const pick = randomPick(pool.length ? pool : pack.professions, r)
          used.add(pick.id)
          return { entryId: e.entryId, professionId: pick.id, experienceMonths: randomExperienceMonths(r) }
        })
      }
      break
    }
    case 'стаж': {
      char.professions = (char.professions || []).map((e) => ({ ...e, experienceMonths: randomExperienceMonths(r) }))
      break
    }
    case 'professionAbility':
      break // computed from profession + стаж, direct randomize prohibited
    case 'health': {
      const existing = parseHealthString(char.health ?? '')
      const build = existing.bodyBuild ?? randomPick(names(pack.builds), r)
      const count = splitEntries(existing.diagnoses).length || 1
      const diags = Array.from(
        { length: count },
        () => `${randomPick(names(pack.diagnoses), r)} (${randomPick(HEALTH_SEVERITIES, r)})`
      )
      char.health = `${diags.join(', ')} · телосложение: ${build}`
      const first = splitEntries(diags.join(', ')).find((d) => d.includes('('))
      char.healthSeverity = first
        ? ((first.match(/\((лёгкая|средняя|тяжелая|критическая)\)/)?.[1] as HealthSeverity) ?? null)
        : null
      break
    }
    case 'степень болезни': {
      const sev = randomPick(HEALTH_SEVERITIES)
      char.healthSeverity = sev
      char.health = updateHealthSeverities(char.health ?? '', sev)
      break
    }
    case 'hobby': {
      const cur =
        typeof char.hobby === 'string'
          ? char.hobby
          : (char.hobby as any)?.name
            ? `${(char.hobby as any).name} (${(char.hobby as any).level})`
            : ''
      const count = splitEntries(cur).length || 1
      char.hobby = Array.from(
        { length: count },
        () => `${randomPick(names(pack.hobbies), r)} (${randomHobbyLevel(r)})`
      ).join(', ')
      break
    }
    case 'phobia': {
      const cur = toPhobiaString(char.phobia)
      const count = splitEntries(cur).length || 1
      char.phobia = Array.from(
        { length: count },
        () => `${randomPick(names(pack.phobias), r)} (${randomPick(PHOBIA_DEGREES, r)})`
      ).join(', ')
      break
    }
    case 'степень фобии': {
      const deg = randomPick(PHOBIA_DEGREES)
      char.phobia = updatePhobiaDegrees(toPhobiaString(char.phobia), deg)
      break
    }
    case 'телосложение': {
      const build = randomPick(names(pack.builds), r)
      if (typeof char.health === 'string') {
        char.health = char.health.replace(/телосложение: .+$/, `телосложение: ${build}`)
      }
      break
    }
    case 'bigInventory':
      char.bigInventory = randomPick(names(pack.bigInventory), r)
      break
    case 'backpack':
      char.backpack = randomPick(names(pack.backpack), r)
      break
    case 'fact':
      char.fact = randomPick(names(pack.facts), r)
      break
    case 'specialCard':
      char.specialCardId = randomPick(pack.specialCards, r).id
      break
    case 'specialCard2':
      char.specialCardId2 = randomPick(pack.specialCards, r).id
      break
  }
}

export function randomCharacteristicValue(
  key: string,
  pack: Pack = BASE_PACK,
  rng: () => number = Math.random
): string {
  const r = () => Math.random()
  switch (key) {
    case 'gender':
      return r() < 0.5 ? 'Мужчина' : 'Женщина'
    case 'age':
      return String(18 + Math.floor(r() * 63))
    case 'рост':
      return String(150 + Math.floor(r() * 51))
    case 'orientation':
      return randomPick(names(pack.orientations), r)
    case 'trait':
      return randomPick(names(pack.traits), r)
    case 'profession': {
      const p = randomPick(pack.professions, r)
      return `${p.name} (${experienceLabel(randomExperienceMonths(r))})`
    }
    case 'стаж':
      return experienceLabel(randomExperienceMonths(r))
    case 'health': {
      return `${randomPick(names(pack.diagnoses), r)} (${randomPick(HEALTH_SEVERITIES, r)})`
    }
    case 'степень болезни':
      return randomPick(HEALTH_SEVERITIES)
    case 'степень фобии':
      return randomPick(PHOBIA_DEGREES)
    case 'телосложение':
      return randomPick(names(pack.builds), r)
    case 'hobby':
      return `${randomPick(names(pack.hobbies), r)} (${randomHobbyLevel(r)})`
    case 'phobia':
      return `${randomPick(names(pack.phobias), r)} (${randomPick(PHOBIA_DEGREES, r)})`
    case 'bigInventory':
      return randomPick(names(pack.bigInventory), r)
    case 'backpack':
      return randomPick(names(pack.backpack), r)
    case 'fact':
      return randomPick(names(pack.facts), r)
    case 'specialCard':
      return randomPick(pack.specialCards, r).name
    case 'specialCard2':
      return randomPick(pack.specialCards, r).name
    case 'professionAbility':
      return ''
    default:
      return String(r())
  }
}

export function generateCatastrophe(id?: string, pack: Pack = BASE_PACK, rng: () => number = Math.random): Catastrophe {
  const cat = id ? pack.catastrophes.find((c) => c.id === id) : randomPick(pack.catastrophes, rng)
  return { ...(cat ?? pack.catastrophes[0]) } as Catastrophe
}

function pluralMonths(n: number): string {
  const abs = Math.abs(n) % 100,
    mod10 = abs % 10
  if (abs > 10 && abs < 20) return 'месяцев'
  if (mod10 === 1) return 'месяц'
  if (mod10 >= 2 && mod10 <= 4) return 'месяца'
  return 'месяцев'
}
function pluralYears(n: number): string {
  const abs = Math.abs(n) % 100,
    mod10 = abs % 10
  if (abs > 10 && abs < 20) return 'лет'
  if (mod10 === 1) return 'год'
  if (mod10 >= 2 && mod10 <= 4) return 'года'
  return 'лет'
}

function parseStayWindow(str: string): { minM: number; maxM: number; unit: 'years' | 'months' } | null {
  const m = String(str ?? '').match(/(\d+)\s*-\s*(\d+)\s*(год|года|лет|месяц|месяца|месяцев)/i)
  if (!m) return null
  const minM = parseInt(m[1], 10),
    maxM = parseInt(m[2], 10)
  const unitWord = m[3].toLowerCase()
  const unit = unitWord.startsWith('месяц') ? 'months' : 'years'
  const toMonths = (x: number) => (unit === 'years' ? x * 12 : x)
  return { minM: toMonths(minM), maxM: toMonths(maxM), unit }
}

function formatBunkerStay(valM: number, unit: 'years' | 'months'): string {
  if (unit === 'months') return `${valM} ${pluralMonths(valM)}`
  const y = valM / 12
  if (Number.isInteger(y)) return `${y} ${pluralYears(y)}`
  const lo = Math.floor(y),
    hi = Math.ceil(y)
  return `${lo}-${hi} ${pluralYears(hi)}`
}

export function generateBunker(
  rng: () => number = Math.random,
  pack: Pack = BASE_PACK,
  catastropheId?: string
): Bunker {
  const location = randomPick(names(pack.bunker.locations), rng)
  const year = 1970 + Math.floor(rng() * 55)
  const areaM2 = 200 + Math.floor(rng() * 801)
  const bedrooms = 2 + Math.floor(rng() * 9)
  const foodRoll = rng()
  let food: FoodStatus = 'enough'
  let foodNote = 'Запасов хватает на весь срок пребывания.'
  if (foodRoll < 0.15) {
    food = 'none'
    foodNote = 'Еды нет. Придётся выходить наружу за припасами.'
  } else if (foodRoll < 0.4) {
    food = 'scarce'
    foodNote = 'Еды мало. Придётся экономить и возможны вылазки за припасами.'
  }
  const stayWindow = catastropheId
    ? parseStayWindow(pack.catastrophes.find((c) => c.id === catastropheId)?.stayDuration ?? '')
    : null
  const fallbackWindow = parseStayWindow('6-12 месяцев')!
  const window = stayWindow ?? fallbackWindow
  const midM = (window.minM + window.maxM) / 2
  const factor = 0.6 + rng() * 0.8
  const stayM = Math.max(1, Math.round(midM * factor))
  const stayDuration = formatBunkerStay(stayM, window.unit)
  const contents = shuffle(names(pack.bunker.contents), rng).slice(0, 6 + Math.floor(rng() * 6))
  const features = shuffle(names(pack.bunker.features), rng).slice(0, 4 + Math.floor(rng() * 5))
  const preferred = catastropheId ? pack.bunker.preferredContents[catastropheId] : undefined
  let finalContents = contents
  if (preferred && rng() < 0.5) {
    const available = preferred.filter((c) => !contents.includes(c))
    const pool = available.length > 0 ? available : preferred
    const replacement = randomPick(pool, rng)
    const idx = Math.floor(rng() * contents.length)
    finalContents = contents.map((c, i) => (i === idx ? replacement : c))
  }
  return { year, location, areaM2, bedrooms, stayDuration, food, foodNote, contents: finalContents, features }
}

export function newRevealedFlags(): RevealedFlags {
  return {
    gender: false,
    age: false,
    orientation: false,
    trait: false,
    profession: false,
    health: false,
    hobby: false,
    phobia: false,
    bigInventory: false,
    backpack: false,
    fact: false,
    specialCard: false,
    specialCard2: false,
    professionAbility: false,
    height: false
  }
}

export const REVEAL_KEYS: (keyof RevealedFlags)[] = [
  'gender',
  'age',
  'orientation',
  'trait',
  'profession',
  'health',
  'hobby',
  'phobia',
  'bigInventory',
  'backpack',
  'fact',
  'specialCard',
  'specialCard2'
]

export const MULTI_KEYS: string[] = [
  'profession',
  'hobby',
  'phobia',
  'health',
  'trait',
  'bigInventory',
  'backpack',
  'fact'
]

export function isMultiKey(key: string): boolean {
  return MULTI_KEYS.includes(key)
}

export function splitList(s: string): string[] {
  return String(s ?? '')
    .split(', ')
    .filter(Boolean)
}

export function joinList(parts: string[]): string {
  return parts.join(', ')
}

export function characterTextValue(char: Character, key: string, pack: Pack = BASE_PACK): string {
  const textFields = ['profession', 'health', 'bigInventory', 'backpack', 'fact', 'стаж', 'степень болезни']
  if (textFields.includes(key)) {
    const direct = (char as any)[key]
    if (typeof direct === 'string' && direct.length > 0) return direct
  }
  switch (key) {
    case 'gender':
      return char.gender === 'm' ? 'Мужчина' : 'Женщина'
    case 'age':
      return char.height > 0 ? `${char.age} · рост: ${char.height}` : String(char.age)
    case 'рост':
      return char.height > 0 ? `${char.height} см` : '—'
    case 'orientation':
      return char.orientation
    case 'trait':
      return char.trait
    case 'profession': {
      const list = (char as any).profession || char.professions || []
      return list
        .map((e: any) => {
          const prof = getProfessionById(e.professionId, pack)
          return `${prof?.name ?? e.professionId} (${experienceLabel(e.experienceMonths)})`
        })
        .join(', ')
    }
    case 'health':
      return char.health
    case 'стаж':
      return char.professions && char.professions.length ? experienceLabel(char.professions[0].experienceMonths) : '—'
    case 'степень болезни':
      return char.healthSeverity ?? '—'
    case 'степень фобии': {
      const p = typeof char.phobia === 'string' ? char.phobia : toPhobiaString(char.phobia)
      const m = p.match(/\((лёгкая|выраженная|паническая)\)/)
      return m ? m[1] : ''
    }
    case 'телосложение': {
      const m = (char.health ?? '').match(/телосложение:\s*(.+)$/)
      return m ? m[1] : ''
    }
    case 'hobby':
      return typeof char.hobby === 'string'
        ? char.hobby
        : char.hobby
          ? `${(char.hobby as any).name} (${(char.hobby as any).level})`
          : ''
    case 'phobia':
      return typeof char.phobia === 'string' ? char.phobia : char.phobia ? toPhobiaString(char.phobia) : ''
    case 'bigInventory':
      return char.bigInventory
    case 'backpack':
      return char.backpack
    case 'fact':
      return char.fact
    case 'specialCard':
      return (
        pack.specialCards.find((c) => c.id === ((char as any).specialCardId || (char as any).specialCard))?.name ?? '—'
      )
    case 'specialCard2':
      return pack.specialCards.find((c) => c.id === (char as any).specialCardId2)?.name ?? '—'
    default:
      return ''
  }
}

export function formatProfession(entry: { professionId: string; experienceMonths: number }): string {
  const p = getProfessionById(entry.professionId)
  return `${p?.name ?? entry.professionId} (${experienceLabel(entry.experienceMonths)})`
}

export function getEntryAbility(
  entry: { professionId: string; experienceMonths: number },
  pack: Pack = BASE_PACK
): ProfessionAbility | null {
  return getProfessionAbility(entry.professionId, entry.experienceMonths, pack)
}

export function abilityRevealKey(entryId: string): string {
  return `professionAbility:${entryId}`
}

export function isAbilityRevealKey(key: string): boolean {
  return key.startsWith('professionAbility:')
}

export function parseAbilityRevealKey(key: string): string | null {
  if (!isAbilityRevealKey(key)) return null
  return key.slice('professionAbility:'.length)
}
