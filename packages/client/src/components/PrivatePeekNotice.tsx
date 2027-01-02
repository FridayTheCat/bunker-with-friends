import { useEffect, useState } from 'react'
import type { Pack } from '@bunker/shared/pure'
import { resolveDescriptions } from '@bunker/shared/pure'
import { useSocket } from '../hooks/useSocket'
import Tooltip from './Tooltip'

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

interface PeekNotice {
  id: string
  sourceName: string
  key: string
  value: string
  expiresAt: number
}

export default function PrivatePeekNotice({ pack }: { pack: Pack | null }) {
  const socket = useSocket()
  const [, setTick] = useState(0)
  const [notices, setNotices] = useState<PeekNotice[]>([])

  useEffect(() => {
    const onPeek = (p: PeekNotice) => {
      setNotices((prev) => {
        const exists = prev.some((n) => n.id === p.id)
        if (exists) return prev
        const next = [...prev, p]
        return next
      })
    }
    socket.on('private_peek', onPeek)
    return () => {
      socket.off('private_peek', onPeek)
    }
  }, [socket])

  useEffect(() => {
    if (notices.length === 0) return
    const interval = setInterval(() => {
      setTick((t) => t + 1)
      const now = Date.now()
      setNotices((prev) => {
        const alive = prev.filter((n) => n.expiresAt > now)
        if (alive.length === prev.length) return prev
        return alive
      })
    }, 1000)
    const timers = notices.map((n) =>
      setTimeout(
        () => {
          setNotices((prev) => prev.filter((x) => x.id !== n.id))
        },
        Math.max(0, n.expiresAt - Date.now())
      )
    )
    return () => {
      clearInterval(interval)
      for (const t of timers) clearTimeout(t)
    }
  }, [notices])

  const close = (id: string) => setNotices((prev) => prev.filter((n) => n.id !== id))

  return (
    <>
      {notices.map((n) => {
        const secs = Math.max(0, Math.ceil((n.expiresAt - Date.now()) / 1000))
        const items = pack ? resolveDescriptions(n.key, n.value, pack) : []
        const content = items.length > 0 ? items.map((i) => i.description).join('\n\n') : null
        return (
          <div
            key={n.id}
            data-testid="private-peek-notice"
            className="fixed bottom-4 right-4 z-50 w-80 space-y-2 rounded border border-acid-500/50 bg-[#0b0f14] p-4 text-sm shadow-lg"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-acid-400">Тайный просмотр</span>
              <button className="text-xs text-slate-400 hover:text-slate-200" onClick={() => close(n.id)}>
                Закрыть
              </button>
            </div>
            <p className="text-xs text-slate-400">{n.sourceName}</p>
            <p className="text-xs text-slate-400">{labels[n.key] ?? n.key}</p>
            <p data-testid="private-peek-value" className="text-sm text-slate-100">
              {content ? <Tooltip content={content}>{n.value}</Tooltip> : n.value}
            </p>
            <p className="text-[11px] text-slate-500">{secs} с</p>
          </div>
        )
      })}
    </>
  )
}
