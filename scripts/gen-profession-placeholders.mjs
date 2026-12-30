import fs from 'fs'
import path from 'path'

const PKG_ROOT = path.resolve('packages/shared')
const SRC_JSON = path.resolve(PKG_ROOT, 'src/professions.json')
const BASE_PACK_JSON = path.resolve('packages/shared/src/content/packs/base/professions.json')

// Regenerate packages/shared/src/professions.json from the base pack professions.json.
// This keeps the runtime profession list in sync with the content pack.
const professions = JSON.parse(fs.readFileSync(BASE_PACK_JSON, 'utf8'))

fs.writeFileSync(SRC_JSON, JSON.stringify(professions, null, 2) + '\n', 'utf8')
console.log(`Synced ${professions.length} professions into ${SRC_JSON}`)
