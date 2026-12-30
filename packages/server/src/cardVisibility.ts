import { type Player, type Character, cardLabels } from '@bunker/shared'

export const fields = Object.keys(cardLabels).filter((k) => !k.startsWith('specialCard'))

function fingerprint(ch: Character, key: string) {
  if (key === 'profession')
    return JSON.stringify(ch.professions.map(({ professionId, experienceMonths }) => [professionId, experienceMonths]))
  if (key === 'age') return JSON.stringify([ch.age, ch.height])
  return JSON.stringify(ch[key as keyof Character])
}

// Remember the value when it becomes hidden, including changes made while it was public.
export function rememberShown(p: Player, key: string) {
  if (key.startsWith('professionAbility:')) key = 'profession'
  if (!fields.includes(key) || !p.character || !p.cards) return
  const seen = (p.cards.seen[key] ??= new Set<string>())
  seen.add(fingerprint(p.character, key))
}
export function hidden(p: Player, key: string) {
  if (p.revealed[key]) return false
  const ch = p.character!
  if (key === 'profession') return ch.professions.length > 0
  if (key.startsWith('specialCard')) return true
  return Boolean(ch[key as keyof Character])
}
export function exchangeable(p: Player, key: string) {
  if (!hidden(p, key) || p.cards!.seen[key]?.has(fingerprint(p.character!, key))) return false
  return key !== 'profession' || !p.character!.professions.some((e) => p.revealed['professionAbility:' + e.entryId])
}
