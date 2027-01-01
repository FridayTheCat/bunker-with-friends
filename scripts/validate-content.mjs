// Requires a prior build of shared: npm run build --workspace=@bunker/shared
import { createRequire } from 'module'
import { fileURLToPath } from 'url'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const __filename = fileURLToPath(import.meta.url)
const require = createRequire(import.meta.url)

const { validatePack } = require('@bunker/shared')

const PACKS_DIR = join(process.cwd(), 'packages', 'shared', 'src', 'content', 'packs')

const SECTION_FILES = [
  'professions',
  'specialCards',
  'catastrophes',
  'hobbies',
  'phobias',
  'diagnoses',
  'traits',
  'orientations',
  'builds',
  'bigInventory',
  'backpack',
  'facts',
  'bunker'
]

let failed = false
const entries = readdirSync(PACKS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)

for (const id of entries) {
  const dir = join(PACKS_DIR, id)
  const base = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8'))
  const pack = { ...base }
  let missing = false
  for (const section of SECTION_FILES) {
    try {
      pack[section] = JSON.parse(readFileSync(join(dir, `${section}.json`), 'utf8'))
    } catch {
      missing = true
    }
  }
  if (missing) {
    failed = true
    console.log(`Pack "${id}": INVALID (missing section files)`)
    continue
  }
  const errors = validatePack(pack)
  if (errors.length) {
    failed = true
    console.log(`Pack "${id}": INVALID`)
    for (const e of errors) {
      console.log(`  - ${e.section}${e.id ? ` [${e.id}]` : ''}: ${e.message}`)
    }
  } else {
    console.log(`Pack "${id}": OK`)
  }
}

if (failed) {
  console.error('content:validate failed')
  process.exit(1)
}
console.log('content:validate passed')
