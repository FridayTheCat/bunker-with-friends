import { useState, useEffect } from 'react'
import type { PlayerView, PlayerViewOther, RevealedFlags, Pack } from '@bunker/shared/pure'
import {
  characterTextValue,
  experienceLabel,
  parseHealthString,
  getProfessionAbility,
  getEffect,
  resolveBunkerLocation,
  resolveDescriptions,
  HEALTH_SEVERITIES,
  PHOBIA_DEGREES,
  HOBBY_LEVELS,
  REVEAL_KEYS
} from '@bunker/shared/pure'
import SessionGate from '../components/SessionGate'
import Tooltip from '../components/Tooltip'
import SelectWithSearch from '../components/SelectWithSearch'
import CompositeSelect from '../components/CompositeSelect'
import PromptsTab from '../components/PromptsTab'
import { useSocket } from '../hooks/useSocket'
import { useActivePack } from '../hooks/useActivePack'

type HostTab = 'players' | 'vote' | 'edit' | 'log' | 'prompts'

const mainKeys: (keyof RevealedFlags)[] = [
  'gender',
  'age',
  'orientation',
  'trait',
  'profession',
  'health',
  'hobby',
  'phobia',
  'bigInventory',
  'backpack',
  'fact'
]

const labels: Record<string, string> = {
  gender: 'Пол',
  age: 'Возраст / Рост',
  orientation: 'Ориентация',
  trait: 'Черта',
  profession: 'Профессия',
  health: 'Здоровье',
  hobby: 'Хобби',
  phobia: 'Фобия',
  bigInventory: 'Крупный инвентарь',
  backpack: 'Рюкзак',
  fact: 'Доп. сведение',
  specialCard: 'Спец. возможность',
  specialCard2: 'Спец. возможность 2',
  professionAbility: 'Возможность профессии',
  стаж: 'Стаж',
  'степень болезни': 'Степень болезни',
  'степень фобии': 'Степень фобии',
  телосложение: 'Телосложение',
  рост: 'Рост'
}

// Метки для редакторских списков (рандомизация / установка / обмен).
const editLabels: Record<string, string> = {
  ...labels,
  age: 'Возраст',
  specialCard: 'Спец. возможность 1'
}
// Метка health только в списках добавления и удаления.
const addRemoveLabel = (k: string) => (k === 'health' ? 'Здоровье (диагноз)' : (editLabels[k] ?? k))

// Канонический порядок и группы для полных редакторских списков.
const editGroups: { label: string; keys: string[] }[] = [
  { label: 'Основное', keys: ['gender', 'age', 'рост', 'orientation'] },
  { label: 'Профессия', keys: ['profession', 'стаж'] },
  { label: 'Здоровье', keys: ['health', 'телосложение', 'степень болезни'] },
  { label: 'Фобия', keys: ['phobia', 'степень фобии'] },
  { label: 'Прочее', keys: ['trait', 'hobby', 'bigInventory', 'backpack', 'fact'] },
  { label: 'Спецкарты', keys: ['specialCard', 'specialCard2'] }
]
// Только мульти-ключи, в том же относительном порядке, без групп.
const addRemoveKeys: string[] = ['profession', 'health', 'phobia', 'trait', 'hobby', 'bigInventory', 'backpack', 'fact']
const attributeKeys: string[] = ['стаж', 'степень болезни', 'степень фобии']

const charValue = (pack: Pack, ch: any, key: string) => (ch ? characterTextValue(ch, key, pack) : '—')
const revealedMainCount = (flags: RevealedFlags) => mainKeys.filter((k) => flags[k]).length
const entryCountFor = (key: string, p: PlayerViewOther) => {
  const ch = p.character
  if (!ch) return 0
  const slotCounts = (ch as any).slotCounts
  if (key === 'стаж') return slotCounts?.profession ?? (ch.professions || []).length
  if (key === 'степень болезни')
    return (
      slotCounts?.health ??
      parseHealthString(ch.health ?? '')
        .diagnoses.split(', ')
        .filter(Boolean).length
    )
  if (key === 'степень фобии') return slotCounts?.phobia ?? (ch.phobia || '').split(', ').filter(Boolean).length
  return 0
}

const attrDisabled = (key: string, p: PlayerViewOther | null): boolean => {
  if (!p || !p.character) return true
  const ch = p.character
  const sc = (ch as any).slotCounts || {}
  if (key === 'стаж') return Number(sc.profession ?? (ch.professions || []).length) === 0
  if (key === 'степень болезни') {
    return (
      Number(
        sc.health ??
          parseHealthString(ch.health ?? '')
            .diagnoses.split(', ')
            .filter(Boolean).length
      ) === 0
    )
  }
  if (key === 'степень фобии') {
    return Number(sc.phobia ?? (ch.phobia || '').split(', ').filter(Boolean).length) === 0
  }
  return false
}
const attrTooltip = (key: string): string => {
  if (key === 'стаж') return 'Нет профессий'
  if (key === 'степень болезни') return 'Нет диагнозов'
  if (key === 'степень фобии') return 'Нет фобий'
  return ''
}
const isAttributeKey = (key: string): boolean => attributeKeys.includes(key)

// Пулы значений для выпадающих списков характеристик.
const TIERS = ['Новичок', 'Стажёр', 'Любитель', 'Опытный', 'Профессионал', 'Эксперт']

const characteristicPools = (pack: Pack | null): Record<string, string[]> => ({
  profession: pack ? pack.professions.map((p) => p.name) : [],
  health: pack ? pack.diagnoses.map((d) => d.name) : [],
  phobia: pack ? pack.phobias.map((p) => p.name) : [],
  hobby: pack ? pack.hobbies.map((h) => h.name) : [],
  стаж: TIERS,
  'степень болезни': [...HEALTH_SEVERITIES],
  'степень фобии': [...PHOBIA_DEGREES],
  trait: pack ? pack.traits.map((t) => t.name) : [],
  телосложение: pack ? pack.builds.map((b) => b.name) : [],
  orientation: pack ? pack.orientations.map((o) => o.name) : []
})

const compositeKeys: Set<string> = new Set(['profession', 'health', 'phobia', 'hobby'])

