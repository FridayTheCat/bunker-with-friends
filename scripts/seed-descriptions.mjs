import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const packsDir = path.join(root, 'packages/shared/src/content/packs/base')

const diagnosisTexts = {
  blizorukost:
    'Близорукость — трудно разглядеть предметы вдали. В бункере это мешает читать метки и оценивать расстояния на подозрительном расстоянии.',
  dalnozorkost:
    'Дальнозоркость — сложно разобрать мелкие детали близко. Трудно читать мелкий текст и разбирать мелкие инструменты.',
  astigmatizm:
    'Астигматизм — размытый образ из-за аномалии глаза. В условиях низкой освещённости дополнительно мешает различать детали.',
  daltonizm: 'Дальтонизм — ограниченное различение некоторых цветов. Цветные метки и флаги могут читаться с ошибками.',
  tugouhost: 'Тугоухость — сниженное слух. Шумный бункер и сигналы на расстоянии слышны хуже.'
}

const phobiaTexts = {
  klaustrofobiya:
    'Клаустрофобия — страх замкнутых пространств. Ограниченные проходы и тесные помещения вызывают напряжение и затрудняют расслабление.',
  niktofobiya: 'Никтофобия — страх одиночества. Одиночные паузы и отсутствие собеседника усиливают тревогу.',
  agorafobiya: 'Агорафобия — страх открытых пространств. Широкие проёмы и открытые площадки вызывают напряжение.',
  sotsiofobiya: 'Социофобия — страх социальной оценки. Внимание других и публичный разговор усиливают напряжение.',
  mizofobiya: 'Мизофобия — страх заражения. Обращения к подозрительным предметам и телам вызывают беспокойство.'
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

const diagnosesFile = path.join(packsDir, 'diagnoses.json')
const phobiasFile = path.join(packsDir, 'phobias.json')
const packFile = path.join(packsDir, 'pack.json')

const diagnoses = readJson(diagnosesFile)
const phobias = readJson(phobiasFile)
const pack = readJson(packFile)

const texts = { ...diagnosisTexts, ...phobiaTexts }
const changed = []
for (const item of [...diagnoses, ...phobias]) {
  if (texts[item.id] && !item.description) {
    item.description = texts[item.id]
    changed.push(item.id)
  }
}

if (pack.version !== 4) pack.version = 4

writeJson(diagnosesFile, diagnoses)
writeJson(phobiasFile, phobias)
writeJson(packFile, pack)

for (const item of [...diagnoses, ...phobias]) {
  if (texts[item.id]) {
    console.log(`${item.id} (${item.name}): ${item.description}`)
  }
}

console.log(`updated: ${changed.length}, pack version: ${pack.version}`)
