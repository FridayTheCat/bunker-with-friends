import { useState, useEffect } from 'react'
import type { PlayerView, RevealedFlags } from '@bunker/shared'
import { characterTextValue, experienceLabel, parseHealthString, PROFESSIONS } from '@bunker/shared'
import SessionGate from '../components/SessionGate'
import { useSocket } from '../hooks/useSocket'

type HostTab = 'players' | 'vote' | 'edit' | 'log'

const keys: (keyof RevealedFlags)[] = [
  'gender', 'age', 'orientation', 'trait', 'profession', 'health', 'hobby', 'phobia', 'bigInventory', 'backpack', 'fact', 'specialCard', 'specialCard2'
]

const labels: Record<string, string> = {
  gender: 'Пол', age: 'Возраст / Рост', orientation: 'Ориентация', trait: 'Черта', profession: 'Профессия',
  health: 'Здоровье', hobby: 'Хобби', phobia: 'Фобия', bigInventory: 'Крупный инвентарь',
  backpack: 'Рюкзак', fact: 'Доп. сведение', specialCard: 'Спец. возможность', specialCard2: 'Спец. возможность 2', professionAbility: 'Возможность профессии',
  'стаж': 'Стаж', 'степень болезни': 'Степень болезни', 'степень фобии': 'Степень фобии', 'телосложение': 'Телосложение', 'рост': 'Рост'
}

const editKeys: string[] = [
  'gender', 'age', 'orientation', 'trait', 'profession', 'health', 'телосложение', 'рост', 'hobby', 'phobia', 'bigInventory', 'backpack', 'fact', 'specialCard', 'specialCard2',
  'стаж', 'степень болезни', 'степень фобии'
]
const customKeys: string[] = editKeys.filter((k) => k !== 'gender' && k !== 'age' && k !== 'specialCard' && k !== 'specialCard2' && k !== 'professionAbility')
const addKeys: string[] = customKeys.filter((k) => k !== 'стаж' && k !== 'степень болезни' && k !== 'степень фобии')
const removeKeys: string[] = customKeys

const charValue = (ch: any, key: string) => (ch ? characterTextValue(ch, key) : '—')
const revealedCount = (flags: RevealedFlags) => keys.filter((k) => flags[k]).length

