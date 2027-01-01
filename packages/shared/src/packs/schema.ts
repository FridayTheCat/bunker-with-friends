import { z } from 'zod'
import { SKILL_IDS } from '../skills'

// Форк использует camelCase-коды эффектов (cureTwo, inspectFact, ...),
// поэтому допускаем и слаг [a-z0-9-], и camelCase.
export const EFFECT_SLUG_RE = /^(?:[a-z0-9]+(?:[A-Z][a-z0-9]*)*|[a-z0-9-]+)$/

const skillId = z.string().refine((id) => SKILL_IDS.has(id), { message: 'unknown skill id' })

const catEntry = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional()
})

const poolEntry = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  skill: skillId.optional(),
  consumable: z.boolean().optional()
})

const professionAbility = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  effect: z.string().regex(EFFECT_SLUG_RE, { message: 'effect must be a slug or camelCase id' }).optional()
})

const professionEntry = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  abilities: z
    .object({
      amateur: professionAbility.optional(),
      experienced: professionAbility.optional(),
      professional: professionAbility.optional(),
      expert: professionAbility.optional()
    })
    .refine((o) => Object.keys(o).length > 0, { message: 'abilities must have at least one tier' }),
  skills: z.array(skillId).min(1).max(3).optional()
})

const specialCard = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  voteAffecting: z.boolean()
})

const catastrophe = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  surfaceDanger: z.string().min(1),
  survivalRate: z.number(),
  stayDuration: z.string().min(1)
})

const bunkerContent = poolEntry

export const packSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  name: z.string().min(1),
  professions: z.array(professionEntry).nonempty(),
  specialCards: z.array(specialCard).nonempty(),
  catastrophes: z.array(catastrophe).nonempty(),
  hobbies: z.array(poolEntry).nonempty(),
  phobias: z.array(poolEntry).nonempty(),
  diagnoses: z.array(poolEntry).nonempty(),
  traits: z.array(poolEntry).nonempty(),
  orientations: z.array(poolEntry).nonempty(),
  builds: z.array(poolEntry).nonempty(),
  bigInventory: z.array(poolEntry).nonempty(),
  backpack: z.array(poolEntry).nonempty(),
  facts: z.array(poolEntry).nonempty(),
  tags: z
    .array(
      z
        .string()
        .min(1)
        .max(24)
        .regex(/^[a-z0-9-]+$/)
    )
    .max(8)
    .optional(),
  bunker: z.object({
    locations: z.array(bunkerContent).nonempty(),
    contents: z.array(bunkerContent).nonempty(),
    features: z.array(bunkerContent).nonempty(),
    preferredContents: z.record(z.array(z.string()))
  })
})

export type Pack = z.infer<typeof packSchema>

/** Метаданные pack.json: id/version/name + опциональные tags. */
export type PackMeta = {
  id: string
  version: number
  name: string
  tags?: string[]
}

export interface PackManifest {
  id: string
  name: string
  version: number
  tags: string[]
  counts: {
    professions: number
    hobbies: number
    diagnoses: number
    phobias: number
    traits: number
    specialCards: number
    catastrophes: number
    bunkerLocations: number
  }
}
