import { useState, useEffect } from 'react'
import type {
  PlayerView,
  FullCharacterData,
  Bunker,
  Catastrophe,
  Character,
  PlayerStatus,
  Pack
} from '@bunker/shared/pure'
import {
  generateSurvivalPrompt,
  describeCharacter as describeCharacterShared,
  resolveBunkerLocation
} from '@bunker/shared/pure'
import type { Socket } from 'socket.io-client'
import { usePack } from '../hooks/useActivePack'

// Стиль пока захардкожен, позже будет браться из контентного пака.
const STYLE_SUFFIX = 'Фотореалистичный стиль.'

const textareaCls = 'w-full bg-[#0b0f14] border border-slate-700 rounded p-2 text-slate-200 text-xs font-mono'
const textareaLargeCls = 'w-full h-48 bg-[#0b0f14] border border-slate-700 rounded p-2 text-slate-200 text-xs font-mono'
const copyBtnCls = 'px-3 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20'

function stripTrailingDot(s: string): string {
  return s.replace(/\.+\s*$/, '').trim()
}

function describeCharacter(character: Character, pack: Pack | null): string {
  return describeCharacterShared(character, pack as Pack)
}

function generateCharacterPrompt(character: Character, pack: Pack | null): string {
  return `Сгенерируй изображение персонажа в полный рост:\n${describeCharacter(character, pack)}\n${STYLE_SUFFIX}`
}

function generateSurvivorsPrompt(
  characters: Character[],
  bunker: Bunker,
  catastrophe: Catastrophe,
  pack: Pack | null
): string {
  const blocks = characters.map((c, i) => `Персонаж ${i + 1}:\n${describeCharacter(c, pack)}`).join('\n\n')
  const locationDescription = resolveBunkerLocation(pack as Pack, bunker.location)
  const locationLine = locationDescription ? `описание места: ${locationDescription}\n` : ''
  return `Сгенерируй изображение:\nГруппа выживших, ${characters.length} человек, в бункере "${bunker.location}" (построен в ${bunker.year} году) после катаклизма "${catastrophe.name}":\n${locationLine}\n${blocks}\n\n${STYLE_SUFFIX}`
}

function generateBunkerPrompt(bunker: Bunker, pack: Pack): string {
  const lines: string[] = [
    'Сгенерируй изображение:',
    'Интерьер постапокалиптического бункера:',
    `местоположение: ${bunker.location}`
  ]
  const locationDescription = resolveBunkerLocation(pack, bunker.location)
  if (locationDescription) lines.push(`описание места: ${locationDescription}`)
  lines.push(
    `год постройки бункера: ${bunker.year}`,
    `площадь: ${bunker.areaM2} квадратных метров`,
    `комнат: ${bunker.bedrooms}`,
    `автономность: ${bunker.stayDuration}`,
    `еда: ${stripTrailingDot(bunker.foodNote)}`
  )
  if (bunker.contents?.length) lines.push(`содержимое: ${bunker.contents.join(', ')}`)
  if (bunker.features?.length) lines.push(`возможности: ${bunker.features.join(', ')}`)
  lines.push(STYLE_SUFFIX)
  return lines.join('\n')
}

function generateCatastrophePrompt(catastrophe: Catastrophe): string {
  const lines: string[] = [
    'Сгенерируй изображение:',
    `Постапокалиптическая сцена после катаклизма "${catastrophe.name}"`,
    `описание: ${stripTrailingDot(catastrophe.description)}`,
    `опасность: ${stripTrailingDot(catastrophe.surfaceDanger)}`,
    `выживаемость: ${catastrophe.survivalRate} процентов`,
    `поверхность опасна ещё: ${catastrophe.stayDuration}`,
    STYLE_SUFFIX
  ]
  return lines.join('\n')
}

function statusOf(
  id: string,
  me: { id: string; status: PlayerStatus },
  players: { id: string; status: PlayerStatus }[]
): PlayerStatus {
  if (id === me.id) return me.status
  return players.find((p) => p.id === id)?.status ?? 'eliminated'
}

