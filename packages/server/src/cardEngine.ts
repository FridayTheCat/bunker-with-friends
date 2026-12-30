import { reserved } from './eventEngine'
import { fields, exchangeable, hidden, rememberShown } from './cardVisibility'
import {
  type Room,
  type Player,
  type CardSlot,
  type CardOffer,
  type CardInstance,
  type CardInfo,
  type UseCardInput,
  type HostCardInput,
  type Character,
  cardFields,
  cardLabels,
  cardSlots,
  votingCards,
  getPack,
  characterTextValue,
  generateCharacter,
  splitList,
  joinList,
  parseHobbyText,
  getProfessionById,
  randomExperienceMonths,
  HEALTHY_CHANCE
} from '@bunker/shared'
import { pickFreeProfession, syncRevealed, usedProfessionIds } from './professionOps'
import type { RoomManager } from './room'

const instance = (cardId: string): CardInstance => ({ instanceId: crypto.randomUUID(), cardId, status: 'ready' })
const packOf = (r: Room) => getPack(r.settings.packId)
const title = (r: Room, id: string) => packOf(r).specialCards.find((c) => c.id === id)?.name ?? id

export function dealCards(p: Player) {
  p.cards = {
    slots: { specialCard: instance(p.character!.specialCardId), specialCard2: instance(p.character!.specialCardId2) },
    history: [],
    locked: [],
    seen: {},
    blocked: false
  }
  p.cardsUsed = []
}

function syncUsed(p: Player) {
  p.cardsUsed = Object.values(p.cards!.slots)
    .filter((c) => c.status === 'used' && c.cardId !== 'recon')
    .map((c) => c.cardId)
}

export function replaceCard(p: Player, slot: CardSlot, id: string) {
  const card = p.cards!.slots[slot]
  if (card.status === 'active') throw new Error('Сначала сбросьте эффект голосования')
  if (card.cardId === id) return
  p.character![cardFields[slot]] = id
  p.cards!.locked = p.cards!.locked.filter((k) => k !== slot)
  p.cards!.slots[slot] = instance(id)
  syncUsed(p)
}

export function swapCards(a: Player, b: Player, slot: CardSlot) {
  const left = a.cards!.slots[slot],
    right = b.cards!.slots[slot]
  if (left.status !== 'ready' || right.status !== 'ready') throw new Error('Менять можно только неиспользованные карты')
  a.cards!.slots[slot] = right
  b.cards!.slots[slot] = left
  a.character![cardFields[slot]] = right.cardId
  b.character![cardFields[slot]] = left.cardId
}

function active(p: Player, id: string) {
  return p.cards && Object.values(p.cards.slots).some((c) => c.status === 'active' && c.cardId === id)
}
export function cancelCards(p: Player) {
  if (!p.cards) return
  for (const c of Object.values(p.cards.slots)) if (c.status === 'active') c.status = 'ready'
}

