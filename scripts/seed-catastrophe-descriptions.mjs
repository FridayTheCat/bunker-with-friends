import fs from 'node:fs'
import path from 'node:path'
import { catastrophes } from './descriptions/catastrophes.mjs'

const root = process.cwd()
const packsDir = path.join(root, 'packages/shared/src/content/packs/base')
const file = path.join(packsDir, 'catastrophes.json')
const packFile = path.join(packsDir, 'pack.json')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
function readText(file) {
  return fs.readFileSync(file, 'utf8')
}

function replaceRootArray(text) {
  const open = text.indexOf('[')
  if (open < 0) throw new Error('array not found')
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
      if (depth === 0) return { start: open, end: i + 1 }
    }
  }
  throw new Error('unterminated array')
}

const data = readJson(file)
const pack = readJson(packFile)

const ids = data.map((item) => item.id)
const unknown = Object.keys(catastrophes).filter((id) => !ids.includes(id))
if (unknown.length) {
  console.error('Unknown ids in sources:', unknown)
  process.exit(1)
}
const missing = ids.filter((id) => !Object.prototype.hasOwnProperty.call(catastrophes, id))
if (missing.length) {
  console.error('Missing texts for catastrophes:', missing)
  process.exit(1)
}

const seen = new Map()
for (const [id, text] of Object.entries(catastrophes)) {
  if (typeof text !== 'string' || !text) {
    console.error('empty text:', id)
    process.exit(1)
  }
  if (text.length > 900) {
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

const updated = data.map((item) => ({ ...item, description: catastrophes[item.id] }))

let changed = 0
for (let i = 0; i < data.length; i += 1) {
  if (data[i].description !== updated[i].description) changed += 1
}

const remaining = updated.filter((item) => !item.description).length
if (remaining > 0) {
  console.error('catastrophes without description:', remaining)
  process.exit(1)
}

const current = readText(file)
const normalizedCurrent = current.replace(/\r\n/g, '\n')
if (changed > 0) {
  const { start, end } = replaceRootArray(normalizedCurrent)
  const next = normalizedCurrent.slice(0, start) + JSON.stringify(updated, null, 2) + normalizedCurrent.slice(end)
  if (next !== current) fs.writeFileSync(file, next, 'utf8')
} else if (normalizedCurrent !== current) {
  fs.writeFileSync(file, normalizedCurrent, 'utf8')
}

if (pack.version !== 7) {
  const packText = readText(packFile)
  const nextPackText = packText.replace(/("version"\s*:\s*)\d+/, '$17')
  if (nextPackText === packText) throw new Error('could not bump pack version')
  fs.writeFileSync(packFile, nextPackText, 'utf8')
}

console.log('catastrophes updated:', changed)
for (const item of updated) console.log(`  ${item.id}: ${item.description.length}`)
console.log('catastrophes without description:', remaining)
console.log('pack version: 7')
