import { useCallback, useEffect, useRef, useState } from 'react'
import type { PlayerView } from '@bunker/shared'
import { useGameStore } from '../store'
import { useSocket } from './useSocket'
import { safeStorage } from '../util/safeStorage'

export type SessionStatus = 'connecting' | 'needName' | 'ready' | 'error'

const DEAD_TOKEN_CODES = new Set(['RECONNECT_ERROR', 'NO_PLAYER', 'NO_ROOM'])

const tokenKey = (code: string, role: 'host' | 'player') => `bunker_${role}_${code}`

export function useRoomSession(code: string | null) {
  const socket = useSocket()
  const view = useGameStore((s) => s.view)
  const setView = useGameStore((s) => s.setView)
  const setMyToken = useGameStore((s) => s.setMyToken)
  const setRoomCode = useGameStore((s) => s.setRoomCode)

  const [name, setName] = useState(() => safeStorage.getItem('bunker_lobby_name') ?? '')
  const [status, setStatus] = useState<SessionStatus>('connecting')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const attemptRef = useRef<number | null>(null)
  const attemptIdRef = useRef(0)

  const clearAttempt = () => {
    if (attemptRef.current) {
      window.clearTimeout(attemptRef.current)
      attemptRef.current = null
    }
  }

  const armFallback = () => {
    clearAttempt()
    const id = ++attemptIdRef.current
    attemptRef.current = window.setTimeout(() => {
      if (id !== attemptIdRef.current) return
      if (!useGameStore.getState().view) {
        setStatus('needName')
        setError('Сервер не ответил. Попробуйте снова.')
      }
    }, 4000)
  }

  useEffect(() => {
    if (!code) {
      setStatus('needName')
      return
    }

    const current = useGameStore.getState()
    if (current.roomCode !== code) {
      setView(null)
      setMyToken(null)
    }

    let cancelled = false
    setStatus('connecting')
    setError('')

    const onState = ({ view: v, myToken }: { view: PlayerView; myToken: string }) => {
      if (cancelled) return
      setView(v)
      setMyToken(myToken)
      setRoomCode(v.code ?? code)
      setStatus('ready')
      setError('')
      clearAttempt()
    }
    const SESSION_LOST_CODES = new Set(['NO_SESSION', 'NO_ROOM', 'NO_PLAYER', 'RECONNECT_ERROR'])
    const DEAD_TOKEN_CODES = new Set(['RECONNECT_ERROR', 'NO_PLAYER', 'NO_ROOM'])
    const clearDeadSession = () => {
      if (code) {
        safeStorage.removeItem(tokenKey(code, 'host'))
        safeStorage.removeItem(tokenKey(code, 'player'))
      }
    }
    const tryJoinWithStoredName = () => {
      const storedName = safeStorage.getItem('bunker_lobby_name') ?? ''
      if (!storedName.trim()) return
      socket.emit('join', { code, name: storedName.trim() }, (res: any) => {
        if (cancelled) return
        if (res?.ok) {
          safeStorage.setItem(tokenKey(res.code, res.isHost ? 'host' : 'player'), res.token)
          safeStorage.setItem('bunker_lobby_name', storedName.trim())
          armFallback()
        } else {
          clearAttempt()
          setError(res?.error ?? 'Не удалось подключиться')
          setStatus('needName')
        }
      })
    }
    const onError = (e: { message?: string; code?: string }) => {
      if (cancelled) return
      if (e.code && DEAD_TOKEN_CODES.has(e.code)) {
        clearDeadSession()
        const storedName = safeStorage.getItem('bunker_lobby_name') ?? ''
        if (storedName.trim()) {
          tryJoinWithStoredName()
          return
        }
        setError(e.message ?? 'Ошибка соединения')
        setStatus('needName')
        return
      }
      if (e.code && !SESSION_LOST_CODES.has(e.code)) return
      setError(e.message ?? 'Ошибка соединения')
      setStatus('needName')
    }

    const endSession = (reason: string) => {
      if (code) {
        safeStorage.removeItem(tokenKey(code, 'host'))
        safeStorage.removeItem(tokenKey(code, 'player'))
      }
      sessionStorage.setItem('bunker_redirect_reason', reason ?? 'Сессия завершена')
      window.location.href = '/'
    }

    const onKicked = (data: { reason?: string }) => {
      if (cancelled) return
      endSession(data.reason ?? 'Сессия завершена')
    }
    const onRoomClosed = (data: { reason?: string }) => {
      if (cancelled) return
      endSession(data.reason ?? 'Комната закрыта')
    }

    socket.on('state', onState)
    socket.on('error', onError)
    socket.on('kicked', onKicked)
    socket.on('room_closed', onRoomClosed)

    const token = safeStorage.getItem(tokenKey(code, 'host')) ?? safeStorage.getItem(tokenKey(code, 'player'))
    const storedName = safeStorage.getItem('bunker_lobby_name') ?? ''

    const finish = (ok: boolean, res: any) => {
      if (cancelled) return
      if (ok) {
        armFallback()
      } else {
        clearAttempt()
        const deadToken = !res?.ok && res.error === 'Токен не найден'
        if (deadToken) {
          clearDeadSession()
          const storedName = safeStorage.getItem('bunker_lobby_name') ?? ''
          if (storedName.trim()) {
            tryJoinWithStoredName()
            return
          }
        }
        setError(res?.error ?? 'Не удалось подключиться')
        setStatus('needName')
      }
    }

    if (token) {
      socket.emit('reconnect', { token }, (res: any) => finish(!!res?.ok, res))
    } else if (storedName.trim()) {
      socket.emit('join', { code, name: storedName.trim() }, (res: any) => {
        if (res?.ok) {
          safeStorage.setItem(tokenKey(res.code, res.isHost ? 'host' : 'player'), res.token)
          safeStorage.setItem('bunker_lobby_name', storedName.trim())
        }
        finish(!!res?.ok, res)
      })
    } else {
      setStatus('needName')
    }

    return () => {
      cancelled = true
      clearAttempt()
      socket.off('state', onState)
      socket.off('error', onError)
      socket.off('kicked', onKicked)
      socket.off('room_closed', onRoomClosed)
    }
  }, [code, socket, setView, setMyToken, setRoomCode])

  const submit = useCallback(
    (rawName: string) => {
      if (!code) return
      const clean = rawName.trim()
      if (clean.length < 2) {
        setError('Имя должно содержать минимум 2 символа')
        return
      }
      setBusy(true)
      setError('')

      const token = safeStorage.getItem(tokenKey(code, 'host')) ?? safeStorage.getItem(tokenKey(code, 'player'))
      const done = (res: any) => {
        setBusy(false)
        if (res?.ok) {
          safeStorage.setItem(tokenKey(res.code, res.isHost ? 'host' : 'player'), res.token)
          safeStorage.setItem('bunker_lobby_name', clean)
          armFallback()
        } else {
          clearAttempt()
          setError(res?.error ?? 'Не удалось подключиться')
          setStatus('needName')
        }
      }

      if (token) socket.emit('reconnect', { token }, done)
      else socket.emit('join', { code, name: clean }, done)
    },
    [code]
  )

  return { view, status, name, setName, submit, busy, error }
}