function offer(room: Room, p: Player, slot: CardSlot): CardOffer {
  const card = p.cards!.slots[slot]
  const result: CardOffer = { ...card, slot, choices: [], professions: [] }
  const deny = (reason: string) => ({ ...result, reason })
  if (room.finished) return deny('Партия завершена')
  if (card.status === 'used') return deny('Карта использована')
  if (card.status === 'active') return deny('Эффект применится при подсчёте голосов')
  if (p.status !== 'alive') return deny('Вы исключены из игры')
  if (p.cards!.blocked) return deny('Ведущий заблокировал спецкарты')
  const id = card.cardId
  if (id === 'second_chance') return deny('Сработает автоматически при исключении')
  if (votingCards.includes(id)) {
    if (!room.voting) return deny('Доступна во время голосования')
    if (id === 'swing' && p._voteBanned) return deny('Голосование запрещено')
    if (id === 'swing' && (p._voteWeight === 2 || active(p, 'swing'))) return deny('Голос уже удвоен')
    if (id !== 'swing' && (active(p, 'immunity') || active(p, 'annul'))) return deny('Защита уже активна')
    return result
  }
  if (id === 'return' && room.events?.active) return deny('Дождитесь завершения события')
  if (room.voting && id !== 'recon') return deny('Дождитесь конца голосования')
  if ((id === 'mutation' && reserved(room, p)) || (id === 'substitute' && reserved(room, p, 'profession')))
    return deny('Сначала отзовите помощь в событии')
  if (id === 'mutation') return result
  if (id === 'substitute') {
    result.professions = p.character!.professions.map((e) => ({
      id: e.entryId,
      name: getProfessionById(e.professionId, packOf(room))?.name ?? e.professionId
    }))
    return result.professions.length ? result : deny('Нет профессии для замены')
  }
  for (const t of room.players.values()) {
    if (t === p || !t.character || t.status !== (id === 'return' ? 'eliminated' : 'alive')) continue
    let keys: string[] = []
    if (id === 'exchange')
      keys = fields.filter(
        (k) => exchangeable(p, k) && exchangeable(t, k) && !reserved(room, p, k) && !reserved(room, t, k)
      )
    else if (id === 'reveal' || id === 'recon')
      keys = (id === 'recon' ? Object.keys(cardLabels) : fields).filter((k) => hidden(t, k))
    else if (id === 'theft') {
      if (!t.character.backpack?.trim() || reserved(room, t, 'backpack') || reserved(room, p, 'backpack')) continue
    } else if (id !== 'return') return deny('Карта не поддерживается')
    if (keys.length || id === 'return' || id === 'theft') result.choices.push({ targetId: t.id, keys })
  }
  if (result.choices.length) return result
  return deny(
    id === 'return'
      ? 'Пока никто не исключён'
      : id === 'exchange'
        ? 'Нет общих ни разу не раскрытых характеристик'
        : 'Нет подходящих целей'
  )
}

function publicControl(p: Player, slot: CardSlot) {
  const id = p.cards!.slots[slot].cardId
  return p.revealed[slot] && id !== 'recon' && (!votingCards.includes(id) || p.cards!.slots[slot].status === 'used')
}
export function cardInfo(room: Room, p: Player, viewer: Player): CardInfo | undefined {
  if (!p.cards) return
  const slots = cardSlots.filter((s) => p === viewer || (viewer.isHost && publicControl(p, s)))
  return {
    locked: p.cards.locked,
    protection: p.cards.protection,
    blocked: p.cards.blocked,
    offers: slots.map((s) => {
      const result = offer(room, p, s)
      if (p !== viewer && !p.revealed.profession)
        result.professions.forEach((e, i) => {
          e.name = 'Профессия ' + (i + 1)
        })
      return result
    })
  }
}

function exchange(a: Character, b: Character, key: string) {
  const keys: (keyof Character)[] =
    key === 'profession'
      ? ['professions']
      : key === 'age'
        ? ['age', 'height']
        : key === 'health'
          ? ['health', 'healthSeverity']
          : [key as keyof Character]
  for (const k of keys) {
    const temp = a[k]
    Reflect.set(a, k, b[k])
    Reflect.set(b, k, temp)
  }
}

function mutate(r: Room, p: Player) {
  const others = [...r.players.values()].filter((q) => q !== p && q.character)
  const professions = usedProfessionIds(others)
  const hobbies = new Set(others.flatMap((q) => splitList(q.character!.hobby).map((x) => parseHobbyText(x).name)))
  const bigInventory = new Set(others.flatMap((q) => splitList(q.character!.bigInventory)))
  const pack = packOf(r)
  if (
    !pack.professions.some((e) => !professions.has(e.id)) ||
    !pack.hobbies.some((e) => !hobbies.has(e.name)) ||
    !pack.bigInventory.some((e) => !bigInventory.has(e.name))
  )
    throw new Error('Недостаточно уникальных характеристик')
  const old = p.character!
  const next = generateCharacter(
    { professions, hobbies, bigInventory },
    Math.random() < HEALTHY_CHANCE ? 'healthy' : 'diagnosis',
    pack
  )
  next.specialCardId = old.specialCardId
  next.specialCardId2 = old.specialCardId2
  if (old.professions.some((e) => p.revealed['professionAbility:' + e.entryId]))
    p.revealed['professionAbility:' + next.professions[0].entryId] = true
  for (const list of [r.events?.blocked, r.events?.spent])
    if (list && old.professions.some((e) => list.includes(e.entryId))) list.push(next.professions[0].entryId)
  p.character = next
  p.revealed = syncRevealed(next, p.revealed, pack)
}

