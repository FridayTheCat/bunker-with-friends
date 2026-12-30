import {
  type Room,
  type Player,
  type ProfessionEntry,
  type Talent,
  type EventOptions,
  type EventView,
  type Challenge,
  type Contribution,
  type ActiveEvent,
  type EventCommand,
  type TalentView,
  skillNames,
  categoryNames,
  levels,
  defaultOptions,
  getPack,
  getExperienceTier,
  getProfessionAbility,
  splitList,
  joinList,
  parseHobbyText,
  HOBBY_LEVELS,
  characterTextValue
} from '@bunker/shared'
import type { RoomManager } from './room'

import { rememberShown } from './cardVisibility'
import { applyTalent, consequence, absorb } from './eventEffects'
const options = (r: Room): EventOptions => ({ ...defaultOptions, ...r.settings.events })
const living = (r: Room) => Array.from(r.players.values()).filter((p) => p.status === 'alive' && p.character)
const pack = (r: Room) => getPack(r.settings.packId)
const eventList = (r: Room) => pack(r).events ?? []
const privateEffects: Talent[] = [
  'inspect',
  'inspectBag',
  'inspectFact',
  'investigate',
  'readFear',
  'peekType',
  'peek',
  'predictFood',
  'choose'
]
const eventEffects: Talent[] = [
  'help',
  'master',
  'repair',
  'repel',
  'unity',
  'diagnose',
  'defend',
  'inspire',
  'improvise',
  'coach',
  'rally'
]
const skillsOf = (a: ActiveEvent) => (a.route === undefined ? a.event.skills : a.event.routes![a.route].skills)
const deciding = (a: ActiveEvent) => a.event.routes && a.route === undefined
const countVotes = (a: ActiveEvent) =>
  a.event.routes?.map((_, i) => Object.values(a.votes).filter((v) => v === i).length) ?? []
const note = (r: Room, p: Player, s: string) => (r.events!.secrets[p.id] ??= []).push(s)
function valid(r: Room, e: Challenge) {
  const o = options(r)
  if (
    !o.enabled ||
    (!o.choices && e.category === 'choice') ||
    (!o.critical && e.difficulty === 8) ||
    (!o.positive && e.kind === 'positive')
  )
    return false
  if (e.id === 'station' && !r.bunker.features.includes('Связь со станцией')) return false
  if (e.id === 'exiles' && ![...r.players.values()].some((p) => p.status === 'eliminated')) return false
  if (e.requires && !pack(r).bunker.contents.some((c) => c.id === e.requires && r.bunker.contents.includes(c.name)))
    return false
  return true
}
function available(r: Room) {
  const map = new Map(eventList(r).map((e) => [e.id, e]))
  return r.events!.deck.map((id) => map.get(id)).filter((e): e is Challenge => !!e && valid(r, e))
}
export function initEvents(r: Room) {
  const themed = options(r).themed
  const pool = eventList(r)
  const weights = { negative: 50, positive: 20, mixed: 20, special: 10 }
  const sizes = new Map(Object.keys(weights).map((kind) => [kind, pool.filter((e) => e.kind === kind).length]))
  const rows = pool.map((e) => {
    const weight = weights[e.kind] / sizes.get(e.kind)!
    return {
      id: e.id,
      rank: -Math.log(1 - Math.random()) / (weight * (themed && e.themes.includes(r.catastrophe.id) ? 3 : 1))
    }
  })
  r.events = {
    deck: rows.sort((a, b) => a.rank - b.rank).map((e) => e.id),
    history: [],
    initial: r.seats,
    eliminations: 0,
    pending: 0,
    escorted: [],
    damaged: [],
    wards: [],
    spent: [],
    blocked: [],
    secrets: {}
  }
}

function ranks(r: Room, e: ProfessionEntry) {
  const prof = pack(r).professions.find((x) => x.id === e.professionId)
  const tier = ['novice', 'trainee', 'amateur', 'experienced', 'professional', 'expert'].indexOf(
    getExperienceTier(e.experienceMonths)
  )
  const base = tier < 2 ? 0 : options(r).experience ? tier - 1 : 2
  return (prof?.skills ?? []).map((skill, i) => ({
    skill,
    name: skillNames[skill],
    points: Math.max(0, base - (i ? 1 : 0))
  }))
}
const matching = (r: Room, e: ProfessionEntry, a: ActiveEvent) =>
  ranks(r, e)
    .filter((x) => x.points && skillsOf(a).includes(x.skill))
    .sort((x, y) => y.points - x.points)[0]

