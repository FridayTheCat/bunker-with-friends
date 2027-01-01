// Таксономия эффектов способностей.
// Разделение events/rewrite предварительное, уточняется после ревизии текстов; manual/inspect финальные.
export type EffectKind = 'manual' | 'inspect' | 'events' | 'rewrite'

const LABELS: Record<EffectKind, string> = {
  manual: 'Применяется ведущим вручную',
  inspect: 'Тайный просмотр — в разработке',
  events: 'Требует механики событий — в разработке',
  rewrite: 'Текст будет переработан'
}

const MANUAL = [
  'audit',
  'ease',
  'find',
  'fix',
  'salvage',
  'cure',
  'calm',
  'group',
  'harvest',
  'teachSelf',
  'repair',
  'upgrade',
  'garden',
  'cureTwo',
  'school',
  'mentor',
  'train',
  'therapy',
  'relief'
] as const
const INSPECT = ['inspect', 'inspectFact', 'investigate', 'readFear', 'inspectBag'] as const
const REWRITE = ['improvise', 'unity'] as const
const EVENTS = [
  'master',
  'coach',
  'peek',
  'rescue',
  'help',
  'rally',
  'choose',
  'inspire',
  'predictFood',
  'peekType',
  'diagnose',
  'saveFood',
  'escort',
  'guard',
  'saveEither',
  'saveObject',
  'skip',
  'defend',
  'repel'
] as const

export const EFFECTS: Record<string, { kind: EffectKind; label: string }> = {}
for (const code of MANUAL) EFFECTS[code] = { kind: 'manual', label: LABELS.manual }
for (const code of INSPECT) EFFECTS[code] = { kind: 'inspect', label: LABELS.inspect }
for (const code of REWRITE) EFFECTS[code] = { kind: 'rewrite', label: LABELS.rewrite }
for (const code of EVENTS) EFFECTS[code] = { kind: 'events', label: LABELS.events }

export const EFFECT_IDS: ReadonlySet<string> = new Set(Object.keys(EFFECTS))

export function getEffect(code: string): { kind: EffectKind; label: string } | undefined {
  return EFFECTS[code]
}