const compositeParts = (pack: Pack | null): Record<string, { label: string; options: string[] }[]> => ({
  profession: [
    { label: 'Профессия', options: pack ? pack.professions.map((p) => p.name) : [] },
    { label: 'Стаж', options: TIERS }
  ],
  health: [
    { label: 'Диагноз', options: pack ? pack.diagnoses.map((d) => d.name) : [] },
    { label: 'Степень болезни', options: [...HEALTH_SEVERITIES] }
  ],
  phobia: [
    { label: 'Фобия', options: pack ? pack.phobias.map((p) => p.name) : [] },
    { label: 'Степень фобии', options: [...PHOBIA_DEGREES] }
  ],
  hobby: [
    { label: 'Хобби', options: pack ? pack.hobbies.map((h) => h.name) : [] },
    { label: 'Уровень', options: [...HOBBY_LEVELS] }
  ]
})

const plainInput = (value: string, onChange: (v: string) => void, placeholder: string) => (
  <input
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500 w-32"
    placeholder={placeholder}
  />
)

const renderValueField = (
  pack: Pack | null,
  key: string,
  value: string,
  onChange: (v: string) => void,
  placeholder: string,
  partValues: Record<string, string>,
  setPart: (key: string, label: string, v: string) => void
) => {
  if (compositeKeys.has(key)) {
    const parts = compositeParts(pack)[key].map((p) => ({
      label: p.label,
      options: p.options,
      value: partValues[`${key}::${p.label}`] ?? '',
      onChange: (v: string) => setPart(key, p.label, v)
    }))
    return <CompositeSelect parts={parts} onChange={onChange} placeholder={placeholder} />
  }
  const pool = characteristicPools(pack)[key]
  if (pool) {
    return <SelectWithSearch value={value} onChange={onChange} options={pool} placeholder={placeholder} />
  }
  return plainInput(value, onChange, placeholder)
}

const getCard = (pack: Pack | null, id: string | null | undefined) =>
  pack ? pack.specialCards.find((c) => c.id === id) : undefined

function AbilityPendingBadge({ effectCode }: { effectCode?: string }) {
  const effect = effectCode ? getEffect(effectCode) : undefined
  if (!effect) return null
  if (effect.kind !== 'events') return null
  const text = 'пока как аргумент'
  return (
    <span
      data-testid="ability-pending-badge"
      title={effect.label}
      className="text-[10px] text-slate-500 border border-slate-700 rounded px-1"
    >
      {text}
    </span>
  )
}

const renderPlayerAbilities = (pack: Pack | null, p: PlayerViewOther, isMe: boolean) => {
  const ch = p.character
  if (!ch) return null
  const excluded = p.status === 'eliminated'
  const cards = [
    { field: 'specialCard' as const, idField: 'specialCardId' as const, label: 'Спец. возможность 1' },
    { field: 'specialCard2' as const, idField: 'specialCardId2' as const, label: 'Спец. возможность 2' }
  ]
  const mutedDim = excluded ? 'text-slate-600' : 'text-slate-500'
  const muted = excluded ? 'text-slate-600' : 'text-orange-400'
  const cardEls = cards.map(({ field, idField, label }) => {
    const shown = isMe || !!p.revealed[field]
    const cardId = (ch as any)[idField] ?? (ch as any)[field]
    const card = getCard(pack, cardId)
    return (
      <div key={field} className="rounded border border-slate-800/80 bg-[#0b0f14]/40 p-2">
        <div className="text-[10px] font-bold text-slate-400 mb-1">{label}</div>
        {shown && card ? (
          <div className="space-y-0.5">
            <div className={`text-xs font-bold ${muted}`}>{card.name}</div>
            <div className={`text-[10px] ${mutedDim} break-words`}>{card.description}</div>
          </div>
        ) : (
          <div className={`text-[10px] ${mutedDim}`}>скрыто</div>
        )}
      </div>
    )
  })
  const profEls = (ch.professions || []).map((e: any) => {
    const shown = isMe || !!p.revealed['professionAbility:' + e.entryId]
    if (!shown) return null
    const ability = isMe
      ? (e.ability ?? (pack ? getProfessionAbility(e.professionId, e.experienceMonths, pack) : null))
      : e.ability
    const isEmpty = !ability || ability.name === ''
    let signature: string | null = null
    if (e.professionName && e.tierLabel) {
      signature = `${e.professionName} (${e.tierLabel})`
    } else if (e.professionId) {
      const prof = pack ? pack.professions.find((x) => x.id === e.professionId) : undefined
      const tierLabel = e.experienceMonths != null ? experienceLabel(e.experienceMonths) : '—'
      signature = prof ? `${prof.name} (${tierLabel})` : `${e.professionId} (${tierLabel})`
    }
    return (
      <div key={e.entryId} className="rounded border border-slate-800/80 bg-[#0b0f14]/40 p-2">
        {signature && <div className={`text-[10px] ${mutedDim}`}>{signature}</div>}
        {isEmpty ? (
          <div className={`text-xs ${mutedDim}`}>
            Нет способности при стаже {experienceLabel(e.experienceMonths ?? 0)}
          </div>
        ) : (
          <div className="space-y-0.5">
            <div className={`text-xs font-bold ${muted}`}>{ability.name}</div>
            <AbilityPendingBadge effectCode={(ability as any)?.effect as string | undefined} />
            <div className={`text-[10px] ${mutedDim} break-words`}>{ability.description}</div>
          </div>
        )}
      </div>
    )
  })
  return (
    <div className="mt-3 pt-2 border-t border-slate-800/50 space-y-2">
      <h3 className="text-[10px] font-bold text-slate-400 uppercase">Возможности</h3>
      <div className="space-y-2">
        {cardEls}
        {profEls.filter(Boolean)}
      </div>
    </div>
  )
}

const formatRemovalValue = (ch: any, key: string): string => {
  if (!ch) return ''
  switch (key) {
    case 'hobby':
      return typeof ch.hobby === 'string' ? ch.hobby : ch.hobby ? `${ch.hobby.name} (${ch.hobby.level})` : ''
    case 'phobia':
      return typeof ch.phobia === 'string' ? ch.phobia : ch.phobia ? `${ch.phobia.name} (${ch.phobia.degree})` : ''
    case 'health':
      return parseHealthString(ch.health ?? '').diagnoses
    case 'телосложение':
      return parseHealthString(ch.health ?? '').bodyBuild ?? ''
    case 'рост':
      return ch.height > 0 ? `${ch.height} см` : '—'
    case 'степень фобии': {
      const p = typeof ch.phobia === 'string' ? ch.phobia : ch.phobia ? `${ch.phobia.name} (${ch.phobia.degree})` : ''
      const m = p.match(/\((лёгкая|выраженная|паническая)\)/)
      return m ? m[1] : ''
    }
    default:
      const val = ch[key]
      return typeof val === 'string' ? val : String(val ?? '')
  }
}

