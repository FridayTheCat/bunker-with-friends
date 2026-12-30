// Ability tiers and profession model. Profession content is resolved from the pack passed to each function.
import type { Pack } from './packs/schema'

export type AbilityTier = 'amateur' | 'experienced' | 'professional' | 'expert'
export type ExperienceTierKey = 'novice' | 'trainee' | AbilityTier

export interface ProfessionAbility {
  name: string
  description: string
}

export interface Profession {
  id: string
  name: string
  abilities: Partial<Record<AbilityTier, ProfessionAbility>>
}

export const ABILITY_TIERS: AbilityTier[] = ['amateur', 'experienced', 'professional', 'expert']

export function getProfessionById(id: string, pack: Pack): Profession | undefined {
  return pack.professions.find((p) => p.id === id)
}

export function getProfessionByName(name: string, pack: Pack): Profession | undefined {
  return pack.professions.find((p) => p.name === name)
}
