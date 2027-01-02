import fs from 'node:fs'
import path from 'node:path'
import { locations } from './descriptions/locations.mjs'

const root = process.cwd()
const packsDir = path.join(root, 'packages/shared/src/content/packs/base')
const bunkerFile = path.join(packsDir, 'bunker.json')
const packFile = path.join(packsDir, 'pack.json')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
function readText(file) {
  return fs.readFileSync(file, 'utf8')
}

function replaceArray(text, key) {
  const keyIndex = text.indexOf(`"${key}"`)
  if (keyIndex < 0) throw new Error(`key not found: ${key}`)
  const open = text.indexOf('[', text.indexOf(':', keyIndex))
  if (open < 0) throw new Error(`array not found: ${key}`)

  let depth = 0
  let inString = false
  let escaped = false
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '[') depth += 1
    else if (ch === ']') {
      depth -= 1
      if (depth === 0) return { start: open, end: i + 1, oldText: text.slice(open, i + 1) }
    }
  }
  throw new Error(`unterminated array: ${key}`)
}

function serializeArray(items) {
  const lines = JSON.stringify(items, null, 2).split('\n')
  lines[0] = '['
  lines[lines.length - 1] = '  ]'
  for (let i = 1; i < lines.length - 1; i += 1) lines[i] = `  ${lines[i]}`
  return lines.join('\r\n')
}

const bunker = readJson(bunkerFile)
const pack = readJson(packFile)

const locationIds = bunker.locations.map((location) => location.id)
const unknown = Object.keys(locations).filter((id) => !locationIds.includes(id))
if (unknown.length) {
  console.error('Unknown ids in sources:', unknown)
  process.exit(1)
}
const missing = locationIds.filter((id) => !Object.prototype.hasOwnProperty.call(locations, id))
if (missing.length) {
  console.error('Missing texts for locations:', missing)
  process.exit(1)
}

const seen = new Map()
for (const [id, text] of Object.entries(locations)) {
  if (typeof text !== 'string' || !text) {
    console.error('empty text:', id)
    process.exit(1)
  }
  if (text.length > 260) {
    console.error('too long:', id, text.length)
    process.exit(1)
  }
  if (text.includes('\n')) {
    console.error('newline:', id)
    process.exit(1)
  }
  if (/[A-Za-z]/.test(text)) {
    console.error('latin letters in:', id, JSON.stringify(text.match(/[A-Za-z]+/g)))
    process.exit(1)
  }
  if (seen.has(text)) {
    console.error('duplicate text:', id, seen.get(text))
    process.exit(1)
  }
  seen.set(text, id)
}

const updatedLocations = bunker.locations.map((location) => ({
  ...location,
  description: locations[location.id]
}))

let updated = 0
for (let i = 0; i < bunker.locations.length; i += 1) {
  if (bunker.locations[i].description !== updatedLocations[i].description) updated += 1
}

const remaining = updatedLocations.filter((location) => !location.description).length
if (remaining > 0) {
  console.error('locations without description:', remaining)
  process.exit(1)
}

const bunkerText = readText(bunkerFile)
if (updated > 0) {
  const { start, end } = replaceArray(bunkerText, 'locations')
  const serialized = serializeArray(updatedLocations)
  const nextBunkerText = bunkerText.slice(0, start) + serialized + bunkerText.slice(end)
  if (nextBunkerText !== bunkerText) fs.writeFileSync(bunkerFile, nextBunkerText, 'utf8')
}

let packText = readText(packFile)
if (pack.version !== 6) {
  const nextPackText = packText.replace(/("version"\s*:\s*)\d+/, `$1${6}`)
  if (nextPackText === packText) throw new Error('could not bump pack version')
  fs.writeFileSync(packFile, nextPackText, 'utf8')
}

console.log('locations updated:', updated)
console.log('locations without description:', remaining)
console.log('pack version:', 6)
