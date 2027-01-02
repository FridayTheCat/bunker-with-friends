import { getProfessionById, experienceLabel, parseHealthString } from './rules'
import { resolveBunkerLocation } from './descriptions'
import type { Catastrophe, Bunker, Character, PlayerStatus } from './types'
import type { Pack } from './packs/schema'

export interface SurvivalParticipant {
  name: string
  status: PlayerStatus
  character: Character | null
}

export function stripTrailingDot(text: string): string {
  return text.endsWith('.') ? text.slice(0, -1) : text
}

function genderLabel(gender: string): string {
  if (gender === 'm') return 'мужчина'
  if (gender === 'f') return 'женщина'
  return gender
}

export function describeCharacter(character: Character, pack: Pack): string {
  const parts: string[] = []
  if (character.gender) parts.push(`пол: ${genderLabel(character.gender)}`)
  if (character.age) parts.push(`возраст (лет): ${character.age}`)
  if (character.height) parts.push(`рост (см): ${character.height}`)
  if (character.orientation) parts.push(`ориентация: ${character.orientation}`)
  if (character.professions?.length) {
    const profs = character.professions
      .map((e) => {
        const p = getProfessionById(e.professionId, pack)
        const name = p?.name ?? e.professionId
        const tier = experienceLabel(e.experienceMonths)
        return `${name} (${tier})`
      })
      .join(', ')
    parts.push(`профессии (стаж): ${profs}`)
  }
  const health = parseHealthString(character.health ?? '')
  if (health.bodyBuild) parts.push(`телосложение: ${health.bodyBuild}`)
  if (health.diagnoses) parts.push(`здоровье (диагноз, степень): ${health.diagnoses}`)
  if (character.trait) parts.push(`черта характера: ${character.trait}`)
  if (character.hobby) parts.push(`хобби (уровень): ${character.hobby}`)
  if (character.phobia) parts.push(`фобия (степень): ${character.phobia}`)
  if (character.bigInventory) parts.push(`крупный инвентарь: ${character.bigInventory}`)
  if (character.backpack) parts.push(`рюкзак: ${character.backpack}`)
  if (character.fact) parts.push(`дополнительно: ${character.fact}`)
  return parts.join('\n')
}

export function generateSurvivalPrompt(
  catastrophe: Catastrophe,
  bunker: Bunker,
  participants: SurvivalParticipant[],
  pack: Pack
): string {
  const lines: string[] = []
  lines.push('Смоделируй выживет ли отряд в бункере при следующих событиях (без детальных статистик, в виде истории):')
  lines.push('')
  lines.push('Информация о катаклизме:')
  lines.push(`описание: ${stripTrailingDot(catastrophe.description)}`)
  lines.push(`опасность: ${stripTrailingDot(catastrophe.surfaceDanger)}`)
  lines.push(`выживаемость: ${catastrophe.survivalRate} процентов`)
  lines.push(`поверхность опасна ещё: ${catastrophe.stayDuration}`)
  lines.push('')
  lines.push('Информация о бункере:')
  lines.push(`местоположение: ${bunker.location}`)
  const locationDescription = resolveBunkerLocation(pack, bunker.location)
  if (locationDescription) lines.push(`описание места: ${locationDescription}`)
  lines.push(`год постройки бункера: ${bunker.year}`)
  lines.push(`площадь: ${bunker.areaM2} квадратных метров`)
  lines.push(`комнат: ${bunker.bedrooms}`)
  lines.push(`автономность: ${bunker.stayDuration}`)
  lines.push(`еда: ${stripTrailingDot(bunker.foodNote)}`)
  if (bunker.contents?.length) {
    lines.push(`содержимое: ${bunker.contents.join(', ')}`)
  }
  if (bunker.features?.length) {
    lines.push(`возможности: ${bunker.features.join(', ')}`)
  }
  lines.push('')

  const aliveParticipants = participants.filter((p) => p.status === 'alive' && p.character)
  if (aliveParticipants.length) {
    lines.push('Состав отряда:')

    for (const participant of aliveParticipants) {
      lines.push(`${participant.name}:`)
      lines.push(describeCharacter(participant.character!, pack))
      lines.push('')
    }
  }

  const eliminatedParticipants = participants.filter((p) => p.status === 'eliminated' && p.character)
  if (eliminatedParticipants.length) {
    lines.push('Так же дай оценку тому, что не были приняты в бункер следующие персонажи:')

    for (const participant of eliminatedParticipants) {
      lines.push(`${participant.name}:`)
      lines.push(describeCharacter(participant.character!, pack))
      lines.push('')
    }
  }

  if (lines[lines.length - 1] === '') {
    lines.pop()
  }
  return lines.join('\n')
}
