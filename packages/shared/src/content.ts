import { packSchema, type Pack, type PackManifest, type PackMeta } from './packs/schema'
import { validatePack } from './packs/validate'
import type { Profession } from './professions'

import basePackJson from './content/packs/base/pack.json'
import baseProfessions from './content/packs/base/professions.json'
import baseSpecialCards from './content/packs/base/specialCards.json'
import baseCatastrophes from './content/packs/base/catastrophes.json'
import baseHobbies from './content/packs/base/hobbies.json'
import basePhobias from './content/packs/base/phobias.json'
import baseDiagnoses from './content/packs/base/diagnoses.json'
import baseTraits from './content/packs/base/traits.json'
import baseOrientations from './content/packs/base/orientations.json'
import baseBuilds from './content/packs/base/builds.json'
import baseBigInventory from './content/packs/base/bigInventory.json'
import baseBackpack from './content/packs/base/backpack.json'
import baseFacts from './content/packs/base/facts.json'
import baseBunker from './content/packs/base/bunker.json'

import miniPackJson from './content/packs/mini/pack.json'
import miniProfessions from './content/packs/mini/professions.json'
import miniSpecialCards from './content/packs/mini/specialCards.json'
import miniCatastrophes from './content/packs/mini/catastrophes.json'
import miniHobbies from './content/packs/mini/hobbies.json'
import miniPhobias from './content/packs/mini/phobias.json'
import miniDiagnoses from './content/packs/mini/diagnoses.json'
import miniTraits from './content/packs/mini/traits.json'
import miniOrientations from './content/packs/mini/orientations.json'
import miniBuilds from './content/packs/mini/builds.json'
import miniBigInventory from './content/packs/mini/bigInventory.json'
import miniBackpack from './content/packs/mini/backpack.json'
import miniFacts from './content/packs/mini/facts.json'
import miniBunker from './content/packs/mini/bunker.json'

import { BASE_PACK_ID } from './pure'

export const BASE_PACK: Pack = {
  id: basePackJson.id,
  version: basePackJson.version,
  name: basePackJson.name,
  tags: (basePackJson as PackMeta).tags ?? [],
  professions: baseProfessions as Pack['professions'],
  specialCards: baseSpecialCards as Pack['specialCards'],
  catastrophes: baseCatastrophes as Pack['catastrophes'],
  hobbies: baseHobbies as Pack['hobbies'],
  phobias: basePhobias as Pack['phobias'],
  diagnoses: baseDiagnoses as Pack['diagnoses'],
  traits: baseTraits as Pack['traits'],
  orientations: baseOrientations as Pack['orientations'],
  builds: baseBuilds as Pack['builds'],
  bigInventory: baseBigInventory as Pack['bigInventory'],
  backpack: baseBackpack as Pack['backpack'],
  facts: baseFacts as Pack['facts'],
  bunker: {
    locations: baseBunker.locations as Pack['bunker']['locations'],
    contents: baseBunker.contents as Pack['bunker']['contents'],
    features: baseBunker.features as Pack['bunker']['features'],
    preferredContents: baseBunker.preferredContents
  } as Pack['bunker']
} as Pack

const miniPack: Pack = {
  id: miniPackJson.id,
  version: miniPackJson.version,
  name: miniPackJson.name,
  tags: (miniPackJson as PackMeta).tags ?? [],
  professions: miniProfessions as Pack['professions'],
  specialCards: miniSpecialCards as Pack['specialCards'],
  catastrophes: miniCatastrophes as Pack['catastrophes'],
  hobbies: miniHobbies as Pack['hobbies'],
  phobias: miniPhobias as Pack['phobias'],
  diagnoses: miniDiagnoses as Pack['diagnoses'],
  traits: miniTraits as Pack['traits'],
  orientations: miniOrientations as Pack['orientations'],
  builds: miniBuilds as Pack['builds'],
  bigInventory: miniBigInventory as Pack['bigInventory'],
  backpack: miniBackpack as Pack['backpack'],
  facts: miniFacts as Pack['facts'],
  bunker: {
    locations: miniBunker.locations as Pack['bunker']['locations'],
    contents: miniBunker.contents as Pack['bunker']['contents'],
    features: miniBunker.features as Pack['bunker']['features'],
    preferredContents: miniBunker.preferredContents
  } as Pack['bunker']
} as Pack

// mini — демонстрационный пак для проверки протаскивания паков,
// в UI выбора пака пока не участвует.
const registry = new Map<string, Pack>([
  [BASE_PACK_ID, BASE_PACK],
  [miniPack.id, miniPack]
])

export function getPack(id: string): Pack {
  const pack = registry.get(id)
  if (!pack) throw new Error('Пак не найден')
  return pack
}

export function hasPack(id: string): boolean {
  return registry.has(id)
}

export function listPacks(): Pack[] {
  return [...registry.values()]
}

export function listPackManifests(): PackManifest[] {
  return listPacks().map((p) => ({
    id: p.id,
    name: p.name,
    version: p.version,
    tags: p.tags ?? [],
    counts: {
      professions: p.professions.length,
      hobbies: p.hobbies.length,
      diagnoses: p.diagnoses.length,
      phobias: p.phobias.length,
      traits: p.traits.length,
      specialCards: p.specialCards.length,
      catastrophes: p.catastrophes.length,
      bunkerLocations: p.bunker.locations.length
    }
  }))
}

export function registerPack(pack: Pack): void {
  const errors = validatePack(pack)
  if (errors.length) {
    throw new Error(errors.map((e) => `${e.section}${e.id ? ` [${e.id}]` : ''}: ${e.message}`).join('; '))
  }
  registry.set(pack.id, pack)
}

// Модульные константы-пулы, производные от активного базового пака.
export const PROFESSIONS: Profession[] = BASE_PACK.professions as Profession[]
export const ORIENTATIONS = BASE_PACK.orientations.map((o) => o.name)
export const HOBBIES = BASE_PACK.hobbies.map((h) => h.name)
export const TRAITS = BASE_PACK.traits.map((t) => t.name)
export const BUILDS = BASE_PACK.builds.map((b) => b.name)
export const DIAGNOSES = BASE_PACK.diagnoses.map((d) => d.name)
export const PHOBIAS = BASE_PACK.phobias.map((p) => p.name)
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

// Тип Pack переexport'ом для удобства импорта из одного места.
export type { Pack, PackManifest }
export type { Profession }
