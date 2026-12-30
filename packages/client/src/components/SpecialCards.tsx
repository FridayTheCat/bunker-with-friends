import { useState, useEffect, useRef } from 'react'
import { type CardOffer, type PlayerView, type HostCardInput, cardLabels, getPack, votingCards } from '@bunker/shared'
import { useSocket } from '../hooks/useSocket'

const button =
  'rounded border px-3 py-1.5 text-xs border-slate-600 text-slate-200 hover:border-acid-500 disabled:opacity-50'
const primary =
  'rounded border px-3 py-1.5 text-xs font-semibold bg-acid-500 text-black border-acid-500 hover:bg-acid-400 disabled:opacity-50'
const select = 'mt-1 w-full min-w-0 rounded border border-slate-600 bg-[#0b0f14] text-sm text-slate-200 p-2'
const cardName = (view: PlayerView, id: string) =>
  getPack(view.settings.packId).specialCards.find((c) => c.id === id)?.name ?? id
const warnings: Record<string, string> = {
  mutation: 'Персонаж будет заменён без возможности отмены. Уже открытые категории останутся видны.',
  exchange: 'Обмен вслепую и без согласия цели. Передаётся вся категория со всеми значениями.',
  substitute: 'Прежнюю профессию и стаж вернуть нельзя.',
  recon: 'Результат сохранится только в вашей личной истории. Остальные не узнают о разведке.',
  reveal: 'До завершения следующего голосования игрок не сможет скрыть эту характеристику.',
  theft: 'Если ваш рюкзак раскрыт, все увидят добычу.',
  return: 'Число мест в бункере останется прежним.'
}

