import { rememberShown } from './cardVisibility'
import { EventEngine, initEvents, eventView, checkFree } from './eventEngine'
import { defaultOptions, type UpdateSettingsInput } from '@bunker/shared'
import { CardEngine, dealCards, cancelCards, cardInfo, replaceCard, swapCards } from './cardEngine'
import type {
  Room,
  Player,
  PlayerView,
  HostView,
  PlayerViewOther,
  VoteTally,
  Phobia,
  HealthSeverity,
  PhobiaDegree,
  RevealedFlags,
  FullCharacterData
} from '@bunker/shared'
import {
  REVEAL_KEYS,
  seatsFor,
  newRevealedFlags,
  generateCharacter,
  randomPick,
  experienceLabel,
  generateCatastrophe,
  generateBunker,
  randomizeCharacteristic,
  TRAITS,
  BUILDS,
  HEALTHY_TEXT,
  DIAGNOSES,
  HEALTH_SEVERITIES,
  HOBBIES,
  PHOBIAS,
  PHOBIA_DEGREES,
  BIG_INVENTORY,
  BACKPACK,
  FACTS,
  SPECIAL_CARDS,
  randomCharacteristicValue,
  randomDiagnosisValue,
  shuffle,
  parseHealthString,
  isPerfectlyHealthy,
  stripHealthyIfDiagnosed,
  updatePhobiaDegrees,
  updateHealthSeverities,
  toPhobiaString,
  getProfessionById,
  getProfessionByName,
  getProfessionAbility,
  formatProfessionAbility,
  getExperienceTier,
  splitList,
  joinList,
  isMultiKey,
  MULTI_KEYS,
  parseHobbyText,
  parsePhobiaText,
  HEALTHY_CHANCE,
  regenerateHealth,
  randomExperienceMonths,
  randomHobbyLevel,
  randomExperienceMonthsDifferent,
  type Pack,
  BASE_PACK,
  getPack
} from '@bunker/shared'

import { RoomManager } from './room'
import {
  usedProfessionIds,
  pickFreeProfession,
  pickFreeHobby,
  pickFreeBigInventory,
  makeEntry,
  syncRevealed,
  parseProfessionInput,
  monthsForTier,
  findProfession
} from './professionOps'

const normText = (s: string): string => s.trim().toLowerCase().replace(/ё/g, 'е')

const findSpecialCardByName = (query: string) => {
  const q = normText(query)
  for (const c of SPECIAL_CARDS) {
    if (normText(c.name) === q || normText(c.id) === q) return c
  }
  return null
}

function packFor(room: Room): Pack {
  const pack = room.settings.packId ? getPack(room.settings.packId) : null
  return pack ?? BASE_PACK
}

type CharKey = keyof ReturnType<typeof newRevealedFlags>

export class GameEngine {
  readonly events: EventEngine
  readonly cards: CardEngine
  constructor(private rm: RoomManager) {
    this.cards = new CardEngine(rm)
    this.events = new EventEngine(rm)
  }

  /* ---------------- lifecycle ---------------- */

  startGame(room: Room, hostId: string): void {
    if (room.started) throw new Error('Игра уже запущена')
    const players = Array.from(room.players.values())
    const alive = players.filter((p) => p.status === 'alive')
    const min = room.settings.minPlayers
    if (alive.length < min) throw new Error(`Нужно минимум ${min} игроков для старта (сейчас ${alive.length})`)
    if (alive.length > 15) throw new Error('Максимум 15 игроков')
    const host = players.find((p) => p.id === hostId)
    if (!host || !host.isHost) throw new Error('Только ведущий стартует игру')

    const used = { professions: new Set<string>(), hobbies: new Set<string>(), bigInventory: new Set<string>() }

    const N = alive.length
    const target = HEALTHY_CHANCE * N
    const kBase = Math.floor(target)
    const k = Math.max(1, kBase + (Math.random() < target - kBase ? 1 : 0))
    const indices = shuffle([...Array(N).keys()])
    const healthyIndices = new Set(indices.slice(0, k))

    for (let i = 0; i < N; i++) {
      const forceHealth = healthyIndices.has(i) ? 'healthy' : 'diagnosis'
      alive[i].character = generateCharacter(used, forceHealth, packFor(room))
      alive[i].revealed = newRevealedFlags()
      alive[i].status = 'alive'
      if (alive[i].character)
        alive[i].revealed = syncRevealed(alive[i].character as any, alive[i].revealed as any, packFor(room)) as any
      alive[i].voteTarget = null
      dealCards(alive[i])
      alive[i].notes = alive[i].notes || ''
      alive[i]._voteWeight = 1
      alive[i]._voteBanned = false
    }

    room.speakingOrder = [host, ...alive.filter((p) => p.id !== hostId)].map((p) => p.id)
    room.playerOrder = shuffle(alive.map((p) => p.id))
    room.currentSpeakerIndex = 0
    room.seats = seatsFor(alive.length)
    room.started = true
    room.finished = false
    room.voting = false
    room.finalTally = null
    room.votes.clear()

    initEvents(room)
    this.rm.log(room, hostId, 'Игра начата', `Мест в бункере: ${room.seats}`)
  }

  /* ---------------- player actions ---------------- */

  reveal(room: Room, playerId: string, keys: string[]): void {
    const player = room.players.get(playerId)
    if (!player) throw new Error('Игрок не найден')
    if (player.status === 'spectator') throw new Error('Наблюдатель не участвует в игре')
    if (player.status !== 'alive') throw new Error('Игрок не найден или мёртв')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    if (!player.character) throw new Error('Персонаж ещё не выдан')
    const valid: string[] = []
    for (const k of keys) {
      if (REVEAL_KEYS.includes(k as any)) {
        valid.push(k)
        continue
      }
      if (k.startsWith('professionAbility:')) {
        const entryId = k.slice('professionAbility:'.length)
        const entry = (player.character as any).professions?.find((e: any) => e.entryId === entryId)
        if (!entry) throw new Error('Характеристика не найдена')
        const pack = packFor(room)
        const ab = getProfessionAbility(entry.professionId, entry.experienceMonths, pack)
        if (!ab) throw new Error('Способность недоступна при текущем стаже')
        valid.push(k)
        continue
      }
    }
    if (valid.length === 0) throw new Error('Нет таких характеристик')
    const toReveal = valid.filter((k) => !(player.revealed as any)[k])
    if (toReveal.length === 0) throw new Error('Все эти характеристики уже раскрыты')
    for (const k of toReveal) {
      rememberShown(player, k)
      ;(player.revealed as any)[k] = true
      if (k === 'age') (player.revealed as any).height = true
    }
    this.rm.log(room, playerId, 'Раскрытие характеристик', toReveal.join(', '))
    return
  }

  hideReveal(room: Room, playerId: string, keys: string[]): void {
    const player = room.players.get(playerId)
    if (!player) throw new Error('Игрок не найден')
    if (player.status === 'spectator') throw new Error('Наблюдатель не участвует в игре')
    if (player.status !== 'alive') throw new Error('Игрок не найден или мёртв')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    if (!player.character) throw new Error('Персонаж ещё не выдан')
    const valid: string[] = []
    for (const k of keys) {
      if (REVEAL_KEYS.includes(k as any)) {
        valid.push(k)
        continue
      }
      if (k.startsWith('professionAbility:')) {
        const entryId = k.slice('professionAbility:'.length)
        const entry = (player.character as any).professions?.find((e: any) => e.entryId === entryId)
        if (!entry) throw new Error('Характеристика не найдена')
        valid.push(k)
        continue
      }
    }
    if (valid.length === 0) throw new Error('Нет таких характеристик')
    if (valid.some((k) => player.cards?.locked.includes(k))) throw new Error('Эту характеристику пока нельзя скрыть')
    const toHide = valid.filter((k) => (player.revealed as any)[k])
    if (toHide.length === 0) throw new Error('Эти характеристики и так скрыты')
    for (const k of toHide) {
      rememberShown(player, k)
      ;(player.revealed as any)[k] = false
      if (k === 'age') (player.revealed as any).height = false
    }
    this.rm.log(room, playerId, 'Скрытие характеристик', toHide.join(', '))
  }