export default function PromptsTab({ view, socket }: { view: PlayerView; socket: Socket }) {
  const pack: Pack | null = usePack()
  const [fullCharacters, setFullCharacters] = useState<FullCharacterData[]>([])
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null)
  const [bunkerPrompt, setBunkerPrompt] = useState('')
  const [catastrophePrompt, setCatastrophePrompt] = useState('')
  const [characterPrompt, setCharacterPrompt] = useState('')
  const [survivorsPrompt, setSurvivorsPrompt] = useState('')
  const [survivalPrompt, setSurvivalPrompt] = useState('')

  useEffect(() => {
    socket.emit('get_full_characters', {}, (res: any) => {
      if (res?.ok && Array.isArray(res.characters)) setFullCharacters(res.characters)
    })
  }, [socket, view])

  useEffect(() => {
    if (!pack) return
    setBunkerPrompt(generateBunkerPrompt(view.bunker, pack))
    setCatastrophePrompt(generateCatastrophePrompt(view.catastrophe))
  }, [view.bunker, view.catastrophe, pack])

  if (!pack) {
    return <div className="p-4 text-center text-muted">Загрузка пака…</div>
  }

  const aliveIds = new Set([view.me, ...view.players].filter((p) => p.status === 'alive').map((p) => p.id))

  return (
    <div className="mx-2 md:mx-0 space-y-4">
      <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Промпты для генерации изображений</h2>

      <div className="panel p-4 space-y-3">
        <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Бункер</h3>
        <button
          className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
          onClick={() => setBunkerPrompt(generateBunkerPrompt(view.bunker, pack))}
        >
          Сгенерировать промпт бункера
        </button>
        {bunkerPrompt && (
          <div className="flex gap-2">
            <textarea value={bunkerPrompt} readOnly className={textareaCls} />
            <button className={copyBtnCls} onClick={() => navigator.clipboard.writeText(bunkerPrompt)}>
              Копировать
            </button>
          </div>
        )}
      </div>

      <div className="panel p-4 space-y-3">
        <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Катаклизм</h3>
        <button
          className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
          onClick={() => setCatastrophePrompt(generateCatastrophePrompt(view.catastrophe))}
        >
          Сгенерировать промпт катаклизма
        </button>
        {catastrophePrompt && (
          <div className="flex gap-2">
            <textarea value={catastrophePrompt} readOnly className={textareaCls} />
            <button className={copyBtnCls} onClick={() => navigator.clipboard.writeText(catastrophePrompt)}>
              Копировать
            </button>
          </div>
        )}
      </div>

      <div className="panel p-4 space-y-3">
        <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Генерация персонажа</h3>
        <div className="flex flex-wrap gap-2">
          {fullCharacters.map((c) => (
            <button
              key={c.id}
              className={`px-3 py-2 rounded border text-xs ${selectedPlayerId === c.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
              onClick={() => setSelectedPlayerId(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        {selectedPlayerId && (
          <>
            <button
              className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
              onClick={() => {
                const char = fullCharacters.find((c) => c.id === selectedPlayerId)
                if (char) setCharacterPrompt(generateCharacterPrompt(char.character, pack))
              }}
            >
              Сгенерировать промпт
            </button>
            {characterPrompt && (
              <div className="flex gap-2">
                <textarea value={characterPrompt} readOnly className={textareaLargeCls} />
                <button className={copyBtnCls} onClick={() => navigator.clipboard.writeText(characterPrompt)}>
                  Копировать
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="panel p-4 space-y-3">
        <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Генерация выживших персонажей</h3>
        <p className="text-[10px] text-slate-500">Выбраны живые игроки (попадают в бункер)</p>
        <div className="flex flex-wrap gap-2">
          {fullCharacters.map((c) => {
            const isAlive = aliveIds.has(c.id)
            const isSelected = aliveIds.has(c.id)
            return (
              <div
                key={c.id}
                className={`px-3 py-2 rounded border text-xs ${isSelected ? 'bg-acid-500/20 border-acid-500' : 'border-slate-800 opacity-50'}`}
              >
                {c.name} {isAlive && <span className="text-[10px] text-acid-400">(жив)</span>}
              </div>
            )
          })}
        </div>
        <button
          className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
          onClick={() => {
            const chars = fullCharacters.filter((c) => aliveIds.has(c.id) && c.character).map((c) => c.character)
            setSurvivorsPrompt(generateSurvivorsPrompt(chars, view.bunker, view.catastrophe, pack))
          }}
        >
          Сгенерировать промпт
        </button>
        {survivorsPrompt && (
          <div className="flex gap-2">
            <textarea value={survivorsPrompt} readOnly className={textareaLargeCls} />
            <button className={copyBtnCls} onClick={() => navigator.clipboard.writeText(survivorsPrompt)}>
              Копировать
            </button>
          </div>
        )}
      </div>

      <div className="panel p-4 space-y-3">
        <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Моделирование выживания отряда</h3>
        <p className="text-[10px] text-slate-500">Живые попадают в бункер, исключённые — нет</p>
        <button
          className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
          disabled={fullCharacters.length === 0}
          onClick={() => {
            const participants = fullCharacters.map((c) => ({
              name: c.name,
              status: statusOf(c.id, view.me, view.players),
              character: c.character
            }))
            setSurvivalPrompt(generateSurvivalPrompt(view.catastrophe, view.bunker, participants, pack))
          }}
        >
          Сгенерировать промпт
        </button>
        {survivalPrompt && (
          <div className="flex gap-2">
            <textarea value={survivalPrompt} readOnly className={textareaLargeCls} />
            <button className={copyBtnCls} onClick={() => navigator.clipboard.writeText(survivalPrompt)}>
              Копировать
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
