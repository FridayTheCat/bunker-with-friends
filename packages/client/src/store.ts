import { create } from 'zustand'
import type { PlayerView } from '@bunker/shared'

interface GameState {
  view: PlayerView | null
  myToken: string | null
  roomCode: string | null
  connected: boolean
  error: string | null
  setView: (v: PlayerView | null) => void
  setMyToken: (t: string | null) => void
  setRoomCode: (c: string | null) => void
  setConnected: (c: boolean) => void
  setError: (e: string | null) => void
  reset: () => void
}

export const useGameStore = create<GameState>((set) => ({
  view: null,
  myToken: null,
  roomCode: null,
  connected: false,
  error: null,
  setView: (v) => set({ view: v }),
  setMyToken: (t) => set({ myToken: t }),
  setRoomCode: (c) => set({ roomCode: c }),
  setConnected: (c) => set({ connected: c }),
  setError: (e) => set({ error: e }),
  reset: () => set({ view: null, myToken: null, roomCode: null, connected: false, error: null })
}))