const formatRemovalValue = (ch: any, key: string): string => {
  if (!ch) return ''
  switch (key) {
    case 'hobby': return typeof ch.hobby === 'string' ? ch.hobby : (ch.hobby ? `${ch.hobby.name} (${ch.hobby.level})` : '')
    case 'phobia': return typeof ch.phobia === 'string' ? ch.phobia : (ch.phobia ? `${ch.phobia.name} (${ch.phobia.degree})` : '')
    case 'health': return parseHealthString(ch.health ?? '').diagnoses
    case 'телосложение': return parseHealthString(ch.health ?? '').bodyBuild ?? ''
    case 'стаж': return ch.experienceMonths != null ? experienceLabel(ch.experienceMonths) : ''
    case 'рост': return ch.height > 0 ? `${ch.height} см` : '—'
    case 'степень болезни': return ch.healthSeverity ?? ''
    case 'степень фобии': {
      const p = typeof ch.phobia === 'string' ? ch.phobia : (ch.phobia ? `${ch.phobia.name} (${ch.phobia.degree})` : '')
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
      <SessionGate code={code} title="Панель ведущего" subtitle={`Код комнаты: ${code ?? '—'}`} submitLabel="Войти как ведущий">
        {(view) => <HostPanel view={view} code={code ?? '—'} />}
      </SessionGate>
    </div>
  )
}

export function HostPanel({ view, code }: { view: PlayerView; code: string }) {
  const socket = useSocket()
  const [tab, setTab] = useState<HostTab>('players')
  const [error, setError] = useState('')
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [manualTarget, setManualTarget] = useState<string | null>(null)
  const [editTarget, setEditTarget] = useState<string | null>(null)
  const [editKey, setEditKey] = useState<string>('profession')
  const [randomizeKey, setRandomizeKey] = useState<string>('profession')
  const [editRandomAll, setEditRandomAll] = useState(false)
  const [editValue, setEditValue] = useState('')
  const [editCustom, setEditCustom] = useState(false)
  const [swapA, setSwapA] = useState<string | null>(null)
  const [swapB, setSwapB] = useState<string | null>(null)
  const [swapKey, setSwapKey] = useState<string>('profession')
  const [voteVoter, setVoteVoter] = useState<string | null>(null)
  const [voteAction, setVoteAction] = useState<'x2' | 'ban' | 'reset'>('x2')
  const [bunkerField, setBunkerField] = useState<string>('location')
  const [bunkerValue, setBunkerValue] = useState('')
  const [removeTarget, setRemoveTarget] = useState<string | null>(null)
  const [removeKey, setRemoveKey] = useState<string>('trait')

  useEffect(() => {
    const onError = (e: { message?: string }) => setError(e.message ?? 'Ошибка')
    socket.on('error', onError)
    return () => { socket.off('error', onError) }
  }, [socket])

  useEffect(() => {
    setBunkerValue(String((view.bunker as any)[bunkerField] ?? ''))
  }, [view, bunkerField])

  const me = view.me
  const playersByOrder = new Map<string, typeof me | (typeof view.players)[number]>();
  playersByOrder.set(me.id, me);
  for (const p of view.players) playersByOrder.set(p.id, p);
  const players = (view.playerOrder.length > 0 ? view.playerOrder : []).map((id) => playersByOrder.get(id)).filter(Boolean) as typeof view.players;
  if (players.length === 0 && me) players.push(me)
  const alive = players.filter((p) => p.status === 'alive')
  const eligible = players.filter((p) => p.status === 'alive' && !p._voteBanned)
  const pending = new Set(view.pendingElimination)

  const hostOnly = (cb: () => void) => {
    if (!me.isHost) { setError('Только ведущий'); return }
    cb()
  }

  const emit = (event: string, data: any) => {
    socket.emit(event, data, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка')
    })
  }

  const valueFor = (p: (typeof players)[number], key: keyof RevealedFlags) => {
    if (p.id === me.id) return charValue(p.character, key)
    if (!p.character || !p.revealed[key]) return ''
    return charValue(p.character, key)
  }

  return (
    <div className="w-full">
      <header className="panel px-4 py-3 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-4">
        <div className="flex items-center gap-2">
          <span className="text-acid-500 mono font-bold">BUNKER</span>
          <span className="text-xs text-slate-500">панель ведущего · комната {code} · {me.name}</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400 mono">
          <span>Живых: {alive.length}</span>
          <span>· Мест: {view.seats}</span>
          {view.finished && <span className="text-acid-400">· Игра завершена</span>}
        </div>
        <div className="flex flex-wrap gap-1">
          <button className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => setTab('players')}>Игроки</button>
          <button className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => setTab('vote')}>Голосование</button>
          <button className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => setTab('edit')}>Редактирование</button>
          <button className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => setTab('log')}>Журнал</button>
        </div>
      </header>

      {error && <div className="mx-2 mb-3 p-3 rounded bg-alarm-500/10 border border-alarm-500/30 text-alarm-400 text-sm">{error}</div>}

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
                        <span className={`font-bold ${p.isHost ? 'text-acid-400' : 'text-slate-200'} mono`}>{p.name}</span>
                        {p.isHost && <span className="text-[10px] text-acid-400 border border-acid-500/30 px-1.5 py-0 rounded">ведущий</span>}
                        {p.offline && <span className="text-[10px] text-slate-500">оффлайн</span>}
                        {pending.has(p.id) && <span className="text-[10px] text-alarm-400 border border-alarm-500/30 px-1.5 py-0 rounded">кандидат</span>}
                      </div>
                      <span className={`text-xs px-2 py-0.5 rounded ${p.status === 'alive' ? 'bg-green-900/30 text-acid-400 border border-acid-500/30' : 'bg-alarm-900/30 text-alarm-400 border border-alarm-500/30'}`}>
                        {p.status === 'alive' ? 'жив' : 'исключён'}
                      </span>
                    </div>
                    {ch ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-1 text-xs">
                        {keys.map((k) => (
                          <div key={k} className="flex gap-2">
                            <span className="w-24 shrink-0 text-slate-500 mono">{labels[k]}:</span>
                            <span className="text-slate-200 break-words">{valueFor(p, k)}</span>
                          </div>
                        ))}
                      </div>
                    ) : <p className="text-slate-500 text-xs">персонаж не выдан</p>}
                    <p className="mt-1 text-[10px] text-slate-500">Раскрыто: {revealedCount(p.revealed)}/{keys.length}</p>
                    <div className="mt-3 pt-2 border-t border-slate-800/50 flex flex-wrap gap-2">
                      {p.status === 'alive' ? (
                        <button className="flex-1 min-w-[120px] py-1.5 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400" onClick={() => hostOnly(() => emit('manual_eliminate', { playerId: p.id }))}>Исключить</button>
                      ) : (
                        <button className="flex-1 min-w-[120px] py-1.5 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400" onClick={() => hostOnly(() => emit('manual_return', { playerId: p.id }))}>Вернуть</button>
                      )}
                    </div>
                    <div className="mt-3">
                      <label className="text-[10px] text-slate-500 block mb-1">Заметка</label>
                      <textarea
                        className="w-full h-16 bg-[#0b0f14] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-acid-500 text-[11px]"
                        value={noteDrafts[p.id] ?? p.notes}
                        onChange={(e) => setNoteDrafts({ ...noteDrafts, [p.id]: e.target.value })}
                        onBlur={() => {
                          const val = noteDrafts[p.id] ?? p.notes
                          if (val !== p.notes) emit('save_note', { playerId: p.id, note: val })
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="lg:col-span-1 space-y-4">
            <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Управление игроками</h2>
            <div className="panel p-4 space-y-3">
              <p className="text-[11px] text-slate-400 mb-2">Живых: {alive.length} · Мест: {view.seats}</p>
              <div className="space-y-2">
                {alive.map((p) => (
                  <button key={p.id} className={`w-full text-left px-3 py-2 rounded border ${manualTarget === p.id ? 'bg-acid-500/20 border-acid-500' : 'border-slate-800 bg-[#0b0f14]/40'}`} onClick={() => setManualTarget(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              {manualTarget && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <p className="text-[11px] text-slate-400 mb-2">Цель: {players.find((p) => p.id === manualTarget)?.name}</p>
                  <button className="w-full py-2 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400" onClick={() => hostOnly(() => emit('manual_eliminate', { playerId: manualTarget }))}>Исключить вручную</button>
                  <button className="w-full py-2 text-xs border border-slate-700 rounded text-slate-300 hover:border-slate-400" onClick={() => setManualTarget(null)}>Отмена</button>
                </div>
              )}
              <p className="text-[10px] text-slate-500">Выберите игрока, затем выполните действие.</p>
            </div>
            <div className="panel p-4 space-y-3">
              <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Катаклизм</h3>
              <p className="text-xs text-slate-300 mb-1">{view.catastrophe.name}</p>
              <p className="text-[11px] text-slate-500">{view.catastrophe.description}</p>
              <p className="text-[11px] text-slate-500">Поверхность опасна ещё: {view.catastrophe.stayDuration}</p>
              <h3 className="text-[11px] font-bold text-slate-400 uppercase mt-3 mb-2">Бункер</h3>
              <p className="text-xs text-slate-300">{view.bunker.location}, {view.bunker.year} г., {view.bunker.areaM2} м²</p>
              <p className="text-xs text-slate-300">Мест: {view.bunker.bedrooms} · Еда: {view.bunker.foodNote}</p>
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
                {view.voting ? 'Голосование активно' : view.votedCount > 0 ? 'Голосование завершено' : 'Голосование не запущено'}
              </p>
              <span className="text-[10px] text-slate-500">Голосов: {view.votedCount} из {view.eligibleVoters}</span>
            </div>
            {view.pendingElimination.length > 0 ? (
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
            ) : (
              <p className="text-xs text-slate-500">Кандидатов пока нет</p>
            )}
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {eligible.map((p) => {
                const voted = view.voters.includes(p.id)
                const target = p.voteTarget ? players.find((x) => x.id === p.voteTarget)?.name : null
                const voteEffect = p._voteBanned ? 'запрет' : p._voteWeight === 2 ? 'x2' : null
                return (
                  <div key={p.id} className={`flex items-center justify-between px-3 py-2 rounded border ${voted ? 'border-acid-500/50 bg-acid-500/10' : 'border-slate-800/50'}`}>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-200">{p.name}</span>
                      {voteEffect && <span className={`px-1.5 py-0 rounded text-[10px] ${voteEffect === 'запрет' ? 'bg-alarm-900/30 border border-alarm-500/30 text-alarm-400' : 'bg-acid-900/30 border border-acid-500/30 text-acid-400'}`}>{voteEffect}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      {voted && <span className="text-[10px] text-acid-400 mono">голосовал</span>}
                      {target && <span className="text-[10px] text-slate-500">→ {target}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              {!view.voting ? (
                <button className="flex-1 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20" onClick={() => hostOnly(() => emit('host_action', { type: 'start_voting', payload: {} }))}>
                  {view.votedCount > 0 ? 'Начать новый круг' : 'Начать голосование'}
                </button>
              ) : (
                <button className="flex-1 py-2 text-xs border border-alarm-500/50 rounded text-alarm-400 hover:bg-alarm-500/20" onClick={() => hostOnly(() => emit('host_action', { type: 'end_voting', payload: {} }))}>
                  Закончить голосование
                </button>
              )}
              {view.voting && (
                <button className="flex-1 py-2 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => hostOnly(() => emit('clear_votes', {}))}>
                  Сбросить голоса
                </button>
              )}
              {!view.voting && view.votedCount > 0 && (
                <button className="flex-1 py-2 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => hostOnly(() => emit('clear_votes', {}))}>
                  Очистить голосование
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">Ведущий запускает и завершает голосование. Игроки голосуют только во время активного голосования.</p>
          </div>
        </div>
      )}

      {tab === 'edit' && (
        <div className="mx-2 md:mx-0 space-y-4">
          <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Редактирование (ведущий)</h2>
          <p className="text-[11px] text-slate-500">Изменяйте что угодно вручную — характеристики игроков, голосование, бункер.</p>
          <p className="text-[10px] text-slate-600 mt-1">Возможность профессии вычисляется из профессии и стажа — редактируется опосредованно.</p>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Случайная характеристика игрока</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                <button key="all" className={`px-2 py-1 rounded text-xs border ${editTarget === 'all' ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setEditTarget('all')}>
                  все
                </button>
                {alive.map((p) => (
                  <button key={p.id} className={`px-2 py-1 rounded text-xs border ${editTarget === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setEditTarget(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select value={randomizeKey} onChange={(e) => setRandomizeKey(e.target.value)} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500">
                  {editKeys.map((k) => <option key={k} value={k}>{labels[k]}</option>)}
                </select>
                <button className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50" disabled={!editTarget} onClick={() => hostOnly(() => emit('host_action', { type: 'randomize_characteristic', payload: { playerId: editTarget!, key: randomizeKey } }))}>
                  Сделать случайной
                </button>
              </div>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Добавить характеристику (случайно / текст)</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => (
                  <button key={p.id} className={`px-2 py-1 rounded text-xs border ${editTarget === p.id ? 'bg-acid-50/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setEditTarget(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select value={editKey} onChange={(e) => setEditKey(e.target.value)} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500">
                  {addKeys.map((k) => <option key={k} value={k}>{labels[k]}</option>)}
                </select>
                <label className="flex items-center gap-1 text-xs text-slate-400 cursor-pointer">
                  <input type="checkbox" checked={editCustom} onChange={(e) => setEditCustom(e.target.checked)} className="accent-acid-500" /> текстом
                </label>
                {editCustom ? (
                  <input value={editValue} onChange={(e) => setEditValue(e.target.value)} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500 w-32" placeholder="текст" />
                ) : null}
              </div>
              <button className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50" disabled={!editTarget} onClick={() => hostOnly(() => emit('host_action', { type: 'set_characteristic', payload: { playerId: editTarget!, key: editKey, value: editValue, random: !editCustom } }))}>
                Применить
              </button>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Обмен характеристикой между игроками</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок А:</span>
                {alive.map((p) => (
                  <button key={p.id} className={`px-2 py-1 rounded text-xs border ${swapA === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setSwapA(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок Б:</span>
                {alive.map((p) => (
                  <button key={p.id} className={`px-2 py-1 rounded text-xs border ${swapB === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setSwapB(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select value={swapKey} onChange={(e) => setSwapKey(e.target.value)} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500">
                  {editKeys.map((k) => <option key={k} value={k}>{labels[k]}</option>)}
                </select>
                <button className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50" disabled={!swapA || !swapB || swapA === swapB} onClick={() => hostOnly(() => emit('host_action', { type: 'swap_characteristic', payload: { playerIdA: swapA!, playerIdB: swapB!, key: swapKey } }))}>
                  Обменять
                </button>
              </div>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Удаление характеристики</h3>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Игрок:</span>
                {alive.map((p) => (
                  <button key={p.id} className={`px-2 py-1 rounded text-xs border ${removeTarget === p.id ? 'bg-acid-50/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setRemoveTarget(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Характеристика:</span>
                <select value={removeKey} onChange={(e) => setRemoveKey(e.target.value)} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500">
                  {removeKeys.map((k) => <option key={k} value={k}>{labels[k]}</option>)}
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
                    const hc = (p.character as any).hiddenCounts || {}
                    const multiKeys: string[] = ['profession', 'hobby', 'phobia', 'health', 'trait', 'bigInventory', 'backpack', 'fact']
                    const isMulti = multiKeys.includes(removeKey)
                    const hiddenSlots = (label: string, n: number) => {
                      const count = Math.max(0, Math.min(Number(n) || 0, 50))
                      if (count === 0) return <p className="text-[10px] text-slate-500">нет значений</p>
                      return (
                        <div className="flex flex-wrap gap-1">
                          {[...Array(count)].map((_, i) => (
                            <span key={i} className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-600/50 bg-slate-800/30 text-slate-200 text-[10px]">
                              <span>{label} {i + 1}</span>
                              <button onClick={() => hostOnly(() => emit('host_action', { type: 'remove_characteristic_value', payload: { playerId: removeTarget!, key: removeKey, value: i } }))} className="text-slate-400 hover:text-acid-400 p-0.5">×</button>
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
                            <span key={part} className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-600/50 bg-slate-800/30 text-slate-200 text-[10px]">
                              <span>{part}</span>
                              <button onClick={() => hostOnly(() => emit('host_action', { type: 'remove_characteristic_value', payload: { playerId: removeTarget!, key: removeKey, value: part } }))} className="text-slate-400 hover:text-acid-400 p-0.5">×</button>
                            </span>
                          ))}
                        </div>
                      )
                    }
                    if (removeKey === 'profession') {
                      const entries = p.character.professions || []
                      if (revealed) {
                        const val = entries.map((e: any) => {
                          const prof = (PROFESSIONS as any)?.find?.((x: any) => x.id === e.professionId)
                          return `${prof?.name ?? e.professionId} (${experienceLabel(e.experienceMonths)})`
                        }).join(', ')
                        return renderParts(val)
                      }
                      return hiddenSlots('Профессия', hc.profession)
                    }
                    if (revealed) return renderParts(formatRemovalValue(p.character, removeKey))
                    if (isMulti) return hiddenSlots(labels[removeKey] ?? removeKey, hc[removeKey])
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
                {eligible.map((p) => (
                  <button key={p.id} className={`px-2 py-1 rounded text-xs border ${voteVoter === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'border-slate-800 text-slate-200 hover:border-slate-600'}`} onClick={() => setVoteVoter(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Действие:</span>
                <select value={voteAction} onChange={(e) => setVoteAction(e.target.value)} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500">
                  <option value="x2">Голос x2</option>
                  <option value="ban">Запрет голосования</option>
                  <option value="reset">Сбросить эффект</option>
                </select>
                <button className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20 disabled:opacity-50" disabled={!voteVoter} onClick={() => {
                  if (voteAction === 'x2') hostOnly(() => emit('host_action', { type: 'vote_x2', payload: { voterId: voteVoter! } }))
                  else if (voteAction === 'ban') hostOnly(() => emit('host_action', { type: 'vote_ban', payload: { voterId: voteVoter! } }))
                  else hostOnly(() => emit('host_action', { type: 'vote_reset', payload: { voterId: voteVoter! } }))
                }}>
                  Применить
                </button>
                {!view.voting && view.votedCount > 0 && (
                  <button className="ml-2 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20" onClick={() => hostOnly(() => emit('host_action', { type: 'clear_votes', payload: {} }))}>
                    Очистить голосование
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">Эффект сбрасывается после завершения голосования.</p>
            </div>
          </div>

          <div className="panel p-4 space-y-3">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase mb-2">Бункер</h3>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Поле:</span>
                <select value={bunkerField} onChange={(e) => {
                  setBunkerField(e.target.value)
                  setBunkerValue(String((view.bunker as any)[e.target.value] ?? ''))
                }} className="bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500">
                  <option value="location">Местоположение</option>
                  <option value="year">Год</option>
                  <option value="areaM2">Площадь (м²)</option>
                  <option value="bedrooms">Комнат</option>
                  <option value="stayDuration">Автономность бункера</option>
                  <option value="foodNote">Запись о еде</option>
                </select>
                <input value={bunkerValue} onChange={(e) => setBunkerValue(e.target.value)} className="flex-1 bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500" placeholder="значение" />
              </div>
              <button className="py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20" onClick={() => hostOnly(() => emit('host_action', { type: 'edit_bunker', payload: { field: bunkerField, value: bunkerValue } }))}>
                Сохранить поле бункера
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'log' && (
        <div className="mx-2 md:mx-0 space-y-4">
          <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Журнал событий</h2>
          <div className="panel p-4 h-[400px] overflow-y-auto space-y-1">
            {view.log.slice().reverse().map((e) => (
              <div key={`${e.t}-${e.action}`} className="text-[11px] flex gap-2">
                <span className="text-slate-600 mono w-20">{new Date(e.t).toLocaleTimeString('ru-RU')}</span>
                <span className="text-slate-400">{e.actorName ?? 'система'}</span>
                <span className="text-slate-300">{e.action}</span>
                <span className="text-slate-500">{e.details}</span>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="px-4 py-2 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500" onClick={() => {
              const text = view.log.map((e) => `[${new Date(e.t).toLocaleString('ru-RU')}] ${e.actorName ?? 'система'}: ${e.action} — ${e.details}`).join('\n')
              const blob = new Blob([text], { type: 'text/plain' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = `bunker_log_${code}.txt`
              a.click()
              URL.revokeObjectURL(url)
            }}>Экспорт в текст</button>
          </div>
        </div>
      )}
    </div>
  )
}