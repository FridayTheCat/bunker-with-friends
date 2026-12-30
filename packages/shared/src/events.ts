import { z } from 'zod'
export const skillNames = {
  medicine: 'Медицина',
  psych: 'Психология',
  mechanics: 'Механика',
  electric: 'Электротехника',
  build: 'Строительство',
  tech: 'Электроника и IT',
  farm: 'Сельское хозяйство',
  food: 'Продовольствие',
  science: 'Наука',
  security: 'Безопасность',
  survival: 'Выживание',
  supply: 'Логистика',
  talk: 'Коммуникация',
  morale: 'Мораль',
  craft: 'Ремесло',
  teach: 'Обучение',
  lead: 'Управление',
  detect: 'Расследование'
} as const
export type Skill = keyof typeof skillNames
export const skillSchema = z.enum(Object.keys(skillNames) as [Skill, ...Skill[]])
export const effectTexts = {
  inspect: 'Тайно узнать состояние здоровья другого игрока.',
  ease: 'Снизить тяжесть одного диагноза на одну ступень.',
  cure: 'Устранить один диагноз выбранного игрока.',
  cureTwo: 'Устранить по одному диагнозу у двух разных игроков или помочь одному.',
  readFear: 'Тайно узнать фобии другого игрока.',
  calm: 'Снизить степень одной фобии.',
  therapy: 'Устранить одну фобию.',
  group: 'Снизить все фобии живых игроков на одну ступень.',
  inspectBag: 'Тайно изучить рюкзак другого игрока.',
  inspectFact: 'Тайно узнать дополнительный факт о другом игроке.',
  peekType: 'Тайно узнать категорию следующего события.',
  peek: 'Тайно посмотреть следующее доступное событие.',
  skip: 'Перенести ближайшее событие в конец колоды.',
  choose: 'Посмотреть до трёх ближайших событий и поставить одно первым.',
  predictFood: 'Тайно узнать ближайшее событие из категории «Продовольствие».',
  saveFood: 'Защитить запасы от следующего ухудшения.',
  harvest: 'Улучшить запас еды на одну ступень.',
  garden: 'Создать ферму в бункере и улучшить запас еды.',
  find: 'Найти предмет общего снаряжения в бункере.',
  audit: 'Найти два предмета общего снаряжения и улучшить запас еды.',
  saveObject: 'Защитить оборудование от следующей поломки.',
  saveEither: 'Предотвратить ближайшую потерю еды или оборудования.',
  fix: 'Восстановить один повреждённый объект на выбор.',
  diagnose: 'Найти обходное решение технической аварии и добавить 2 очка.',
  repair: 'Устранить техническую аварию сложности до 4 включительно.',
  upgrade: 'Восстановить выбранный объект и защитить от следующей поломки.',
  guard: 'Защитить оборудование от ближайшего нападения.',
  defend: 'Удвоить собственный вклад профессией при внешней угрозе.',
  escort: 'Защитить другого игрока от одной кражи, обмена или принудительного раскрытия.',
  repel: 'Предотвратить одно внешнее нападение.',
  improvise: 'Добавить 1 очко в психологическом кризисе.',
  relief: 'Снять последствие паники или ослабить одну фобию.',
  inspire: 'Усилить до двух чужих основных вкладов на 1 очко каждый.',
  unity: 'Полностью разрешить групповой психологический кризис.',
  coach: 'Добавить 1 очко к чужому основному вкладу.',
  train: 'Поднять уровень одного хобби на ступень.',
  mentor: 'Повысить стаж одной профессии другого игрока на ступень.',
  school: 'Повысить стаж одной профессии у каждого из двух других игроков или одного из них.',
  help: 'Добавить 2 очка при совпадении навыка с задачей.',
  master: 'Добавить 4 очка при совпадении навыка с задачей.',
  salvage: 'Получить случайный предмет в свой рюкзак.',
  rescue: 'Защитить бункер от следующей потери места.',
  investigate: 'Тайно узнать крупный инвентарь другого игрока.',
  rally: 'Добавить 2 очка в любой активной задаче.',
  teachSelf: 'Повысить уровень одного собственного хобби.'
} as const
export type Talent = keyof typeof effectTexts
export const talentSchema = z.enum(Object.keys(effectTexts) as [Talent, ...Talent[]])
export const results = {
  none: 'Без изменений',
  seatLoss: '−1 место',
  seatGain: '+1 место',
  hurt: 'Ухудшение здоровья у одного',
  hurtTwo: 'Ухудшение здоровья у двоих',
  scarce: 'Запасы еды −1',
  more: 'Запасы еды +1',
  damage: 'Поломка оборудования',
  breakFood: 'Потеря объекта продовольствия',
  fix: 'Восстановление оборудования',
  fear: 'Фобия усилится у одного',
  panic: 'Фобии усилятся у троих',
  calm: 'Снижение фобии у одного',
  relief: 'Снижение фобий у всех',
  heal: 'Здоровье улучшится у одного',
  protect: 'Защита от повторной аварии',
  find: 'Новый предмет общего снаряжения',
  cache: 'Два предмета общего снаряжения',
  timeLoss: 'Автономность −1 месяц',
  timeGain: 'Автономность +1 месяц',
  signal: 'Связь со станцией и новая миссия',
  hint: 'Категория следующего события',
  return: 'Возвращение исключённого',
  foodShield: 'Страховка запасов',
  objectShield: 'Страховка оборудования',
  seatShield: 'Укрепление жилого сектора'
} as const
export type Consequence = keyof typeof results
const effect = z.enum(Object.keys(results) as [Consequence, ...Consequence[]])
export const categoryNames = {
  technical: 'Техника',
  medical: 'Здоровье',
  food: 'Продовольствие',
  mental: 'Психология',
  attack: 'Внешняя угроза',
  nature: 'Стихия',
  discovery: 'Находка',
  intel: 'Информация',
  choice: 'Дилемма'
}
export type Category = keyof typeof categoryNames
export const levels = ['Провал', 'Частичный успех', 'Успех', 'Выдающийся успех']
export const challengeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  story: z.string().min(1),
  category: z.enum(Object.keys(categoryNames) as [Category, ...Category[]]),
  kind: z.enum(['negative', 'positive', 'mixed', 'special']),
  difficulty: z.union([z.literal(2), z.literal(4), z.literal(6), z.literal(8)]),
  skills: z.array(skillSchema).min(1),
  requires: z.string().optional(),
  themes: z.array(z.string()),
  outcomes: z.array(z.array(effect).min(1)).length(4),
  routes: z
    .array(z.object({ name: z.string(), skills: z.array(skillSchema), result: z.array(effect).min(1) }))
    .min(2)
    .optional()
})
export type Challenge = z.infer<typeof challengeSchema>
export const optionsSchema = z.object({
  abilities: z.boolean(),
  experience: z.boolean(),
  hobbies: z.boolean(),
  items: z.boolean(),
  enabled: z.boolean(),
  frequency: z.enum(['manual', 'each', 'second', 'vote']),
  difficulty: z.enum(['easy', 'normal', 'hard']),
  themed: z.boolean(),
  positive: z.boolean(),
  seats: z.boolean(),
  critical: z.boolean(),
  choices: z.boolean()
})
export type EventOptions = z.infer<typeof optionsSchema>
export const defaultOptions: EventOptions = {
  abilities: true,
  experience: true,
  hobbies: true,
  items: true,
  enabled: true,
  frequency: 'manual',
  difficulty: 'normal',
  themed: true,
  positive: true,
  seats: true,
  critical: false,
  choices: false
}
export const eventCommand = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('start'),
      id: z.string().optional(),
      difficulty: z.number().int().min(1).max(10).optional()
    }),
    z.object({
      type: z.literal('finish'),
      targetId: z.string().optional(),
      secondTargetId: z.string().optional(),
      level: z.number().int().min(0).max(3).optional()
    }),
    z.object({ type: z.literal('cancel') }),
    z.object({ type: z.literal('route'), index: z.number().int().min(0) }),
    z.object({ type: z.literal('commitRoute'), index: z.number().int().min(0).optional() }),
    z.object({ type: z.literal('contribute'), main: z.string().optional(), item: z.string().optional() }),
    z.object({
      type: z.literal('ability'),
      entryId: z.string(),
      effect: talentSchema,
      targets: z.array(z.string()).max(2).default([])
    }),
    z.object({ type: z.literal('withdraw') }),
    z.object({
      type: z.literal('manage'),
      playerId: z.string(),
      index: z.number().int().min(0),
      mode: z.enum(['restore', 'block', 'unblock'])
    })
  ])
  .and(z.object({ eventId: z.string().optional() }))
