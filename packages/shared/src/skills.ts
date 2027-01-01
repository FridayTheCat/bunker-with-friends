export const SKILLS = [
  { id: 'medicine', name: 'Медицина' },
  { id: 'science', name: 'Наука' },
  { id: 'craft', name: 'Ремесло' },
  { id: 'psych', name: 'Психология' },
  { id: 'supply', name: 'Снабжение' },
  { id: 'survival', name: 'Выживание' },
  { id: 'security', name: 'Безопасность' },
  { id: 'farm', name: 'Земледелие' },
  { id: 'detect', name: 'Разведка' },
  { id: 'mechanics', name: 'Механика' },
  { id: 'build', name: 'Строительство' },
  { id: 'electric', name: 'Электрика' },
  { id: 'tech', name: 'Техника' },
  { id: 'talk', name: 'Переговоры' },
  { id: 'teach', name: 'Обучение' },
  { id: 'morale', name: 'Мораль' },
  { id: 'food', name: 'Продовольствие' },
  { id: 'lead', name: 'Лидерство' }
] as const

export type SkillId = (typeof SKILLS)[number]['id']

export const SKILL_IDS: ReadonlySet<string> = new Set(SKILLS.map((skill) => skill.id))

export function getSkillName(id: string): string | undefined {
  return SKILLS.find((skill) => skill.id === id)?.name
}
