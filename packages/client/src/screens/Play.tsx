import { Events, TalentAction } from '../components/Events'
import { CardAction, VoteCards, CardFeed } from '../components/SpecialCards'
import { useEffect, useState } from 'react'
import type { PlayerView, RevealedFlags } from '@bunker/shared'
import { characterTextValue, getPack, experienceLabel, getProfessionAbility } from '@bunker/shared'
import SessionGate from '../components/SessionGate'
import { useSocket } from '../hooks/useSocket'
import { HostPanel } from './Host'

const keys: (keyof RevealedFlags)[] = [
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
  'fact',
  'specialCard',
  'specialCard2'
]

const tableKeys: (keyof RevealedFlags)[] = keys.filter((k) => k !== 'specialCard' && k !== 'specialCard2')

const specialKeys: (keyof RevealedFlags)[] = ['specialCard', 'specialCard2']

const specialLabels: Record<string, string> = {
  specialCard: 'Спец. возможность 1',
  specialCard2: 'Спец. возможность 2'
}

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
  specialCard2: 'Спец. возможность 2'
}

const colWidths: Record<string, string> = {
  age: 'w-[120px]',
  bigInventory: 'w-[115px]',
  specialCard: 'w-[125px]',
  specialCard2: 'w-[125px]',
  profession: 'w-[115px]',
  orientation: 'w-[105px]',
  fact: 'w-[105px]',
  health: 'w-[90px]',
  gender: 'w-[90px]'
}

