import baseEvents from '../content/packs/base/events.json'
import miniEvents from '../content/packs/mini/events.json'
import { packSchema, type Pack } from './schema'
import { validatePack } from './validate'

import basePackJson from '../content/packs/base/pack.json'
import baseProfessions from '../content/packs/base/professions.json'
import baseSpecialCards from '../content/packs/base/specialCards.json'
import baseCatastrophes from '../content/packs/base/catastrophes.json'
import baseHobbies from '../content/packs/base/hobbies.json'
import basePhobias from '../content/packs/base/phobias.json'
import baseDiagnoses from '../content/packs/base/diagnoses.json'
import baseTraits from '../content/packs/base/traits.json'
import baseOrientations from '../content/packs/base/orientations.json'
import baseBuilds from '../content/packs/base/builds.json'
import baseBigInventory from '../content/packs/base/bigInventory.json'
import baseBackpack from '../content/packs/base/backpack.json'
import baseFacts from '../content/packs/base/facts.json'
import baseBunker from '../content/packs/base/bunker.json'

import miniPackJson from '../content/packs/mini/pack.json'
import miniProfessions from '../content/packs/mini/professions.json'
import miniSpecialCards from '../content/packs/mini/specialCards.json'
import miniCatastrophes from '../content/packs/mini/catastrophes.json'
import miniHobbies from '../content/packs/mini/hobbies.json'
import miniPhobias from '../content/packs/mini/phobias.json'
import miniDiagnoses from '../content/packs/mini/diagnoses.json'
import miniTraits from '../content/packs/mini/traits.json'
import miniOrientations from '../content/packs/mini/orientations.json'
import miniBuilds from '../content/packs/mini/builds.json'
import miniBigInventory from '../content/packs/mini/bigInventory.json'
import miniBackpack from '../content/packs/mini/backpack.json'
import miniFacts from '../content/packs/mini/facts.json'
import miniBunker from '../content/packs/mini/bunker.json'

export const BASE_PACK_ID = 'base'

export const BASE_PACK: Pack = {
  events: baseEvents as Pack['events'],
  id: basePackJson.id,
  version: basePackJson.version,
  name: basePackJson.name,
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
  events: miniEvents as Pack['events'],
  id: miniPackJson.id,
  version: miniPackJson.version,
  name: miniPackJson.name,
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
}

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

export function registerPack(pack: Pack): void {
  const errors = validatePack(pack)
  if (errors.length) {
    throw new Error(errors.map((e) => `${e.section}${e.id ? ` [${e.id}]` : ''}: ${e.message}`).join('; '))
  }
  registry.set(pack.id, pack)
}
