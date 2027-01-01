import fs from 'node:fs'
import path from 'node:path'

const file = path.join(process.cwd(), 'packages/shared/src/content/packs/base/professions.json')
const data = JSON.parse(fs.readFileSync(file, 'utf8'))

const descriptions = {
  coach:
    'Выдать жетон поддержки другому игроку: его следующий применённый эффект способности ведущий усиливает на одну ступень, цель или предмет.',
  help: 'Выдать жетон поддержки другому игроку и получить жетон поддержки себе.',
  inspire: 'Выдать жетоны поддержки двум разным игрокам.',
  rally:
    'Выдать общий жетон поддержки: следующий эффект любой способности любого игрока ведущий усиливает на одну ступень, цель или предмет. Жетон один на всех.',
  master:
    'Выдать усиленный жетон поддержки другому игроку (усиление на две ступени, цели или предмета). Повысить степень одной своей фобии на ступень; если фобий нет — добавить лёгкую.',
  unity:
    'Выдать жетоны поддержки всем другим живым игрокам. Повысить степень одной своей фобии на ступень; если фобий нет — добавить лёгкую.',
  improvise: 'Повторно применить эффект одной своей уже использованной способности: ведущий применяет его ещё раз.'
}

const counts = { coach: 0, help: 0, master: 0, rally: 0, inspire: 0, improvise: 0, unity: 0 }

function walk(obj) {
  if (!obj || typeof obj !== 'object') return
  if (Array.isArray(obj)) {
    for (const item of obj) walk(item)
    return
  }
  if (obj.effect && descriptions[obj.effect] && typeof obj.description === 'string') {
    obj.description = descriptions[obj.effect]
    counts[obj.effect]++
  }
  for (const k of Object.keys(obj)) walk(obj[k])
}

walk(data)

fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8')
console.log(JSON.stringify(counts, null, 2))
console.log(
  'total',
  Object.values(counts).reduce((a, b) => a + b, 0)
)