function offers(r: Room, p: Player, a: ActiveEvent) {
  const list: Contribution[] = []
  const c = p.character
  if (!c || p.status !== 'alive' || deciding(a) || !skillsOf(a).length) return list
  const o = options(r)
  const data = pack(r)
  if (o.abilities)
    for (const e of c.professions) {
      const best = matching(r, e, a)
      if (best && !r.events!.blocked.includes(e.entryId))
        list.push({ kind: 'profession', id: e.entryId, label: best.name, points: best.points })
    }
  if (o.hobbies)
    splitList(c.hobby).forEach((value, i) => {
      const { name, level } = parseHobbyText(value)
      const skill = data.hobbies.find((h) => h.name === name)?.skill
      const rank = HOBBY_LEVELS.findIndex((x) => x === level)
      if (skill && skillsOf(a).includes(skill) && rank > 0)
        list.push({ kind: 'hobby', id: 'h' + i, label: value, points: rank >= 3 ? 2 : 1 })
    })
  if (o.items)
    for (const kind of ['bigInventory', 'backpack'] as const)
      splitList(c[kind]).forEach((label, i) => {
        const item = data[kind].find((x) => x.name === label)
        if (item?.skill && skillsOf(a).includes(item.skill))
          list.push({ kind, id: kind + i, label, points: kind === 'backpack' ? 1 : 2, consumed: item.consumable })
      })
  // A last resort even for a group without relevant occupations.
  if (c.fact && !p.revealed.fact)
    list.push({ id: 'labor', label: 'Помочь вручную и раскрыть факт', kind: 'labor', points: 1 })
  return list
}

function powerPoints(a: ActiveEvent, id: string, effect: Talent, targets: string[]) {
  switch (effect) {
    case 'repair':
    case 'repel':
    case 'unity':
      return a.difficulty
    case 'diagnose':
    case 'rally':
    case 'help':
      return 2
    case 'master':
      return 4
    case 'improvise':
      return 1
    case 'defend':
      return a.pledges[id]?.main?.points ?? 0
    case 'coach':
    case 'inspire':
      return targets.filter((pid) => a.pledges[pid]?.main).length
    default:
      return 0
  }
}
function tally(r: Room, a: ActiveEvent) {
  const entries: { name: string; label: string; points: number }[] = []
  const name = (pid: string) => r.players.get(pid)!.name
  if (!deciding(a)) {
    if (options(r).items) {
      const equipment = pack(r).bunker.contents.find(
        (e) =>
          e.skill && skillsOf(a).includes(e.skill) && r.bunker.contents.includes(e.name) && e.id !== a.event.requires
      )
      if (equipment) entries.push({ name: 'Бункер', label: equipment.name, points: a.difficulty > 4 ? 2 : 1 })
    }
    for (const [pid, p] of Object.entries(a.pledges)) {
      for (const entry of [p.main, p.item])
        if (entry) entries.push({ name: name(pid), label: entry.label, points: entry.points })
    }
    for (const power of Object.values(a.powers))
      entries.push({
        name: name(power.owner),
        label: 'Особая помощь',
        points: powerPoints(a, power.owner, power.effect, power.targets)
      })
  }
  const score = entries.reduce((s, x) => s + x.points, 0)
  const level = !skillsOf(a).length ? 2 : Math.min(3, Math.floor((2 * score) / a.difficulty))
  return { entries, score, level }
}

