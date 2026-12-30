import { useEffect } from 'react'
import type { Pack } from '@bunker/shared/pure'
import { BASE_PACK_ID } from '@bunker/shared/pure'
import { useSocket } from './useSocket'
import { useGameStore } from '../store'

const PACK_CACHE_KEY = (packId: string, version: number) => `bunker_pack_${packId}_v${version}`
const PACK_META_KEY = (packId: string) => `bunker_pack_meta_${packId}`

export function useActivePack(roomCode: string | null, packId: string | null): Pack | null {
  const socket = useSocket()
  const setPack = useGameStore((s) => s.setPack)
  const activePack = useGameStore((s) => s.activePack)

  useEffect(() => {
    const effectivePackId = packId ?? BASE_PACK_ID
    if (!socket || !roomCode) return

    // Try cache: read meta to get version, then read pack data
    try {
      const meta = localStorage.getItem(PACK_META_KEY(effectivePackId))
      if (meta) {
        const version = Number(meta)
        if (Number.isFinite(version)) {
          const cached = localStorage.getItem(PACK_CACHE_KEY(effectivePackId, version))
          if (cached) {
            const parsed = JSON.parse(cached)
            if (parsed && parsed.id === effectivePackId) {
              setPack(parsed)
            }
          }
        }
      }
    } catch {
      // ignore bad cache
    }

    socket.emit('get_pack', { packId: effectivePackId }, (res: any) => {
      if (!res?.ok || !res?.pack) return
      if (res.pack.id !== effectivePackId) return
      setPack(res.pack)
      try {
        localStorage.setItem(PACK_META_KEY(effectivePackId), String(res.pack.version))
        localStorage.setItem(PACK_CACHE_KEY(effectivePackId, res.pack.version), JSON.stringify(res.pack))
      } catch {
        // ignore quota errors
      }
    })

    const onPackData = (data: { pack: Pack }) => {
      if (data.pack.id !== effectivePackId) return
      setPack(data.pack)
      try {
        localStorage.setItem(PACK_META_KEY(effectivePackId), String(data.pack.version))
        localStorage.setItem(PACK_CACHE_KEY(effectivePackId, data.pack.version), JSON.stringify(data.pack))
      } catch {
        // ignore
      }
    }

    socket.on('pack_data', onPackData)
    return () => {
      socket.off('pack_data', onPackData)
    }
  }, [socket, roomCode, packId, setPack])

  return activePack
}

export function usePack(): Pack | null {
  return useGameStore((s) => s.activePack)
}
