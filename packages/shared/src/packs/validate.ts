import { packSchema, EFFECT_SLUG_RE, type Pack } from './schema'
import { SKILL_IDS } from '../skills'
import { EFFECT_IDS } from '../effects'

type Section = {
  key: keyof Pack
  items: { id: string; name: string }[]
}

export interface ValidationError {
  section: string
  id?: string
  message: string
}

function sectionItems(pack: Pack, key: keyof Pack): { id: string; name: string }[] {
  const arr = pack[key]
  if (Array.isArray(arr)) return arr as { id: string; name: string }[]
  if (key === 'bunker') {
    const b = pack.bunker
    return [...b.locations, ...b.contents, ...b.features]
  }
  return []
}

function findDuplicates<T extends { id: string }>(items: T[]): string[] {
  const seen = new Set<string>()
  const dups = new Set<string>()
  for (const it of items) {
    if (seen.has(it.id)) dups.add(it.id)
    seen.add(it.id)
  }
  return [...dups]
}

export function validatePack(pack: unknown): ValidationError[] {
  const errors: ValidationError[] = []

  const parsed = packSchema.safeParse(pack)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        section: (issue.path as string[]).join('.') || 'root',
        message: issue.message
      })
    }
    return errors
  }

  const p = parsed.data

  const sections: Section[] = [
    { key: 'professions', items: p.professions },
    { key: 'specialCards', items: p.specialCards },
    { key: 'catastrophes', items: p.catastrophes },
    { key: 'hobbies', items: p.hobbies },
    { key: 'phobias', items: p.phobias },
    { key: 'diagnoses', items: p.diagnoses },
    { key: 'traits', items: p.traits },
    { key: 'orientations', items: p.orientations },
    { key: 'builds', items: p.builds },
    { key: 'bigInventory', items: p.bigInventory },
    { key: 'backpack', items: p.backpack },
    { key: 'facts', items: p.facts },
    { key: 'bunker', items: [...p.bunker.locations, ...p.bunker.contents, ...p.bunker.features] }
  ]

  for (const { key, items } of sections) {
    // non-empty names
    for (const it of items) {
      if (!it.name || it.name.trim() === '') {
        errors.push({ section: String(key), id: it.id, message: 'name must not be empty' })
      }
      // name must not contain ", " (lists are split/joined via splitList/joinList)
      if (it.name.includes(', ')) {
        errors.push({ section: String(key), id: it.id, message: `name must not contain ", "` })
      }
      // hobbies, phobias, diagnoses name must not contain ( or )
      if (['hobbies', 'phobias', 'diagnoses'].includes(String(key))) {
        if (it.name.includes('(') || it.name.includes(')')) {
          errors.push({ section: String(key), id: it.id, message: 'name must not contain "(" or ")"' })
        }
      }
    }

    // unique ids within section
    const dups = findDuplicates(items)
    for (const id of dups) {
      errors.push({ section: String(key), id, message: `duplicate id "${id}"` })
    }
  }

  // tags: uniqueness within pack
  if (p.tags) {
    const seen = new Set<string>()
    for (const tag of p.tags) {
      if (seen.has(tag)) {
        errors.push({ section: 'tags', id: tag, message: `duplicate tag "${tag}"` })
      }
      seen.add(tag)
    }
  }

  // abilities keys
  const allowedTiers = new Set(['amateur', 'experienced', 'professional', 'expert'])
  for (const prof of p.professions) {
    for (const tier of Object.keys(prof.abilities)) {
      if (!allowedTiers.has(tier)) {
        errors.push({ section: 'professions', id: prof.id, message: `unknown ability tier "${tier}"` })
      }
      const ab = (prof.abilities as Record<string, { name: string; description: string }>)[tier]
      if (!ab.name || ab.name.trim() === '') {
        errors.push({ section: 'professions', id: prof.id, message: `ability ${tier} name must not be empty` })
      }
      if (!ab.description || ab.description.trim() === '') {
        errors.push({ section: 'professions', id: prof.id, message: `ability ${tier} description must not be empty` })
      }
    }
  }

  // skills: только известные id, без дублей; effect — слаг или camelCase id
  for (const prof of p.professions) {
    if (prof.skills) {
      const seen = new Set<string>()
      for (const skill of prof.skills) {
        if (seen.has(skill)) {
          errors.push({ section: 'professions', id: prof.id, message: `duplicate skill "${skill}"` })
        }
        seen.add(skill)
        if (!SKILL_IDS.has(skill)) {
          errors.push({ section: 'professions', id: prof.id, message: `unknown skill "${skill}"` })
        }
      }
    }
    for (const [tier, ab] of Object.entries(prof.abilities)) {
      const effect = (ab as { effect?: string }).effect
      if (effect !== undefined && !EFFECT_SLUG_RE.test(effect)) {
        errors.push({
          section: 'professions',
          id: prof.id,
          message: `ability ${tier} effect "${effect}" is not a slug or camelCase id`
        })
      }
      if (effect !== undefined && !EFFECT_IDS.has(effect)) {
        errors.push({
          section: 'professions',
          id: prof.id,
          message: `ability ${tier} unknown effect "${effect}"`
        })
      }
    }
  }

  // skill у хобби/фобий/диагнозов/черт/ориентаций/строительств/инвентаря/рюкзака/фактов/бункера
  const poolSections: { section: string; items: { id: string; skill?: string }[] }[] = [
    { section: 'hobbies', items: p.hobbies },
    { section: 'phobias', items: p.phobias },
    { section: 'diagnoses', items: p.diagnoses },
    { section: 'traits', items: p.traits },
    { section: 'orientations', items: p.orientations },
    { section: 'builds', items: p.builds },
    { section: 'bigInventory', items: p.bigInventory },
    { section: 'backpack', items: p.backpack },
    { section: 'facts', items: p.facts },
    { section: 'bunker.locations', items: p.bunker.locations },
    { section: 'bunker.contents', items: p.bunker.contents },
    { section: 'bunker.features', items: p.bunker.features }
  ]
  for (const { section, items } of poolSections) {
    for (const item of items) {
      if (item.skill !== undefined && !SKILL_IDS.has(item.skill)) {
        errors.push({ section, id: item.id, message: `unknown skill "${item.skill}"` })
      }
    }
  }

  // preferredContents: catastrophe id must exist, content names must exist
  const catIds = new Set(p.catastrophes.map((c) => c.id))
  const contentNames = new Set(p.bunker.contents.map((c) => c.name))
  for (const [catId, contentNamesList] of Object.entries(p.bunker.preferredContents)) {
    if (!catIds.has(catId)) {
      errors.push({
        section: 'bunker.preferredContents',
        id: catId,
        message: `preferredContents references unknown catastrophe "${catId}"`
      })
    }
    for (const cn of contentNamesList) {
      if (!contentNames.has(cn)) {
        errors.push({
          section: 'bunker.preferredContents',
          id: catId,
          message: `preferredContents references unknown content "${cn}"`
        })
      }
    }
  }

  // pool sizes sufficient for 15 players
  const minPools: Record<string, number> = {
    professions: 15,
    hobbies: 15,
    bigInventory: 15
  }
  for (const [key, min] of Object.entries(minPools)) {
    const items = p[key as keyof Pack] as unknown as { id: string }[]
    if (items.length < min) {
      errors.push({ section: key, message: `pool "${key}" has ${items.length} items, need at least ${min}` })
    }
  }

  // survivalRate is a number, stayDuration parses as existing parseStayWindow format
  // (schema already enforces survivalRate number and stayDuration string; format check below)
  const stayRe = /(\d+)\s*-\s*(\d+)\s*(год|года|лет|месяц|месяца|месяцев)/i
  for (const cat of p.catastrophes) {
    if (!stayRe.test(cat.stayDuration)) {
      errors.push({
        section: 'catastrophes',
        id: cat.id,
        message: `stayDuration "${cat.stayDuration}" does not match parseStayWindow format`
      })
    }
    if (typeof cat.survivalRate !== 'number' || !Number.isFinite(cat.survivalRate)) {
      errors.push({
        section: 'catastrophes',
        id: cat.id,
        message: 'survivalRate must be a finite number'
      })
    }
  }

  return errors
}