function talentView(r: Room, p: Player, e: ProfessionEntry): TalentView {
  const state = r.events!,
    a = state.active,
    o = options(r)
  const ab = getProfessionAbility(e.professionId, e.experienceMonths, pack(r))
  const v: TalentView = {
    entryId: e.entryId,
    skills: ranks(r, e).map(({ name, points }) => ({ name, points })),
    choices: [],
    limit: 0,
    ...ab
  }
  const deny = (status: string) => ({ ...v, status })
  if (!o.abilities) return deny('Способности отключены')
  if (!ab) return deny('Доступно с уровня «Любитель»')
  if (p.status !== 'alive' || r.finished) return deny('Действия недоступны')
  const forecast = state.predictions?.[e.entryId]
  const choosing = ab.effect === 'choose' && forecast?.owner === p.id
  if (!choosing && state.spent.includes(e.entryId)) return deny('Использовано')
  if (state.blocked.includes(e.entryId)) return deny('Заблокировано ведущим')
  if (r.voting) return deny('Дождитесь окончания голосования')
  if (a && deciding(a)) return deny('Сначала выберите план')
  if (a?.powers[e.entryId]) return { ...deny('Помощь заявлена'), reserved: true }
  const effect = ab.effect
  const needsEvent = eventEffects.includes(effect)
  if (needsEvent && (!a || !skillsOf(a).length)) return deny('Нужно активное событие с задачей')
  if (a && !needsEvent) return deny('Доступно между событиями')
  if (a) {
    const cat = a.event.category
    if ((effect === 'help' || effect === 'master') && !matching(r, e, a))
      return deny('Для этой задачи нужен другой навык')
    if (effect === 'repair' && (cat !== 'technical' || a.difficulty > 4))
      return deny('Для технической аварии до 4 очков')
    if (effect === 'diagnose' && cat !== 'technical') return deny('Для технической аварии')
    if (['unity', 'improvise'].includes(effect) && cat !== 'mental') return deny('Для психологического кризиса')
    if (['repel', 'defend'].includes(effect) && cat !== 'attack') return deny('Для внешней угрозы')
    if (effect === 'defend' && a.pledges[p.id]?.main?.id !== e.entryId) return deny('Сначала помогите этой профессией')
  }
  const others = living(r).filter((x) => x !== p)
  const players = (pool: Player[], limit = 1) => {
    v.choices = pool.map((t) => ({ id: t.id, name: t.name }))
    v.limit = limit
  }
  if (
    ['inspect', 'inspectBag', 'inspectFact', 'investigate', 'readFear', 'mentor', 'school', 'train', 'escort'].includes(
      effect
    )
  )
    players(others, effect === 'school' ? 2 : 1)
  if (['ease', 'cure', 'cureTwo', 'calm', 'therapy', 'relief'].includes(effect))
    players(living(r), effect === 'cureTwo' ? 2 : 1)
  if (['inspire', 'coach'].includes(effect))
    players(
      others.filter((x) => a?.pledges[x.id]?.main),
      effect === 'inspire' ? 2 : 1
    )
  if (effect === 'fix' || effect === 'upgrade') {
    v.choices = state.damaged.map((name) => ({ id: name, name }))
    v.limit = 1
  }
  if (['peekType', 'peek', 'skip', 'predictFood', 'choose'].includes(effect)) {
    const deck = available(r)
    if (!deck.length || (effect === 'predictFood' && !deck.some((x) => x.category === 'food')))
      return deny('В колоде нет подходящих событий')
    if (effect === 'skip' && deck.length < 2) return deny('Нужно два доступных события')
    if (effect === 'choose' && choosing) {
      v.limit = 1
      v.choices = deck.filter((x) => forecast.ids.includes(x.id)).map((x) => ({ id: x.id, name: x.name }))
      if (!v.choices.length) return deny('Просмотренные события уже прошли')
    }
  }
  if (effect === 'harvest' && r.bunker.food === 'enough') return deny('Запасов уже хватает')
  if (v.limit && !v.choices.length) return deny('Пока нет подходящей цели')
  return v
}

