import { useState } from 'react'
import {
  type PlayerView,
  type EventOptions,
  type TalentView,
  type EventCommand,
  defaultOptions,
  levels,
  categoryNames,
  skillNames,
  results
} from '@bunker/shared'
import { useSocket } from '../hooks/useSocket'

const btn = 'rounded border border-slate-600 px-3 py-2 text-xs text-slate-200 hover:border-acid-400 disabled:opacity-40'
const main = 'rounded bg-acid-400 px-3 py-2 text-xs font-bold text-black hover:bg-acid-300 disabled:opacity-40'
const field = 'w-full min-w-0 bg-slate-950 text-slate-200 rounded border border-slate-600 p-2 text-xs'
const title = 'text-xs uppercase tracking-wider font-bold text-slate-400'
type Props = { view: PlayerView }
function useCommand(view: PlayerView) {
  const socket = useSocket()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  function send(command: EventCommand) {
    if (busy) return
    setBusy(true)
    setError('')
    socket
      .timeout(7000)
      .emit(
        'event_action',
        { ...command, eventId: view.events?.active?.id },
        (err: Error | null, response: { ok: boolean; error?: string }) => {
          setBusy(false)
          if (err || !response?.ok) setError(response?.error ?? 'Нет ответа. Проверьте подключение.')
        }
      )
  }
  return {
    send,
    busy,
    message: error ? (
      <p className="text-alarm-400 text-xs mt-2" role="alert">
        {error}
      </p>
    ) : null
  }
}
const toggles = {
  abilities: 'Уникальные способности и помощь профессией',
  experience: 'Учитывать стаж при подсчёте очков',
  enabled: 'Случайные события',
  hobbies: 'Помощь через хобби',
  items: 'Инвентарь и оборудование',
  themed: 'Учитывать катастрофу',
  positive: 'Положительные события',
  seats: 'Изменение числа мест',
  critical: 'Критические события',
  choices: 'Моральные дилеммы'
}
export function EventSettings({ view }: { view: PlayerView }) {
  const socket = useSocket()
  const o = { ...defaultOptions, ...view.settings.events }
  const [error, setError] = useState('')
  function change(patch: Partial<EventOptions>) {
    socket.emit('update_settings', { settings: { events: patch } }, (r: { error?: string }) => setError(r.error ?? ''))
  }
  return (
    <details className="rounded border border-slate-700 px-3 py-3 text-xs text-slate-300">
      <summary className="cursor-pointer text-sm font-medium text-acid-400">Профессии и события</summary>
      <fieldset className="mt-4 grid gap-3" disabled={!view.me.isHost}>
        {(Object.keys(toggles) as (keyof typeof toggles)[]).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input
              className="accent-lime-500"
              type="checkbox"
              checked={o[k]}
              onChange={(e) => change({ [k]: e.target.checked })}
            />
            {toggles[k]}
          </label>
        ))}
        <label>
          Когда запускать
          <select
            className={field + ' mt-1'}
            disabled={!o.enabled}
            value={o.frequency}
            onChange={(e) => change({ frequency: e.target.value as EventOptions['frequency'] })}
          >
            <option value="manual">По решению ведущего</option>
            <option value="each">После исключения</option>
            <option value="second">После каждого второго исключения</option>
            <option value="vote">После голосования</option>
          </select>
        </label>
        <label>
          Сложность
          <select
            className={field + ' mt-1'}
            disabled={!o.enabled}
            value={o.difficulty}
            onChange={(e) => change({ difficulty: e.target.value as EventOptions['difficulty'] })}
          >
            <option value="easy">Облегчённая</option>
            <option value="normal">Обычная</option>
            <option value="hard">Высокая</option>
          </select>
        </label>
        <p>
          Отключите способности и события для классической партии. Без учёта стажа доступные профессии дают 2 очка по
          основному навыку и 1 по дополнительным.
        </p>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </details>
  )
}
export function TalentAction({ view, talent }: { view: PlayerView; talent: TalentView }) {
  const { send, busy, message } = useCommand(view)
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const { status, effect, choices, limit, skills } = talent
  const targets = chosen.filter((x) => choices.some((c) => c.id === x))
  if (!effect || !view.settings.events?.abilities) return null
  const privateAction = [
    'inspect',
    'inspectBag',
    'inspectFact',
    'investigate',
    'readFear',
    'peekType',
    'peek',
    'choose',
    'predictFood'
  ].includes(effect)
  return (
    <div className="pt-2 text-xs space-y-2">
      <div className="flex flex-wrap gap-1">
        {skills
          .filter((s) => s.points > 0)
          .map((s) => (
            <span key={s.name} className="rounded bg-slate-800 px-2 py-1 text-slate-300">
              {s.name} <strong className="text-acid-400">+{s.points}</strong>
            </span>
          ))}
      </div>
      {status ? (
        <p className="text-slate-400">{status}</p>
      ) : !open ? (
        <button className={btn} onClick={() => setOpen(true)}>
          Применить способность
        </button>
      ) : (
        <>
          <p className="text-orange-300">
            {effect === 'choose' && !limit
              ? 'Просмотр событий потратит способность. Затем выберите одно из них.'
              : privateAction
                ? 'Результат видите только вы.'
                : view.events?.active
                  ? 'При подведении итогов способность станет публичной и будет потрачена.'
                  : 'Способность будет раскрыта и потрачена.'}
          </p>
          {limit > 0 && (
            <div className="flex flex-wrap gap-2">
              {choices.map((c) => (
                <button
                  key={c.id}
                  aria-pressed={targets.includes(c.id)}
                  className={targets.includes(c.id) ? main : btn}
                  onClick={() =>
                    setChosen(
                      targets.includes(c.id) ? targets.filter((t) => t !== c.id) : [...targets, c.id].slice(-limit)
                    )
                  }
                >
                  {c.name}
                </button>
              ))}
              {limit === 2 && <span className="self-center">Целей до двух</span>}
            </div>
          )}
          <div className="flex gap-2">
            <button
              className={main}
              disabled={busy || (!!limit && !targets.length)}
              onClick={() => send({ type: 'ability', effect, entryId: talent.entryId, targets })}
            >
              {effect === 'choose' && !limit ? 'Посмотреть события' : 'Подтвердить действие'}
            </button>
            <button className={btn} onClick={() => setOpen(false)}>
              Отмена
            </button>
          </div>
        </>
      )}
      {message}
    </div>
  )
}

