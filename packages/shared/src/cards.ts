export const cardSlots = ['specialCard', 'specialCard2'] as const
export type CardSlot = (typeof cardSlots)[number]
export const cardFields = { specialCard: 'specialCardId', specialCard2: 'specialCardId2' } as const
export const cardLabels: Record<string, string> = {
  gender: 'Пол',
  age: 'Возраст и рост',
  orientation: 'Ориентация',
  trait: 'Черта характера',
  profession: 'Профессия и стаж',
  health: 'Здоровье и телосложение',
  hobby: 'Хобби',
  phobia: 'Фобия',
  bigInventory: 'Крупный инвентарь',
  backpack: 'Рюкзак',
  fact: 'Дополнительный факт',
  specialCard: 'Спецкарта 1',
  specialCard2: 'Спецкарта 2'
}
export const votingCards = ['immunity', 'annul', 'swing']
export type CardInstance = {
  instanceId: string
  cardId: string
  status: 'ready' | 'active' | 'used'
}
export type CardChoice = { targetId: string; keys: string[] }
export type CardOffer = CardInstance & {
  slot: CardSlot
  reason?: string
  choices: CardChoice[]
  professions: { id: string; name: string }[]
}
export type CardRecord = { time: number; name: string; details: string; private?: boolean }
export type PlayerCards = {
  slots: Record<CardSlot, CardInstance>
  history: CardRecord[]
  locked: string[]
  seen: Record<string, Set<string>>
  protection?: 'immunity' | 'second_chance'
  blocked: boolean
}
export type CardInfo = {
  locked: string[]
  protection?: PlayerCards['protection']
  blocked: boolean
  offers: CardOffer[]
}
