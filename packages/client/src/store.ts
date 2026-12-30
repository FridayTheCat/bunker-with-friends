import { create } from 'zustand'
import type { PlayerView, Pack } from '@bunker/shared/pure'

interface GameState {
  view: PlayerView | null
  myToken: string | null
  roomCode: string | null
  connected: boolean
  error: string | null
  activePack: Pack | null
  setView: (v: PlayerView | null) => void
  setMyToken: (t: string | null) => void
  setRoomCode: (c: string | null) => void
  setConnected: (c: boolean) => void
  setError: (e: string | null) => void
  setPack: (pack: Pack | null) => void
  reset: () => void
}

export const useGameStore = create<GameState>((set) => ({
  view: null,
  myToken: null,
  roomCode: null,
  connected: false,
  error: null,
  activePack: null,
  setView: (v) => set({ view: v }),
  setMyToken: (t) => set({ myToken: t }),
  setRoomCode: (c) => set({ roomCode: c }),
  setConnected: (c) => set({ connected: c }),
  setError: (e) => set({ error: e }),
  setPack: (pack) => set({ activePack: pack }),
  reset: () => set({ view: null, myToken: null, roomCode: null, connected: false, error: null, activePack: null })
}))
