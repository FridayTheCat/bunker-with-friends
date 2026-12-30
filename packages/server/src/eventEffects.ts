import {
  type Room,
  type Player,
  type Talent,
  type Consequence,
  getPack,
  parseHealthString,
  HEALTHY_TEXT,
  HEALTH_SEVERITIES,
  PHOBIA_DEGREES,
  parseHobbyText,
  parsePhobiaText,
  HOBBY_LEVELS,
  splitList,
  joinList,
  shuffle,
  randomPick,
  results
} from '@bunker/shared'
import { syncRevealed } from './professionOps'
const pack = (r: Room) => getPack(r.settings.packId)
const living = (r: Room) => [...r.players.values()].filter((p) => p.status === 'alive' && p.character)
function health(r: Room, p: Player, change: 'up' | 'down' | 'remove') {
  const c = p.character!
  const { bodyBuild, diagnoses } = parseHealthString(c.health)
  const list = splitList(diagnoses).filter((d) => d !== HEALTHY_TEXT)
  if (!list.length && change !== 'up') return false
  const stages = [...HEALTH_SEVERITIES]
  const rank = (value: string) =>
    Math.max(
      0,
      stages.findIndex((x) => value.endsWith('(' + x + ')'))
    )
  const i = list.reduce((best, d, j) => (rank(d) > rank(list[best]) ? j : best), 0)
  if (!list.length) list.push(randomPick(pack(r).diagnoses).name + ' (' + stages[0] + ')')
  else if (change === 'remove' || (change === 'down' && rank(list[i]) === 0)) list.splice(i, 1)
  else {
    const pos = rank(list[i]) + (change === 'up' ? 1 : -1)
    if (pos >= stages.length) return false
    list[i] = list[i].replace(/\s*\([^)]+\)$/, '') + ' (' + stages[pos] + ')'
  }
  c.health = (joinList(list) || HEALTHY_TEXT) + (bodyBuild ? ' · телосложение: ' + bodyBuild : '')
  c.healthSeverity = list.length ? stages[rank(list[0])] : null
  return true
}
function fear(p: Player, action: 'up' | 'down' | 'remove' | 'all') {
  const c = p.character!
  let changed = false
  const list = splitList(c.phobia).flatMap((s) => {
    if (changed && action !== 'all') return [s]
    const { degree, name } = parsePhobiaText(s)
    const rank = PHOBIA_DEGREES.indexOf(degree)
    if (action === 'remove') {
      changed = true
      return []
    }
    const next = PHOBIA_DEGREES[rank + (action === 'up' ? 1 : -1)]
    if (!next) return [s]
    changed = true
    return [name + ' (' + next + ')']
  })
  if (changed) c.phobia = joinList(list)
  return changed
}
function food(r: Room, up: boolean) {
  const b = r.bunker
  const previous = b.food
  b.food = up ? (previous === 'none' ? 'scarce' : 'enough') : previous === 'enough' ? 'scarce' : 'none'
  b.foodNote = {
    none: 'Запасы закончились',
    scarce: 'Еды мало. Придётся экономить.',
    enough: 'Запасов хватает на весь срок пребывания.'
  }[b.food]
  return previous !== b.food
}
function restore(r: Room, name: string) {
  const damaged = r.events!.damaged
  if (!damaged.includes(name)) return false
  damaged.splice(damaged.indexOf(name), 1)
  r.bunker.contents.push(name)
  return true
}
function find(r: Room, n: number) {
  const pool = pack(r)
    .bunker.contents.map((e) => e.name)
    .filter((name) => !r.bunker.contents.includes(name) && !r.events!.damaged.includes(name))
  const added = shuffle(pool).slice(0, n)
  r.bunker.contents.push(...added)
  return added
}
export function ward(r: Room, name: string) {
  if (r.events!.wards.includes(name)) return false
  r.events!.wards.push(name)
  return true
}
export function absorb(r: Room, ...names: string[]) {
  const wards = r.events!.wards
  const i = wards.findIndex((x) => names.includes(x))
  if (i < 0) return false
  wards.splice(i, 1)
  return true
}

