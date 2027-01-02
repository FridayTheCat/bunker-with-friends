import type { Room, Player, LogEntry } from '@bunker/shared'
import {
  DEFAULT_SETTINGS,
  generateCatastrophe,
  generateBunker,
  generateCode,
  newRevealedFlags,
  getPack
} from '@bunker/shared'
import fs from 'fs'
import path from 'path'

const SNAPSHOT_DIR = path.resolve(process.cwd(), 'snapshots')
const SNAPSHOT_INTERVAL_MS = 60_000
const EMPTY_ROOM_TTL_MS = 2 * 60 * 60 * 1000

export function makeId(): string {
  return crypto.randomUUID()
}

export function makeToken(): string {
  return Array.from({ length: 32 }, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]).join('')
}

export class RoomManager {
  rooms = new Map<string, Room>()
  private snapshotTimer?: NodeJS.Timeout
  private cleanupTimer?: NodeJS.Timeout

  constructor() {
    fs.mkdirSync(SNAPSHOT_DIR, { recursive: true })
    this.startSnapshots()
    this.startCleanup()
  }

  startSnapshots(): void {
    this.snapshotTimer = setInterval(() => this.snapshotAll(), SNAPSHOT_INTERVAL_MS)
    this.snapshotTimer.unref()
  }

  startCleanup(): void {
    this.cleanupTimer = setInterval(() => this.cleanupEmptyRooms(), EMPTY_ROOM_TTL_MS)
    this.cleanupTimer.unref()
  }

  stop(): void {
    if (this.snapshotTimer) clearInterval(this.snapshotTimer)
    if (this.cleanupTimer) clearInterval(this.cleanupTimer)
  }

  createRoom(hostName: string): Room {
    const code = generateCode()
    const hostToken = makeToken()
    const hostId = makeId()
    const playerToken = makeToken()
    const host: Player = {
      id: hostId,
      name: hostName,
      token: playerToken,
      isHost: true,
      status: 'alive',
      offline: false,
      character: null,
      revealed: newRevealedFlags(),
      voteTarget: null,
      cardsUsed: [],
      notes: '',
      hostNotes: '',
      lastSeen: Date.now(),
      _voteWeight: 1,
      _voteBanned: false
    }
    const settings = { ...DEFAULT_SETTINGS }
    const pack = getPack(settings.packId)
    const catastrophe = generateCatastrophe(pack)
    const room: Room = {
      code,
      hostToken,
      players: new Map([[hostId, host]]),
      seats: 0,
      catastrophe,
      bunker: generateBunker(pack, undefined, catastrophe.id),
      settings,
      speakingOrder: [],
      playerOrder: [],
      currentSpeakerIndex: 0,
      votes: new Map(),
      log: [],
      createdAt: Date.now(),
      lastActivity: Date.now(),
      started: false,
      finished: false,
      voting: false,
      finalTally: null
    }
    this.rooms.set(code, room)
    this.log(room, null, 'Создана комната', `Ведущий: ${hostName}`)
    return room
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(code)
  }

  removeRoom(code: string): boolean {
    return this.rooms.delete(code)
  }

  joinRoom(code?: string, name?: string): { room: Room; player: Player; created: boolean } {
    if (!name) throw new Error('Укажите имя')

    if (!code) {
      let generated = code
      do {
        generated = generateCode()
      } while (this.rooms.has(generated))
      const room = this.createRoom(name)
      const hostId = Array.from(room.players.keys())[0]
      const host = room.players.get(hostId)!
      return { room, player: host, created: true }
    }

    const existing = this.getRoom(code)
    if (!existing) throw new Error('Комната не найдена')
    if (existing.players.size >= 15) throw new Error('Достигнут лимит 15 игроков')

    const playerId = makeId()
    const playerToken = makeToken()
    const spectator = existing.started === true || existing.finished === true
    const player: Player = {
      id: playerId,
      name,
      token: playerToken,
      isHost: false,
      status: spectator ? 'spectator' : 'alive',
      offline: false,
      character: null,
      revealed: newRevealedFlags(),
      voteTarget: null,
      cardsUsed: [],
      notes: '',
      hostNotes: '',
      lastSeen: Date.now(),
      _voteWeight: 1,
      _voteBanned: false
    }
    existing.players.set(playerId, player)
    existing.lastActivity = Date.now()
    this.log(existing, null, spectator ? 'Наблюдатель вошёл' : 'Игрок вошёл', name)
    return { room: existing, player, created: false }
  }

  reconnectPlayer(token: string): { room: Room; player: Player; isHost: boolean } | null {
    for (const room of this.rooms.values()) {
      const host = Array.from(room.players.values()).find((p) => p.isHost)
      if (host && room.hostToken === token) {
        host.offline = false
        host.lastSeen = Date.now()
        room.lastActivity = Date.now()
        this.log(room, host.id, 'Ведущий переподключился', host.name)
        return { room, player: host, isHost: true }
      }
      const player = Array.from(room.players.values()).find((p) => p.token === token)
      if (player) {
        player.offline = false
        player.lastSeen = Date.now()
        room.lastActivity = Date.now()
        this.log(room, player.id, 'Игрок переподключился', player.name)
        return { room, player, isHost: player.isHost }
      }
    }
    return null
  }

  setOffline(playerId: string, offline: boolean): void {
    for (const room of this.rooms.values()) {
      const player = room.players.get(playerId)
      if (player) {
        player.offline = offline
        player.lastSeen = Date.now()
        return
      }
    }
  }

  log(room: Room, actorId: string | null, action: string, details: string, hostOnly = false): void {
    const actor = actorId ? room.players.get(actorId) : null
    const entry: LogEntry = {
      t: Date.now(),
      actor: actorId,
      actorName: actor ? actor.name : null,
      action,
      details
    }
    if (hostOnly) entry.hostOnly = true
    room.log.push(entry)
    if (room.log.length > 500) room.log.shift()
  }

  getLog(room: Room): LogEntry[] {
    return room.log.slice()
  }

  snapshotAll(): void {
    const data: Record<string, unknown> = {}
    for (const [code, room] of this.rooms) {
      data[code] = {
        hostToken: room.hostToken,
        started: room.started,
        finished: room.finished,
        voting: room.voting,
        seats: room.seats,
        players: Array.from(room.players.values()).map((p) => ({
          id: p.id,
          name: p.name,
          isHost: p.isHost,
          status: p.status,
          offline: p.offline,
          character: p.character,
          revealed: p.revealed,
          cardsUsed: p.cardsUsed,
          notes: p.notes,
          hostNotes: p.hostNotes,
          lastSeen: p.lastSeen,
          _supportToken: p._supportToken
        })),
        catastrophe: room.catastrophe,
        bunker: room.bunker,
        settings: room.settings,
        packId: room.settings.packId,
        packVersion: getPack(room.settings.packId)?.version ?? null,
        votes: Array.from(room.votes.entries()),
        log: room.log,
        lastActivity: room.lastActivity,
        groupSupportToken: room.groupSupportToken
      }
    }
    fs.writeFileSync(path.join(SNAPSHOT_DIR, 'rooms.json'), JSON.stringify(data, null, 2))
  }

  private cleanupEmptyRooms(): void {
    const now = Date.now()
    for (const [code, room] of this.rooms) {
      const hasConnected = Array.from(room.players.values()).some((p) => !p.offline)
      if (!hasConnected && now - room.lastActivity > EMPTY_ROOM_TTL_MS) {
        this.rooms.delete(code)
        console.log(`Room ${code} removed (empty TTL)`)
      }
    }
  }
}
