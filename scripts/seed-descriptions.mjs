import fs from 'node:fs'
import path from 'node:path'
import { diagnoses } from './descriptions/diagnoses.mjs'
import { phobias } from './descriptions/phobias.mjs'

const root = process.cwd()
const packsDir = path.join(root, 'packages/shared/src/content/packs/base')

const forceIds = ['niktofobiya', 'kinofobiya', 'insektofobiya']

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

const diagnosesFile = path.join(packsDir, 'diagnoses.json')
const phobiasFile = path.join(packsDir, 'phobias.json')
const packFile = path.join(packsDir, 'pack.json')

const diagnosisItems = readJson(diagnosesFile)
const phobiaItems = readJson(phobiasFile)
const pack = readJson(packFile)

const idToItem = new Map()
for (const it of [...diagnosisItems, ...phobiaItems]) idToItem.set(it.id, it)

const allSources = { ...diagnoses, ...phobias }

const unknown = Object.keys(allSources).filter((id) => !idToItem.has(id))
if (unknown.length) {
  console.error('Unknown ids in sources:', unknown)
  process.exit(1)
}

for (const [id, text] of Object.entries(allSources)) {
  if (!text || typeof text !== 'string') {
    console.error('empty text:', id)
    process.exit(1)
  }
  if (text.length > 160) {
    console.error('too long:', id, text.length)
    process.exit(1)
  }
  if (text.includes('\n')) {
    console.error('newline:', id)
    process.exit(1)
  }
}
const seen = new Map()
for (const it of [...diagnosisItems, ...phobiaItems]) {
  const t = it.description
  if (t) {
    if (seen.has(t)) {
      console.error('duplicate text:', it.id, seen.get(t))
      process.exit(1)
    }
    seen.set(t, it.id)
  }
}
for (const [id, text] of Object.entries(allSources)) {
  if (seen.has(text) && seen.get(text) !== id) {
    console.error('duplicate text:', id, seen.get(text))
    process.exit(1)
  }
  seen.set(text, id)
}

const latinWords = /[A-Za-z]+/g
for (const [id, text] of Object.entries(allSources)) {
  if (/[A-Za-z]/.test(text)) {
    const words = text.match(latinWords) || []
    console.error('latin letters in:', id, JSON.stringify(words))
    process.exit(1)
  }
}

let filled = 0
for (const item of [...diagnosisItems, ...phobiaItems]) {
  const src = allSources[item.id]
  if (!src) continue
  if (forceIds.includes(item.id) || !item.description) {
    item.description = src
    filled++
  }
}

if (pack.version !== 5) pack.version = 5

writeJson(diagnosesFile, diagnosisItems)
writeJson(phobiasFile, phobiaItems)
writeJson(packFile, pack)

const diagEmpty = diagnosisItems.filter((x) => !x.description).length
const phobEmpty = phobiaItems.filter((x) => !x.description).length
console.log('filled this run:', filled)
console.log('diagnoses empty:', diagEmpty, 'of', diagnosisItems.length)
console.log('phobias empty:', phobEmpty, 'of', phobiaItems.length)
console.log('pack version:', pack.version)
for (const [id, text] of Object.entries(allSources)) {
  console.log(id + ': ' + text)
}
