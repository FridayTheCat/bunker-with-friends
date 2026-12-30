import type { Skill, Talent } from './events'
// Ability tiers and profession model. Profession content is loaded from the base content pack
// (packages/shared/src/content/packs/base/professions.json) via BASE_PACK.professions.
import { BASE_PACK } from './packs/index'
import type { Pack } from './packs/schema'

export type AbilityTier = 'amateur' | 'experienced' | 'professional' | 'expert'
export type ExperienceTierKey = 'novice' | 'trainee' | AbilityTier

export interface ProfessionAbility {
  effect: Talent
  name: string
  description: string
}

export interface Profession {
  skills: Skill[]
  id: string
  name: string
  abilities: Partial<Record<AbilityTier, ProfessionAbility>>
}

export const ABILITY_TIERS: AbilityTier[] = ['amateur', 'experienced', 'professional', 'expert']

export const PROFESSIONS: Profession[] = BASE_PACK.professions as Profession[]

export function getProfessionById(id: string, pack: Pack = BASE_PACK): Profession | undefined {
  return pack.professions.find((p) => p.id === id)
}

export function getProfessionByName(name: string, pack: Pack = BASE_PACK): Profession | undefined {
  return pack.professions.find((p) => p.name === name)
}