export function consequence(r: Room, key: Consequence, target?: Player): string {
  const s = r.events!,
    a = s.active!,
    b = r.bunker
  const no = 'Без изменений'
  const shield = 'Защита сработала'
  const label = results[key]
  const group = shuffle(living(r))
  const change = (n: number, fn: (p: Player) => boolean) => {
    const names: string[] = []
    for (const p of group) {
      if (fn(p)) names.push(p.name)
      if (names.length >= n) break
    }
    return names.length ? label + ' · ' + names.join(', ') : no
  }
  switch (key) {
    case 'none':
      return no
    case 'seatLoss':
    case 'seatGain': {
      if (!r.settings.events?.seats) return no
      const next = r.seats + (key === 'seatGain' ? 1 : -1)
      if (next < 2 || Math.abs(next - s.initial) > 2 || next >= r.playerOrder.length) return no
      if (key === 'seatLoss' && absorb(r, 'Жилой сектор')) return shield
      r.seats = next
      return label
    }
    case 'heal':
      return target
        ? health(r, target, 'down')
          ? 'Помощь · ' + target.name
          : no
        : change(1, (p) => health(r, p, 'down'))
    case 'hurt':
    case 'hurtTwo':
      return change(key === 'hurt' ? 1 : 2, (p) => health(r, p, 'up'))
    case 'fear':
    case 'panic':
      return change(key === 'panic' ? 3 : 1, (p) => fear(p, 'up'))
    case 'calm':
    case 'relief':
      return change(key === 'calm' ? 1 : 15, (p) => fear(p, key === 'calm' ? 'down' : 'all'))
    case 'scarce':
    case 'more':
      if (key === 'scarce' && absorb(r, 'Продовольствие', 'Резерв')) return shield
      return food(r, key === 'more') ? label : no
    case 'damage':
    case 'breakFood': {
      const item = a.event.requires
        ? pack(r).bunker.contents.find((x) => x.id === a.event.requires)?.name
        : shuffle(b.contents).find(
            (x) => key === 'damage' || pack(r).bunker.contents.some((c) => c.name === x && c.skill === 'food')
          )
      if (!item || !b.contents.includes(item)) return no
      if (
        absorb(r, 'Оборудование', 'Резерв', 'Объект · ' + item, ...(a.event.category === 'attack' ? ['Периметр'] : []))
      )
        return shield
      b.contents.splice(b.contents.indexOf(item), 1)
      s.damaged.push(item)
      return label + ' · ' + item
    }
    case 'fix':
      return restore(r, s.damaged[0]) ? label : no
    case 'cache':
    case 'find':
      return find(r, key === 'cache' ? 2 : 1).join(', ') || no
    case 'timeGain':
    case 'timeLoss': {
      const range = b.stayDuration.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?\s*(год(?:а)?|лет|мес\.?|месяц(?:а|ев)?)$/i)
      if (!range) return no
      const factor = /год|лет/i.test(range[3]) ? 12 : 1
      const delta = key === 'timeGain' ? 1 : -1
      const shift = (v: string) => Math.max(1, Number(v) * factor + delta)
      if (delta < 0 && Number(range[2] ?? range[1]) * factor <= 1) return no
      b.stayDuration = [range[1], range[2]].filter(Boolean).map(shift).join('–') + ' мес.'
      return label
    }
    case 'return': {
      const who = target?.status === 'eliminated' ? target : undefined
      if (!who) return no
      who.status = 'alive'
      return 'Возвращается ' + who.name
    }
    case 'protect':
      ward(r, 'Защита · ' + a.event.name)
      s.deck.push(a.event.id)
      return label
    case 'foodShield':
      ward(r, 'Продовольствие')
      return label
    case 'objectShield':
      ward(r, 'Оборудование')
      return label
    case 'seatShield':
      ward(r, 'Жилой сектор')
      return label
    case 'signal':
      if (!b.features.includes('Связь со станцией')) b.features.push('Связь со станцией')
      s.deck = ['station', ...s.deck.filter((id) => id !== 'station')]
      return label
    case 'hint':
      return label
  }
}

export function applyTalent(r: Room, p: Player, effect: Talent, targets: string[]) {
  const group = targets.map((id) => r.players.get(id)!).filter(Boolean)
  const b = r.bunker
  switch (effect) {
    case 'ease':
    case 'cure':
    case 'cureTwo':
      return group.map((t) => health(r, t, effect === 'ease' ? 'down' : 'remove')).some(Boolean)
    case 'calm':
    case 'therapy':
    case 'relief':
      return fear(group[0], effect === 'therapy' ? 'remove' : 'down')
    case 'group':
      return living(r)
        .map((t) => fear(t, 'all'))
        .some(Boolean)
    case 'saveFood':
      return ward(r, 'Продовольствие')
    case 'saveObject':
      return ward(r, 'Оборудование')
    case 'saveEither':
      return ward(r, 'Резерв')
    case 'guard':
      return ward(r, 'Периметр')
    case 'rescue':
      return ward(r, 'Жилой сектор')
    case 'escort':
      if (r.events!.escorted.includes(group[0].id)) return false
      r.events!.escorted.push(group[0].id)
      return true
    case 'harvest':
      return food(r, true)
    case 'garden': {
      const fresh = !b.features.includes('Автономная ферма')
      if (fresh) b.features.push('Автономная ферма')
      return food(r, true) || fresh
    }
    case 'find':
      return !!find(r, 1).length
    case 'audit': {
      const added = find(r, 2)
      return food(r, true) || !!added.length
    }
    case 'salvage':
      p.character!.backpack = joinList([...splitList(p.character!.backpack), randomPick(pack(r).backpack).name])
      return true
    case 'upgrade':
    case 'fix': {
      if (!restore(r, targets[0])) return false
      if (effect === 'upgrade') ward(r, 'Объект · ' + targets[0])
      return true
    }
    case 'teachSelf':
    case 'train': {
      const c = (effect === 'teachSelf' ? p : group[0]).character!
      let changed = false
      c.hobby = joinList(
        splitList(c.hobby).map((s) => {
          const h = parseHobbyText(s)
          const next = HOBBY_LEVELS[HOBBY_LEVELS.findIndex((x) => x === h.level) + 1]
          if (changed || !next) return s
          changed = true
          return h.name + ' (' + next + ')'
        })
      )
      return changed
    }
    case 'school':
    case 'mentor':
      return group
        .map((t) => {
          const row = t.character!.professions.find((e) => e.experienceMonths <= 120)
          if (!row) return false
          row.experienceMonths = [4, 13, 25, 61, 121].find((m) => m > row.experienceMonths)!
          t.revealed = syncRevealed(t.character, t.revealed, pack(r))
          return true
        })
        .some(Boolean)
    default:
      throw new Error('Неизвестный эффект профессии')
  }
}
