import type { Server, Socket } from 'socket.io'
import type { Room, Player } from '@bunker/shared'
import { z } from 'zod'
import {
  JoinRoomSchema,
  ReconnectSchema,
  StartGameSchema,
  RevealSchema,
  HideRevealSchema,
  ChatSchema,
  VoteSchema,
  ClearVotesSchema,
  ManualEliminateSchema,
  ManualReturnSchema,
  SaveNoteSchema,
  UpdateSettingsSchema,
  GetPackSchema,
  LeaveRoomSchema,
  KickFromLobbySchema,
  ResetToLobbySchema,
  CloseRoomSchema,
  seatsFor,
  DEFAULT_SETTINGS,
  characterTextValue,
  BASE_PACK,
  getPack,
  REVEAL_KEYS,
  listPackManifests
} from '@bunker/shared'
import { RoomManager } from './room'
import { GameEngine } from './game'

interface SocketInfo {
  roomCode: string
  playerId: string
  isHost: boolean
}

const PEEK_TTL_MS = 60_000

export function setupSockets(io: Server, rm: RoomManager, ge: GameEngine): void {
  const sockets = new Map<string, SocketInfo>()

  const emitError = (socket: Socket, message: string, code?: string) => {
    socket.emit('error', { message, code })
  }

  const broadcastState = (roomCode: string) => {
    const room = rm.getRoom(roomCode)
    if (!room) return
    for (const [sid, info] of sockets) {
      if (info.roomCode !== roomCode) continue
      const sock = io.sockets.sockets.get(sid)
      if (!sock) continue
      const player = room.players.get(info.playerId)
      if (!player) continue
      try {
        sock.emit('state', {
          view: ge.getPlayerView(room, info.playerId),
          myToken: player.token
        })
      } catch {
        // skip a player whose view cannot be built; do not block the whole broadcast
      }
    }
  }

  const requirePlayer = (socket: Socket): { room: Room; player: Player; info: SocketInfo } | null => {
    const info = sockets.get(socket.id)
    if (!info) {
      emitError(socket, 'Нет сессии', 'NO_SESSION')
      return null
    }
    const room = rm.getRoom(info.roomCode)
    if (!room) {
      emitError(socket, 'Комната не найдена', 'NO_ROOM')
      return null
    }
    const player = room.players.get(info.playerId)
    if (!player) {
      emitError(socket, 'Игрок не найден', 'NO_PLAYER')
      return null
    }
    return { room, player, info }
  }

  io.on('connection', (socket) => {
    socket.on('join', async (data, cb) => {
      try {
        const input = JoinRoomSchema.parse(data)
        const { room, player, created } = rm.joinRoom(input.code, input.name)
        sockets.set(socket.id, { roomCode: room.code, playerId: player.id, isHost: player.isHost })
        socket.join(room.code)
        if (cb)
          cb({
            ok: true,
            playerId: player.id,
            token: player.token,
            code: room.code,
            isHost: player.isHost,
            created,
            started: room.started,
            finished: room.finished
          })
        broadcastState(room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'JOIN_ERROR')
      }
    })

    socket.on('reconnect', async (data, cb) => {
      try {
        const input = ReconnectSchema.parse(data)
        const res = rm.reconnectPlayer(input.token)
        if (!res) throw new Error('Токен не найден')
        sockets.set(socket.id, { roomCode: res.room.code, playerId: res.player.id, isHost: res.isHost })
        socket.join(res.room.code)
        if (cb)
          cb({
            ok: true,
            playerId: res.player.id,
            token: res.player.token,
            code: res.room.code,
            isHost: res.isHost,
            started: res.room.started,
            finished: res.room.finished
          })
        broadcastState(res.room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'RECONNECT_ERROR')
      }
    })

    socket.on('start_game', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        StartGameSchema.parse(data)
        ge.startGame(cur.room, cur.player.id)
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'START_ERROR')
      }
    })

    socket.on('reveal', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = RevealSchema.parse(data)
        ge.reveal(cur.room, cur.player.id, input.keys)
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'REVEAL_ERROR')
      }
    })

    socket.on('hide_reveal', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = HideRevealSchema.parse(data)
        ge.hideReveal(cur.room, cur.player.id, input.keys)
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'HIDE_REVEAL_ERROR')
      }
    })

    socket.on('chat', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = ChatSchema.parse(data)
        const t = Date.now()
        cur.room.log.push({ t, actor: cur.player.id, actorName: cur.player.name, action: 'Чат', details: input.text })
        if (cur.room.log.length > 500) cur.room.log.shift()
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
        io.to(cur.room.code).emit('log_entry', {
          t,
          actor: cur.player.id,
          actorName: cur.player.name,
          action: 'Чат',
          details: input.text
        })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'CHAT_ERROR')
      }
    })

    socket.on('vote', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = VoteSchema.parse(data)
        ge.vote(cur.room, cur.player.id, input.targetId)
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'VOTE_ERROR')
      }
    })

    socket.on('clear_votes', (_data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        ClearVotesSchema.parse(_data)
        ge.clearVotes(cur.room, cur.player.id)
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'CLEAR_VOTES_ERROR')
      }
    })

    socket.on('leave_room', (_data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        LeaveRoomSchema.parse(_data)
        if (cur.room.started) throw new Error('Выйти можно только из лобби')
        if (cur.player.isHost) throw new Error('Ведущий не может выйти из лобби — закройте комнату')

        const { room, player } = cur
        room.players.delete(player.id)
        room.speakingOrder = room.speakingOrder.filter((id) => id !== player.id)
        room.playerOrder = room.playerOrder.filter((id) => id !== player.id)
        room.votes.delete(player.id)

        const alive = Array.from(room.players.values()).filter((p) => p.status === 'alive')
        room.seats = ge.seatsForRoom(room)

        rm.log(room, null, 'Игрок вышел из лобби', player.name)

        socket.leave(room.code)
        sockets.delete(socket.id)
        if (cb) cb({ ok: true })
        broadcastState(room.code)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'LEAVE_ERROR')
      }
    })

    socket.on('manual_eliminate', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = ManualEliminateSchema.parse(data)
        ge.manualEliminate(cur.room, cur.player.id, input.playerId)
        broadcastState(cur.room.code)
        if (cb) cb({ ok: true })
        io.to(cur.room.code).emit('eliminated', { playerId: input.playerId, reason: 'Ручное исключение ведущего' })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'ELIMINATE_ERROR')
      }
    })

    socket.on('manual_return', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = ManualReturnSchema.parse(data)
        ge.manualReturn(cur.room, cur.player.id, input.playerId)
        broadcastState(cur.room.code)
        if (cb) cb({ ok: true })
        io.to(cur.room.code).emit('returned', { playerId: input.playerId })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'RETURN_ERROR')
      }
    })

    socket.on('finish_game', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        ge.finishGame(cur.room, cur.player.id)
        broadcastState(cur.room.code)
        if (cb) cb({ ok: true })
        io.to(cur.room.code).emit('game_finished', { by: cur.player.id })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'FINISH_ERROR')
      }
    })

    socket.on('undo_finish', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        ge.undoFinish(cur.room, cur.player.id)
        broadcastState(cur.room.code)
        if (cb) cb({ ok: true })
        io.to(cur.room.code).emit('game_unfinished', { by: cur.player.id })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'UNDO_FINISH_ERROR')
      }
    })

    socket.on('save_note', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = SaveNoteSchema.parse(data)
        ge.saveNote(cur.room, cur.player.id, input.playerId ?? null, input.note)
        broadcastState(cur.room.code)
        if (cb) cb({ ok: true })
        io.to(cur.room.code).emit('note_saved', { playerId: cur.player.id })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'NOTE_ERROR')
      }
    })

    socket.on('update_settings', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = UpdateSettingsSchema.parse(data)
        ge.updateSettings(cur.room, cur.player.id, input.settings)
        if (cb) cb({ ok: true })
        broadcastState(cur.room.code)
        io.to(cur.room.code).emit('settings_updated', cur.room.settings)
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'SETTINGS_ERROR')
      }
    })

    socket.on('get_pack', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = GetPackSchema.parse(data)
        const packId = input.packId ?? cur.room.settings.packId
        const pack = getPack(packId)
        if (cb) cb({ ok: true, pack })
        socket.emit('pack_data', { pack })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'GET_PACK_ERROR')
      }
    })

    socket.on('get_pack_list', (_data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const manifests = listPackManifests()
        if (cb) cb({ ok: true, packs: manifests })
        socket.emit('pack_list', { packs: manifests })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'GET_PACK_LIST_ERROR')
      }
    })

    socket.on('get_full_characters', (_data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const characters = ge.getFullCharacters(cur.room, cur.player.id)
        if (cb) cb({ ok: true, characters })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'GET_FULL_CHARACTERS_ERROR')
      }
    })

    socket.on('host_action', (data, cb) => {
      const cur = requirePlayer(socket)
      if (!cur) {
        if (cb) cb({ ok: false })
        return
      }
      try {
        const input = z.object({ type: z.string(), payload: z.record(z.unknown()) }).parse(data)
        if (input.type === 'next_speaker') {
          ge.nextSpeaker(cur.room, cur.player.id)
        } else if (input.type === 'start_voting') {
          ge.startVoting(cur.room, cur.player.id)
        } else if (input.type === 'end_voting') {
          ge.endVoting(cur.room, cur.player.id)
        } else if (input.type === 'clear_votes') {
          ge.clearVotes(cur.room, cur.player.id)
        } else if (input.type === 'randomize_characteristic') {
          const pid = String(input.payload.playerId)
          const key = String(input.payload.key)
          const entryIndex = input.payload.entryIndex as number | 'all' | undefined
          if (pid === 'all') {
            for (const p of cur.room.players.values()) {
              if (p.status === 'alive' && p.character)
                ge.randomizeCharacteristic(cur.room, cur.player.id, p.id, key, entryIndex)
            }
          } else {
            ge.randomizeCharacteristic(cur.room, cur.player.id, pid, key, entryIndex)
          }
        } else if (input.type === 'set_characteristic') {
          ge.setCharacteristicValue(
            cur.room,
            cur.player.id,
            String(input.payload.playerId),
            String(input.payload.key),
            String(input.payload.value),
            input.payload.entryIndex as number | 'all' | undefined
          )
        } else if (input.type === 'add_characteristic') {
          ge.addCharacteristicValue(
            cur.room,
            cur.player.id,
            String(input.payload.playerId),
            String(input.payload.key),
            input.payload.value != null ? String(input.payload.value) : undefined,
            input.payload.random === true
          )
        } else if (input.type === 'vote_x2') {
          ge.voteX2(cur.room, cur.player.id, String(input.payload.voterId))
        } else if (input.type === 'vote_ban') {
          ge.voteBan(cur.room, cur.player.id, String(input.payload.voterId))
        } else if (input.type === 'swap_characteristic') {
          ge.swapCharacteristic(
            cur.room,
            cur.player.id,
            String(input.payload.playerIdA),
            String(input.payload.playerIdB),
            String(input.payload.key)
          )
        } else if (input.type === 'set_vote') {
          ge.setVote(
            cur.room,
            cur.player.id,
            String(input.payload.voterId),
            input.payload.targetId == null ? null : String(input.payload.targetId)
          )
        } else if (input.type === 'vote_reset') {
          ge.resetVoteEffect(cur.room, cur.player.id, String(input.payload.voterId))
        } else if (input.type === 'set_support') {
          ge.setSupport(cur.room, cur.player.id, String(input.payload.playerId), Number(input.payload.value))
        } else if (input.type === 'set_seats') {
          ge.setSeats(cur.room, cur.player.id, input.payload.value === null ? null : Number(input.payload.value))
        } else if (input.type === 'private_peek') {
          const sourceId = String(input.payload.sourceId)
          const receiverId = String(input.payload.receiverId)
          const key = String(input.payload.key)
          const room = cur.room
          if (!room.started || room.finished) throw new Error('Игра не идёт')
          // host check
          if (!cur.info.isHost) throw new Error('Только ведущий')
          if (!REVEAL_KEYS.includes(key as any)) throw new Error('Недопустимый ключ')
          if (sourceId === receiverId) throw new Error('Выберите разных игроков')
          const source = room.players.get(sourceId)
          const receiver = room.players.get(receiverId)
          if (!source || source.character === null) throw new Error('Источник недоступен')
          if (!receiver) throw new Error('Получатель недоступен')
          const pack = room.settings.packId ? getPack(room.settings.packId) : null
          const usedPack = pack ?? BASE_PACK
          const value = source.character ? characterTextValue(source.character as any, key, usedPack) : ''
          const expiresAt = Date.now() + PEEK_TTL_MS
          for (const [sid, info] of sockets) {
            if (info.roomCode !== room.code || info.playerId !== receiverId) continue
            const sock = io.sockets.sockets.get(sid)
            if (sock)
              sock.emit('private_peek', { id: crypto.randomUUID(), sourceName: source.name, key, value, expiresAt })
          }
          rm.log(room, cur.player.id, 'Тайный просмотр', `${source.name} → ${receiver.name}: ${key}`, true)
        } else if (input.type === 'remove_characteristic_value') {
          ge.removeCharacteristicValue(
            cur.room,
            cur.player.id,
            String(input.payload.playerId),
            String(input.payload.key),
            String(input.payload.value)
          )
        } else if (input.type === 'edit_bunker') {
          ge.editBunker(cur.room, cur.player.id, String(input.payload.field), String(input.payload.value))
        } else if (input.type === 'reset_to_lobby') {
          ResetToLobbySchema.parse(input.payload)
          ge.resetToLobby(cur.room, cur.player.id)
        } else if (input.type === 'kick_from_lobby') {
          KickFromLobbySchema.parse(input.payload)
          ge.kickFromLobby(cur.room, cur.player.id, String(input.payload.playerId))
          for (const [sid, info] of sockets) {
            if (info.roomCode !== cur.room.code || info.playerId !== String(input.payload.playerId)) continue
            const sock = io.sockets.sockets.get(sid)
            if (sock) {
              sock.emit('kicked', { reason: 'Ведущий выгнал вас из лобби' })
              sock.leave(cur.room.code)
            }
            sockets.delete(sid)
          }
        } else if (input.type === 'close_room') {
          CloseRoomSchema.parse(input.payload)
          ge.assertCanCloseRoom(cur.room, cur.player.id)
          const code = cur.room.code
          for (const [sid, info] of sockets) {
            if (info.roomCode !== code) continue
            const sock = io.sockets.sockets.get(sid)
            if (sock) {
              sock.leave(code)
              sock.emit('room_closed', { reason: 'Ведущий закрыл комнату' })
            }
          }
          rm.removeRoom(code)
          for (const [sid, info] of sockets) {
            if (info.roomCode === code) sockets.delete(sid)
          }
        } else {
          throw new Error('Неизвестное действие ведущего')
        }
        broadcastState(cur.room.code)
        if (cb) cb({ ok: true })
      } catch (e: any) {
        if (cb) cb({ ok: false, error: e.message })
        emitError(socket, e.message, 'HOST_ACTION_ERROR')
      }
    })

    socket.on('disconnect', () => {
      const info = sockets.get(socket.id)
      if (info) {
        rm.setOffline(info.playerId, true)
        const room = rm.getRoom(info.roomCode)
        if (room) broadcastState(room.code)
        sockets.delete(socket.id)
      }
    })
  })
}
