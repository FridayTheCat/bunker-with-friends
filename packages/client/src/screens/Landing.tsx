import { useState, useEffect } from 'react'
import { useSocket } from '../hooks/useSocket'
import { safeStorage } from '../util/safeStorage'

export default function Landing() {
  const socket = useSocket()
  const [name, setName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [createdCode, setCreatedCode] = useState<string | null>(null)
  const [copyState, setCopyState] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const reason = sessionStorage.getItem('bunker_redirect_reason')
    if (reason) {
      sessionStorage.removeItem('bunker_redirect_reason')
      setError(`Сессия завершена: ${reason}`)
    }
  }, [])

  useEffect(() => {
    const onError = (e: { message?: string }) => setError(e.message ?? 'Ошибка')
    socket.on('error', onError)
    return () => {
      socket.off('error', onError)
    }
  }, [socket])

  const handleCreate = () => {
    if (!name.trim()) {
      setError('Введите имя')
      return
    }
    setLoading(true)
    setError('')
    socket.emit('join', { code: '', name: name.trim() }, (res: any) => {
      setLoading(false)
      if (res.ok && res.created) {
        safeStorage.setItem('bunker_lobby_name', name.trim())
        safeStorage.setItem(`bunker_host_${res.code}`, res.token)
        setCreatedCode(res.code)
      } else {
        setError(res.error ?? 'Ошибка создания комнаты')
      }
    })
  }

  const handleJoin = () => {
    if (!joinCode.trim() || !name.trim()) {
      setError('Заполните код и имя')
      return
    }
    setLoading(true)
    setError('')
    socket.emit('join', { code: joinCode.trim().toUpperCase(), name: name.trim() }, (res: any) => {
      setLoading(false)
      if (res.ok) {
        safeStorage.setItem('bunker_lobby_name', name.trim())
        safeStorage.setItem(`bunker_player_${res.code}`, res.token)
        window.location.href = res.started || res.finished ? `/play/${res.code}` : `/lobby/${res.code}`
      } else {
        setError(res.error ?? 'Ошибка входа в комнату')
      }
    })
  }

  const enterCreatedRoom = () => {
    if (!createdCode) return
    window.location.href = `/lobby/${createdCode}`
  }

  const copyCode = async () => {
    if (!createdCode) return
    const link = `${window.location.origin}/lobby/${createdCode}`
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = link
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try {
        document.execCommand('copy')
      } catch {
        /* ignore */
      }
      document.body.removeChild(ta)
    }
    setCopyState('Скопировано')
    setTimeout(() => setCopyState(''), 2000)
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#0b0f14]">
      <div className="panel p-8 max-w-md w-full">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-acid-500 mono font-bold">BUNKER</span>
          <span className="text-slate-500 text-xs">онлайн-ролевая игра-дискуссия</span>
        </div>
        <p className="text-slate-400 text-sm mb-6">Компания друзей. 6–15 игроков. Ведущий управляет партией.</p>
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Ваше имя</label>
            <input
              className="w-full px-3 py-2 bg-[#0b0f14] border border-slate-700 rounded text-slate-200 focus:outline-none focus:border-acid-500"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="border-t border-slate-800/50 pt-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase mb-3">Создать комнату (вы — ведущий)</h3>
            <p className="text-xs text-slate-500 mb-3">
              Код комнаты сгенерируется автоматически — 5 символов (буквы и цифры, без O/0/I/1). Сообщите его друзьям
              для входа.
            </p>
            <button
              className="w-full py-3 bg-acid-500 hover:bg-acid-600 text-black font-bold rounded disabled:opacity-50"
              disabled={loading || !name.trim()}
              onClick={handleCreate}
            >
              {loading ? 'Создание…' : 'Создать комнату'}
            </button>
          </div>

          {createdCode && (
            <div className="border border-acid-500/30 rounded-lg p-4 bg-acid-500/10">
              <h3 className="text-xs font-bold text-acid-400 uppercase mb-2">Ваша комната готова</h3>
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xs text-slate-400">Код:</span>
                <span className="flex-1 mono text-acid-400 bg-[#0b0f14] px-2 py-1 rounded border border-acid-500/30 select-all">
                  {createdCode}
                </span>
                <button
                  className="px-2 py-1 text-xs text-slate-400 hover:text-white"
                  title="Скопировать"
                  onClick={copyCode}
                >
                  {copyState || 'Копировать'}
                </button>
              </div>
              <button
                className="w-full py-3 bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold rounded"
                onClick={enterCreatedRoom}
              >
                Перейти в лобби комнаты
              </button>
            </div>
          )}

          <div className="border-t border-slate-800/50 pt-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase mb-3">Войти в комнату</h3>
            <p className="text-xs text-slate-500 mb-3">Введите 5-символьный код комнаты, который прислал ведущий.</p>
            <input
              className="w-full px-3 py-2 bg-[#0b0f14] border border-slate-700 rounded text-acid-400 mono focus:outline-none focus:border-acid-500 uppercase"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="ABCDE"
              maxLength={5}
            />
            <button
              className="w-full py-3 mt-2 border border-slate-600 hover:border-acid-500 text-slate-200 rounded disabled:opacity-50"
              disabled={loading || !name.trim() || !joinCode.trim()}
              onClick={handleJoin}
            >
              {loading ? 'Вход…' : 'Войти в комнату'}
            </button>
          </div>

          {error && (
            <div className="p-3 rounded bg-alarm-500/10 border border-alarm-500/30 text-alarm-400 text-sm text-center">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