export function eventView(r: Room, p: Player): EventView | undefined {
  const s = r.events
  if (!s) return
  const a = s.active
  const pool = available(r)
  const host = p.isHost
  return {
    history: s.history,
    remaining: pool.length,
    damaged: s.damaged,
    wards: [...s.wards, ...s.escorted.map((id) => 'Телохранитель · ' + r.players.get(id)!.name)],
    deck: host ? pool : undefined,
    privateLog: s.secrets[p.id] ?? [],
    admin: host
      ? living(r).map((t) => ({
          id: t.id,
          name: t.name,
          entries: t.character!.professions.map((e) => ({ blocked: s.blocked.includes(e.entryId) }))
        }))
      : undefined,
    talents: p.character?.professions.map((e) => talentView(r, p, e)) ?? [],
    active: a
      ? {
          id: a.id,
          event: a.event,
          difficulty: a.difficulty,
          route: a.route,
          counts: countVotes(a),
          myVote: a.votes[p.id],
          ...tally(r, a),
          offers: offers(r, p, a),
          pledge: a.pledges[p.id],
          reserved: Object.values(a.powers).some((x) => x.owner === p.id),
          routes: a.event.routes?.map((x) => x.name) ?? []
        }
      : undefined
  }
}

function useTalent(r: Room, p: Player, input: Extract<EventCommand, { type: 'ability' }>, rm: RoomManager) {
  const s = r.events!,
    a = s.active
  const entry = p.character!.professions.find((x) => x.entryId === input.entryId)
  if (!entry) throw new Error('Профессия изменилась')
  const v = talentView(r, p, entry)
  const { targets, effect } = input
  if (v.status || v.effect !== effect) throw new Error(v.status ?? 'Способность изменилась')
  if (
    targets.length > v.limit ||
    (v.limit && !targets.length) ||
    new Set(targets).size !== targets.length ||
    targets.some((t) => !v.choices.some((c) => c.id === t))
  )
    throw new Error('Проверьте выбранные цели')
  if (a) {
    a.powers[input.entryId] = { owner: p.id, effect, targets }
    return false
  }
  const secret = privateEffects.includes(effect)
  if (secret || effect === 'skip') {
    const t = r.players.get(targets[0])
    const deck = available(r)
    let detail = ''
    if (effect === 'choose' && !targets.length) {
      const top = deck.slice(0, 3)
      s.predictions ??= {}
      s.predictions[entry.entryId] = { owner: p.id, ids: top.map((e) => e.id) }
      s.spent.push(entry.entryId)
      note(r, p, v.name + ' · ' + top.map((e) => e.name).join(' / '))
      return true
    }
    if (effect === 'choose' || effect === 'skip') {
      if (effect === 'choose') delete s.predictions![entry.entryId]
      const id = effect === 'skip' ? deck[0].id : targets[0]
      s.deck = s.deck.filter((k) => k !== id)
      if (effect === 'skip') s.deck.push(id)
      else s.deck.unshift(id)
      detail = deck.find((x) => x.id === id)!.name
    } else if (effect === 'peekType') detail = categoryNames[deck[0].category]
    else if (effect === 'peek' || effect === 'predictFood') {
      const e = effect === 'peek' ? deck[0] : deck.find((x) => x.category === 'food')!
      detail = e.name + ' · ' + e.story
    } else if (t) {
      const key =
        effect === 'readFear'
          ? 'phobia'
          : effect === 'inspect'
            ? 'health'
            : effect === 'inspectBag'
              ? 'backpack'
              : effect === 'inspectFact'
                ? 'fact'
                : 'bigInventory'
      detail = t.name + ' · ' + (characterTextValue(t.character!, key, pack(r)) || 'Пусто')
    }
    note(r, p, v.name + ' · ' + detail)
  } else if (!applyTalent(r, p, effect, targets))
    throw new Error('Нет подходящей цели для изменения. Способность сохранена.')
  if (!secret) {
    p.revealed['professionAbility:' + entry.entryId] = true
    rm.log(r, p.id, 'Способность', v.name!)
  }
  if (effect !== 'choose') s.spent.push(entry.entryId)
  return secret
}

export function reserved(r: Room, p: Player, key?: string) {
  const a = r.events?.active
  if (!a) return false
  const pledge = a.pledges[p.id]
  if (!key) return !!pledge || Object.values(a.powers).some((x) => x.owner === p.id || x.targets.includes(p.id))
  if (key === 'profession' || key === 'стаж')
    return pledge?.main?.kind === 'profession' || Object.values(a.powers).some((x) => x.owner === p.id)
  return pledge?.main?.kind === key || pledge?.item?.kind === key
}
export function checkFree(r: Room, p: Player, key?: string) {
  if (reserved(r, p, key)) throw new Error('Ресурс заявлен в событии. Сначала отзовите помощь.')
}
function withdraw(a: ActiveEvent, p: Player) {
  delete a.pledges[p.id]
  for (const [id, power] of Object.entries(a.powers)) {
    if (power.owner === p.id || power.targets.includes(p.id)) delete a.powers[id]
  }
}

