import { io, Socket } from 'socket.io-client'

let socketInstance: Socket | null = null

export function getSocket(): Socket {
  if (!socketInstance) {
    const url = import.meta.env.DEV ? 'http://localhost:4000' : undefined
    socketInstance = io(url, { transports: ['websocket', 'polling'] })
  }
  return socketInstance
}
