import type { Pack } from './packs/schema'
import { parseHealthString, parseHobbyText, parsePhobiaText, splitList } from './rules'

export function normalize(s: string): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
}

function stripDegree(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim()
}

function resolvePool(
  pool: { name: string; description?: string }[],
  names: string[]
): { name: string; description: string }[] {
  const result: { name: string; description: string }[] = []
  const seen = new Set<string>()
  for (const raw of names) {
    const key = normalize(stripDegree(raw))
    const entry = pool.find((e) => normalize(e.name) === key)
    if (entry && entry.description && !seen.has(normalize(entry.name))) {
      seen.add(normalize(entry.name))
      result.push({ name: entry.name, description: entry.description })
    }
  }
  return result
}

export function resolveBunkerLocation(pack: Pack, location: string): string | null {
  const key = normalize(location)
  const entry =
    pack.bunker.locations.find((l) => normalize(l.name) === key) ??
    pack.bunker.locations.find((l) => normalize(l.id) === key)
  if (!entry || !entry.description) return null
  return entry.description
}

export function resolveDescriptions(key: string, value: string, pack: Pack): { name: string; description: string }[] {
  switch (key) {
    case 'health': {
      const { diagnoses } = parseHealthString(value)
      return resolvePool(pack.diagnoses, splitList(diagnoses).map(stripDegree))
    }
    case 'phobia': {
      const names = splitList(value).map((v) => parsePhobiaText(v).name)
      return resolvePool(pack.phobias, names)
    }
    case 'hobby': {
      const names = splitList(value).map((v) => parseHobbyText(v).name)
      return resolvePool(pack.hobbies, names)
    }
    case 'trait':
      return resolvePool(pack.traits, splitList(value))
    case 'bigInventory':
      return resolvePool(pack.bigInventory, splitList(value))
    case 'backpack':
      return resolvePool(pack.backpack, splitList(value))
    case 'fact':
      return resolvePool(pack.facts, splitList(value))
    default:
      return []
  }
}
