import { useEffect, useRef } from 'react'
import { useSocket } from './useSocket'
import { useGameStore } from '../store'
import type { PlayerView } from '@bunker/shared/pure'

export function useGame() {
  const socket = useSocket()
  const setView = useGameStore((s) => s.setView)
  const setMyToken = useGameStore((s) => s.setMyToken)
  const setConnected = useGameStore((s) => s.setConnected)
  const setError = useGameStore((s) => s.setError)
  const initialized = useRef(false)

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('error', (err: { message?: string }) => setError(err.message ?? 'Ошибка сокета'))
    socket.on('state', ({ view, myToken }: { view: PlayerView; myToken: string }) => {
      setView(view)
      setMyToken(myToken)
    })

    return () => {
      socket.off('connect')
      socket.off('disconnect')
      socket.off('error')
      socket.off('state')
    }
  }, [socket, setView, setMyToken, setConnected, setError])

  const send = <T = any>(event: string, data: any, cb?: (r: T) => void): void => {
    socket.emit(event, data, (res: T) => cb?.(res))
  }

  return { socket, send }
}