function Active({ view, admin }: Props & { admin: boolean }) {
  const a = view.events!.active!
  const [regular, setRegular] = useState('')
  const [gear, setGear] = useState('')
  const [override, setOverride] = useState('')
  const [secondTarget, setSecondTarget] = useState('')
  const [target, setTarget] = useState('')
  const { send, busy, message } = useCommand(view)
  const e = a.event
  const vote = !!e.routes && a.route === undefined
  const plan = a.route === undefined ? undefined : e.routes?.[a.route]
  const skills = plan?.skills ?? e.skills
  const players = [view.me, ...view.players]
  const outcome = override === '' ? a.level : Number(override)
  const effects = plan && outcome >= 2 ? plan.result : e.outcomes[outcome]
  const needsTarget = !!plan && (effects.includes('return') || effects.includes('heal'))
  const describe = (k: keyof typeof results) =>
    !view.settings.events?.seats && (k === 'seatLoss' || k === 'seatGain') ? 'Изменение мест отключено' : results[k]
  const split = !!plan && effects.filter((k) => k === 'heal').length > 1
  const candidates = players.filter((p) => p.status === (effects.includes('return') ? 'eliminated' : 'alive'))
  const canPlay = view.me.status === 'alive'
  const chosen = a.pledge || a.reserved
  const canHost = view.me.isHost
  return (
    <section className="panel border-orange-400/40 overflow-hidden">
      <div className="h-1 bg-orange-400" />
      <div className="p-4 space-y-4 text-slate-300 text-xs">
        <div className="flex items-center justify-between gap-3">
          <span className={title + ' text-orange-300'}>Событие · {categoryNames[e.category]}</span>
          {!!skills.length && <span className="mono text-slate-400">Цель · {a.difficulty}</span>}
        </div>
        <div>
          <h2 className="text-xl font-bold text-white">{e.name}</h2>
          <p className="mt-1 text-sm leading-5">{e.story}</p>
        </div>
        {vote ? (
          <div className="grid gap-2">
            <p>Выберите план. Это отдельное решение группы, без эффектов спецкарт.</p>
            {e.routes!.map((route, i) => (
              <div key={i} className="flex gap-2">
                <button
                  className={
                    (a.myVote === i ? 'border-acid-400 bg-acid-400/10 ' : 'border-slate-700 ') +
                    'rounded border text-left flex-1 p-3'
                  }
                  disabled={!canPlay || busy}
                  onClick={() => send({ type: 'route', index: i })}
                >
                  <span className="float-right text-acid-400 mono">{a.counts[i]} гол.</span>
                  <strong>{route.name}</strong>
                  <span className="block text-slate-400 mt-1">
                    {route.skills.map((k) => skillNames[k]).join(' / ') || 'Сразу'} ·{' '}
                    {route.result.map(describe).join(', ')}
                  </span>
                </button>
                {canHost && (
                  <button className={btn} disabled={busy} onClick={() => send({ type: 'commitRoute', index: i })}>
                    Принять
                  </button>
                )}
              </div>
            ))}
            {canHost && (
              <button className={main} disabled={busy} onClick={() => send({ type: 'commitRoute' })}>
                Принять выбор большинства
              </button>
            )}
          </div>
        ) : (
          <>
            {plan && <p className="text-acid-400 font-semibold">План · {plan.name}</p>}
            {skills.length > 0 && (
              <>
                <div>
                  <div className="flex flex-wrap gap-2 justify-between mb-2">
                    <span>{skills.map((k) => skillNames[k]).join(' / ')}</span>
                    <strong className="mono text-acid-400">
                      {a.score} / {a.difficulty} · {levels[a.level]}
                    </strong>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-acid-400 transition-all"
                      style={{ width: Math.min(100, (a.score * 100) / a.difficulty) + '%' }}
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-1">
                  {levels.map((text, i) => (
                    <div
                      key={text}
                      className={
                        'p-2 rounded border ' +
                        (i === a.level ? 'border-acid-400/60 bg-acid-400/5' : 'border-slate-800')
                      }
                    >
                      <div className="font-semibold">
                        {text} · {Math.ceil((i * a.difficulty) / 2)}+
                      </div>
                      <div className="text-slate-400 mt-1">
                        {(plan && i >= 2 ? plan.result : e.outcomes[i]).map(describe).join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
                {a.entries.length > 0 && (
                  <div className="space-y-1">
                    {a.entries.map((entry, i) => (
                      <div className="flex gap-2" key={i}>
                        <strong>{entry.name}</strong>
                        <span>{entry.label}</span>
                        <span className="ml-auto mono text-acid-400">+{entry.points}</span>
                      </div>
                    ))}
                  </div>
                )}
                {canPlay && !admin && (
                  <div className="space-y-2 bg-slate-950/40 rounded p-3">
                    <h3 className={title}>Ваша помощь</h3>
                    {a.pledge ? (
                      <p>Вклад зарезервирован до подведения итогов.</p>
                    ) : (
                      <>
                        <p>
                          Выберите один навык и один предмет или что-то одно. Участники увидят выбранный вклад. Название
                          профессии останется скрытым.
                        </p>
                        <div className="flex gap-2 flex-wrap">
                          {a.offers.map((x) => {
                            const item = x.kind === 'bigInventory' || x.kind === 'backpack'
                            const checked = (item ? gear : regular) === x.id
                            return (
                              <button
                                key={x.id}
                                aria-pressed={checked}
                                className={checked ? main : btn}
                                onClick={() => (item ? setGear : setRegular)(checked ? '' : x.id)}
                              >
                                {x.label} · +{x.points}
                                {x.consumed ? ' · расходуется' : ''}
                              </button>
                            )
                          })}
                        </div>
                        {a.offers.length ? (
                          <button
                            className={main}
                            disabled={busy || (!regular && !gear)}
                            onClick={() => {
                              send({ type: 'contribute', main: regular || undefined, item: gear || undefined })
                              setRegular('')
                              setGear('')
                            }}
                          >
                            Предложить помощь
                          </button>
                        ) : (
                          <p className="text-slate-400">
                            Подходящих навыков или предметов нет. Проверьте особые способности ниже.
                          </p>
                        )}
                      </>
                    )}
                    {chosen && (
                      <button className={btn} disabled={busy} onClick={() => send({ type: 'withdraw' })}>
                        Отозвать всю помощь
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {!skills.length && <p>{effects.map(describe).join(' · ')}</p>}
            {canHost && (
              <div className="space-y-2">
                {admin && !!skills.length && (
                  <select
                    aria-label="Решение ведущего"
                    className={field}
                    value={override}
                    onChange={(evt) => setOverride(evt.target.value)}
                  >
                    <option value="">По очкам</option>
                    {levels.map((l, i) => (
                      <option key={l} value={i}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
                {needsTarget && (
                  <select
                    aria-label="Получатель"
                    className={field}
                    value={target}
                    onChange={(evt) => setTarget(evt.target.value)}
                  >
                    <option value="">Выберите игрока</option>
                    {candidates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                {split && (
                  <select
                    aria-label="Второй получатель"
                    className={field}
                    value={secondTarget}
                    onChange={(evt) => setSecondTarget(evt.target.value)}
                  >
                    <option value="">Второй получатель</option>
                    {candidates
                      .filter((p) => p.id !== target)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                )}
                <button
                  className={main}
                  disabled={busy || (needsTarget && !target) || (split && (!secondTarget || secondTarget === target))}
                  onClick={() => {
                    if (confirm('Завершить событие? ' + effects.map(describe).join(' · ')))
                      send({
                        type: 'finish',
                        level: override === '' ? undefined : Number(override),
                        targetId: needsTarget ? target : undefined,
                        secondTargetId: split ? secondTarget : undefined
                      })
                  }}
                >
                  Завершить событие
                </button>
              </div>
            )}
          </>
        )}
        {canHost && (
          <button
            className={btn}
            disabled={busy}
            onClick={() => {
              if (confirm('Отменить событие и снять резервы? Открытая информация останется известна.'))
                send({ type: 'cancel' })
            }}
          >
            Отменить событие
          </button>
        )}
        {message}
      </div>
    </section>
  )
}

export function Events({ view, admin = false }: Props & { admin?: boolean }) {
  const s = view.events
  const { send, busy, message } = useCommand(view)
  const [event, setEvent] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [person, setPerson] = useState('')
  if (!s) return null
  const host = view.me.isHost && !view.finished && !view.voting
  const t = s.admin?.find((x) => x.id === person) ?? s.admin?.[0]
  const selected = s.deck?.find((e) => e.id === event)
  return (
    <div className="space-y-3 text-xs text-slate-300 empty:hidden">
      {s.active ? (
        <Active view={view} key={s.active.id} admin={admin} />
      ) : (
        host &&
        view.settings.events?.enabled && (
          <div className="panel p-3 flex flex-wrap items-center gap-3">
            <strong className={title}>События · {s.remaining} доступно</strong>
            {admin && (
              <>
                <select
                  aria-label="Событие из колоды"
                  className={field}
                  value={event}
                  onChange={(e) => setEvent(e.target.value)}
                >
                  <option value="">Взять верхнее событие</option>
                  {s.deck?.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} · {categoryNames[e.category]} · {e.difficulty}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Цель в очках"
                  className={field}
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                >
                  <option value="">Сложность по составу группы</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
                    <option value={i} key={i}>
                      {i} очк.
                    </option>
                  ))}
                </select>
                {selected && <p>{selected.story}</p>}
              </>
            )}
            <button
              className={main + ' ml-auto'}
              disabled={busy || !s.remaining}
              onClick={() => {
                send({ type: 'start', id: selected?.id, difficulty: difficulty ? Number(difficulty) : undefined })
                setEvent('')
              }}
            >
              {selected ? 'Запустить событие' : 'Случайное событие'}
            </button>
          </div>
        )
      )}
      {admin && host && t && (
        <div className="panel p-4 space-y-3">
          <h3 className={title}>Профессиональные способности</h3>
          <select
            aria-label="Участник события"
            className={field}
            value={t.id}
            onChange={(e) => setPerson(e.target.value)}
          >
            {s.admin?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {t.entries.map((entry, i) => (
            <div key={i} className="flex flex-wrap gap-2 items-center">
              <span>Профессия №{i + 1}</span>
              <button
                className={btn}
                onClick={() =>
                  send({ type: 'manage', playerId: t.id, index: i, mode: entry.blocked ? 'unblock' : 'block' })
                }
              >
                {entry.blocked ? 'Разблокировать' : 'Заблокировать'}
              </button>
              <button
                className={btn}
                onClick={() => {
                  if (confirm('Вернуть одноразовую способность без отмены её последствий?'))
                    send({ type: 'manage', playerId: t.id, index: i, mode: 'restore' })
                }}
              >
                Вернуть способность
              </button>
            </div>
          ))}
        </div>
      )}
      {message}
      {!!(s.wards.length || s.damaged.length) && (
        <div className="panel px-3 py-2 space-y-1">
          {!!s.wards.length && <p className="text-acid-400">Защита · {s.wards.join(', ')}</p>}
          {!!s.damaged.length && <p className="text-orange-300">Повреждено · {s.damaged.join(', ')}</p>}
        </div>
      )}
      {!admin && s.privateLog.length > 0 && (
        <div className="panel p-3">
          <strong className="text-acid-400">Только вам · результаты способностей</strong>
          {s.privateLog
            .slice()
            .reverse()
            .map((line, i) => (
              <p key={i} className="mt-1">
                {line}
              </p>
            ))}
        </div>
      )}
      {!!s.history.length && (
        <div className="panel p-3 space-y-2">
          {s.history
            .slice()
            .reverse()
            .map((log, i) => (
              <details key={log.id} open={i === 0}>
                <summary className="cursor-pointer font-semibold">
                  {log.name} · {log.outcome} · {log.score}/{log.difficulty}
                </summary>
                <p className="my-1 text-orange-300">
                  {log.route && log.route + ' · '}
                  {log.changes.join(' · ')}
                </p>
                <p className="text-slate-400">{log.participants.join(' / ')}</p>
              </details>
            ))}
        </div>
      )}
    </div>
  )
}