export type EventCommand = z.infer<typeof eventCommand>
export type Contribution = {
  id: string
  label: string
  points: number
  kind: 'profession' | 'hobby' | 'labor' | 'bigInventory' | 'backpack'
  consumed?: boolean
}
export type TalentView = {
  entryId: string
  skills: { name: string; points: number }[]
  status?: string
  name?: string
  description?: string
  effect?: Talent
  choices: { id: string; name: string }[]
  limit: number
  reserved?: boolean
}
export type Report = {
  id: string
  name: string
  score: number
  difficulty: number
  outcome: string
  changes: string[]
  participants: string[]
  route?: string
}
export type ActiveEvent = {
  id: string
  event: Challenge
  difficulty: number
  route?: number
  votes: Record<string, number>
  pledges: Record<string, { main?: Contribution; item?: Contribution }>
  powers: Record<string, { owner: string; effect: Talent; targets: string[] }>
}
export type EventState = {
  deck: string[]
  history: Report[]
  initial: number
  eliminations: number
  pending: number
  escorted: string[]
  active?: ActiveEvent
  damaged: string[]
  wards: string[]
  spent: string[]
  blocked: string[]
  secrets: Record<string, string[]>
  predictions?: Record<string, { owner: string; ids: string[] }>
}
export type EventView = {
  history: Report[]
  remaining: number
  deck?: Challenge[]
  damaged: string[]
  wards: string[]
  privateLog: string[]
  talents: TalentView[]
  admin?: { id: string; name: string; entries: { blocked: boolean }[] }[]
  active?: {
    id: string
    event: Challenge
    difficulty: number
    score: number
    level: number
    route?: number
    counts: number[]
    myVote?: number
    entries: { name: string; label: string; points: number }[]
    offers: Contribution[]
    pledge?: { main?: Contribution; item?: Contribution }
    reserved: boolean
    routes: string[]
  }
}