function PlayView({ view }: { view: PlayerView }) {
  const activePack = getPack(view.settings.packId)
  const getCard = (id: string | undefined) => activePack.specialCards.find((c) => c.id === id)
  const charValue = (ch: any, key: keyof RevealedFlags) =>
    ch ? characterTextValue(ch, key as string, activePack) : '—'
  const socket = useSocket()
  const [error, setError] = useState('')
  const [hostOpen, setHostOpen] = useState(false)
  const me = view.me
  const ch = me.character
  const [note, setNote] = useState<string | null>(null)
  const [ballot, setBallot] = useState<{ id?: string; cards: string[] }>({ cards: [] })
  const selected =
    ballot.id === view.votingId
      ? ballot.cards.filter((id) => me.cardInfo?.offers.some((c) => c.instanceId === id && !c.reason))
      : []
  const locked = (k: keyof RevealedFlags) => me.cardInfo?.locked.includes(String(k))
  const aliveOthers = view.players.filter((p) => p.status === 'alive')
  const nonEmptyProfKeys = (ch?.professions || [])
    .filter((e: any) => {
      const ability = e.ability ?? getProfessionAbility(e.professionId, e.experienceMonths, activePack)
      return ability !== null
    })
    .map((e: any) => 'professionAbility:' + e.entryId)
  const abilityKeys = [...specialKeys, ...nonEmptyProfKeys]
  const playerById = new Map<string, typeof me | (typeof view.players)[number]>()
  playerById.set(me.id, me)
  for (const p of view.players) playerById.set(p.id, p)
  const allPlayers = (view.playerOrder.length > 0 ? view.playerOrder : [])
    .map((id) => playerById.get(id))
    .filter(Boolean) as typeof view.players
  if (allPlayers.length === 0 && me) allPlayers.push(me)
  const speaker = allPlayers.find((p) => p.id === view.currentSpeakerId)
  const canReveal = me.status === 'alive' && view.started && !view.finished
  const canVote = canReveal && !me._voteBanned
  const revealedKeys = (Object.keys(me.revealed) as (keyof RevealedFlags)[]).filter((k) => me.revealed[k])

  const isRevealed = (key: keyof RevealedFlags) => !!view.me.revealed[key]

  const playerName = (id: string) => (id === me.id ? me.name : (view.players.find((p) => p.id === id)?.name ?? id))

  const valueFor = (p: (typeof allPlayers)[number], key: keyof RevealedFlags) => {
    if (!p.character || !p.revealed[key]) return ''
    return charValue(p.character, key) || (key === 'backpack' ? 'Пусто' : '—')
  }

  const toggleReveal = (key: keyof RevealedFlags) => {
    setError('')
    if (!canReveal) return
    if (isRevealed(key)) {
      socket.emit('hide_reveal', { keys: [key] }, (res: any) => {
        if (!res?.ok) setError(res?.error ?? 'Ошибка скрытия характеристик')
      })
    } else {
      socket.emit('reveal', { keys: [key] }, (res: any) => {
        if (!res?.ok) setError(res?.error ?? 'Ошибка раскрытия')
      })
    }
  }

  const hideAllRevealed = () => {
    setError('')
    if (!canReveal) return
    const toHide = tableKeys.filter((k) => me.revealed[k] && !locked(k))
    if (toHide.length === 0) return
    socket.emit('hide_reveal', { keys: toHide }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка скрытия характеристик')
    })
  }

  const revealAll = () => {
    setError('')
    if (!canReveal) return
    const hidden = tableKeys.filter((k) => {
      if (me.revealed[k]) return false
      if (k === 'professionAbility') {
        const val = ch ? characterTextValue(ch, k, activePack) : ''
        return val.length > 0
      }
      return true
    })
    if (hidden.length === 0) return
    socket.emit('reveal', { keys: hidden }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка раскрытия')
    })
  }

  const revealAllSpecial = () => {
    setError('')
    if (!canReveal) return
    const hidden = specialKeys.filter((k) => !me.revealed[k])
    if (hidden.length === 0) return
    socket.emit('reveal', { keys: hidden }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка раскрытия')
    })
  }

  const hideAllRevealedSpecial = () => {
    setError('')
    if (!canReveal || specialKeys.length === 0) return
    const toHide = specialKeys.filter((k) => me.revealed[k] && !locked(k))
    if (toHide.length === 0) return
    socket.emit('hide_reveal', { keys: toHide }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка скрытия')
    })
  }

  const revealAllAbilities = () => {
    setError('')
    if (!canReveal) return
    const hidden = abilityKeys.filter((k) => !me.revealed[k])
    if (hidden.length === 0) return
    socket.emit('reveal', { keys: hidden }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка раскрытия')
    })
  }

  const hideAllAbilities = () => {
    setError('')
    if (!canReveal || abilityKeys.length === 0) return
    const toHide = abilityKeys.filter((k) => me.revealed[k] && !locked(k))
    if (toHide.length === 0) return
    socket.emit('hide_reveal', { keys: toHide }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка скрытия')
    })
  }

  const startVoting = () => {
    setError('')
    socket.emit('host_action', { type: 'start_voting', payload: {} }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка запуска голосования')
    })
  }

  const endVoting = () => {
    setError('')
    socket.emit('host_action', { type: 'end_voting', payload: {} }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка завершения голосования')
    })
  }

  const handleVote = (targetId: string) => {
    setError('')
    if (!canVote) return
    socket.emit('vote', { targetId, cards: selected, votingId: view.votingId }, (res: any) => {
      if (res?.ok) setBallot({ cards: [] })
      if (!res?.ok) setError(res?.error ?? 'Ошибка голоса')
    })
  }

  const clearVotes = () => {
    setError('')
    socket.emit('clear_votes', {}, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка сброса голосов')
    })
  }

  useEffect(() => {
    if (!hostOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHostOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hostOpen])

  useEffect(() => {
    if (!view || view.started || view.finished) return
    window.location.href = `/lobby/${view.code}`
  }, [view])

  return (
    <div className="min-h-screen p-2 md:p-4 bg-[#0b0f14]">
      <CardFeed view={view} />
      <header className="panel px-4 py-3 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-acid-500 mono font-bold">BUNKER</span>
          <span className="text-xs text-slate-500">комната {view.code}</span>
          <span className="text-xs text-slate-300">· {me.name}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>Мест: {view.seats}</span>
          {view.finished ? (
            <span className="text-acid-400">· Игра завершена</span>
          ) : (
            <span>· {view.voting ? 'Голосование активно' : 'Голосование не запущено'}</span>
          )}
          <span className="w-full text-[11px] text-slate-500 sm:w-auto">
            Раскрытие — в любой момент. Голосование запускает и завершает ведущий.
          </span>
          {view.me.isHost && (
            <button
              onClick={() => setHostOpen(true)}
              className="px-3 py-1.5 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
            >
              Панель ведущего
            </button>
          )}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mx-2 mb-3 flex items-start justify-between gap-3 p-3 rounded bg-alarm-500/10 border border-alarm-500/30 text-alarm-400 text-sm"
        >
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-xs underline shrink-0">
            Скрыть
          </button>
        </div>
      )}

      {view.me.isHost && hostOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/60" onClick={() => setHostOpen(false)} />
          <div className="relative h-full w-full max-w-4xl border-l border-slate-700 bg-[#0b0f14] shadow-2xl overflow-y-auto">
            <div className="sticky top-0 z-10 flex justify-end border-b border-slate-800 bg-[#0b0f14]/95 p-2">
              <button
                onClick={() => setHostOpen(false)}
                className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-200 hover:border-acid-500"
              >
                Закрыть
              </button>
            </div>
            <HostPanel view={view} code={view.code} />
          </div>
        </div>
      )}

      <main className="mx-2 md:mx-0 space-y-4">
        {me.status === 'spectator' && (
          <section className="panel p-4 rounded border border-alarm-500/30 bg-alarm-500/10">
            <p className="text-sm text-alarm-400">
              Вы наблюдатель. Игра уже идёт; вы не получаете персонажа и не участвуете в голосовании.
            </p>
          </section>
        )}
        {!view.started && (
          <section className="panel p-6 text-center">
            <h2 className="text-base font-bold text-slate-200 mb-2">Игра ещё не начата</h2>
            <p className="text-sm text-slate-400">
              Дождитесь ведущего: нужно минимум {view.settings.minPlayers} игроков.
            </p>
            <a
              href={`/lobby/${view.code}`}
              className="inline-block mt-4 px-4 py-2 text-sm border border-slate-600 rounded text-slate-200 hover:border-acid-500"
            >
              Открыть лобби
            </a>
          </section>
        )}

        <Events view={view} />
        {view.started && !view.finished && !view.events?.active && (
          <section className="panel p-4">
            <div className="flex items-center justify-between gap-3 mb-2">
              <h2 className="text-xs font-bold text-slate-400 uppercase">Голосование</h2>
              <span className={`text-[10px] ${view.voting ? 'text-acid-400' : 'text-slate-500'}`}>
                {view.voting ? 'Активно' : view.votedCount > 0 ? 'Завершено' : 'Не запущено'}
              </span>
            </div>

            {!view.voting && view.votedCount === 0 && (
              <>
                <p className="text-xs text-slate-400 mb-3">
                  Голосование не запущено. Ведущий запустит его, когда будет готов.
                </p>
                {me.isHost && (
                  <button
                    onClick={startVoting}
                    className="mt-3 px-4 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                  >
                    Начать голосование
                  </button>
                )}
              </>
            )}

            {!view.voting && view.votedCount > 0 && (
              <>
                <p className="text-xs text-slate-400 mb-3">Голосование завершено. Текущие итоги:</p>
                {!view.pendingElimination.length && (
                  <p className="text-xs text-slate-300">Все голоса сняты. Кандидатов на исключение нет.</p>
                )}
                {view.pendingElimination.length > 0 && (
                  <div className="mb-3 rounded border border-acid-500/30 bg-acid-500/10 p-2 text-xs text-acid-300">
                    Лидер{view.pendingElimination.length > 1 ? 'ы' : ''}:{' '}
                    {view.pendingElimination.map((id) => `${playerName(id)} (${view.voteCounts[id] ?? 0})`).join(', ')}
                  </div>
                )}
                <div className="space-y-1">
                  {Object.entries(view.voteCounts)
                    .filter(([, c]) => c > 0)
                    .sort((a, b) => b[1] - a[1])
                    .map(([id, c]) => (
                      <div key={id} className="flex items-center justify-between text-xs text-slate-400">
                        <span>{playerName(id)}</span>
                        <span>{c} гол.</span>
                      </div>
                    ))}
                </div>
                {me.isHost && (
                  <>
                    <button
                      onClick={startVoting}
                      className="mt-3 px-4 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                    >
                      Начать новый круг
                    </button>
                    <button
                      onClick={clearVotes}
                      className="ml-2 px-4 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                    >
                      Очистить голосование
                    </button>
                  </>
                )}
              </>
            )}

            {view.voting && (
              <>
                <p className="text-xs text-slate-500 mb-3">
                  {view.votedCount} из {view.eligibleVoters} голосуют. Воздержались:{' '}
                  {Math.max(0, view.eligibleVoters - view.votedCount)}. Голосовать за себя нельзя.
                </p>
                {!canVote && (
                  <div className="mb-3 rounded border border-slate-700 bg-slate-800/30 p-2 text-xs text-slate-400">
                    {me._voteBanned
                      ? 'Вам запрещено голосовать в данном голосовании.'
                      : me.status === 'spectator'
                        ? 'Вы наблюдатель и не голосуете.'
                        : me.status !== 'alive'
                          ? 'Вы исключены и не можете голосовать.'
                          : 'Голосование не активно.'}
                  </div>
                )}
                <div className="space-y-2">
                  {canVote && (
                    <VoteCards view={view} ids={selected} change={(cards) => setBallot({ id: view.votingId, cards })} />
                  )}
                  {aliveOthers.map((p) => (
                    <button
                      key={p.id}
                      disabled={!canVote}
                      className={`w-full text-left px-3 py-2 rounded border ${me.voteTarget === p.id ? 'bg-acid-500/20 border-acid-500 text-acid-300' : 'bg-[#0b0f14]/50 border-slate-800 text-slate-200 hover:border-slate-600'}`}
                      onClick={() => handleVote(p.id)}
                    >
                      {p.name}
                      {me.voteTarget === p.id ? ' · выбрано' : ''}
                    </button>
                  ))}
                </div>
                {me.isHost && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/50 pt-2">
                    <span className="text-[10px] text-slate-500">Ведущий завершит голосование, когда захочет.</span>
                    <div className="flex gap-2">
                      <button
                        onClick={endVoting}
                        className="px-3 py-1.5 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                      >
                        Закончить голосование
                      </button>
                      <button
                        onClick={clearVotes}
                        className="px-3 py-1.5 text-xs border border-slate-600 rounded text-slate-300 hover:border-acid-500"
                      >
                        Сбросить голоса
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {view.started && view.finished && (
          <section className="panel border-acid-500/30 p-4">
            <h2 className="text-xs font-bold text-acid-400 uppercase mb-2">Игра завершена</h2>
            <p className="text-sm text-slate-300">
              Выжили:{' '}
              {allPlayers
                .filter((p) => p.status === 'alive')
                .map((p) => p.name)
                .join(', ') || 'нет'}
            </p>
            {view.me.isHost ? (
              <button
                onClick={() =>
                  socket.emit('host_action', { type: 'reset_to_lobby', payload: {} }, (res: any) => {
                    if (!res?.ok) setError(res?.error ?? 'Не удалось запустить новую игру')
                  })
                }
                className="mt-3 px-4 py-2 text-xs border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
              >
                Новая игра с теми же игроками
              </button>
            ) : (
              <p className="mt-2 text-xs text-slate-500">Новую игру запускает ведущий.</p>
            )}
            <p className="mt-2 text-xs text-slate-500">Итоги видны в таблице «Игроки» выше.</p>
          </section>
        )}

        {view.started && (
          <>
            <section className="panel p-4">
              <h2 className="text-xs font-bold text-slate-400 uppercase mb-2">Катаклизм</h2>
              <h3 className="text-base font-bold text-slate-200">{view.catastrophe.name}</h3>
              <p className="text-sm text-slate-300 mt-1">{view.catastrophe.description}</p>
              <p className="text-xs text-slate-400 mt-2">Опасность: {view.catastrophe.surfaceDanger}</p>
              <p className="text-xs text-slate-400">
                Выживаемость: {view.catastrophe.survivalRate}% · Поверхность опасна ещё: {view.catastrophe.stayDuration}
              </p>
            </section>

            <section className="panel p-4">
              <h2 className="text-xs font-bold text-slate-400 uppercase mb-2">Бункер</h2>
              <p className="text-sm text-slate-300">
                {view.bunker.location}, {view.bunker.year} г., {view.bunker.areaM2} м²
              </p>
              <p className="text-xs text-slate-400">
                Комнат: {view.bunker.bedrooms} · Автономность бункера: {view.bunker.stayDuration}
              </p>
              <p className="text-xs text-slate-400">Еда: {view.bunker.foodNote}</p>
              <p className="text-xs text-slate-400">Содержимое: {view.bunker.contents.join(', ')}</p>
              <p className="text-xs text-slate-400">Возможности: {view.bunker.features.join(', ')}</p>
            </section>
          </>
        )}

        <section className="panel p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-xs font-bold text-slate-400 uppercase">Ваш персонаж</h2>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-500">
                Раскрыто: {tableKeys.filter((k) => me.revealed[k]).length}/{tableKeys.length}
              </span>
              {canReveal && tableKeys.some((k) => !me.revealed[k]) && (
                <button
                  onClick={revealAll}
                  className="px-2 py-0.5 text-[11px] border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                >
                  Раскрыть всё
                </button>
              )}
              {canReveal && tableKeys.some((k) => me.revealed[k] && !locked(k)) && (
                <button
                  onClick={hideAllRevealed}
                  className="px-2 py-0.5 text-[11px] border border-slate-600 rounded text-slate-300 hover:border-acid-500"
                >
                  Скрыть всё
                </button>
              )}
            </div>
          </div>
          {ch ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2">
              {tableKeys.map((k) => {
                const shown = isRevealed(k)
                const isProfAbility = k === 'professionAbility'
                const profAbilityVal = isProfAbility && ch ? characterTextValue(ch, k, activePack) : ''
                const disabledReveal = isProfAbility && profAbilityVal.length === 0
                const displayVal =
                  isProfAbility && profAbilityVal.length === 0
                    ? `Нет способности при стаже ${ch ? experienceLabel((ch as any).experienceMonths) : ''}`
                    : charValue(ch, k)
                return (
                  <div
                    key={k}
                    className="flex items-start gap-2 rounded border border-slate-800/80 bg-[#0b0f14]/40 p-2"
                  >
                    <span className="w-24 shrink-0 text-[11px] text-slate-500 mono">{labels[k]}:</span>
                    <span className="flex-1 text-sm text-slate-200 break-words">
                      {displayVal || (k === 'backpack' ? 'Пусто' : '—')}
                    </span>
                    {canReveal && (
                      <button
                        disabled={disabledReveal || locked(k)}
                        className="shrink-0 px-2 py-0.5 text-xs border border-slate-600 rounded text-slate-300 hover:border-acid-500 disabled:opacity-40 disabled:cursor-not-allowed"
                        onClick={() => toggleReveal(k)}
                      >
                        {locked(k) ? 'до итогов' : shown ? 'скрыть' : 'раскрыть'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-slate-500 text-sm">Персонаж ещё не выдан</p>
          )}
          <p className="mt-3 text-[11px] text-slate-500">
            Ваши характеристики видны вам сразу. В таблице «Игроки» показываются только раскрытые характеристики; свои
            можно раскрыть или скрыть кнопкой.
          </p>
        </section>

        {ch && (
          <section className="panel p-4 space-y-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-xs font-bold text-slate-400 uppercase">Ваши возможности</h2>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500">
                  Раскрыто: {abilityKeys.filter((k) => me.revealed[k as keyof RevealedFlags]).length}/
                  {abilityKeys.length}
                </span>
                {canReveal && abilityKeys.some((k) => !me.revealed[k]) && (
                  <button
                    onClick={revealAllAbilities}
                    className="px-2 py-0.5 text-[11px] border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
                  >
                    Раскрыть всё
                  </button>
                )}
                {canReveal && abilityKeys.some((k) => me.revealed[k] && !locked(k)) && (
                  <button
                    onClick={hideAllAbilities}
                    className="px-2 py-0.5 text-[11px] border border-slate-600 rounded text-slate-300 hover:border-acid-500"
                  >
                    Скрыть всё
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-3">
              {specialKeys.map((k) => {
                const shown = isRevealed(k)
                const cardId = k === 'specialCard' ? (ch as any).specialCardId : (ch as any).specialCardId2
                const card = getCard(cardId)
                return (
                  <div key={k} className="rounded border border-slate-800/80 bg-[#0b0f14]/40 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-orange-400 text-sm font-bold">{specialLabels[k]}</span>
                      {canReveal && !locked(k) && (
                        <button
                          className="px-2 py-0.5 text-xs border border-slate-600 rounded text-slate-300 hover:border-acid-500"
                          onClick={() => toggleReveal(k)}
                        >
                          {shown ? 'скрыть' : 'раскрыть'}
                        </button>
                      )}
                    </div>
                    {card && (
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-orange-400">{card.name}</div>
                        <div className="text-xs text-slate-300 break-words">{card.description}</div>
                        {me.cardInfo?.offers
                          .filter((o) => o.slot === k)
                          .map((o) => (
                            <CardAction key={o.instanceId} view={view} offer={o} />
                          ))}
                      </div>
                    )}
                  </div>
                )
              })}
              {!!me.cardHistory.length && (
                <div className="rounded border border-slate-700 p-3 text-xs space-y-2">
                  <h3 className="font-bold uppercase text-slate-400">Мои действия</h3>
                  {me.cardHistory
                    .slice()
                    .reverse()
                    .map((item, i) => (
                      <p key={i} className={item.private ? 'text-acid-400' : 'text-slate-300'}>
                        {new Date(item.time).toLocaleTimeString()} · {item.name} {item.private ? '· только вам ' : ''}·{' '}
                        {item.details}
                      </p>
                    ))}
                </div>
              )}
              {(me.character?.professions || []).map((entry: any) => {
                const key = 'professionAbility:' + entry.entryId
                const shown = !!me.revealed[key as any]
                const prof = activePack.professions.find((p: any) => p.id === entry.professionId)
                const profName = prof?.name ?? entry.professionId
                const tierLabel = experienceLabel(entry.experienceMonths)
                const ability =
                  entry.ability ?? getProfessionAbility(entry.professionId, entry.experienceMonths, activePack)
                const isEmpty = ability === null
                return (
                  <div key={key} className="rounded border border-slate-800/80 bg-[#0b0f14]/40 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] text-slate-500">
                        {profName} ({tierLabel})
                      </span>
                      {canReveal && (
                        <button
                          disabled={isEmpty}
                          className="px-2 py-0.5 text-xs border border-slate-600 rounded text-slate-300 hover:border-acid-500 disabled:opacity-40 disabled:cursor-not-allowed"
                          onClick={() => {
                            setError('')
                            socket.emit(shown ? 'hide_reveal' : 'reveal', { keys: [key] }, (res: any) => {
                              if (!res?.ok) setError(res?.error ?? 'Ошибка раскрытия')
                            })
                          }}
                        >
                          {shown ? 'скрыть' : 'раскрыть'}
                        </button>
                      )}
                    </div>
                    {isEmpty ? (
                      <div className="text-sm text-slate-400">Нет способности при стаже {tierLabel}</div>
                    ) : (
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-orange-400">{ability.name}</div>
                        <div className="text-xs text-slate-300 break-words">{ability.description}</div>
                        {view.events?.talents
                          .filter((t) => t.entryId === entry.entryId)
                          .map((t) => (
                            <TalentAction view={view} key={t.entryId + (t.effect ?? '')} talent={t} />
                          ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        <section className="panel p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-xs font-bold text-slate-400 uppercase">Игроки</h2>
            <span className="text-[10px] text-slate-500">В таблице видны только раскрытые характеристики</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] table-fixed border-collapse text-xs">
              <colgroup>
                <col className="w-[160px]" />
                {tableKeys.map((k) => (
                  <col key={k} className={colWidths[k] ?? 'w-[80px]'} />
                ))}
              </colgroup>
              <thead>
                <tr className="text-slate-400 uppercase">
                  <th className="sticky left-0 z-10 bg-[#0b0f14] px-2 py-1 text-left align-bottom">Игрок</th>
                  {tableKeys.map((k) => (
                    <th key={k} className="px-1.5 py-1 text-left align-bottom whitespace-normal leading-tight">
                      {labels[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allPlayers.map((p) => {
                  const isMe = p.id === me.id
                  const isSpeaker = p.id === view.currentSpeakerId && !view.finished
                  const excluded = p.status === 'eliminated'
                  const spectating = p.status === 'spectator'
                  const voteEffect = p._voteBanned ? 'запрет' : p._voteWeight === 2 ? 'x2' : null
                  return (
                    <tr
                      key={p.id}
                      className={`border-t border-slate-800/50 align-top ${excluded ? 'bg-slate-900/20' : isMe ? 'bg-acid-500/10' : isSpeaker && !p.isHost ? 'bg-acid-500/5' : ''}`}
                    >
                      <td
                        className={`sticky left-0 z-10 px-2 py-1 font-semibold ${isMe ? 'bg-acid-500/10' : 'bg-[#0b0f14]'}`}
                      >
                        <span className={isMe ? 'text-acid-400' : excluded ? 'text-slate-600' : 'text-slate-200'}>
                          {p.name}
                        </span>
                        {p.isHost && <span className="ml-1 text-[10px] text-slate-400">(ведущий)</span>}
                        {p.offline && <span className="ml-1 text-[10px] text-slate-500">· оффлайн</span>}
                        {p.cardInfo?.protection && <span className="ml-1 text-[10px] text-acid-400">· защита</span>}
                        {voteEffect && (
                          <span
                            className={`ml-1 px-1.5 py-0 rounded text-[10px] ${voteEffect === 'запрет' ? 'bg-alarm-900/30 border border-alarm-500/30 text-alarm-400' : 'bg-acid-900/30 border border-acid-500/30 text-acid-400'}`}
                          >
                            {voteEffect}
                          </span>
                        )}
                        <span
                          className={`mt-1 flex items-center gap-1 text-[10px] ${spectating || excluded ? 'text-slate-400' : 'text-acid-400'}`}
                        >
                          <span
                            className={`px-1.5 py-0.5 rounded border ${spectating || excluded ? 'border-slate-500/50 bg-slate-800/50' : 'border-acid-500/30 bg-acid-500/10'}`}
                          >
                            {spectating ? 'наблюдатель' : excluded ? 'исключён' : 'жив'}
                          </span>
                        </span>
                      </td>
                      {tableKeys.map((k) => {
                        const value = valueFor(p, k)
                        return (
                          <td
                            key={k}
                            className={`px-1.5 py-1 align-top break-words whitespace-normal ${excluded ? 'text-slate-500' : 'text-slate-300'}`}
                            title={value || undefined}
                          >
                            {value}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-xs font-bold text-slate-400 uppercase">Возможности</h2>
            <span className="text-[10px] text-slate-500">Раскрытые спец. возможности игроков</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] table-fixed border-collapse text-xs">
              <colgroup>
                <col className="w-[160px]" />
                <col className="w-[320px]" />
                <col className="w-[320px]" />
                <col className="w-[320px]" />
              </colgroup>
              <thead>
                <tr className="text-slate-400 uppercase">
                  <th className="sticky left-0 z-10 bg-[#0b0f14] px-2 py-1 text-left align-bottom">Игрок</th>
                  <th className="px-1.5 py-1 text-left align-bottom whitespace-normal leading-tight">
                    Спец. возможность 1
                  </th>
                  <th className="px-1.5 py-1 text-left align-bottom whitespace-normal leading-tight">
                    Спец. возможность 2
                  </th>
                  <th className="px-1.5 py-1 text-left align-bottom whitespace-normal leading-tight">
                    Возможность профессии
                  </th>
                </tr>
              </thead>
              <tbody>
                {allPlayers.map((p) => {
                  const excluded = p.status === 'eliminated'
                  const spectating = p.status === 'spectator'
                  const isMe = p.id === me.id
                  const isSpeaker = p.id === view.currentSpeakerId && !view.finished
                  const voteEffect = p._voteBanned ? 'запрет' : p._voteWeight === 2 ? 'x2' : null
                  const card1 =
                    p.character && p.revealed.specialCard
                      ? getCard((p.character as any).specialCardId ?? (p.character as any).specialCard)
                      : null
                  const card2 =
                    p.character && p.revealed.specialCard2
                      ? getCard((p.character as any).specialCardId2 ?? (p.character as any).specialCard2)
                      : null
                  return (
                    <tr
                      key={p.id}
                      className={`border-t border-slate-800/50 align-top ${excluded ? 'bg-slate-900/20' : isMe ? 'bg-acid-500/10' : isSpeaker && !p.isHost ? 'bg-acid-500/5' : ''}`}
                    >
                      <td
                        className={`sticky left-0 z-10 px-2 py-1 font-semibold ${isMe ? 'bg-acid-500/10' : 'bg-[#0b0f14]'}`}
                      >
                        <span className={isMe ? 'text-acid-400' : excluded ? 'text-slate-600' : 'text-slate-200'}>
                          {p.name}
                        </span>
                        {p.isHost && <span className="ml-1 text-[10px] text-slate-400">(ведущий)</span>}
                        {p.offline && <span className="ml-1 text-[10px] text-slate-500">· оффлайн</span>}
                        {voteEffect && (
                          <span
                            className={`ml-1 px-1.5 py-0 rounded text-[10px] ${voteEffect === 'запрет' ? 'bg-alarm-900/30 border border-alarm-500/30 text-alarm-400' : 'bg-acid-900/30 border border-acid-500/30 text-acid-400'}`}
                          >
                            {voteEffect}
                          </span>
                        )}
                        <span
                          className={`mt-1 flex items-center gap-1 text-[10px] ${spectating || excluded ? 'text-slate-400' : 'text-acid-400'}`}
                        >
                          <span
                            className={`px-1.5 py-0.5 rounded border ${spectating || excluded ? 'border-slate-500/50 bg-slate-800/50' : 'border-acid-500/30 bg-acid-500/10'}`}
                          >
                            {spectating ? 'наблюдатель' : excluded ? 'исключён' : 'жив'}
                          </span>
                        </span>
                      </td>
                      <td
                        className={`px-1.5 py-1 align-top break-words whitespace-normal ${excluded ? 'text-slate-500' : 'text-slate-300'}`}
                      >
                        {card1 ? (
                          <div className="space-y-0.5">
                            <div className={`text-xs font-bold ${excluded ? 'text-slate-600' : 'text-orange-400'}`}>
                              {card1.name} {p.cardsUsed.includes(card1.id) && ' · использована'}
                            </div>
                            <div
                              className={`text-[10px] ${excluded ? 'text-slate-500' : 'text-slate-300'} break-words`}
                            >
                              {card1.description}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500"></span>
                        )}
                      </td>
                      <td
                        className={`px-1.5 py-1 align-top break-words whitespace-normal ${excluded ? 'text-slate-500' : 'text-slate-300'}`}
                      >
                        {card2 ? (
                          <div className="space-y-0.5">
                            <div className={`text-xs font-bold ${excluded ? 'text-slate-600' : 'text-orange-400'}`}>
                              {card2.name} {p.cardsUsed.includes(card2.id) && ' · использована'}
                            </div>
                            <div
                              className={`text-[10px] ${excluded ? 'text-slate-500' : 'text-slate-300'} break-words`}
                            >
                              {card2.description}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500"></span>
                        )}
                      </td>
                      <td
                        className={`px-1.5 py-1 align-top break-words whitespace-normal ${excluded ? 'text-slate-500' : 'text-slate-300'}`}
                      >
                        {(p.character?.professions || [])
                          .filter((e: any) => p.revealed?.['professionAbility:' + e.entryId])
                          .map((e: any) => {
                            const prof = activePack.professions.find((x: any) => x.id === e.professionId)
                            const ability =
                              e.ability ?? getProfessionAbility(e.professionId, e.experienceMonths, activePack)
                            if (!ability) {
                              const tierLabel = experienceLabel(e.experienceMonths)
                              return (
                                <div key={e.entryId} className="space-y-0.5 mb-2">
                                  {p.revealed?.profession && (
                                    <div className="text-[10px] text-slate-500">
                                      {prof?.name ?? e.professionId} ({tierLabel})
                                    </div>
                                  )}
                                  <div
                                    className={`text-xs font-bold ${excluded ? 'text-slate-600' : 'text-orange-400'}`}
                                  >
                                    Нет способности при стаже {tierLabel}
                                  </div>
                                </div>
                              )
                            }
                            return (
                              <div key={e.entryId} className="space-y-0.5 mb-2">
                                {p.revealed?.profession && (
                                  <div className="text-[10px] text-slate-500">
                                    {prof?.name ?? e.professionId} ({experienceLabel(e.experienceMonths)})
                                  </div>
                                )}
                                <div className={`text-xs font-bold ${excluded ? 'text-slate-600' : 'text-orange-400'}`}>
                                  {ability.name}
                                </div>
                                <div
                                  className={`text-[10px] ${excluded ? 'text-slate-500' : 'text-slate-300'} break-words`}
                                >
                                  {ability.description}
                                </div>
                              </div>
                            )
                          })}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel p-4">
          <h2 className="text-xs font-bold text-slate-400 uppercase mb-3">Ваши заметки</h2>
          <textarea
            className="w-full h-24 bg-[#0b0f14] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-acid-500 text-xs"
            value={note ?? me.notes}
            maxLength={500}
            onChange={(e) => {
              setNote(e.target.value)
              socket.emit('save_note', { note: e.target.value })
            }}
            onBlur={() => setNote(null)}
          />
        </section>
      </main>
    </div>
  )
}

export default function Play() {
  const code = window.location.pathname.match(/^\/play\/([^\/]+)/)?.[1] ?? null
  return (
    <SessionGate code={code} title="Войти в игру" subtitle={`Код комнаты: ${code ?? '—'}`} submitLabel="Войти">
      {(view) => <PlayView view={view} />}
    </SessionGate>
  )
}