  vote(room: Room, voterId: string, targetId: string, cards: string[] = [], votingId?: string): void {
    const voter = room.players.get(voterId)
    const target = room.players.get(targetId)
    if (!voter || !target) throw new Error('Игрок не найден')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    if (!room.voting) throw new Error('Голосование не активно')
    if (voter.status === 'spectator') throw new Error('Наблюдатель не голосует')
    if (voter.status !== 'alive') throw new Error('Мёртвый не голосует')
    if (voter._voteBanned) throw new Error('Голосование для этого игрока запрещено')
    if (target.status !== 'alive') throw new Error('Нельзя голосовать за мёртвого')
    if (voterId === targetId) throw new Error('Нельзя голосовать за себя')
    if (votingId && votingId !== room.votingId) throw new Error('Голосование изменилось')
    if (cards.length) this.cards.activate(room, voter, cards, votingId)
    room.votes.set(voterId, targetId)
    voter.voteTarget = targetId
    this.rm.log(room, voterId, 'Голос', 'Выбор принят')
    this.maybeAutoEndVoting(room, voterId)
  }

  /* ---------------- host actions ---------------- */

  manualEliminate(room: Room, hostId: string, playerId: string, force = false): boolean {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(playerId)
    if (!p) throw new Error('Игрок не найден')
    if (p.status === 'spectator') throw new Error('Наблюдателя нельзя исключить')
    if (p.status !== 'alive') throw new Error('Игрок уже исключён')
    if (room.events?.active) throw new Error('Сначала завершите событие')
    if (this.cards.preventElimination(room, p, force)) return false
    cancelCards(p)
    if (p.cards) p.cards.protection = undefined
    p.status = 'eliminated'
    this.rm.log(room, hostId, force ? 'Исключён принудительно' : 'Исключён', `${p.name} (${playerId})`)

    this.events.auto(room, 'each')
    this.maybeAutoEndVoting(room, hostId)
    return true
  }

  manualReturn(room: Room, hostId: string, playerId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Сначала отмените финал')
    const p = room.players.get(playerId)
    if (!p || p.status !== 'eliminated') throw new Error('Игрок не исключён')
    if (room.events?.active) throw new Error('Сначала завершите событие')
    p.status = 'alive'
    this.rm.log(room, hostId, 'Возвращение в лагерь', p.name)
  }

  finishGame(room: Room, hostId: string): void {
    if (room.events?.active) throw new Error('Сначала завершите событие')
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра уже завершена')
    const alive = this.alivePlayers(room)
    if (alive.length > room.seats) throw new Error('Финал доступен, когда живых не больше мест')

    const snapshot: Record<string, RevealedFlags> = {}
    for (const p of room.players.values()) {
      snapshot[p.id] = { ...p.revealed }
    }
    room.preFinish = {
      revealed: snapshot,
      voting: room.voting,
      finalTally: room.finalTally
    }

    room.finished = true
    room.voting = false

    for (const p of room.players.values()) {
      const flags = p.revealed as any
      for (const k of REVEAL_KEYS) {
        rememberShown(p, String(k))
        flags[k] = true
      }
      flags.height = true
      if (p.character) {
        for (const e of p.character.professions || []) {
          flags['professionAbility:' + e.entryId] = true
        }
      }
      p.revealed = syncRevealed(p.character as any, p.revealed as any, packFor(room)) as any
    }

    this.rm.log(room, hostId, 'Финал игры', `Выжили: ${alive.map((a) => a.name).join(', ')}`)
  }

  undoFinish(room: Room, hostId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.finished) throw new Error('Игра не завершена')
    if (!room.preFinish) throw new Error('Нет сохранённого финала для отмены')

    const { revealed: snapshot, voting, finalTally } = room.preFinish
    for (const [pid, flags] of Object.entries(snapshot)) {
      const p = room.players.get(pid)
      if (p) p.revealed = flags
    }
    room.voting = voting
    room.finalTally = finalTally
    room.finished = false
    room.preFinish = undefined