export class EventEngine {
  constructor(private rm: RoomManager) {}
  auto(r: Room, trigger: 'each' | 'vote') {
    const state = r.events
    if (!state || r.finished || !options(r).enabled) return
    if (trigger === 'each') state.eliminations++
    const { frequency } = options(r)
    if (frequency === trigger || (trigger === 'each' && frequency === 'second' && state.eliminations % 2 === 0))
      state.pending++
    this.runPending(r)
  }
  // An exclusion may happen mid-ballot. Drain the queue one event at a time.
  private runPending(r: Room) {
    const state = r.events!
    if (!state.pending || state.active || r.voting || r.finished) return
    if (!available(r).length) {
      state.pending = 0
      return
    }
    state.pending--
    this.start(r)
  }
  private start(r: Room, id?: string, difficulty?: number) {
    const s = r.events!
    if (s.active || r.voting) throw new Error('Сначала завершите голосование или событие')
    const deck = available(r)
    const event = id ? deck.find((e) => e.id === id) : deck[0]
    if (!event) throw new Error('Нет доступного события')
    const n = living(r).length
    const mode = options(r).difficulty
    const d =
      difficulty ??
      Math.max(
        1,
        Math.min(
          10,
          event.difficulty + (n <= 5 ? -1 : n >= 10 ? 1 : 0) + (mode === 'easy' ? -1 : mode === 'hard' ? 1 : 0)
        )
      )
    const active: ActiveEvent = { id: crypto.randomUUID(), event, difficulty: d, votes: {}, pledges: {}, powers: {} }
    s.active = active
    s.deck = s.deck.filter((x) => x !== event.id)
    this.rm.log(r, null, 'Событие', event.name)
    if (absorb(r, 'Защита · ' + event.name)) this.finish(r, 2)
  }
  private finish(r: Room, override?: number, targetId?: string, secondTargetId?: string) {
    const s = r.events!,
      a = s.active!
    if (deciding(a)) throw new Error('Выберите план действий')
    const { score, entries, level } = tally(r, a)
    const result = override ?? level
    const route = a.route === undefined ? undefined : a.event.routes![a.route]
    const effects = route && result >= 2 ? route.result : a.event.outcomes[result]
    const target = targetId ? r.players.get(targetId) : undefined
    if (effects.includes('return') && target?.status !== 'eliminated') throw new Error('Выберите исключённого игрока')
    if (effects.includes('heal') && route && target?.status !== 'alive') throw new Error('Выберите получателя помощи')
    const second = secondTargetId ? r.players.get(secondTargetId) : undefined
    if (
      route &&
      effects.filter((k) => k === 'heal').length > 1 &&
      (!second?.character || second.status !== 'alive' || second === target)
    )
      throw new Error('Выберите двух разных игроков')
    // Validate all reservations before charging any of them.
    for (const [pid, pledge] of Object.entries(a.pledges)) {
      const who = r.players.get(pid)!
      const current = offers(r, who, a)
      for (const entry of [pledge.main, pledge.item]) {
        if (
          entry &&
          entry.kind !== 'labor' &&
          !current.some((x) => x.id === entry.id && x.label === entry.label && x.points === entry.points)
        )
          throw new Error('Вклад изменился. Обновите заявку.')
      }
    }
    for (const [pid, { item, main }] of Object.entries(a.pledges)) {
      const who = r.players.get(pid)!
      if (main?.kind === 'labor') who.revealed.fact = true
      if (item?.consumed && (item.kind === 'backpack' || item.kind === 'bigInventory')) {
        const list = splitList(who.character![item.kind])
        list.splice(list.indexOf(item.label), 1)
        who.character![item.kind] = joinList(list)
      }
    }
    for (const [entryId, power] of Object.entries(a.powers)) {
      s.spent.push(entryId)
      const player = r.players.get(power.owner)!
      player.revealed['professionAbility:' + entryId] = true
    }
    const changes = effects.map((k, i) =>
      k === 'hint'
        ? 'Следующее событие · ' + (categoryNames[available(r)[0]?.category] ?? 'колода пуста')
        : consequence(r, k, route ? (i && second ? second : target) : undefined)
    )
    const outcome = levels[result] + (override !== undefined ? ' · решение ведущего' : '')
    s.history.push({
      id: a.id,
      name: a.event.name,
      score,
      difficulty: a.difficulty,
      outcome,
      changes,
      participants: entries.map((x) => x.name + ' · ' + x.label + ' +' + x.points),
      route: route?.name
    })
    this.rm.log(r, null, 'Итог события', [a.event.name, outcome, ...changes].join(' · '))
    s.active = undefined
    this.runPending(r)
  }
  act(r: Room, p: Player, input: EventCommand) {
    if (!r.events || !r.started || r.finished || r.voting) throw new Error('Сейчас действие недоступно')
    const s = r.events,
      a = s.active
    if (input.eventId !== a?.id) throw new Error('Событие изменилось')
    if (
      input.type === 'start' ||
      input.type === 'manage' ||
      input.type === 'cancel' ||
      input.type === 'finish' ||
      input.type === 'commitRoute'
    ) {
      if (!p.isHost) throw new Error('Только ведущий')
      if (input.type === 'start') return this.start(r, input.id, input.difficulty)
      if (input.type === 'manage') {
        const t = r.players.get(input.playerId)
        const row = t?.character?.professions[input.index]
        if (!row || !t) throw new Error('Профессия не найдена')
        checkFree(r, t, 'profession')
        const key = input.mode === 'restore' ? 'spent' : 'blocked'
        s[key] = s[key].filter((id) => id !== row.entryId)
        if (input.mode === 'restore' && s.predictions) delete s.predictions[row.entryId]
        if (input.mode === 'block') s.blocked.push(row.entryId)
        this.rm.log(r, p.id, 'Управление способностями', t.name + ' · №' + (input.index + 1))
        return
      }
      if (!a) throw new Error('Событие отсутствует')
      if (input.type === 'cancel') {
        s.deck.push(a.event.id)
        s.active = undefined
        this.rm.log(r, p.id, 'Событие отменено', a.event.name)
        this.runPending(r)
        return
      }
      if (input.type === 'finish') return this.finish(r, input.level, input.targetId, input.secondTargetId)
      if (!deciding(a)) throw new Error('План уже принят')
      const counts = countVotes(a),
        max = Math.max(...counts)
      if (input.index === undefined && (!max || counts.filter((c) => c === max).length !== 1))
        throw new Error('При ничьей выберите план вручную')
      const index = input.index ?? counts.indexOf(max)
      const route = a.event.routes?.[index]
      if (!route) throw new Error('Нет такого плана')
      a.route = index
      this.rm.log(r, p.id, 'Принят план', route.name)
      return
    }
    if (p.status !== 'alive' || !p.character) throw new Error('Только участники игры')
    if (input.type === 'ability') return useTalent(r, p, input, this.rm)
    if (!a) throw new Error('Нет события')
    if (input.type === 'route') {
      if (!deciding(a) || !a.event.routes?.[input.index]) throw new Error('План недоступен')
      a.votes[p.id] = input.index
      return
    }
    if (input.type === 'withdraw') return withdraw(a, p)
    if (input.type === 'contribute') {
      const pool = offers(r, p, a)
      const main = pool.find((x) => x.id === input.main && x.kind !== 'backpack' && x.kind !== 'bigInventory')
      const item = pool.find((x) => x.id === input.item && (x.kind === 'backpack' || x.kind === 'bigInventory'))
      if ((input.main && !main) || (input.item && !item) || (!main && !item)) throw new Error('Вклад недоступен')
      if (a.pledges[p.id]) throw new Error('Сначала отзовите прежний вклад')
      a.pledges[p.id] = { main, item }
      if (item) rememberShown(p, item.kind)
      if (main?.kind === 'hobby') rememberShown(p, main.kind)
      if (main?.kind === 'labor') p.revealed.fact = true
    }
  }
}