export class CardEngine {
  constructor(private rm: RoomManager) {}
  private spend(r: Room, p: Player, slot: CardSlot, details: string) {
    const card = p.cards!.slots[slot]
    card.status = 'used'
    const name = title(r, card.cardId)
    const secret = card.cardId === 'recon'
    p.cards!.history.push({ time: Date.now(), name, details, private: secret })
    if (secret) return
    p.revealed[slot] = true
    if (!p.cards!.locked.includes(slot)) p.cards!.locked.push(slot)
    syncUsed(p)
    this.rm.log(r, p.id, 'Спецкарта', name + ' · ' + details)
  }

  private check(r: Room, p: Player, id: string) {
    if (!r.started || r.finished || !p.cards || !p.character) throw new Error('Нет активной партии или персонажа')
    const slot = cardSlots.find((s) => p.cards!.slots[s].instanceId === id)
    if (!slot) throw new Error('Карта недоступна')
    const option = offer(r, p, slot)
    if (option.reason) throw new Error(option.reason)
    return option
  }

  // Validate the entire set before committing any effects, especially with the last ballot.
  activate(r: Room, p: Player, ids: string[], votingId?: string) {
    if (!r.voting || votingId !== r.votingId) throw new Error('Голосование изменилось')
    const cards = ids.map((id) => this.check(r, p, id))
    if (cards.some((c) => !votingCards.includes(c.cardId))) throw new Error('Нужна карта голосования')
    if (new Set(cards.map((c) => c.cardId)).size !== ids.length || cards.filter((c) => c.cardId !== 'swing').length > 1)
      throw new Error('Несовместимые карты')
    for (const c of cards) p.cards!.slots[c.slot].status = 'active'
  }

  // Private results update only the owner's connected sessions.
  use(r: Room, p: Player, input: UseCardInput): boolean {
    const { instanceId, targetId, key, entryId, votingId } = input
    const { slot, cardId: id, choices, professions } = this.check(r, p, instanceId)
    if (votingCards.includes(id)) {
      this.activate(r, p, [instanceId], votingId)
      return true
    }
    const pack = packOf(r)
    const ch = p.character!
    if (id === 'mutation') {
      mutate(r, p)
      this.spend(r, p, slot, 'Персонаж изменился')
      return false
    }
    if (id === 'substitute') {
      const e = ch.professions.find(
        (e) => e.entryId === (entryId ?? (professions.length === 1 ? professions[0].id : undefined))
      )
      if (!e) throw new Error('Выберите профессию')
      const next = pickFreeProfession(usedProfessionIds([...r.players.values()]), pack)
      if (!next) throw new Error('Свободных профессий нет')
      e.professionId = next.id
      e.experienceMonths = randomExperienceMonths()
      p.revealed = syncRevealed(ch, p.revealed, pack)
      this.spend(r, p, slot, 'Профессия и стаж изменились')
      return false
    }
    const choice = choices.find((c) => c.targetId === targetId)
    if (!choice) throw new Error('Цель недоступна')
    const t = r.players.get(choice.targetId)!
    if (choice.keys.length && (!key || !choice.keys.includes(key))) throw new Error('Характеристика недоступна')
    if (['exchange', 'theft', 'reveal'].includes(id) && r.events?.escorted.includes(t.id)) {
      r.events.escorted = r.events.escorted.filter((id) => id !== t.id)
      this.spend(r, p, slot, 'Телохранитель защитил игрока ' + t.name)
      return false
    }
    const other = t.character!
    if (id === 'return') {
      t.status = 'alive'
      this.spend(r, p, slot, t.name + ' возвращается в игру')
    } else if (id === 'theft') {
      ch.backpack = joinList([...splitList(ch.backpack), ...splitList(other.backpack)])
      other.backpack = ''
      this.spend(r, p, slot, 'Забран рюкзак игрока ' + t.name)
    } else {
      if (!key || !choice.keys.includes(key)) throw new Error('Характеристика недоступна')
      let details = t.name + ' · ' + cardLabels[key]
      if (id === 'recon') {
        details += ' — ' + characterTextValue(other, key, pack)
      } else if (id === 'reveal') {
        rememberShown(t, key)
        t.revealed[key] = true
        if (key === 'age') t.revealed.height = true
        t.cards!.locked.push(key)
      } else if (id === 'exchange') {
        exchange(ch, other, key)
        p.revealed = syncRevealed(ch, p.revealed, pack)
        t.revealed = syncRevealed(other, t.revealed, pack)
      } else throw new Error('Неизвестная карта')
      this.spend(r, p, slot, details)
    }
    return id === 'recon'
  }

