import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { getSocket } from '../socket'

const SocketContext = createContext<{ socket: ReturnType<typeof getSocket> } | null>(null)

export function SocketProvider({ children }: { children: ReactNode }) {
  const socketRef = useRef<ReturnType<typeof getSocket> | null>(null)
  if (!socketRef.current) {
    socketRef.current = getSocket()
  }
  const socket = socketRef.current
  return <SocketContext.Provider value={{ socket }}>{children}</SocketContext.Provider>
}

export function useSocket() {
  const ctx = useContext(SocketContext)
  if (!ctx) throw new Error('useSocket must be used within SocketProvider')
  return ctx.socket
}
