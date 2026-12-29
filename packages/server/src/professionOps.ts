import {
  BASE_PACK,
  getProfessionAbility,
  getProfessionById,
  getProfessionByName,
  randomExperienceMonths,
  type Pack
} from '@bunker/shared'
import type { Character, ProfessionEntry, RevealedFlags } from '@bunker/shared'

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/ё/g, 'е')
}

export function findProfession(query: string, pack: Pack = BASE_PACK) {
  const q = norm(query)
  const nameOnly = q.replace(/\s*\([^)]*\)\s*$/, '').trim()
  for (const p of pack.professions) {
    if (norm(p.id) === q || norm(p.name) === q || norm(p.name) === nameOnly) return p
  }
  return getProfessionById(query.trim(), pack) ?? getProfessionByName(nameOnly, pack)
}

export function monthsForTier(label: string): number {
  const ranges: Record<string, [number, number]> = {
    Новичок: [1, 3],
    Стажёр: [4, 12],
    Любитель: [13, 24],
    Опытный: [25, 60],
    Профессионал: [61, 120],
    Эксперт: [121, 180]
  }
  const r = ranges[label]
  if (!r) return Math.floor(Math.random() * 180) + 1
  return r[0] + Math.floor(Math.random() * (r[1] - r[0] + 1))
}

export function makeEntry(professionId: string, months: number): ProfessionEntry {
  return { entryId: crypto.randomUUID(), professionId, experienceMonths: months }
}

export function entryAbility(entry: ProfessionEntry, pack: Pack = BASE_PACK) {
  return getProfessionAbility(entry.professionId, entry.experienceMonths, pack)
}

export function abilityKey(entry: ProfessionEntry): string {
  return `professionAbility:${entry.entryId}`
}

export function parseProfessionInput(text: string, pack: Pack = BASE_PACK): { professionId: string; months: number }[] {
  const out: { professionId: string; months: number }[] = []
  for (const part of text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const m = part.match(/^(.+?)\s*\(([^)]+)\)\s*$/)
    let name = part
    let months: number | null = null
    if (m) {
      name = m[1].trim()
      const inner = m[2].trim()
      const num = Number(inner)
      if (!Number.isNaN(num) && inner !== '') months = Math.max(1, num)
      else months = monthsForTier(inner)
    }
    const prof = findProfession(name, pack)
    if (!prof) throw new Error(`Профессия „${name}“ не найдена`)
    if (months === null) months = randomExperienceMonths()
    out.push({ professionId: prof.id, months })
  }
  return out
}

export function syncRevealed(
  character: Character | null,
  revealed: RevealedFlags,
  pack: Pack = BASE_PACK
): RevealedFlags {
  const next: RevealedFlags = { ...revealed }
  if (!character) {
    for (const k of Object.keys(next)) {
      if (k.startsWith('professionAbility:') || k === 'professionAbility') delete next[k]
    }
    return next
  }
  const entryIds = new Set((character.professions || []).map((e) => e.entryId))
  for (const k of Object.keys(next)) {
    if (k.startsWith('professionAbility:')) {
      const id = k.slice('professionAbility:'.length)
      if (!entryIds.has(id)) delete next[k]
    }
  }
  for (const e of character.professions || []) {
    const ab = entryAbility(e, pack)
    const k = abilityKey(e)
    if (!ab) delete next[k]
  }
  if (next['professionAbility']) {
    delete next['professionAbility']
    for (const e of character.professions || []) {
      const ab = entryAbility(e, pack)
      if (ab) next[abilityKey(e)] = true
    }
  }
  return next
}

export function usedProfessionIds(players: any[]): Set<string> {
  const s = new Set<string>()
  for (const p of players) {
    const ch = p?.character
    if (!ch) continue
    for (const e of ch.professions || []) s.add(e.professionId)
  }
  return s
}

export function pickFreeProfession(used: Set<string>, pack: Pack = BASE_PACK) {
  const pool = pack.professions.filter((p) => !used.has(p.id))
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null
}

export function pickFreeHobby(used: Set<string>, pack: Pack = BASE_PACK) {
  const pool = pack.hobbies.filter((h) => !used.has(h.name))
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null
}

export function pickFreeBigInventory(used: Set<string>, pack: Pack = BASE_PACK) {
  const pool = pack.bigInventory.filter((b) => !used.has(b.name))
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null
}
