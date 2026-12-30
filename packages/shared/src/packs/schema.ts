import { challengeSchema, skillSchema, talentSchema } from '../events'
import { z } from 'zod'

const catEntry = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional()
})

const poolEntry = z.object({
  skill: skillSchema.optional(),
  consumable: z.boolean().optional(),
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional()
})

const professionAbility = z.object({
  effect: talentSchema,
  name: z.string().min(1),
  description: z.string().min(1)
})

const professionEntry = z.object({
  skills: z.array(skillSchema).min(1).max(3),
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
    .refine((o) => Object.keys(o).length > 0, { message: 'abilities must have at least one tier' })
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
  events: z.array(challengeSchema).optional(),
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
  bunker: z.object({
    locations: z.array(bunkerContent).nonempty(),
    contents: z.array(bunkerContent).nonempty(),
    features: z.array(bunkerContent).nonempty(),
    preferredContents: z.record(z.array(z.string()))
  })
})

export type Pack = z.infer<typeof packSchema>
