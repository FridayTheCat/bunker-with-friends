import { useEffect, useState } from 'react'
import type { PlayerView, PackManifest } from '@bunker/shared/pure'
import { seatsFor } from '@bunker/shared/pure'
import SessionGate from '../components/SessionGate'
import PackSelect from '../components/PackSelect'
import { useSocket } from '../hooks/useSocket'
import { safeStorage } from '../util/safeStorage'

function LobbyView({ view }: { view: PlayerView }) {
  const socket = useSocket()
  const [error, setError] = useState('')
  const isHost = view.me.isHost
  const players = [...view.players, view.me]
  const allAlive = players.filter((p) => p.status === 'alive')
  const online = allAlive.filter((p) => !p.offline)
  const seatsPreview =
    view.seatsOverride != null ? view.seatsOverride : allAlive.length >= 4 ? seatsFor(allAlive.length) : null
  const [minPlayers, setMinPlayers] = useState(view.settings.minPlayers)
  const [packId, setPackId] = useState(view.settings.packId)
  const [seatsDraft, setSeatsDraft] = useState(view.seatsOverride != null ? String(view.seatsOverride) : '')
  useEffect(() => {
    setSeatsDraft(view.seatsOverride != null ? String(view.seatsOverride) : '')
  }, [view.seatsOverride])
  const [packManifests, setPackManifests] = useState<PackManifest[]>([])
  const selectedManifest = packManifests.find((m) => m.id === packId) ?? null

  useEffect(() => {
    setMinPlayers(view.settings.minPlayers)
  }, [view.settings.minPlayers])

  useEffect(() => {
    setPackId(view.settings.packId)
  }, [view.settings.packId])

  useEffect(() => {
    if (view.started) window.location.href = `/play/${view.code}`
  }, [view.started, view.code])

  useEffect(() => {
    socket.emit('get_pack_list', {}, (res: any) => {
      if (res?.ok && Array.isArray(res?.packs)) setPackManifests(res.packs)
    })
    const onPackList = (data: { packs: PackManifest[] }) => setPackManifests(data.packs)
    socket.on('pack_list', onPackList)
    return () => {
      socket.off('pack_list', onPackList)
    }
  }, [socket])

  const changeMinPlayers = (value: number) => {
    if (!Number.isFinite(value)) return
    const next = Math.min(15, Math.max(4, Math.trunc(value)))
    setMinPlayers(next)
    socket.emit('update_settings', { settings: { minPlayers: next } }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Не удалось изменить минимум игроков')
    })
  }

  const changePack = (nextPackId: string) => {
    setPackId(nextPackId)
    socket.emit('update_settings', { settings: { packId: nextPackId } }, (res: any) => {
      if (!res?.ok) {
        setError(res?.error ?? 'Не удалось сменить пак')
        setPackId(view.settings.packId)
      }
    })
  }

  const handleStart = () => {
    setError('')
    socket.emit('start_game', {}, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Не удалось начать игру')
    })
  }

  const handleLeave = () => {
    setError('')
    socket.emit('leave_room', {}, (res: any) => {
      if (!res?.ok) {
        setError(res?.error ?? 'Не удалось выйти из лобби')
        return
      }
      safeStorage.removeItem(`bunker_player_${view.code}`)
      window.location.href = '/'
    })
  }

  const handleKick = (playerId: string, name: string) => {
    if (!window.confirm(`Кикнуть игрока "${name}" из лобби?`)) return
    setError('')
    socket.emit('host_action', { type: 'kick_from_lobby', payload: { playerId } }, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Не удалось кикнуть игрока')
    })
  }

  const handleCloseRoom = () => {
    if (!window.confirm('Закрыть комнату? Все игроки будут возвращены на главную, а комната будет удалена.')) return
    setError('')
    socket.emit('host_action', { type: 'close_room', payload: {} }, (res: any) => {
      if (!res?.ok) {
        setError(res?.error ?? 'Не удалось закрыть комнату')
        return
      }
      safeStorage.removeItem(`bunker_host_${view.code}`)
      window.location.href = '/'
    })
  }

  const commitSeats = (raw: string) => {
    const trimmed = raw.trim()
    const value = trimmed === '' ? null : Number(trimmed)
    socket.emit('host_action', { type: 'set_seats', payload: { value } }, (res: any) => {
      if (!res?.ok) setError(res?.error || 'Ошибка')
    })
  }

  return (
    <div className="min-h-screen p-4 bg-[#0b0f14]">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row justify-between items-end gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-acid-500 mono">Лобби — {view.code}</h1>
            <p className="text-xs text-slate-400">
              Участников: <span className="text-amber-400 font-bold mono">{allAlive.length}</span>· Онлайн:{' '}
              <span className="text-acid-400 font-bold mono">{online.length}</span>· Минимум:{' '}
              <span className="text-acid-400 font-bold mono">{minPlayers}</span>· Мест в бункере:{' '}
              <span className="text-acid-400 font-bold mono">{seatsPreview ?? '—'}</span>
              {view.seatsOverride != null ? ' (вручную)' : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="panel p-6">
            <h2 className="text-sm font-bold text-slate-300 mb-4 uppercase tracking-wider">Игроки</h2>
            <div className="space-y-2">
              {players.map((p) => {
                const isMe = p.id === view.me.id
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 bg-[#0b0f14]/50 rounded border border-slate-800/50"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`text-sm ${p.isHost ? 'text-acid-400' : 'text-slate-200'} mono`}>{p.name}</span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded ${p.status === 'alive' ? 'bg-green-900/30 text-acid-400 border border-acid-500/30' : 'bg-alarm-900/30 text-alarm-400 border border-alarm-500/30'}`}
                      >
                        {p.status === 'alive' ? 'в игре' : 'исключён'}
                        {p.offline ? ' · оффлайн' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {!isHost && isMe && (
                        <button
                          onClick={handleLeave}
                          className="px-3 py-1 text-xs border border-slate-600 rounded text-slate-300 hover:border-acid-500"
                        >
                          Выйти
                        </button>
                      )}
                      {isHost && !p.isHost && (
                        <button
                          onClick={() => handleKick(p.id, p.name)}
                          className="px-3 py-1 text-xs border border-alarm-600/50 rounded text-alarm-400 hover:border-alarm-400 hover:bg-alarm-500/10"
                        >
                          Кик
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="panel p-6">
            <h2 className="text-sm font-bold text-slate-300 mb-4 uppercase tracking-wider">Настройки партии</h2>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-300">Минимум игроков</span>
                {isHost ? (
                  <input
                    type="number"
                    min={4}
                    max={15}
                    value={minPlayers}
                    onChange={(e) => changeMinPlayers(Number(e.target.value))}
                    className="w-16 px-2 py-1 bg-[#0b0f14] border border-slate-700 rounded text-acid-400 mono"
                  />
                ) : (
                  <span className="text-xs text-slate-500 mono">{minPlayers}</span>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-300">Мест в бункере</span>
                  {isHost ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={2}
                        max={allAlive.length}
                        value={seatsDraft}
                        placeholder="авто"
                        onChange={(e) => setSeatsDraft(e.target.value)}
                        onBlur={() => commitSeats(seatsDraft)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            commitSeats(seatsDraft)
                          }
                        }}
                        className="w-16 px-2 py-1 bg-[#0b0f14] border border-slate-700 rounded text-acid-400 mono"
                      />
                      <button
                        onClick={() => {
                          socket.emit('host_action', { type: 'set_seats', payload: { value: null } }, (res: any) => {
                            if (!res?.ok) setError(res?.error || 'Ошибка')
                          })
                          setSeatsDraft('')
                        }}
                        className="px-2 py-1 text-xs border border-slate-600 rounded text-slate-300"
                      >
                        Авто
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 mono">{view.seatsOverride ?? 'авто'}</span>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-300">Пак контента</span>
                {isHost && packManifests.length > 1 ? (
                  <PackSelect packs={packManifests} value={packId} onChange={changePack} />
                ) : (
                  <span className="text-xs text-slate-500 mono">{selectedManifest?.name ?? packId}</span>
                )}
              </div>
              {selectedManifest && (
                <p className="text-xs text-slate-500">
                  {selectedManifest.counts.professions} профессий · {selectedManifest.counts.catastrophes} катаклизмов ·{' '}
                  {selectedManifest.counts.bunkerLocations} локаций бункера
                </p>
              )}
              <div className="h-4" data-testid="pack-demo-slot">
                {selectedManifest?.tags?.includes('demo') && (
                  <p data-testid="pack-demo-hint" className="text-xs text-slate-500">
                    Демо-пак: маленькие пулы — случайные значения могут закончиться
                  </p>
                )}
              </div>
              <div className="rounded border border-slate-800 p-3 text-xs text-slate-400">
                Таймеры отключены. Раскрытие доступно в любой момент; голосование запускает и завершает ведущий.
              </div>
              {allAlive.length > online.length && (
                <div className="rounded border border-alarm-900/50 bg-alarm-900/10 p-3 text-xs text-alarm-400">
                  {allAlive.length - online.length} игрока(ов) оффлайн — получат карты и смогут войти позже
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8 flex justify-end gap-2">
          {error && <div className="mr-auto text-sm text-alarm-400">{error}</div>}
          {isHost && (
            <button
              onClick={handleCloseRoom}
              className="px-6 py-3 border border-alarm-600/50 rounded text-alarm-400 hover:border-alarm-400 hover:bg-alarm-500/10"
            >
              Закрыть комнату
            </button>
          )}
          <button
            className="px-6 py-3 bg-acid-500 hover:bg-acid-600 text-black font-bold rounded disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={!isHost || allAlive.length < minPlayers}
            onClick={handleStart}
          >
            {!isHost
              ? 'Начать игру (только ведущий)'
              : allAlive.length >= minPlayers
                ? `Начать игру (${allAlive.length} игроков)`
                : `Ожидание минимум ${minPlayers} игроков`}
          </button>
          {!isHost && allAlive.length < minPlayers && (
            <span className="ml-4 text-xs text-slate-500">Ожидание минимум {minPlayers} игроков</span>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Lobby() {
  const code = window.location.pathname.match(/^\/lobby\/([^\/]+)/)?.[1] ?? null
  return (
    <SessionGate
      code={code}
      title="Лобби комнаты"
      subtitle={`Код комнаты: ${code ?? '—'}`}
      submitLabel="Войти в комнату"
    >
      {(view) => <LobbyView view={view} />}
    </SessionGate>
  )
}