export function CardAction({ view, offer, actor }: { view: PlayerView; offer: CardOffer; actor?: string }) {
  const socket = useSocket()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [key, setKey] = useState('')
  const [entry, setEntry] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { choices, professions, cardId, status, reason } = offer
  const choice = choices.find((c) => c.targetId === target)
  const players = [view.me, ...view.players]
  const entryId = professions.length === 1 ? professions[0].id : entry
  const invalid =
    (choices.length > 0 && !choice) ||
    (choice && choice.keys.length > 0 && !choice.keys.includes(key)) ||
    (professions.length > 0 && !professions.some((e) => e.id === entryId))
  const vote = votingCards.includes(cardId)
  const submit = () => {
    const card = {
      instanceId: offer.instanceId,
      targetId: choice?.targetId,
      key: key || undefined,
      entryId: entryId || undefined,
      votingId: view.votingId
    }
    setBusy(true)
    setError('')
    socket
      .timeout(6000)
      .emit(
        actor ? 'host_card' : 'use_card',
        actor ? { action: 'use', playerId: actor, card } : card,
        (err: Error | null, res: { ok: boolean; error?: string }) => {
          setBusy(false)
          if (err || !res?.ok) setError(res?.error ?? 'Нет ответа сервера. Проверьте состояние карты.')
          else setOpen(false)
        }
      )
  }
  const label =
    status === 'active'
      ? 'Активирована'
      : status === 'used'
        ? 'Использована'
        : cardId === 'second_chance'
          ? 'Пассивная'
          : reason
            ? 'Недоступна'
            : 'Доступна'
  return (
    <div className="mt-3 border-t border-slate-800 pt-2 space-y-2 text-xs text-slate-400">
      <div className="flex items-center justify-between gap-2">
        <span className={status === 'active' ? 'text-orange-400' : !reason ? 'text-acid-400' : ''}>{label}</span>
        {!reason && !open && (
          <button
            className={primary}
            onClick={() => {
              setOpen(true)
              setError('')
            }}
          >
            {vote ? 'Активировать' : 'Применить'}
          </button>
        )}
      </div>
      {reason && status !== 'used' && <p>{reason}</p>}
      {open && !reason && (
        <div className="space-y-3">
          {choices.length > 0 && (
            <label className="block">
              Игрок
              <select
                className={select}
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value)
                  setKey('')
                }}
              >
                <option value="">Выберите игрока</option>
                {choices.map((c) => (
                  <option key={c.targetId} value={c.targetId}>
                    {players.find((p) => p.id === c.targetId)?.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {choice && choice.keys.length > 0 && (
            <label className="block">
              Характеристика
              <select className={select} value={key} onChange={(e) => setKey(e.target.value)}>
                <option value="">Выберите характеристику</option>
                {choice.keys.map((k) => (
                  <option key={k} value={k}>
                    {cardLabels[k]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {professions.length > 1 && (
            <label className="block">
              Профессия для замены
              <select className={select} value={entry} onChange={(e) => setEntry(e.target.value)}>
                <option value="">Выберите профессию</option>
                {professions.map((e, i) => (
                  <option key={e.id} value={e.id}>
                    {i + 1}. {e.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-orange-300">
            {vote
              ? 'Активация скрыта до подведения итогов. Карта расходуется даже при нулевом результате.'
              : warnings[cardId]}
          </p>
          <div className="flex flex-wrap gap-2">
            <button className={primary} disabled={busy || invalid} onClick={submit}>
              Подтвердить
            </button>
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                setOpen(false)
                setError('')
              }}
            >
              Отмена
            </button>
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className="text-alarm-400">
          {error}
        </div>
      )}
    </div>
  )
}

export function VoteCards({ view, ids, change }: { view: PlayerView; ids: string[]; change: (ids: string[]) => void }) {
  const options = view.me.cardInfo?.offers.filter((c) => votingCards.includes(c.cardId) && c.status !== 'used') ?? []
  if (!options.length) return null
  return (
    <fieldset className="mb-3 rounded border border-slate-700 p-3 text-xs text-slate-300">
      <legend className="px-1 text-acid-400">Вместе с голосом</legend>
      {options.map((c) => (
        <label key={c.instanceId} className="flex gap-2 items-center py-1">
          <input
            type="checkbox"
            disabled={!!c.reason}
            checked={c.status === 'active' || ids.includes(c.instanceId)}
            onChange={(e) => {
              const next = ids.filter(
                (id) =>
                  id !== c.instanceId &&
                  (c.cardId === 'swing' || options.some((opt) => opt.instanceId === id && opt.cardId === 'swing'))
              )
              change(e.target.checked ? [...next, c.instanceId] : next)
            }}
          />
          {cardName(view, c.cardId)} {c.reason && <span className="text-slate-400">· {c.reason}</span>}
        </label>
      ))}
      <p className="mt-2 text-slate-400">
        Выберите карту до нажатия на имя. Эффекты появятся в итогах. При сбросе голосов карты вернутся.
      </p>
    </fieldset>
  )
}

export function CardFeed({ view }: { view: PlayerView }) {
  const events = view.log.filter((e) => e.action === 'Спецкарта')
  const last = events.at(-1)
  const [message, setMessage] = useState('')
  const lastKey = last && JSON.stringify(last)
  const previous = useRef(lastKey)
  useEffect(() => {
    if (lastKey === previous.current) return
    previous.current = lastKey
    if (!lastKey) return
    const event = JSON.parse(lastKey)
    setMessage(event.actorName + ' · ' + event.details)
    const timer = setTimeout(() => setMessage(''), 5500)
    return () => clearTimeout(timer)
  }, [lastKey])
  return (
    <>
      {message && (
        <button
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-11/12 max-w-md rounded-lg border border-acid-500 bg-[#101820] p-4 text-sm text-acid-400 shadow-xl"
          onClick={() => setMessage('')}
        >
          {message}
        </button>
      )}
      {!!events.length && (
        <details className="mb-3 rounded-lg border border-slate-800 px-4 py-2 text-xs text-slate-300">
          <summary className="cursor-pointer">
            Спецкарты · {events.length} · {last?.actorName} · {last?.details}
          </summary>
          {events
            .slice()
            .reverse()
            .map((e, i) => (
              <p key={i} className="mt-2">
                {new Date(e.t).toLocaleTimeString()} · {e.actorName} · {e.details}
              </p>
            ))}
        </details>
      )}
    </>
  )
}

export function CardsAdmin({ view }: { view: PlayerView }) {
  const socket = useSocket()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
  const [replacement, setReplacement] = useState('')
  const [slot, setSlot] = useState('specialCard')
  const players = [view.me, ...view.players].filter((p) => p.cardInfo)
  const player = players.find((p) => p.id === selected) ?? players[0]
  if (!player?.cardInfo) return null
  const info = player.cardInfo
  const playerId = player.id
  const manage = (data: HostCardInput) => {
    setError('')
    socket.emit('host_card', data, (res: any) => {
      if (!res?.ok) setError(res?.error ?? 'Ошибка управления')
    })
  }
  const events = view.log.filter((e) => e.action.startsWith('Спецкарт'))
  return (
    <div className="mx-2 grid gap-4 md:grid-cols-2 text-xs text-slate-300">
      <div className="panel p-4 space-y-3">
        <h2 className="uppercase font-bold">Управление спецкартами</h2>
        <select
          className={select}
          aria-label="Участник"
          value={playerId}
          onChange={(e) => {
            setSelected(e.target.value)
            setError('')
          }}
        >
          {players.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} {p.cardInfo?.blocked ? '· блокировка' : ''} {p.cardInfo?.protection ? '· защита' : ''}
            </option>
          ))}
        </select>
        {info.protection && <p className="text-acid-400">Защита от исключения · {cardName(view, info.protection)}</p>}
        {info.locked
          .filter((k) => !k.startsWith('specialCard'))
          .map((k) => (
            <p key={k}>До конца голосования открыто · {cardLabels[k]}</p>
          ))}
        <fieldset disabled={view.finished} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button className={button} onClick={() => manage({ action: 'block', playerId, blocked: !info.blocked })}>
              {info.blocked ? 'Разблокировать' : 'Заблокировать карты'}
            </button>
            <button
              className={button}
              onClick={() => {
                if (confirm('Снять защиту, принудительное раскрытие и вернуть активированные карты голосования?'))
                  manage({ action: 'cancel', playerId })
              }}
            >
              Сбросить эффекты
            </button>
            {info.protection && player.status === 'alive' && (
              <button
                className={button}
                onClick={() => {
                  if (confirm('Исключить игрока в обход защиты?'))
                    socket.emit('manual_eliminate', { playerId, force: true }, (r: any) => setError(r.error ?? ''))
                }}
              >
                Исключить в обход защиты
              </button>
            )}
          </div>
          <p className="text-slate-400">
            Блокировка возвращает активированные карты голосования и отключает пассивную защиту на будущее. Уже
            совершённые действия сохранятся.
          </p>
          {info.offers
            .filter(
              (c) =>
                c.cardId !== 'recon' &&
                (!votingCards.includes(c.cardId) || c.status === 'used') &&
                player.revealed[c.slot]
            )
            .map((c) => (
              <div key={c.instanceId} className="rounded border border-slate-700 p-3">
                <div className="flex flex-wrap justify-between gap-2 items-center">
                  <strong>{cardName(view, c.cardId)}</strong>
                  {c.status === 'used' && (
                    <button
                      className={button}
                      onClick={() => {
                        if (confirm('Вернуть карту без отмены её результата?'))
                          manage({ action: 'restore', playerId, instanceId: c.instanceId })
                      }}
                    >
                      Вернуть карту
                    </button>
                  )}
                </div>
                <CardAction view={view} offer={c} actor={playerId} />
              </div>
            ))}
          <p className="text-slate-400">
            Применение от имени игрока доступно для открытых карт с публичным действием. Разведка и тайные активации
            скрыты.
          </p>
          <div className="border-t border-slate-700 pt-3">
            <label>
              Замена карты
              <select className={select} value={slot} onChange={(e) => setSlot(e.target.value)}>
                <option value="specialCard">Спецкарта 1</option>
                <option value="specialCard2">Спецкарта 2</option>
              </select>
            </label>
            <select
              className={select}
              aria-label="Новая карта"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
            >
              <option value="">Выберите новую карту</option>
              {getPack(view.settings.packId).specialCards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              className={button + ' mt-2'}
              disabled={!replacement}
              onClick={() => {
                if (confirm('Заменить карту? Открытый слот останется видимым.'))
                  socket.emit(
                    'host_action',
                    { type: 'set_characteristic', payload: { playerId, key: slot, value: replacement } },
                    (r: any) => {
                      setError(r.error ?? '')
                      if (r.ok) setReplacement('')
                    }
                  )
              }}
            >
              Заменить
            </button>
          </div>
        </fieldset>
        {error && <p className="text-alarm-400">{error}</p>}
      </div>
      <div className="panel p-4 space-y-3">
        <h2 className="uppercase font-bold">Публичные действия</h2>
        {!events.length && <p>Пока никто не применял карты публично.</p>}
        {events.reverse().map((e, i) => (
          <p key={i}>
            {new Date(e.t).toLocaleTimeString()} · {e.actorName} · {e.details}
          </p>
        ))}
      </div>
    </div>
  )
}