    this.rm.log(room, hostId, 'Финал отменён', 'Игра продолжается')
  }

  resetToLobby(room: Room, hostId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started || !room.finished) throw new Error('Сброс доступен только после завершения игры')

    const players = Array.from(room.players.values())
    for (const p of players) {
      p.character = null
      p.revealed = newRevealedFlags()
      p.voteTarget = null
      p.cardsUsed = []
      p.cards = undefined
      p.hostNotes = undefined
      p.notes = ''
      p._voteWeight = 1
      p._voteBanned = false
      p.status = 'alive'
    }

    room.events = undefined
    room.votingId = undefined
    room.started = false
    room.finished = false
    room.preFinish = undefined
    room.voting = false
    room.votes.clear()
    room.finalTally = null
    room.speakingOrder = []
    room.playerOrder = []
    room.currentSpeakerIndex = 0

    const alive = players.filter((p) => p.status === 'alive')
    room.seats = seatsFor(alive.length)

    const pack = packFor(room)
    if (room.settings.catastropheId) {
      room.catastrophe = generateCatastrophe(room.settings.catastropheId, pack)
    } else {
      room.catastrophe = generateCatastrophe(undefined, pack)
    }
    room.bunker = generateBunker(undefined, pack, room.catastrophe.id)

    room.log = []
    this.rm.log(room, hostId, 'Новая игра', 'Ведущий запустил новую игру в той же комнате')
  }

  kickFromLobby(room: Room, hostId: string, playerId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (room.started) throw new Error('Кик доступен только в лобби')
    const p = room.players.get(playerId)
    if (!p) throw new Error('Игрок не найден')
    if (p.isHost) throw new Error('Ведущего нельзя кикнуть')
    if (playerId === hostId) throw new Error('Нельзя кикнуть самого себя')

    room.players.delete(playerId)
    room.speakingOrder = room.speakingOrder.filter((id) => id !== playerId)
    room.playerOrder = room.playerOrder.filter((id) => id !== playerId)
    room.votes.delete(playerId)

    const alive = Array.from(room.players.values()).filter((p) => p.status === 'alive')
    room.seats = seatsFor(alive.length)

    this.rm.log(room, hostId, 'Кикнут из лобби', `${p.name} (${playerId})`)
  }

  assertCanCloseRoom(room: Room, hostId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (room.started) throw new Error('Закрыть комнату можно только в лобби')
  }

  startVoting(room: Room, hostId: string): void {
    if (room.events?.active) throw new Error('Сначала завершите событие')
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    if (room.voting) throw new Error('Голосование уже активно')
    room.votes.clear()
    for (const p of room.players.values()) p.voteTarget = null
    room.finalTally = null
    room.votingId = crypto.randomUUID()
    for (const p of room.players.values()) if (p.cards) p.cards.protection = undefined
    room.voting = true
    this.rm.log(room, hostId, 'Голосование запущено', `Живых: ${this.alivePlayers(room).length}`)
  }

  private allEligibleVoted(room: Room): boolean {
    const eligible = this.eligibleVoters(room)
    if (eligible.length === 0) return false
    return eligible.every((p) => room.votes.has(p.id))
  }

  private maybeAutoEndVoting(room: Room, actorId: string): void {
    if (!room.voting || room.finished) return
    const eligible = this.eligibleVoters(room)
    if (!this.allEligibleVoted(room)) return
    this.finalizeVoting(room)
    this.rm.log(room, actorId, 'Голосование завершено автоматически', `${eligible.length} из ${eligible.length}`)
  }

  private finalizeVoting(room: Room): void {
    room.finalTally = this.computeVoteTally(room, true)
    room.voting = false
    for (const p of room.players.values()) {
      p._voteWeight = 1
      p._voteBanned = false
    }
    this.events.auto(room, 'vote')
  }

  endVoting(room: Room, hostId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    if (!room.voting) throw new Error('Голосование не активно')
    this.finalizeVoting(room)
    this.rm.log(room, hostId, 'Голосование завершено', 'Итоги зафиксированы, эффекты голосования сброшены')
  }

  clearVotes(room: Room, hostId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const active = room.voting
    const hasResults = !room.voting && !!room.finalTally
    if (!active && !hasResults) throw new Error('Голосование не активно')
    room.votes.clear()
    for (const p of room.players.values()) {
      p.voteTarget = null
      p._voteWeight = 1
      p._voteBanned = false
    }
    if (active) {
      room.votingId = crypto.randomUUID()
      for (const p of room.players.values()) cancelCards(p)
    }
    if (hasResults) room.finalTally = null
    this.rm.log(
      room,
      hostId,
      active ? 'Голосование сброшено' : 'Голоса очищены после итогов',
      'Можно начать новый круг'
    )
  }

  setCharacteristicValue(
    room: Room,
    hostId: string,
    playerId: string,
    key: string,
    value: string,
    entryIndex?: number | 'all'
  ): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(playerId)
    if (!p || !p.character) throw new Error('Игрок или персонаж не найден')
    checkFree(room, p, key)
    const ch = p.character as any
    const pack = packFor(room)

    if (key === 'professionAbility') throw new Error('Возможность профессии вычисляется из профессии и стажа')
    if (key.startsWith('professionAbility:')) throw new Error('Возможность профессии вычисляется из профессии и стажа')
    if (key === 'profession') {
      if (!value || value.trim() === '') throw new Error('Укажите профессию')
      const parsed = parseProfessionInput(value, pack)
      const used = usedProfessionIds(Array.from(room.players.values()).filter((o) => o.id !== p.id))
      for (const x of parsed) {
        if (used.has(x.professionId))
          throw new Error(
            `Профессия „${getProfessionById(x.professionId, pack)?.name ?? x.professionId}“ уже занята другим игроком`
          )
      }
      ch.professions = parsed.map((x: any, i: number) => ({
        ...makeEntry(x.professionId, x.months),
        entryId: ch.professions[i]?.entryId ?? crypto.randomUUID()
      }))
      p.revealed = syncRevealed(ch, p.revealed, pack) as any
    } else if (key === 'hobby' || key === 'phobia') {
      const parts = splitList(value).filter(Boolean)
      if (parts.length === 0) throw new Error(`Укажите ${key}`)
      for (const part of parts) {
        const parsed = key === 'hobby' ? parseHobbyText(part) : parsePhobiaText(part)
        const list = key === 'hobby' ? HOBBIES : PHOBIAS
        if (!list.includes(parsed.name)) throw new Error(`„${parsed.name}“ не найден`)
      }
      ch[key] = joinList(parts)
    } else if (key === 'health') {
      const parts = splitList(value).filter(Boolean)
      const existing = parseHealthString(typeof ch.health === 'string' ? ch.health : '')
      const bodyBuild = existing.bodyBuild
      const existingDiags = splitList(existing.diagnoses).filter(Boolean)
      const isCurrentlyHealthy = existingDiags.length === 1 && existingDiags[0] === HEALTHY_TEXT
      let diags: string[]
      if (parts.length === 0) {
        diags = [HEALTHY_TEXT]
      } else {
        diags = parts.map((part) => {
          const m = part.match(/^(.+?)\s*\(([^)]+)\)$/)
          const name = m ? m[1].trim() : part.trim()
          const sev = m ? m[2].trim() : undefined
          if (!DIAGNOSES.includes(name)) throw new Error(`Диагноз „${name}“ не найден`)
          if (sev && !HEALTH_SEVERITIES.includes(sev as HealthSeverity)) throw new Error(`Степень „${sev}“ некорректна`)
          return sev ? `${name} (${sev})` : name
        })
      }
      diags = stripHealthyIfDiagnosed(diags)
      const diag = diags.join(', ')
      ch.health = bodyBuild ? `${diag} · телосложение: ${bodyBuild}` : diag
    } else if (key === 'телосложение') {
      const build = value.trim()
      if (!BUILDS.includes(build)) throw new Error(`Телосложение „${build}“ не найдено`)
      const existing = parseHealthString(typeof ch.health === 'string' ? ch.health : '')
      ch.health = `${existing.diagnoses} · телосложение: ${build}`
    } else if (key === 'trait' || key === 'bigInventory' || key === 'backpack' || key === 'fact') {
      const parts = splitList(value).filter(Boolean)
      ch[key] = joinList(parts)
    } else if (key === 'стаж') {
      const m = Number(value)
      const applyMonths = !Number.isNaN(m) ? Math.max(1, m) : monthsForTier(value)
      const applyIdx = entryIndex === undefined || entryIndex === 'all' ? -1 : Number(entryIndex)
      if (applyIdx >= 0 && (!ch.professions || applyIdx >= ch.professions.length)) {
        throw new Error(`Индекс записи professions вне диапазона`)
      }
      ch.professions = (ch.professions || []).map((e: any, i: number) => {
        if (applyIdx === -1 || i === applyIdx) return { ...e, experienceMonths: applyMonths }
        return e
      })
      p.revealed = syncRevealed(ch, p.revealed, pack) as any
    } else if (key === 'степень болезни') {
      const sev = value as HealthSeverity
      if (!HEALTH_SEVERITIES.includes(sev)) throw new Error(`Степень „${sev}“ некорректна`)
      const existing = parseHealthString(typeof ch.health === 'string' ? ch.health : '')
      const parts = splitList(existing.diagnoses)
      if (parts.length === 0) throw new Error('Нет диагнозов для изменения степени')
      const applyIdx = entryIndex === undefined || entryIndex === 'all' ? -1 : Number(entryIndex)
      if (applyIdx >= 0 && (applyIdx < 0 || applyIdx >= parts.length)) throw new Error('Индекс диагноза вне диапазона')
      const updated = parts.map((e, i) => {
        if (applyIdx === -1 || i === applyIdx) return e.replace(/\((лёгкая|средняя|тяжелая|критическая)\)/, `(${sev})`)
        return e
      })
      const diag = updated.join(', ')
      ch.health = existing.bodyBuild ? `${diag} · телосложение: ${existing.bodyBuild}` : diag
      ch.healthSeverity = sev
    } else if (key === 'степень фобии') {
      const deg = value as PhobiaDegree
      if (!PHOBIA_DEGREES.includes(deg)) throw new Error(`Степень фобии „${deg}“ некорректна`)
      const cur = toPhobiaString(typeof ch.phobia === 'string' ? ch.phobia : ((ch.phobia as any)?.name ?? ''))
      const parts = splitList(cur)
      if (parts.length === 0) throw new Error('Нет фобий для изменения степени')
      const applyIdx = entryIndex === undefined || entryIndex === 'all' ? -1 : Number(entryIndex)
      if (applyIdx >= 0 && (applyIdx < 0 || applyIdx >= parts.length)) throw new Error('Индекс фобии вне диапазона')
      const updated = parts.map((e, i) => {
        if (applyIdx === -1 || i === applyIdx) return e.replace(/\((лёгкая|выраженная|паническая)\)/, `(${deg})`)
        return e
      })
      ch.phobia = updated.join(', ')
    } else if (key === 'рост') {
      const m = Number(value)
      if (!Number.isFinite(m) || m < 1) throw new Error(`Рост „${value}“ некорректен`)
      ch.height = m
    } else if (key === 'orientation') {
      ch.orientation = value
    } else if (key === 'gender') {
      if (value !== 'm' && value !== 'f') throw new Error(`Пол „${value}“ некорректен`)
      ch.gender = value
    } else if (key === 'specialCard' || key === 'specialCard2') {
      const card = findSpecialCardByName(value)
      if (!card) throw new Error(`Спецкарта „${value}“ не найдена`)
      const field = key === 'specialCard' ? 'specialCardId' : 'specialCardId2'
      const otherField = key === 'specialCard' ? 'specialCardId2' : 'specialCardId'
      if (ch[otherField] === card.id) throw new Error(`Такая спецкарта уже назначена`)
      replaceCard(p, key, card.id)
    } else {
      throw new Error(`Характеристика „${key}“ недоступна для редактирования`)
    }
    this.rm.log(room, hostId, 'Характеристика установлена', `${p.name}: ${key}`)
  }

  addCharacteristicValue(
    room: Room,
    hostId: string,
    playerId: string,
    key: string,
    value?: string,
    random: boolean = false
  ): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(playerId)
    if (!p || !p.character) throw new Error('Игрок или персонаж не найден')
    checkFree(room, p, key)
    if (!isMultiKey(key)) throw new Error(`Характеристика „${key}“ одиночная, используйте установку значения`)
    const ch = p.character as any
    const pack = packFor(room)

    let entry: string
    if (random) {
      if (key === 'profession') {
        const used = usedProfessionIds(Array.from(room.players.values()))
        const pick = pickFreeProfession(used, pack)
        if (!pick) throw new Error('Профессии в комнате закончились')
        ch.professions = [...(ch.professions || []), makeEntry(pick.id, randomExperienceMonths())]
        p.revealed = syncRevealed(ch, p.revealed, pack) as any
        this.rm.log(room, hostId, 'Характеристика добавлена', `${p.name}: ${key}`)
        return
      }
      if (key === 'hobby') {
        const used = new Set<string>()
        for (const pp of room.players.values()) {
          if (pp.id === p.id) continue
          for (const part of splitList(typeof pp.character?.hobby === 'string' ? pp.character.hobby : '')) {
            const pr = parseHobbyText(part)
            used.add(pr.name)
          }
        }
        const pick = pickFreeHobby(used, pack)
        if (!pick) throw new Error('Хобби закончились')
        const cur = typeof ch.hobby === 'string' ? ch.hobby : ''
        const parts = splitList(cur)
        parts.push(`${pick.name} (${randomHobbyLevel()})`)
        ch.hobby = joinList(parts)
        this.rm.log(room, hostId, 'Характеристика добавлена', `${p.name}: ${key}`)
        return
      }
      if (key === 'bigInventory') {
        const used = new Set<string>()
        for (const pp of room.players.values()) {
          if (pp.id === p.id) continue
          for (const part of splitList(typeof pp.character?.bigInventory === 'string' ? pp.character.bigInventory : ''))
            used.add(part)
        }
        const pick = pickFreeBigInventory(used, pack)
        if (!pick) throw new Error('Крупный инвентарь закончился')
        const cur = typeof ch.bigInventory === 'string' ? ch.bigInventory : ''
        const parts = splitList(cur)
        parts.push(pick.name)
        ch.bigInventory = joinList(parts)
        this.rm.log(room, hostId, 'Характеристика добавлена', `${p.name}: ${key}`)
        return
      }
      entry = randomCharacteristicValue(key)
    } else {
      if (!value || value.trim() === '') throw new Error(`Укажите значение для ${key}`)
      entry = value.trim()
    }

    if (key === 'profession') {
      const parsed = parseProfessionInput(entry, pack)
      ch.professions = [...(ch.professions || []), ...parsed.map((x: any) => makeEntry(x.professionId, x.months))]
      p.revealed = syncRevealed(ch, p.revealed, pack) as any
    } else if (key === 'hobby' || key === 'phobia') {
      const parsed = key === 'hobby' ? parseHobbyText(entry) : parsePhobiaText(entry)
      const list = key === 'hobby' ? HOBBIES : PHOBIAS
      if (!list.includes(parsed.name)) throw new Error(`„${parsed.name}“ не найден`)
      const cur = typeof ch[key] === 'string' ? ch[key] : ''
      const parts = splitList(cur)
      const stored =
        key === 'hobby'
          ? `${parsed.name} (${(parsed as { level: string }).level})`
          : `${parsed.name} (${(parsed as { degree: PhobiaDegree }).degree})`
      parts.push(stored)
      ch[key] = joinList(parts)
    } else if (key === 'health') {
      const m = entry.match(/^(.+?)\s*\(([^)]+)\)$/)
      const name = m ? m[1].trim() : entry.trim()
      const sev = m ? m[2].trim() : undefined
      if (!DIAGNOSES.includes(name)) throw new Error(`Диагноз „${name}“ не найден`)
      if (sev && !HEALTH_SEVERITIES.includes(sev as HealthSeverity)) throw new Error(`Степень „${sev}“ некорректна`)
      const stored = sev ? `${name} (${sev})` : name
      const existing = parseHealthString(typeof ch.health === 'string' ? ch.health : '')
      const healthyMarkers = [HEALTHY_TEXT]
      const parts = splitList(existing.diagnoses).filter((p) => !healthyMarkers.includes(p.trim()))
      parts.push(stored)
      const cleanParts = stripHealthyIfDiagnosed(parts)
      const diag = cleanParts.join(', ')
      ch.health = existing.bodyBuild ? `${diag} · телосложение: ${existing.bodyBuild}` : diag
    } else if (key === 'trait' || key === 'bigInventory' || key === 'backpack' || key === 'fact') {
      const cur = typeof ch[key] === 'string' ? ch[key] : ''
      const parts = splitList(cur)
      parts.push(entry)
      ch[key] = joinList(parts)
    } else {
      throw new Error(`Характеристика „${key}“ недоступна для добавления`)
    }
    this.rm.log(room, hostId, 'Характеристика добавлена', `${p.name}: ${key}`)
  }

  voteX2(room: Room, hostId: string, voterId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(voterId)
    if (!p) throw new Error('Игрок не найден')
    p._voteWeight = 2
    this.rm.log(room, hostId, 'Голос x2', `${p.name}`)
  }

  voteBan(room: Room, hostId: string, voterId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(voterId)
    if (!p) throw new Error('Игрок не найден')
    p._voteBanned = true
    room.votes.delete(voterId)
    p.voteTarget = null
    this.rm.log(room, hostId, 'Голос запрещён', `${p.name}`)
    this.maybeAutoEndVoting(room, hostId)
  }

  resetVoteEffect(room: Room, hostId: string, voterId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(voterId)
    if (!p) throw new Error('Игрок не найден')
    p._voteWeight = 1
    p._voteBanned = false
    this.rm.log(room, hostId, 'Сброс эффекта голосования', `${p.name}`)
  }

  removeCharacteristicValue(room: Room, hostId: string, playerId: string, key: string, valueToRemove: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(playerId)
    if (!p || !p.character) throw new Error('Игрок или персонаж не найден')
    checkFree(room, p, key)
    const ch = p.character as any
    const pack = packFor(room)
    if (key === 'professionAbility') throw new Error('Возможность профессии вычисляется из профессии и стажа')
    const singleKeys = [
      'gender',
      'age',
      'height',
      'orientation',
      'телосложение',
      'стаж',
      'степень болезни',
      'степень фобии'
    ]
    if (singleKeys.includes(key)) throw new Error(`Характеристика „${key}“ не может быть удалена`)
    if (key === 'profession') {
      const profs = ch.professions || []
      let targetIdx = -1
      const asNum = Number(valueToRemove)
      if (!Number.isNaN(asNum) && valueToRemove.trim() !== '') {
        targetIdx = asNum
      } else {
        const found = findProfession(valueToRemove)
        if (found) targetIdx = profs.findIndex((e: any) => e.professionId === found.id)
      }
      if (targetIdx >= 0 && targetIdx < profs.length) {
        const removed = profs[targetIdx]
        delete p.revealed['professionAbility:' + removed.entryId]
        ch.professions = profs.filter((_: any, i: any) => i !== targetIdx)
      }
      p.revealed = syncRevealed(ch, p.revealed, pack) as any
      this.rm.log(room, hostId, 'Характеристика удалена', `${p.name}: профессия убрана`)
      return
    }
    if (
      key === 'hobby' ||
      key === 'phobia' ||
      key === 'health' ||
      key === 'trait' ||
      key === 'bigInventory' ||
      key === 'backpack' ||
      key === 'fact'
    ) {
      const raw = String(valueToRemove)
      const asNum = Number(raw)
      if (!Number.isNaN(asNum) && raw.trim() !== '') {
        const idx = asNum
        if (key === 'health') {
          if (typeof ch.health === 'string') {
            const existing = parseHealthString(ch.health)
            const parts = existing.diagnoses.split(', ').filter(Boolean)
            if (idx >= 0 && idx < parts.length) parts.splice(idx, 1)
            const healthyMarkers = [HEALTHY_TEXT]
            const real = parts.filter((p) => !healthyMarkers.includes(p.trim()))
            if (real.length === 0) {
              ch.health = existing.bodyBuild ? `${HEALTHY_TEXT} · телосложение: ${existing.bodyBuild}` : HEALTHY_TEXT
            } else {
              const diag = real.join(', ')
              ch.health = existing.bodyBuild ? `${diag} · телосложение: ${existing.bodyBuild}` : diag
            }
          }
        } else if (key === 'hobby' || key === 'phobia') {
          const cur = typeof ch[key] === 'string' ? ch[key] : ''
          const parts = cur.split(', ').filter(Boolean)
          if (idx >= 0 && idx < parts.length) {
            parts.splice(idx, 1)
            ch[key] = parts.length > 0 ? parts.join(', ') : ''
          }
        } else {
          const cur = typeof ch[key] === 'string' ? ch[key] : ''
          if (idx === 0 && cur !== '') ch[key] = ''
        }
        this.rm.log(room, hostId, 'Характеристика удалена', `${p.name}: ${key} убрано по индексу ${idx}`)
        return
      }
      if (key === 'hobby' || key === 'phobia') {
        const cur = typeof ch[key] === 'string' ? ch[key] : ''
        const parts = cur.split(', ').filter((v: string) => v !== valueToRemove)
        ch[key] = parts.length > 0 ? parts.join(', ') : ''
      } else if (key === 'health') {
        if (typeof ch.health === 'string') {
          const existing = parseHealthString(ch.health)
          const parts = existing.diagnoses.split(', ').filter((v: string) => v !== valueToRemove)
          const healthyMarkers = [HEALTHY_TEXT]
          const real = parts.filter((p) => !healthyMarkers.includes(p.trim()))
          if (real.length === 0) {
            ch.health = existing.bodyBuild ? `${HEALTHY_TEXT} · телосложение: ${existing.bodyBuild}` : HEALTHY_TEXT
          } else {
            const diag = real.join(', ')
            ch.health = existing.bodyBuild ? `${diag} · телосложение: ${existing.bodyBuild}` : diag
          }
        }
      } else {
        const existing = typeof ch[key] === 'string' ? ch[key] : ''
        const parts = String(existing)
          .split(', ')
          .filter((v: string) => v !== valueToRemove)
        ch[key] = parts.join(', ')
      }
      this.rm.log(room, hostId, 'Характеристика удалена', `${p.name}: ${key}`)
      return
    }
    if (key === 'степень болезни') {
      ch.healthSeverity = null
    } else if (key === 'степень фобии') {
      ch.phobia = updatePhobiaDegrees(toPhobiaString(ch.phobia as string | Phobia), 'лёгкая')
    } else if (key === 'телосложение') {
      if (typeof ch.health === 'string') {
        const { diagnoses } = parseHealthString(ch.health)
        ch.health = diagnoses
      }
    } else if (key === 'health') {
      if (typeof ch.health === 'string') {
        const existing = parseHealthString(ch.health)
        const parts = existing.diagnoses.split(', ').filter((v: string) => v !== valueToRemove)
        const diag = parts.join(', ')
        ch.health = existing.bodyBuild ? `${diag} · телосложение: ${existing.bodyBuild}` : diag
      }
    } else if (key === 'рост') {
      ch.height = 0
    } else if (key === 'orientation') {
      ch.orientation = ''
    } else {
      const existing = typeof ch[key] === 'string' ? ch[key] : ''
      const parts = String(existing)
        .split(', ')
        .filter((v: string) => v !== valueToRemove)
      ch[key] = parts.length > 0 ? parts.join(', ') : null
    }
    this.rm.log(room, hostId, 'Характеристика удалена', `${p.name}: ${key}`)
  }

  randomizeCharacteristic(
    room: Room,
    hostId: string,
    playerId: string,
    key: string,
    entryIndex?: number | 'all'
  ): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const p = room.players.get(playerId)
    if (!p || !p.character) throw new Error('Игрок или персонаж не найден')
    checkFree(room, p, key)
    const ch = p.character
    if (key === 'professionAbility') throw new Error('Возможность профессии вычисляется из профессии и стажа')
    const applyIdx = entryIndex === undefined || entryIndex === 'all' ? -1 : Number(entryIndex)
    const pack = packFor(room)
    if (key === 'profession') {
      const used = usedProfessionIds(Array.from(room.players.values()).filter((o) => o.id !== p.id))
      const entries = ch.professions || []
      for (const e of entries) used.add(e.professionId)
      if (entries.length === 0) {
        const pick = pickFreeProfession(used, pack)
        if (!pick) throw new Error('Профессии в комнате закончились')
        used.add(pick.id)
        ch.professions = [makeEntry(pick.id, randomExperienceMonthsDifferent(0))]
      } else {
        ch.professions = entries.map((e) => {
          const pick = pickFreeProfession(used, pack)
          if (!pick) throw new Error('Профессии в комнате закончились')
          used.add(pick.id)
          return {
            entryId: e.entryId,
            professionId: pick.id,
            experienceMonths: randomExperienceMonthsDifferent(e.experienceMonths)
          }
        })
      }
    } else if (key === 'стаж') {
      const entries = ch.professions || []
      if (applyIdx >= 0 && (!entries || applyIdx >= entries.length))
        throw new Error(`Индекс записи professions вне диапазона`)
      ch.professions = entries.map((e, i) => {
        if (applyIdx === -1 || i === applyIdx)
          return { ...e, experienceMonths: randomExperienceMonthsDifferent(e.experienceMonths) }
        return e
      })
    } else if (key === 'степень болезни') {
      const sev = randomPick(HEALTH_SEVERITIES)
      const existing = parseHealthString(typeof ch.health === 'string' ? ch.health : '')
      const parts = splitList(existing.diagnoses)
      if (parts.length === 0) throw new Error('Нет диагнозов для рандомизации степени')
      if (applyIdx >= 0 && (applyIdx < 0 || applyIdx >= parts.length)) throw new Error('Индекс диагноза вне диапазона')
      const updated = parts.map((e, i) => {
        if (applyIdx === -1 || i === applyIdx) return e.replace(/\((лёгкая|средняя|тяжелая|критическая)\)/, `(${sev})`)
        return e
      })
      const diag = updated.join(', ')
      ch.health = existing.bodyBuild ? `${diag} · телосложение: ${existing.bodyBuild}` : diag
      ch.healthSeverity = sev
    } else if (key === 'степень фобии') {
      const deg = randomPick(PHOBIA_DEGREES)
      const cur = toPhobiaString(ch.phobia)
      const parts = splitList(cur)
      if (parts.length === 0) throw new Error('Нет фобий для рандомизации степени')
      if (applyIdx >= 0 && (applyIdx < 0 || applyIdx >= parts.length)) throw new Error('Индекс фобии вне диапазона')
      const updated = parts.map((e, i) => {
        if (applyIdx === -1 || i === applyIdx) return e.replace(/\((лёгкая|выраженная|паническая)\)/, `(${deg})`)
        return e
      })
      ch.phobia = updated.join(', ')
    } else if (isMultiKey(key)) {
      this.randomizeMultiCharacteristic(room, p, ch as any, key)
    } else {
      if (key === 'specialCard' || key === 'specialCard2') {
        const pool = pack.specialCards.filter((c) => c.id !== ch.specialCardId && c.id !== ch.specialCardId2)
        if (!pool.length) throw new Error('Нет свободных карт')
        replaceCard(p, key, randomPick(pool).id)
      } else randomizeCharacteristic(ch, key, pack)
    }
    p.revealed = syncRevealed(ch, p.revealed, pack)
    this.rm.log(room, hostId, 'Рандомизация характеристики', `${p.name}: ${key}`)
  }

  private randomizeMultiCharacteristic(room: Room, p: any, ch: any, key: string): void {
    const current = typeof ch[key] === 'string' ? ch[key] : ''
    const parts = splitList(current).filter(Boolean)
    const count = parts.length || 1

    if (key === 'health') {
      ch.health = regenerateHealth(typeof ch.health === 'string' ? ch.health : '')
      const newParsed = parseHealthString(ch.health)
      const newDiags = splitList(newParsed.diagnoses)
      if (newDiags.length === 0 || (newDiags.length === 1 && newDiags[0] === HEALTHY_TEXT)) {
        ch.healthSeverity = null
      } else {
        const firstDiag = newDiags[0]
        const sevMatch = firstDiag.match(/\((лёгкая|средняя|тяжелая|критическая)\)/)
        ch.healthSeverity = sevMatch ? (sevMatch[1] as HealthSeverity) : null
      }
      return
    }

    const used = new Set<string>()
    for (const pp of room.players.values()) {
      if (pp.id === p.id) continue
      const curVal = typeof (pp.character as any)?.[key] === 'string' ? (pp.character as any)[key] : ''
      for (const part of splitList(curVal)) {
        const pr = key === 'hobby' ? parseHobbyText(part) : key === 'phobia' ? parsePhobiaText(part) : null
        used.add(pr ? pr.name : part.trim())
      }
    }

    const newParts: string[] = []
    const r = () => Math.random()
    for (let i = 0; i < count; i++) {
      let val: string
      let attempts = 0
      do {
        if (key === 'hobby') {
          val = `${randomPick(HOBBIES)} (${randomHobbyLevel()})`
        } else if (key === 'phobia') {
          val = `${randomPick(PHOBIAS)} (${randomPick(PHOBIA_DEGREES)})`
        } else if (key === 'health') {
          val = `${randomPick(DIAGNOSES)} (${randomPick(HEALTH_SEVERITIES)})`
        } else if (key === 'trait') {
          val = randomPick(TRAITS)
        } else if (key === 'bigInventory') {
          val = randomPick(BIG_INVENTORY)
        } else if (key === 'backpack') {
          val = randomPick(BACKPACK)
        } else {
          val = randomPick(FACTS)
        }
        attempts++
        if (attempts > 200) throw new Error(`Не удалось сгенерировать уникальные значения для ${key}`)
      } while (used.has(val))
      newParts.push(val)
      used.add(val)
    }

    if (key === 'health') {
      const existing = parseHealthString(typeof ch.health === 'string' ? ch.health : '')
      const bodyBuild = existing.bodyBuild
      const diag = newParts.join(', ')
      ch.health = bodyBuild ? `${diag} · телосложение: ${bodyBuild}` : diag
    } else {
      ch[key] = joinList(newParts)
    }
  }

  swapCharacteristic(room: Room, hostId: string, playerIdA: string, playerIdB: string, key: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    if (key === 'professionAbility') throw new Error('Возможность профессии вычисляется из профессии и стажа')
    const pack = packFor(room)
    const a = room.players.get(playerIdA)
    const b = room.players.get(playerIdB)
    if (!a || !b || !a.character || !b.character) throw new Error('Игроки или персонажи не найдены')
    checkFree(room, a, key)
    checkFree(room, b, key)
    const ta = a.character
    const tb = b.character
    const reassembleHealth = (diagnoses: string, bodyBuild: string | null): string =>
      bodyBuild ? `${diagnoses} · телосложение: ${bodyBuild}` : diagnoses
    if (key === 'profession') {
      const oldA = [...(ta.professions || [])]
      const oldB = [...(tb.professions || [])]
      // move revealed ability keys per entry
      for (const e of oldA) {
        const k = 'professionAbility:' + e.entryId
        if (a.revealed && a.revealed[k]) {
          b.revealed[k] = true
          delete a.revealed[k]
        } else {
          delete b.revealed[k]
        }
      }
      for (const e of oldB) {
        const k = 'professionAbility:' + e.entryId
        if (b.revealed && b.revealed[k]) {
          a.revealed[k] = true
          delete b.revealed[k]
        } else {
          delete a.revealed[k]
        }
      }
      ta.professions = oldB
      tb.professions = oldA
    } else if (key === 'стаж') {
      const aMonths = (ta.professions || []).map((e) => e.experienceMonths)
      const bMonths = (tb.professions || []).map((e) => e.experienceMonths)
      const n = Math.min(aMonths.length, bMonths.length)
      for (let i = 0; i < n; i++) {
        const tmp = aMonths[i]
        aMonths[i] = bMonths[i]
        bMonths[i] = tmp
      }
      ta.professions = (ta.professions || []).map((e, i) => ({
        ...e,
        experienceMonths: i < aMonths.length ? aMonths[i] : e.experienceMonths
      }))
      tb.professions = (tb.professions || []).map((e, i) => ({
        ...e,
        experienceMonths: i < bMonths.length ? bMonths[i] : e.experienceMonths
      }))
    } else if (key === 'рост') {
      const tmp = ta.height
      ta.height = tb.height
      tb.height = tmp
    } else if (key === 'телосложение') {
      const ha = parseHealthString(typeof ta.health === 'string' ? ta.health : '')
      const hb = parseHealthString(typeof tb.health === 'string' ? tb.health : '')
      ta.health = reassembleHealth(ha.diagnoses, hb.bodyBuild)
      tb.health = reassembleHealth(hb.diagnoses, ha.bodyBuild)
    } else if (key === 'specialCard' || key === 'specialCard2') {
      swapCards(a, b, key)
    } else if (key === 'степень болезни') {
      const ea = splitList(parseHealthString(typeof ta.health === 'string' ? ta.health : '').diagnoses)
      const eb = splitList(parseHealthString(typeof tb.health === 'string' ? tb.health : '').diagnoses)
      const sev = (e: string) => {
        const m = e.match(/\((лёгкая|средняя|тяжелая|критическая)\)/)
        return m ? m[1] : null
      }
      const n = Math.min(ea.length, eb.length)
      for (let i = 0; i < n; i++) {
        const sa = sev(ea[i]),
          sb = sev(eb[i])
        if (sa) ea[i] = ea[i].replace(/\((лёгкая|средняя|тяжелая|критическая)\)/, `(${sb})`)
        if (sb) eb[i] = eb[i].replace(/\((лёгкая|средняя|тяжелая|критическая)\)/, `(${sa})`)
      }
      const ha = parseHealthString(typeof ta.health === 'string' ? ta.health : '')
      const hb = parseHealthString(typeof tb.health === 'string' ? tb.health : '')
      ta.health = reassembleHealth(joinList(ea), ha.bodyBuild)
      tb.health = reassembleHealth(joinList(eb), hb.bodyBuild)
    } else if (key === 'степень фобии') {
      const fa = splitList(typeof ta.phobia === 'string' ? ta.phobia : '')
      const fb = splitList(typeof tb.phobia === 'string' ? tb.phobia : '')
      const deg = (e: string) => {
        const m = e.match(/\((лёгкая|выраженная|паническая)\)/)
        return m ? m[1] : null
      }
      const n = Math.min(fa.length, fb.length)
      for (let i = 0; i < n; i++) {
        const da = deg(fa[i]),
          db = deg(fb[i])
        if (da) fa[i] = fa[i].replace(/\((лёгкая|выраженная|паническая)\)/, `(${db})`)
        if (db) fb[i] = fb[i].replace(/\((лёгкая|выраженная|паническая)\)/, `(${da})`)
      }
      ta.phobia = joinList(fa)
      tb.phobia = joinList(fb)
    } else {
      if (!REVEAL_KEYS.includes(key)) throw new Error('Неизвестная характеристика')
      const tmp = Reflect.get(ta, key)
      Reflect.set(ta, key, Reflect.get(tb, key))
      Reflect.set(tb, key, tmp)
    }
    a.revealed = syncRevealed(ta, a.revealed, pack)
    b.revealed = syncRevealed(tb, b.revealed, pack)
    this.rm.log(room, hostId, 'Обмен характеристикой', `${a.name} ↔ ${b.name}: ${key}`)
  }

  setVote(room: Room, hostId: string, voterId: string, targetId: string | null): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    if (room.finished) throw new Error('Игра завершена')
    const voter = room.players.get(voterId)
    if (!voter) throw new Error('Игрок не найден')
    if (targetId === null) {
      room.votes.delete(voterId)
      voter.voteTarget = null
    } else {
      const target = room.players.get(targetId)
      if (!target) throw new Error('Цель не найдена')
      room.votes.set(voterId, targetId)
      voter.voteTarget = targetId
    }
    this.rm.log(room, hostId, 'Голос установлен ведущим', `${voter.name} · выбор изменён`)
  }

  editBunker(room: Room, hostId: string, field: string, value: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (room.finished) throw new Error('Игра завершена')
    const b = room.bunker as unknown as Record<string, unknown>
    if (!(field in b)) throw new Error('Поле бункера не найдено')
    const numericFields = ['year', 'areaM2', 'bedrooms']
    if (numericFields.includes(field)) {
      const trimmed = String(value).trim()
      const n = Number(trimmed)
      if (trimmed === '' || !Number.isFinite(n))
        throw new Error(`Поле „${field}“ должно быть числом, получено „${value}“`)
      b[field] = n
    } else {
      b[field] = value
    }
    this.rm.log(room, hostId, 'Бункер изменён', `${field} = ${b[field]}`)
  }

  saveNote(room: Room, actorId: string, targetPlayerId: string | null, note: string): void {
    const actor = room.players.get(actorId)
    if (!actor) throw new Error('Игрок не найден')
    const targetId = targetPlayerId && actor.isHost ? targetPlayerId : actorId
    const p = room.players.get(targetId)
    if (!p) throw new Error('Игрок не найден')
    if (actor !== p) {
      actor.hostNotes ??= {}
      actor.hostNotes[p.id] = note
    } else p.notes = note
    p.lastSeen = Date.now()
  }

  updateSettings(room: Room, hostId: string, settings: UpdateSettingsInput['settings']): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    const nextPack = settings.packId === undefined ? undefined : getPack(settings.packId)
    if (room.started && (settings.events || settings.packId !== undefined || settings.catastropheId !== undefined))
      throw new Error('Настройки событий меняются в лобби')
    if (settings.events) room.settings.events = { ...defaultOptions, ...room.settings.events, ...settings.events }
    if (settings.minPlayers != null) room.settings.minPlayers = settings.minPlayers
    if (nextPack) {
      const pack = nextPack
      room.settings.packId = pack.id
      if (room.settings.catastropheId != null && !pack.catastrophes.some((c) => c.id === room.settings.catastropheId)) {
        this.rm.log(
          room,
          hostId,
          'Катастрофа откреплена',
          `Катастрофа "${room.settings.catastropheId}" отсутствует в паке "${settings.packId}"`
        )
        room.settings.catastropheId = null
      }
      if (room.settings.catastropheId === null) {
        room.catastrophe = generateCatastrophe(undefined, packFor(room))
      } else {
        room.catastrophe = generateCatastrophe(room.settings.catastropheId, packFor(room))
      }
      room.bunker = generateBunker(undefined, packFor(room), room.catastrophe.id)
    } else if (settings.catastropheId !== undefined) {
      room.settings.catastropheId = settings.catastropheId
      if (settings.catastropheId === null) {
        room.catastrophe = generateCatastrophe(undefined, packFor(room))
      } else {
        room.catastrophe = generateCatastrophe(settings.catastropheId, packFor(room))
      }
      room.bunker = generateBunker(undefined, packFor(room), room.catastrophe.id)
    }
    this.rm.log(room, hostId, 'Настройки изменены', JSON.stringify(settings))
  }

  nextSpeaker(room: Room, hostId: string): void {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.started) throw new Error('Игра ещё не начата')
    const order = room.speakingOrder
    if (order.length === 0) return
    let i = room.currentSpeakerIndex
    for (let n = 0; n < order.length; n++) {
      i = (i + 1) % order.length
      room.currentSpeakerIndex = i
      this.rm.log(room, hostId, 'Следующий ход', order[i])
      return
    }
    room.currentSpeakerIndex = i
    this.rm.log(room, hostId, 'Следующий ход', order[i])
  }

  /* ---------------- voting computation ---------------- */

  eligibleVoters(room: Room): Player[] {
    return this.alivePlayers(room).filter((p) => !p._voteBanned)
  }

  computeVoteTally(
    room: Room,
    finalize = false
  ): {
    candidates: string[]
    counts: Record<string, number>
    details: string
    eligible: number
    voted: number
  } {
    const eligible = this.eligibleVoters(room)
    const eligibleIds = new Set(eligible.map((p) => p.id))
    const counts: Record<string, number> = {}

    for (const [voter, target] of room.votes) {
      if (!eligibleIds.has(voter)) continue
      const tp = room.players.get(target)
      if (!tp || tp.status !== 'alive') continue
      const vp = room.players.get(voter)!
      if (vp._voteBanned) continue
      const weight = this.cards.weight(vp)
      counts[target] = (counts[target] ?? 0) + weight
    }

    if (finalize) this.cards.finishVoting(room, counts)
    const positive = Object.entries(counts).filter(([, c]) => c > 0)
    const max = positive.length ? Math.max(...positive.map(([, c]) => c)) : 0
    const candidates = positive.filter(([, c]) => c === max).map(([id]) => id)
    const voted = eligible.filter((p) => room.votes.has(p.id)).length
    const abstained = eligible.length - voted

    let details = `Голосов ${voted} из ${eligible.length}`
    if (abstained > 0) details += ` (воздержались ${abstained})`
    if (candidates.length === 0) details += ' — нет голосов'
    else if (candidates.length > 1)
      details += ` — ничья: ${candidates.map((id) => room.players.get(id)!.name).join(', ')}`
    else details += ` — лидер: ${room.players.get(candidates[0])!.name} (${max} гол.)`

    return { candidates, counts, details, eligible: eligible.length, voted }
  }

  /* ---------------- views ---------------- */

  getPlayerView(room: Room, playerId: string): PlayerView {
    const me = room.players.get(playerId)
    if (!me) throw new Error('Игрок не найден')

    const tally: VoteTally = !room.voting && room.finalTally ? room.finalTally : this.computeVoteTally(room)
    const speakers = room.speakingOrder
    const currentSpeakerId = speakers[room.currentSpeakerIndex] ?? null

    const others: PlayerViewOther[] = []
    const order = room.playerOrder.length > 0 ? room.playerOrder : Array.from(room.players.keys())
    for (const pid of order) {
      if (pid === playerId) continue
      const p = room.players.get(pid)
      if (!p) continue
      others.push({
        id: p.id,
        name: p.name,
        isHost: p.isHost,
        status: p.status,
        offline: p.offline,
        character: this.maskCharacter(p.character, p.revealed, false, packFor(room)),
        revealed: p.revealed,
        cardsUsed: p.cardsUsed,
        cardInfo: cardInfo(room, p, me),
        notes: me.isHost ? (me.hostNotes?.[pid] ?? '') : '',
        voteTarget: room.voting ? null : p.voteTarget,
        _voteWeight: p._voteWeight,
        _voteBanned: p._voteBanned
      })
    }

    return {
      code: room.code,
      events: eventView(room, me),
      votingId: room.voting ? room.votingId : undefined,
      me: {
        cardInfo: cardInfo(room, me, me),
        cardHistory: me.cards?.history ?? [],
        id: me.id,
        name: me.name,
        token: me.token,
        isHost: me.isHost,
        status: me.status,
        offline: me.offline,
        character: me.character,
        revealed: me.revealed,
        voteTarget: me.voteTarget,
        cardsUsed: me.cardsUsed,
        notes: me.notes,
        lastSeen: me.lastSeen,
        _voteWeight: me._voteWeight,
        _voteBanned: me._voteBanned
      },
      players: others,
      seats: room.seats,
      catastrophe: room.catastrophe,
      bunker: room.bunker,
      settings: room.settings,
      speakingOrder: room.speakingOrder,
      playerOrder: room.playerOrder.length > 0 ? room.playerOrder : Array.from(room.players.keys()),
      currentSpeakerId,
      votesCount: tally.voted,
      voters: Array.from(room.votes.keys()),
      myVote: me.voteTarget,
      voteCounts: room.voting ? {} : tally.counts,
      pendingElimination: room.voting ? [] : tally.candidates,
      eligibleVoters: tally.eligible,
      votedCount: tally.voted,
      log: this.rm.getLog(room),
      started: room.started,
      finished: room.finished,
      voting: room.voting
    }
  }

  getFullCharacters(room: Room, hostId: string): FullCharacterData[] {
    if (!this.isHost(room, hostId)) throw new Error('Только ведущий')
    if (!room.finished) throw new Error('Полные карты доступны только после финала')
    const out: FullCharacterData[] = []
    for (const p of room.players.values()) {
      if (!p.character) continue
      out.push({ id: p.id, name: p.name, character: p.character! })
    }
    return out
  }

  getHostView(room: Room): HostView {
    const players: Player[] = []
    for (const p of room.players.values()) {
      players.push({ ...p, character: p.character, revealed: p.revealed })
    }
    return {
      code: room.code,
      hostToken: room.hostToken,
      players,
      seats: room.seats,
      catastrophe: room.catastrophe,
      bunker: room.bunker,
      settings: room.settings,
      speakingOrder: room.speakingOrder,
      playerOrder: room.playerOrder,
      currentSpeakerIndex: room.currentSpeakerIndex,
      votes: room.votes,
      log: room.log,
      createdAt: room.createdAt,
      lastActivity: room.lastActivity,
      started: room.started,
      finished: room.finished,
      voting: room.voting,
      finalTally: room.finalTally
    }
  }

  /* ---------------- helpers ---------------- */

  private alivePlayers(room: Room): Player[] {
    return Array.from(room.players.values()).filter((p) => p.status === 'alive')
  }

  private isHost(room: Room, userId: string): boolean {
    const p = room.players.get(userId)
    return Boolean(p && p.isHost)
  }

  private maskCharacter(char: any, revealed: any, full: boolean, pack: Pack = BASE_PACK): any {
    if (!char) return null
    if (full) return char
    const out: any = {}
    for (const k of REVEAL_KEYS) {
      if (k === 'profession') {
        out[k] = revealed[k]
          ? (char.professions || []).map((e: any) => {
              // format via shared not available here; build minimal
              return e
            })
          : null
      } else if (k === 'specialCard') {
        out[k] = revealed[k] ? char.specialCardId : null
      } else if (k === 'specialCard2') {
        out[k] = revealed[k] ? char.specialCardId2 : null
      } else {
        out[k] = revealed[k] ? char[k] : null
      }
    }
    if (revealed.age || revealed.height) out.height = char.height ?? 0

    const professions: any[] = char.professions || []
    const revealedAbility = professions.filter((e: any) => revealed['professionAbility:' + e.entryId] === true)
    out.professions = revealedAbility.map((e: any) => {
      const ability = getProfessionAbility(e.professionId, e.experienceMonths, pack)
      return {
        entryId: e.entryId,
        ability: ability ?? { name: '', description: '' },
        professionId: revealed.profession === true ? e.professionId : null,
        experienceMonths: revealed.profession === true ? e.experienceMonths : null
      }
    })
    // slotCounts: общее число записей по каждой мульти-характеристике, не зависит от раскрытия.
    // Используется панелью ведущего для нумерации слотов; номер слота соответствует индексу полного массива на сервере.
    out.hiddenCounts = this.hiddenCounts(char, revealed)
    out.slotCounts = this.slotCounts(char)
    return out
  }

  // hiddenCounts: число записей мульти-характеристики, у которых НЕ раскрыт ключ способности.
  // Для profession это именно «не раскрыта способность professionAbility:<entryId>», а не
  // «скрыты названия профессий». Для остальных мульти-ключей — число нераскрытых записей/диагнозов.
  private hiddenCounts(char: any, revealed: any): Record<string, number> {
    const counts: Record<string, number> = {}
    const professions: any[] = char.professions || []
    counts.profession = professions.filter((e: any) => revealed['professionAbility:' + e.entryId] !== true).length
    const singleStrings: string[] = ['trait', 'bigInventory', 'backpack', 'fact']
    for (const k of ['hobby', 'phobia', 'health', ...singleStrings]) {
      counts[k] = 0
      if (revealed[k] === true) continue
      let total = 0
      if (k === 'health') {
        const existing = parseHealthString(typeof char.health === 'string' ? char.health : '')
        total = existing.diagnoses.split(', ').filter((v: string) => v !== '').length
      } else {
        const val = typeof char[k] === 'string' ? char[k] : ''
        total = val.trim() !== '' ? val.split(', ').filter((v: string) => v !== '').length : 0
      }
      counts[k] = total
    }
    return counts
  }

  // slotCounts: общее число записей по каждой мульти-характеристике, не зависит от раскрытия.
  // Используется панелью ведущего для нумерации слотов; номер слота соответствует индексу полного массива на сервере.
  private slotCounts(char: any): Record<string, number> {
    const split = (v: any) => (typeof v === 'string' ? v.split(', ').filter(Boolean) : [])
    return {
      profession: char.professions ? char.professions.length : 0,
      hobby: split(char.hobby).length,
      phobia: split(char.phobia).length,
      health: parseHealthString(typeof char.health === 'string' ? char.health : '')
        .diagnoses.split(', ')
        .filter(Boolean).length,
      trait: split(char.trait).length,
      bigInventory: split(char.bigInventory).length,
      backpack: split(char.backpack).length,
      fact: split(char.fact).length
    }
  }
}

// стаж is per-entry; nothing to delete at character level