export default function Host() {
  const code = window.location.pathname.match(/^\/host\/([^\/]+)/)?.[1] ?? null
  return (
    <div className="min-h-screen p-2 md:p-4 bg-[#0b0f14]">
      <SessionGate
        code={code}
        title="Панель ведущего"
        subtitle={`Код комнаты: ${code ?? '—'}`}
        submitLabel="Войти как ведущий"
      >
        {(view) => <HostPanel view={view} code={code ?? '—'} />}
      </SessionGate>
    </div>
  )
}

export function HostPanel({ view, code }: { view: PlayerView; code: string }) {
  const socket = useSocket()
  const pack: Pack | null = useActivePack(view.code, view.settings.packId)
  const locationDescription = pack ? resolveBunkerLocation(pack, view.bunker.location) : null
  const [tab, setTab] = useState<HostTab>('players')
  const [error, setError] = useState('')
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [manualTarget, setManualTarget] = useState<string | null>(null)

  // Block 1: Случайная характеристика
  const [randTarget, setRandTarget] = useState<string | null>(null)
  const [randKey, setRandKey] = useState<string>('profession')
  const [randApplyTo, setRandApplyTo] = useState<'all' | number>('all')

  // Block 2: Добавить случайно
  const [addRandTarget, setAddRandTarget] = useState<string | null>(null)
  const [addRandKey, setAddRandKey] = useState<string>('profession')

  // Block 3: Добавить текстом
  const [addTextTarget, setAddTextTarget] = useState<string | null>(null)
  const [addTextKey, setAddTextKey] = useState<string>('profession')
  const [addTextValue, setAddTextValue] = useState('')
  const [addPartValues, setAddPartValues] = useState<Record<string, string>>({})
  const setAddPart = (key: string, label: string, v: string) =>
    setAddPartValues((prev) => ({ ...prev, [`${key}::${label}`]: v }))

  // Block 4: Установить / Заменить
  const [setTarget, setSetTarget] = useState<string | null>(null)
  const [setKey, setSetKey] = useState<string>('profession')
  const [setValue, setSetValue] = useState('')
  const [setPartValues, setSetPartValues] = useState<Record<string, string>>({})
  const setSetPart = (key: string, label: string, v: string) =>
    setSetPartValues((prev) => ({ ...prev, [`${key}::${label}`]: v }))
  const [setApplyTo, setSetApplyTo] = useState<'all' | number>('all')

  const [swapA, setSwapA] = useState<string | null>(null)
  const [swapB, setSwapB] = useState<string | null>(null)
  const [swapKey, setSwapKey] = useState<string>('profession')
  const [voteVoter, setVoteVoter] = useState<string | null>(null)
  const [voteAction, setVoteAction] = useState<'x2' | 'ban' | 'reset'>('x2')
  const [supportPlayer, setSupportPlayer] = useState<string | null>(null)
  const [supportAction, setSupportAction] = useState<'give' | 'give2' | 'reset'>('give')
  const [bunkerField, setBunkerField] = useState<string>('location')
  const [bunkerValue, setBunkerValue] = useState<string>('')
  const [seatsDraft, setSeatsDraft] = useState<string>(view.seatsOverride != null ? String(view.seatsOverride) : '')
  useEffect(() => {
    setSeatsDraft(view.seatsOverride != null ? String(view.seatsOverride) : '')
  }, [view.seatsOverride])
  const [removeTarget, setRemoveTarget] = useState<string | null>(null)
  const [removeKey, setRemoveKey] = useState<string>('trait')
  const [peekSource, setPeekSource] = useState<string | null>(null)
  const [peekKey, setPeekKey] = useState<string>('health')
  const [peekReceiver, setPeekReceiver] = useState<string | null>(null)
  const [peekSent, setPeekSent] = useState(false)

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(''), 8000)
    return () => clearTimeout(timer)
  }, [error])

  useEffect(() => {
    const onError = (e: { message?: string }) => setError(e.message ?? 'Ошибка')
    socket.on('error', onError)
    return () => {
      socket.off('error', onError)
    }
  }, [socket])

  useEffect(() => {
    setBunkerValue(String((view.bunker as any)[bunkerField] ?? ''))
  }, [view, bunkerField])

  useEffect(() => {
    setSetApplyTo('all')
  }, [setTarget, setKey])

  useEffect(() => {
    if (isAttributeKey(randKey) && attrDisabled(randKey, targetPlayerOf(randTarget))) setRandKey('profession')
  }, [randTarget, randKey])

  useEffect(() => {
    if (isAttributeKey(setKey) && attrDisabled(setKey, targetPlayerOf(setTarget))) setSetKey('profession')
  }, [setTarget, setKey])

  useEffect(() => {
    if (
      isAttributeKey(swapKey) &&
      (attrDisabled(swapKey, targetPlayerOf(swapA)) || attrDisabled(swapKey, targetPlayerOf(swapB)))
    )
      setSwapKey('profession')
  }, [swapA, swapB, swapKey])

  useEffect(() => {
    if (!view || view.started || view.finished) return
    window.location.href = `/lobby/${view.code}`
  }, [view])

  useEffect(() => {
    setAddTextValue('')
    setAddPartValues({})
  }, [addTextKey])

  useEffect(() => {
    setSetValue('')
    setSetPartValues({})
  }, [setKey])

  if (!pack) {
    return <div className="p-4 text-center text-muted">Загрузка пака…</div>
  }

  const me = view.me
  const showVoteDetails = !view.voting
  const playersByOrder = new Map<string, typeof me | (typeof view.players)[number]>()
  playersByOrder.set(me.id, me)
  for (const p of view.players) playersByOrder.set(p.id, p)
  const players = (view.playerOrder.length > 0 ? view.playerOrder : [])
    .map((id) => playersByOrder.get(id))
    .filter(Boolean) as typeof view.players
  if (players.length === 0 && me) players.push(me)
  const targetPlayerOf = (id: string | null): PlayerViewOther | null =>
    id ? (players.find((x) => x.id === id) ?? null) : null
  const alive = players.filter((p) => p.status === 'alive')
  const eligible = players.filter((p) => p.status === 'alive' && !p._voteBanned)
  const pending = new Set(view.pendingElimination)
  const seatsMax = view.players.length + 1

  const hostOnly = (cb: () => void) => {
    if (!me.isHost) {
      setError('Только ведущий')
      return
    }
    cb()
  }

  const emit = (event: string, data: any) => {
    socket.emit(event, data, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка')
    })
  }

  const sendPeek = () => {
    if (!peekSource || !peekReceiver || peekSource === peekReceiver) return
    hostOnly(() => {
      emit('host_action', {
        type: 'private_peek',
        payload: { sourceId: peekSource, receiverId: peekReceiver, key: peekKey }
      })
      setPeekSent(true)
    })
  }

  const peekPlayers = players.filter((p) => p.character !== null)

  const valueFor = (p: (typeof players)[number], key: keyof RevealedFlags) => {
    if (p.id === me.id) return charValue(pack, p.character, key as string)
    if (!p.character || !p.revealed[key]) return ''
    return charValue(pack, p.character, key as string)
  }

  const catalogKeys = new Set(['health', 'phobia', 'hobby', 'trait', 'bigInventory', 'backpack', 'fact'])

  const cellValue = (key: keyof RevealedFlags, value: string) => {
    if (value.length === 0 || !catalogKeys.has(key as string)) return value
    const items = resolveDescriptions(key as string, value, pack)
    if (items.length === 0) return value
    return <Tooltip content={items.map((i) => i.description).join('\n\n')}>{value}</Tooltip>
  }

  return (
    <div className="w-full">
      <header className="panel px-4 py-3 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-4">
        <div className="flex items-center gap-2">
          <span className="text-acid-500 mono font-bold">BUNKER</span>
          <span className="text-xs text-slate-500">
            панель ведущего · комната {code} · {me.name}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400 mono">
          <span>Живых: {alive.length}</span>
          <span>· Мест: {view.seats}</span>
          {view.finished && <span className="text-acid-400">· Игра завершена</span>}
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
            onClick={() => setTab('players')}
          >
            Игроки
          </button>
          <button
            className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
            onClick={() => setTab('vote')}
          >
            Голосование
          </button>
          <button
            className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
            onClick={() => setTab('edit')}
          >
            Редактирование
          </button>
          <button
            className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
            onClick={() => setTab('log')}
          >
            Журнал
          </button>
          <button
            className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
            onClick={() => setTab('prompts')}
          >
            Промпты
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mx-2 mb-3 flex items-start justify-between gap-3 p-3 rounded bg-alarm-500/10 border border-alarm-500/30 text-alarm-400 text-sm"
        >
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-xs underline shrink-0" aria-label="Закрыть">
            ×
          </button>
        </div>
      )}

      {tab === 'players' && (
        <div className="mx-2 md:mx-0 grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Игроки и карты</h2>
            <div className="space-y-3">
              {players.map((p) => {
                const ch = p.character
                return (
                  <div key={p.id} className="panel p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold ${p.isHost ? 'text-acid-400' : 'text-slate-200'} mono`}>
                          {p.name}
                        </span>
                        {p.isHost && (
                          <span className="text-[10px] text-acid-400 border border-acid-500/30 px-1.5 py-0 rounded">
                            ведущий
                          </span>
                        )}
                        {p.offline && <span className="text-[10px] text-slate-500">оффлайн</span>}
                        {pending.has(p.id) && (
                          <span className="text-[10px] text-alarm-400 border border-alarm-500/30 px-1.5 py-0 rounded">
                            кандидат
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-xs px-2 py-0.5 rounded ${p.status === 'alive' ? 'bg-green-900/30 text-acid-400 border border-acid-500/30' : 'bg-alarm-900/30 text-alarm-400 border border-alarm-500/30'}`}
                      >
                        {p.status === 'alive' ? 'жив' : 'исключён'}
                      </span>
                    </div>
                    {ch ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-1 text-xs">
                        {mainKeys.map((k) => (
                          <div key={k} className="flex gap-2">
                            <span className="w-24 shrink-0 text-slate-500 mono">{labels[k]}:</span>
                            <span className="text-slate-200 break-words">
                              {cellValue(k as keyof RevealedFlags, valueFor(p, k))}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-500 text-xs">персонаж не выдан</p>
                    )}
                    <p className="mt-1 text-[10px] text-slate-500">
                      Раскрыто: {revealedMainCount(p.revealed)}/{mainKeys.length}
                    </p>
                    {renderPlayerAbilities(pack, p, p.id === me.id)}
                    <div className="mt-3 pt-2 border-t border-slate-800/50 flex flex-wrap gap-2">
                      {p.status === 'alive' ? (
                        <button
                          className="flex-1 min-w-[120px] py-1.5 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400"
                          disabled={view.finished}
                          title={view.finished ? 'Сначала отмените финал' : undefined}
                          onClick={() => hostOnly(() => emit('manual_eliminate', { playerId: p.id }))}
                        >
                          Исключить
                        </button>
                      ) : (
                        <button
                          className="flex-1 min-w-[120px] py-1.5 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400"
                          disabled={view.finished}
                          title={view.finished ? 'Сначала отмените финал' : undefined}
                          onClick={() => hostOnly(() => emit('manual_return', { playerId: p.id }))}
                        >
                          Вернуть
                        </button>
                      )}
                    </div>
                    <div className="mt-3">
                      <label className="text-[10px] text-slate-500 block mb-1">Заметка ведущего</label>
                      <textarea
                        className="w-full h-16 bg-[#0b0f14] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-acid-500 text-[11px]"
                        value={noteDrafts[p.id] ?? p.hostNotes}
                        onChange={(e) => setNoteDrafts({ ...noteDrafts, [p.id]: e.target.value })}
                        onBlur={() => {
                          const val = noteDrafts[p.id] ?? p.hostNotes
                          if (val !== p.hostNotes) emit('save_note', { playerId: p.id, note: val })
                        }}
                      />
                      {p.notes ? (
                        <div className="mt-2 text-[10px] text-slate-400">
                          <span className="text-slate-500">Заметка игрока: </span>
                          {p.notes}
                        </div>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="lg:col-span-1 space-y-4">
            <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Управление игроками</h2>
            <div className="panel p-4 space-y-3">
              <p className="text-[11px] text-slate-400 mb-2">
                Живых: {alive.length} · Мест: {view.seats}
              </p>
              <div className="space-y-2">
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`w-full text-left px-3 py-2 rounded border ${manualTarget === p.id ? 'bg-acid-500/20 border-acid-500' : 'border-slate-800 bg-[#0b0f14]/40'}`}
                    onClick={() => setManualTarget(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              {manualTarget && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <p className="text-[11px] text-slate-400 mb-2">
                    Цель: {players.find((p) => p.id === manualTarget)?.name}
                  </p>
                  <button
                    className="w-full py-2 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400"
                    disabled={view.finished}
                    title={view.finished ? 'Сначала отмените финал' : undefined}
                    onClick={() => hostOnly(() => emit('manual_eliminate', { playerId: manualTarget }))}
                  >
                    Исключить вручную
                  </button>
                  <button
                    className="w-full py-2 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400"
                    onClick={() => setManualTarget(null)}
                  >
                    Отмена
                  </button>
                </div>
              )}
              <div className="panel p-4 space-y-3">
                <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Завершение партии</h3>
                {view.finished ? (
                  <>
                    <button
                      className="w-full py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                      onClick={() => hostOnly(() => emit('undo_finish', {}))}
                    >
                      Отменить финал
                    </button>
                    <button
                      className="w-full py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                      onClick={() => hostOnly(() => emit('host_action', { type: 'reset_to_lobby', payload: {} }))}
                    >
                      Новая игра с теми же игроками
                    </button>
                    <p className="text-[10px] text-slate-500">Доступно только после завершения игры</p>
                  </>
                ) : (
                  <>
                    <button
                      className={`w-full py-2 text-xs border rounded ${alive.length > view.seats ? 'border-slate-700 text-slate-500 disabled:opacity-50' : 'border-acid-500/50 text-acid-400 hover:bg-acid-500/20'}`}
                      disabled={alive.length > view.seats || view.finished}
                      title={alive.length > view.seats ? 'Финал доступен, когда живых не больше мест' : undefined}
                      onClick={() => hostOnly(() => emit('finish_game', {}))}
                    >
                      Завершить игру
                    </button>
                    <p className="text-[10px] text-slate-500">Доступно, когда живых не больше мест</p>
                  </>
                )}
              </div>
              <p className="text-[10px] text-slate-500">Выберите игрока, затем выполните действие.</p>
            </div>
            <div className="panel p-4 space-y-3">
              <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Катаклизм</h3>
              <p className="text-xs text-slate-300 mb-1">{view.catastrophe.name}</p>
              <p className="text-[11px] text-slate-500">{view.catastrophe.description}</p>
              <p className="text-[11px] text-slate-500">Поверхность опасна ещё: {view.catastrophe.stayDuration}</p>
              <h3 className="text-[11px] font-bold text-slate-400 uppercase mt-3 mb-2">Бункер</h3>
              <p className="text-xs text-slate-300">
                {view.bunker.location}, {view.bunker.year} г., {view.bunker.areaM2} м²
              </p>
              {locationDescription && <p className="text-xs text-slate-400">{locationDescription}</p>}
              <p className="text-xs text-slate-300">
                Мест: {view.bunker.bedrooms} · Еда: {view.bunker.foodNote}
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'vote' && (
        <div className="mx-2 md:mx-0">
          <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Голосование</h2>
          <div className="panel p-4 space-y-3 max-w-4xl">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {view.voting
                  ? 'Голосование активно'
                  : view.votedCount > 0
                    ? 'Голосование завершено'
                    : 'Голосование не запущено'}
              </p>
              <span className="text-[10px] text-slate-500">
                Голосов: {view.votedCount} из {view.eligibleVoters}
              </span>
            </div>
            {showVoteDetails && view.pendingElimination.length > 0 ? (
              <div className="space-y-1 rounded border border-acid-500/30 bg-acid-500/10 p-2">
                <p className="text-[10px] uppercase text-acid-400">Кандидаты</p>
                {view.pendingElimination.map((id) => {
                  const p = players.find((x) => x.id === id)
                  return (
                    <div key={id} className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">{p?.name ?? id}</span>
                      <span className="text-acid-400">{view.voteCounts[id] ?? 0} гол.</span>
                    </div>
                  )
                })}
              </div>
            ) : view.voting ? (
              <p className="text-xs text-slate-500">Итоги будут видны после завершения голосования.</p>
            ) : (
              <p className="text-xs text-slate-500">Кандидатов пока нет</p>
            )}
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {eligible.map((p) => {
                const voted = view.voters.includes(p.id)
                const target = p.voteTarget ? players.find((x) => x.id === p.voteTarget)?.name : null
                const voteEffect = p._voteBanned ? 'запрет' : p._voteWeight === 2 ? 'x2' : null
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between px-3 py-2 rounded border ${voted ? 'border-acid-500/50 bg-acid-500/10' : 'border-slate-800/50'}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-200">{p.name}</span>
                      {voteEffect && (
                        <span
                          className={`px-1.5 py-0 rounded text-[10px] ${voteEffect === 'запрет' ? 'bg-alarm-900/30 border border-alarm-500/30 text-alarm-400' : 'bg-acid-900/30 border border-acid-500/30 text-acid-400'}`}
                        >
                          {voteEffect}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {voted && <span className="text-[10px] text-acid-400 mono">голосовал</span>}
                      {showVoteDetails && target && <span className="text-[10px] text-slate-500">→ {target}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              {!view.voting ? (
                <button
                  className="flex-1 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                  onClick={() => hostOnly(() => emit('host_action', { type: 'start_voting', payload: {} }))}
                >
                  {view.votedCount > 0 ? 'Начать новый круг' : 'Начать голосование'}
                </button>
              ) : (
                <button
                  className="flex-1 py-2 text-xs border border-alarm-500/50 rounded text-alarm-400 hover:bg-alarm-500/20"
                  onClick={() => hostOnly(() => emit('host_action', { type: 'end_voting', payload: {} }))}
                >
                  Закончить голосование
                </button>
              )}
              {view.voting && (
                <button
                  className="flex-1 py-2 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
                  onClick={() => hostOnly(() => emit('clear_votes', {}))}
                >
                  Сбросить голоса
                </button>
              )}
              {!view.voting && view.votedCount > 0 && (
                <button
                  className="flex-1 py-2 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
                  onClick={() => hostOnly(() => emit('clear_votes', {}))}
                >
                  Очистить голосование
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Ведущий запускает и завершает голосование. Игроки голосуют только во время активного голосования.
            </p>
          </div>
        </div>
      )}

      {tab === 'edit' && (
        <div className="mx-2 md:mx-0 space-y-4">
          <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Редактирование (ведущий)</h2>
          <p className="text-[11px] text-slate-500">Изменяйте характеристики игроков вручную.</p>
          <p className="text-[10px] text-slate-600 mt-1">
            Возможность профессии вычисляется из профессии и стажа — редактируется опосредованно.
          </p>

          {/* Block 1: Случайная характеристика */}
          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Случайная характеристика</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                <button
                  key="all"
                  className={`px-2 py-1 rounded text-xs border ${randTarget === 'all' ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                  onClick={() => setRandTarget('all')}
                >
                  все
                </button>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${randTarget === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setRandTarget(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={randKey}
                  onChange={(e) => setRandKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {editGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.keys.map((k) => (
                        <option
                          key={k}
                          value={k}
                          disabled={isAttributeKey(k) && attrDisabled(k, targetPlayerOf(randTarget))}
                          title={attrTooltip(k)}
                        >
                          {editLabels[k]}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {isAttributeKey(randKey) && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Применить к:</span>
                    <select
                      value={String(randApplyTo)}
                      onChange={(e) => {
                        const v = e.target.value
                        setRandApplyTo(v === 'all' ? 'all' : (Number(v) as number))
                      }}
                      className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                    >
                      <option value="all">всем записям</option>
                      {(() => {
                        const p = targetPlayerOf(randTarget)
                        const n = p ? entryCountFor(randKey, p) : 0
                        return [...Array(n)].map((_, i) => (
                          <option key={i} value={String(i)}>
                            записи {i + 1}
                          </option>
                        ))
                      })()}
                    </select>
                  </div>
                )}
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!randTarget}
                  onClick={() =>
                    hostOnly(() =>
                      emit('host_action', {
                        type: 'randomize_characteristic',
                        payload: { playerId: randTarget!, key: randKey, entryIndex: randApplyTo }
                      })
                    )
                  }
                >
                  Рандомизировать
                </button>
              </div>
            </div>
          </div>

          {/* Block 2: Добавить случайно */}
          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Добавить случайно</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${addRandTarget === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setAddRandTarget(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={addRandKey}
                  onChange={(e) => setAddRandKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {addRemoveKeys.map((k) => (
                    <option key={k} value={k}>
                      {addRemoveLabel(k)}
                    </option>
                  ))}
                </select>
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!addRandTarget}
                  onClick={() =>
                    hostOnly(() =>
                      emit('host_action', {
                        type: 'add_characteristic',
                        payload: { playerId: addRandTarget!, key: addRandKey, random: true }
                      })
                    )
                  }
                >
                  Добавить
                </button>
              </div>
            </div>
          </div>

          {/* Block 3: Добавить текстом */}
          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Добавить текстом</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${addTextTarget === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setAddTextTarget(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={addTextKey}
                  onChange={(e) => setAddTextKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {addRemoveKeys.map((k) => (
                    <option key={k} value={k}>
                      {addRemoveLabel(k)}
                    </option>
                  ))}
                </select>
                {renderValueField(pack, addTextKey, addTextValue, setAddTextValue, 'текст', addPartValues, setAddPart)}
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!addTextTarget}
                  onClick={() =>
                    hostOnly(() => {
                      emit('host_action', {
                        type: 'add_characteristic',
                        payload: { playerId: addTextTarget!, key: addTextKey, value: addTextValue }
                      })
                      setAddTextValue('')
                      setAddPartValues({})
                    })
                  }
                >
                  Добавить
                </button>
              </div>
              <p className="text-[10px] text-slate-600">
                Форматы: профессия — «Название», «Название (метка)», «Название (месяцы)»; здоровье — «Диагноз» или
                «Диагноз (степень)»
              </p>
            </div>
          </div>

          {/* Block 4: Установить / Заменить */}
          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Установить / Заменить</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${setTarget === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setSetTarget(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={setKey}
                  onChange={(e) => setSetKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {editGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.keys.map((k) => (
                        <option
                          key={k}
                          value={k}
                          disabled={isAttributeKey(k) && attrDisabled(k, targetPlayerOf(setTarget))}
                          title={attrTooltip(k)}
                        >
                          {editLabels[k]}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {renderValueField(pack, setKey, setValue, setSetValue, 'значение', setPartValues, setSetPart)}
                {attributeKeys.includes(setKey) && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Применить к:</span>
                    <select
                      value={String(setApplyTo)}
                      onChange={(e) => {
                        const v = e.target.value
                        setSetApplyTo(v === 'all' ? 'all' : (Number(v) as number))
                      }}
                      className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                    >
                      <option value="all">всем записям</option>
                      {(() => {
                        const p = players.find((x) => x.id === setTarget)
                        const n = p ? entryCountFor(setKey, p) : 0
                        return [...Array(n)].map((_, i) => (
                          <option key={i} value={String(i)}>
                            записи {i + 1}
                          </option>
                        ))
                      })()}
                    </select>
                  </div>
                )}
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!setTarget}
                  onClick={() =>
                    hostOnly(() => {
                      emit('host_action', {
                        type: 'set_characteristic',
                        payload: { playerId: setTarget!, key: setKey, value: setValue, entryIndex: setApplyTo }
                      })
                      setSetValue('')
                      setSetPartValues({})
                    })
                  }
                >
                  Установить
                </button>
              </div>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">
              Обмен характеристикой между игроками
            </h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок А:</span>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${swapA === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setSwapA(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок Б:</span>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${swapB === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setSwapB(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={swapKey}
                  onChange={(e) => setSwapKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {editGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.keys.map((k) => (
                        <option
                          key={k}
                          value={k}
                          disabled={
                            isAttributeKey(k) &&
                            (attrDisabled(k, targetPlayerOf(swapA)) || attrDisabled(k, targetPlayerOf(swapB)))
                          }
                          title={attrTooltip(k)}
                        >
                          {editLabels[k]}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!swapA || !swapB || swapA === swapB}
                  onClick={() =>
                    hostOnly(() =>
                      emit('host_action', {
                        type: 'swap_characteristic',
                        payload: { playerIdA: swapA!, playerIdB: swapB!, key: swapKey }
                      })
                    )
                  }
                >
                  Обменять
                </button>
              </div>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Тайный просмотр</h3>
            <p className="text-[11px] text-slate-500">
              Значение увидит только Игрок Б, временно. Жетон поддержки: повторите передачу для второго ключа и спишите
              жетон.
            </p>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок А (источник):</span>
                {peekPlayers.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${peekSource === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setPeekSource(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={peekKey}
                  onChange={(e) => setPeekKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {REVEAL_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {labels[k] ?? k}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок Б (получатель):</span>
                {peekPlayers.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${peekReceiver === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setPeekReceiver(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!peekSource || !peekReceiver || peekSource === peekReceiver}
                  onClick={sendPeek}
                >
                  Показать
                </button>
                {peekSent && <span className="text-[11px] text-acid-400">Отправлено</span>}
              </div>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Удаление значения характеристики</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => (
                  <button
                    key={p.id}
                    className={`px-2 py-1 rounded text-xs border ${removeTarget === p.id ? 'bg-acid-50/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                    onClick={() => setRemoveTarget(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select
                  value={removeKey}
                  onChange={(e) => setRemoveKey(e.target.value)}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  {addRemoveKeys.map((k) => (
                    <option key={k} value={k}>
                      {addRemoveLabel(k)}
                    </option>
                  ))}
                </select>
              </div>
              {removeTarget && (
                <div className="mt-2 space-y-1">
                  <p className="text-[10px] text-slate-400 mb-1">Текущие значения:</p>
                  {(() => {
                    const p = players.find((x) => x.id === removeTarget)
                    if (!p || !p.character) return <p className="text-[10px] text-slate-500">персонаж не выдан</p>
                    const isSelf = p.id === me.id
                    const revealed = isSelf || Boolean(p.revealed?.[removeKey as any])
                    const sc = (p.character as any).slotCounts || {}
                    const isMulti = addRemoveKeys.includes(removeKey)
                    const hiddenSlots = (label: string, n: number) => {
                      const count = Math.max(0, Math.min(Number(n) || 0, 50))
                      if (count === 0) return <p className="text-[10px] text-slate-500">нет значений</p>
                      return (
                        <div className="flex flex-wrap gap-1">
                          {[...Array(count)].map((_, i) => (
                            <span
                              key={i}
                              className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-600/50 bg-slate-800/30 text-slate-200 text-[10px]"
                            >
                              <span>
                                {label} {i + 1}
                              </span>
                              <button
                                onClick={() =>
                                  hostOnly(() =>
                                    emit('host_action', {
                                      type: 'remove_characteristic_value',
                                      payload: { playerId: removeTarget!, key: removeKey, value: i }
                                    })
                                  )
                                }
                                className="text-slate-400 hover:text-acid-400 p-0.5"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )
                    }
                    const renderParts = (val: string) => {
                      if (!val) return <p className="text-[10px] text-slate-500">нет значений</p>
                      const parts = val.split(', ').filter(Boolean)
                      return (
                        <div className="flex flex-wrap gap-1">
                          {parts.map((part: string) => (
                            <span
                              key={part}
                              className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-600/50 bg-slate-800/30 text-slate-200 text-[10px]"
                            >
                              <span>{part}</span>
                              <button
                                onClick={() =>
                                  hostOnly(() =>
                                    emit('host_action', {
                                      type: 'remove_characteristic_value',
                                      payload: { playerId: removeTarget!, key: removeKey, value: part }
                                    })
                                  )
                                }
                                className="text-slate-400 hover:text-acid-400 p-0.5"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )
                    }
                    if (removeKey === 'profession') {
                      if (revealed) {
                        const entries = (isSelf ? p.character.professions : (p.character as any).profession) || []
                        const val = entries
                          .map((e: any) => {
                            const prof = pack ? pack.professions.find((x) => x.id === e.professionId) : undefined
                            return `${prof?.name ?? e.professionId} (${experienceLabel(e.experienceMonths)})`
                          })
                          .join(', ')
                        return renderParts(val)
                      }
                      return hiddenSlots('Профессия', sc.profession)
                    }
                    if (revealed) return renderParts(formatRemovalValue(p.character, removeKey))
                    if (isMulti) return hiddenSlots(addRemoveLabel(removeKey) ?? removeKey, sc[removeKey])
                    return <p className="text-[10px] text-slate-500">скрыто</p>
                  })()}
                </div>
              )}
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Голосование</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => {
                  const voteEffect = p._voteBanned ? 'запрет' : p._voteWeight === 2 ? 'x2' : null
                  return (
                    <button
                      key={p.id}
                      className={`px-2 py-1 rounded text-xs border ${voteVoter === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                      onClick={() => setVoteVoter(p.id)}
                    >
                      {p.name}
                      {voteEffect && (
                        <span
                          className={`px-1.5 py-0 rounded text-[10px] ${voteEffect === 'запрет' ? 'bg-alarm-900/30 border border-alarm-500/30 text-alarm-400' : 'bg-acid-900/30 border border-acid-500/30 text-acid-400'}`}
                        >
                          {voteEffect}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Действие:</span>
                <select
                  value={voteAction}
                  onChange={(e) => setVoteAction(e.target.value as 'x2' | 'ban' | 'reset')}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  <option value="x2">Голос x2</option>
                  <option value="ban">Запрет голосования</option>
                  <option value="reset">Сбросить эффект</option>
                </select>
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!voteVoter}
                  onClick={() => {
                    if (voteAction === 'x2')
                      hostOnly(() => emit('host_action', { type: 'vote_x2', payload: { voterId: voteVoter! } }))
                    else if (voteAction === 'ban')
                      hostOnly(() => emit('host_action', { type: 'vote_ban', payload: { voterId: voteVoter! } }))
                    else hostOnly(() => emit('host_action', { type: 'vote_reset', payload: { voterId: voteVoter! } }))
                  }}
                >
                  Применить
                </button>
                {!view.voting && view.votedCount > 0 && (
                  <button
                    className="ml-2 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                    onClick={() => hostOnly(() => emit('host_action', { type: 'clear_votes', payload: {} }))}
                  >
                    Очистить голосование
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">Эффект сбрасывается после завершения голосования.</p>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Поддержка</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => {
                  const token = p._supportToken || 0
                  return (
                    <button
                      key={p.id}
                      className={`px-2 py-1 rounded text-xs border ${supportPlayer === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`}
                      onClick={() => setSupportPlayer(p.id)}
                    >
                      {p.name}
                      {token > 0 && <span className="ml-1 text-[10px] text-acid-400">×{token}</span>}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Действие:</span>
                <select
                  value={supportAction}
                  onChange={(e) => setSupportAction(e.target.value as 'give' | 'give2' | 'reset')}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  <option value="give">Выдать жетон</option>
                  <option value="give2">Выдать усиленный ×2</option>
                  <option value="reset">Списать</option>
                </select>
                <button
                  className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50"
                  disabled={!supportPlayer}
                  onClick={() =>
                    hostOnly(() =>
                      emit('host_action', {
                        type: 'set_support',
                        payload: {
                          playerId: supportPlayer!,
                          value: supportAction === 'give' ? 1 : supportAction === 'give2' ? 2 : 0
                        }
                      })
                    )
                  }
                >
                  Применить
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Общий жетон:</span>
                <button
                  className="py-1 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                  onClick={() =>
                    hostOnly(() =>
                      emit('host_action', { type: 'set_support', payload: { playerId: 'group', value: 1 } })
                    )
                  }
                >
                  Выдать
                </button>
                <button
                  className="py-1 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                  onClick={() =>
                    hostOnly(() =>
                      emit('host_action', { type: 'set_support', payload: { playerId: 'group', value: 0 } })
                    )
                  }
                >
                  Списать
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Жетон усиливает следующий применённый эффект способности: +1 (×2: +2) ступень, цель или предмет — по
                смыслу. Одноразовый, списывает ведущий. Личный расходуется раньше общего.
              </p>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Бункер</h3>
            {view.groupSupportToken && (
              <p data-testid="group-support" className="text-xs text-acid-400 mb-2">
                Общий жетон поддержки активен
              </p>
            )}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Поле:</span>
                <select
                  value={bunkerField}
                  onChange={(e) => {
                    setBunkerField(e.target.value)
                    setBunkerValue(String((view.bunker as any)[e.target.value] ?? ''))
                  }}
                  className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                >
                  <option value="location">Местоположение</option>
                  <option value="year">Год</option>
                  <option value="areaM2">Площадь (м²)</option>
                  <option value="bedrooms">Комнат</option>
                  <option value="stayDuration">Автономность бункера</option>
                  <option value="foodNote">Запись о еде</option>
                </select>
                <input
                  value={bunkerValue}
                  onChange={(e) => setBunkerValue(e.target.value)}
                  className="flex-1 bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
                  placeholder="значение"
                />
              </div>
              <button
                className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                onClick={() =>
                  hostOnly(() =>
                    emit('host_action', { type: 'edit_bunker', payload: { field: bunkerField, value: bunkerValue } })
                  )
                }
              >
                Сохранить поле бункера
              </button>
            </div>
          </div>
          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Места в бункере</h3>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min={2}
                max={seatsMax}
                value={seatsDraft}
                placeholder="авто"
                disabled={view.finished}
                onChange={(e) => {
                  const next = e.target.value
                  if (next === '') {
                    setSeatsDraft('')
                    return
                  }
                  const parsed = Number(next)
                  if (Number.isFinite(parsed) && parsed > seatsMax) {
                    setSeatsDraft(String(seatsMax))
                    return
                  }
                  setSeatsDraft(next)
                }}
                onBlur={() => {
                  const trimmed = seatsDraft.trim()
                  const value = trimmed === '' ? null : Number(trimmed)
                  hostOnly(() => emit('host_action', { type: 'set_seats', payload: { value } }))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    const trimmed = seatsDraft.trim()
                    const value = trimmed === '' ? null : Number(trimmed)
                    hostOnly(() => emit('host_action', { type: 'set_seats', payload: { value } }))
                  }
                }}
                className="w-20 px-2 py-1 bg-[#0b0f14] border border-slate-700 rounded text-acid-400 mono"
              />
              <button
                disabled={view.finished}
                onClick={() => {
                  hostOnly(() => emit('host_action', { type: 'set_seats', payload: { value: null } }))
                  setSeatsDraft('')
                }}
                className="px-2 py-1 text-xs border border-slate-600 rounded text-slate-300"
              >
                Авто
              </button>
            </div>
            <p className="text-[11px] text-slate-500">Пусто — авто. От 2 до {seatsMax}.</p>
          </div>
        </div>
      )}

      {tab === 'log' && (
        <div className="mx-2 md:mx-0 space-y-4">
          <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Журнал событий</h2>
          <div className="panel p-4 h-[400px] overflow-y-auto space-y-1">
            {view.log
              .slice()
              .reverse()
              .map((e) => (
                <div key={`${e.t}-${e.action}`} className="text-[11px] flex gap-2">
                  <span className="text-slate-600 mono w-20">{new Date(e.t).toLocaleTimeString('ru-RU')}</span>
                  <span className="text-slate-400">{e.actorName ?? 'система'}</span>
                  <span className="text-slate-300">{e.action}</span>
                  <span className="text-slate-500">{e.details}</span>
                </div>
              ))}
          </div>
          <div className="flex gap-2">
            <button
              className="px-4 py-2 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
              onClick={() => {
                const text = view.log
                  .map(
                    (e) =>
                      `[${new Date(e.t).toLocaleString('ru-RU')}] ${e.actorName ?? 'система'}: ${e.action} — ${e.details}`
                  )
                  .join('\n')
                const blob = new Blob([text], { type: 'text/plain' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = `bunker_log_${code}.txt`
                a.click()
                URL.revokeObjectURL(url)
              }}
            >
              Экспорт в текст
            </button>
          </div>
        </div>
      )}

      {tab === 'prompts' && <PromptsTab view={view} socket={socket} />}
    </div>
  )
}
