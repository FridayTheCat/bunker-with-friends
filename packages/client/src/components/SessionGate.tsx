import { type ReactNode } from 'react'
import type { PlayerView } from '@bunker/shared/pure'
import { useRoomSession } from '../hooks/useRoomSession'

interface SessionGateProps {
  code: string | null
  title: string
  subtitle?: string
  submitLabel?: string
  children: (view: PlayerView) => ReactNode
}

export default function SessionGate({ code, title, subtitle, submitLabel = 'Войти', children }: SessionGateProps) {
  const { view, status, name, setName, submit, busy, error } = useRoomSession(code)

  if (status === 'needName') {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#0b0f14]">
        <div className="panel p-8 max-w-md w-full text-center">
          <div className="text-acid-500 mono font-bold text-lg mb-1">BUNKER</div>
          <h1 className="text-lg font-bold text-slate-200 mb-1">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500 mb-6">{subtitle}</p>}
          <input
            className="w-full px-3 py-2 bg-[#0b0f14] border border-slate-700 rounded text-slate-200 focus:outline-none focus:border-acid-500 mb-3"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit(name)
            }}
            placeholder="Ваше имя"
            maxLength={30}
            autoFocus
          />
          <button
            className="w-full py-3 bg-acid-500 hover:bg-acid-600 text-black font-bold rounded disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={busy || name.trim().length < 2}
            onClick={() => submit(name)}
          >
            {busy ? 'Подключение…' : submitLabel}
          </button>
          {error && (
            <div className="mt-3 p-3 rounded bg-alarm-500/10 border border-alarm-500/30 text-alarm-400 text-sm">
              {error}
            </div>
          )}
        </div>
      </div>
    )
  }

  if (!view) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#0b0f14]">
        <div className="text-center">
          <div className="text-acid-500 mono font-bold text-lg mb-2">BUNKER</div>
          <p className="text-slate-400 text-sm">
            {status === 'error' ? 'Не удалось подключиться' : 'Подключение к комнате…'}
          </p>
          {error && <p className="text-alarm-400 text-xs mt-2">{error}</p>}
          {status === 'error' && (
            <button
              className="mt-4 px-4 py-2 text-sm border border-slate-600 rounded text-slate-200 hover:border-acid-500"
              onClick={() => submit(name)}
            >
              Попробовать снова
            </button>
          )}
        </div>
      </div>
    )
  }

  return <>{children(view)}</>
}