  preventElimination(r: Room, p: Player, force: boolean) {
    if (force) return false
    if (p.cards?.protection) throw new Error('Игрок защищён до нового голосования')
    if (!p.cards || p.cards.blocked) return false
    const slot = cardSlots.find(
      (s) => p.cards!.slots[s].cardId === 'second_chance' && p.cards!.slots[s].status === 'ready'
    )
    if (!slot) return false
    p.cards.protection = 'second_chance'
    this.spend(r, p, slot, 'Исключение отменено')
    return true
  }

  weight(p: Player) {
    return active(p, 'swing') ? 2 : (p._voteWeight ?? 1)
  }

  finishVoting(r: Room, counts: Record<string, number>) {
    for (const p of r.players.values()) {
      if (!p.cards) continue
      p.cards.locked = p.cards.locked.filter((k) => k.startsWith('specialCard'))
      for (const s of cardSlots) {
        const c = p.cards.slots[s]
        if (c.status !== 'active') continue
        const before = counts[p.id] ?? 0
        if (c.cardId === 'immunity') {
          p.cards.protection = 'immunity'
          counts[p.id] = 0
        } else if (c.cardId === 'annul') counts[p.id] = Math.max(0, before - 1)
        this.spend(
          r,
          p,
          s,
          c.cardId === 'swing'
            ? r.votes.has(p.id) && !p._voteBanned
              ? 'Голос удвоен'
              : 'Голос не подан'
            : 'Снято голосов — ' + (before - (counts[p.id] ?? 0))
        )
      }
    }
  }

  manage(r: Room, host: Player, input: HostCardInput) {
    if (!host.isHost || !r.started || r.finished) throw new Error('Только ведущий во время игры')
    const p = r.players.get(input.playerId)
    if (!p?.cards) throw new Error('Нет персонажа')
    if (input.action === 'block') {
      p.cards.blocked = input.blocked
      if (input.blocked) cancelCards(p)
      this.rm.log(r, host.id, 'Спецкарты', p.name + (input.blocked ? ' · заблокированы' : ' · разблокированы'))
    } else if (input.action === 'cancel') {
      cancelCards(p)
      p.cards.protection = undefined
      p.cards.locked = p.cards.locked.filter((k) => k.startsWith('specialCard'))
      this.rm.log(r, host.id, 'Спецкарты', 'Сброс временных эффектов · ' + p.name)
    } else {
      const id = input.action === 'restore' ? input.instanceId : input.card.instanceId
      const slot = cardSlots.find((s) => p.cards!.slots[s].instanceId === id && publicControl(p, s))
      if (!slot) throw new Error('Доступны только публичные карты')
      if (input.action === 'use') {
        this.use(r, p, input.card)
        this.rm.log(r, host.id, 'Спецкарты', 'Применено ведущим от имени ' + p.name)
      } else {
        const card = p.cards.slots[slot]
        if (card.status !== 'used') throw new Error('Карта ещё не потрачена')
        p.cards.slots[slot] = instance(card.cardId)
        p.cards.locked = p.cards.locked.filter((k) => k !== slot)
        syncUsed(p)
        this.rm.log(r, host.id, 'Спецкарты', 'Карта возвращена · ' + p.name)
      }
    }
  }
}
