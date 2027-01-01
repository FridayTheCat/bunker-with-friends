// Requires a prior build of shared: npm run build --workspace=@bunker/shared
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const __filename = fileURLToPath(import.meta.url)
const require = createRequire(import.meta.url)

const PKG_ROOT = path.resolve('packages/shared')
const OUT_DIR = path.resolve('packages/shared/src/content/packs/base')
const PACK_ID = 'base'
const PACK_VERSION = 1

const shared = require(path.join(PKG_ROOT, 'dist/index.js'))

const {
  PROFESSIONS,
  HOBBIES,
  PHOBIAS,
  DIAGNOSES,
  TRAITS,
  ORIENTATIONS,
  BUILDS,
  BIG_INVENTORY,
  BACKPACK,
  FACTS,
  SPECIAL_CARDS,
  CATASTROPHES,
  BUNKER_LOCATIONS,
  BUNKER_CONTENTS,
  BUNKER_FEATURES,
  BUNKER_PREFERRED_CONTENTS
} = shared

function slugify(name) {
  const map = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'e',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'y',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'h',
    ц: 'ts',
    ч: 'ch',
    ш: 'sh',
    щ: 'sch',
    ъ: '',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya'
  }
  const lower = String(name).toLowerCase()
  let slug = ''
  for (const ch of lower) slug += map[ch] ?? (ch >= 'a' && ch <= 'z' ? ch : '-')
  return slug.replace(/-+/g, '-').replace(/^-|-$/g, '')
}

function catEntry(id, name, description = '') {
  return { id, name, description }
}

function poolEntry(name) {
  return { id: slugify(name), name, description: '' }
}

fs.mkdirSync(OUT_DIR, { recursive: true })

const professions = PROFESSIONS.map((p) => ({
  id: p.id,
  name: p.name,
  description: '',
  abilities: Object.fromEntries(
    Object.entries(p.abilities || {}).map(([tier, ab]) => [tier, { name: ab.name, description: ab.description }])
  )
}))

const specialCards = SPECIAL_CARDS.map((c) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  voteAffecting: Boolean(c.voteAffecting)
}))

const catastrophes = CATASTROPHES.map((c) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  surfaceDanger: c.surfaceDanger,
  survivalRate: c.survivalRate,
  stayDuration: c.stayDuration
}))

const hobbies = HOBBIES.map((n) => poolEntry(n))
const phobias = PHOBIAS.map((n) => poolEntry(n))
const diagnoses = DIAGNOSES.map((n) => poolEntry(n))
const traits = TRAITS.map((n) => poolEntry(n))
const orientations = ORIENTATIONS.map((n) => poolEntry(n))
const builds = BUILDS.map((n) => poolEntry(n))
const bigInventory = BIG_INVENTORY.map((n) => poolEntry(n))
const backpack = BACKPACK.map((n) => poolEntry(n))
const facts = FACTS.map((n) => poolEntry(n))

const bunkerLocations = BUNKER_LOCATIONS.map((n) => poolEntry(n))
const bunkerContents = BUNKER_CONTENTS.map((n) => poolEntry(n))
const bunkerFeatures = BUNKER_FEATURES.map((n) => poolEntry(n))

const preferredContents = {}
for (const [catId, contentNames] of Object.entries(BUNKER_PREFERRED_CONTENTS || {})) {
  preferredContents[catId] = [...contentNames]
}

const pack = {
  id: PACK_ID,
  version: PACK_VERSION,
  name: 'Базовый',
  professions,
  specialCards,
  catastrophes,
  hobbies,
  phobias,
  diagnoses,
  traits,
  orientations,
  builds,
  bigInventory,
  backpack,
  facts,
  bunker: {
    locations: bunkerLocations,
    contents: bunkerContents,
    features: bunkerFeatures,
    preferredContents
  }
}

const writeJson = (name, data) => {
  const file = path.join(OUT_DIR, name)
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

writeJson('pack.json', { id: PACK_ID, version: PACK_VERSION, name: 'Базовый' })
writeJson('professions.json', professions)
writeJson('specialCards.json', specialCards)
writeJson('catastrophes.json', catastrophes)
writeJson('hobbies.json', hobbies)
writeJson('phobias.json', phobias)
writeJson('diagnoses.json', diagnoses)
writeJson('traits.json', traits)
writeJson('orientations.json', orientations)
writeJson('builds.json', builds)
writeJson('bigInventory.json', bigInventory)
writeJson('backpack.json', backpack)
writeJson('facts.json', facts)
writeJson('bunker.json', {
  locations: bunkerLocations,
  contents: bunkerContents,
  features: bunkerFeatures,
  preferredContents
})

console.log('Extracted base pack to', OUT_DIR)
console.log(`professions: ${professions.length}, hobbies: ${hobbies.length}, bigInventory: ${bigInventory.length}`)
