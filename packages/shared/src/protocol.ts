import { optionsSchema, defaultOptions, type EventCommand } from './events'
import { z } from 'zod'
import type { PlayerView, RoomSettings, LogEntry } from './types'

export const roomCodeSchema = z
  .string()
  .length(5)
  .regex(/^[A-HJ-NP-Z2-9]+$/i)

export const JoinRoomSchema = z.object({
  code: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z
      .string()
      .length(5)
      .regex(/^[A-HJ-NP-Z2-9]+$/i)
      .optional()
  ),
  name: z.string().trim().min(2).max(30)
})
export type JoinRoomInput = z.infer<typeof JoinRoomSchema>

export const ReconnectSchema = z.object({ token: z.string().min(1).max(128) })
export type ReconnectInput = z.infer<typeof ReconnectSchema>

export const StartGameSchema = z.object({})
export type StartGameInput = z.infer<typeof StartGameSchema>

export const RevealSchema = z.object({ keys: z.array(z.string().min(1)).min(1).max(100) })
export type RevealInput = z.infer<typeof RevealSchema>

export const HideRevealSchema = z.object({ keys: z.array(z.string().min(1)).min(1).max(100) })
export type HideRevealInput = z.infer<typeof HideRevealSchema>

export const ChatSchema = z.object({ text: z.string().trim().min(1).max(500) })
export type ChatInput = z.infer<typeof ChatSchema>

const id = z.string().min(1).max(100)
export const UseCardSchema = z
  .object({
    instanceId: id,
    targetId: id.optional(),
    key: id.optional(),
    entryId: id.optional(),
    votingId: id.optional()
  })
  .strict()
export type UseCardInput = z.infer<typeof UseCardSchema>
export const HostCardSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('block'), playerId: id, blocked: z.boolean() }),
  z.object({ action: z.literal('restore'), playerId: id, instanceId: id }),
  z.object({ action: z.literal('cancel'), playerId: id }),
  z.object({ action: z.literal('use'), playerId: id, card: UseCardSchema })
])
export type HostCardInput = z.infer<typeof HostCardSchema>
export const VoteSchema = z.object({ targetId: id, cards: z.array(id).max(2).optional(), votingId: id.optional() })
export type VoteInput = z.infer<typeof VoteSchema>

export const ClearVotesSchema = z.object({})
export type ClearVotesInput = z.infer<typeof ClearVotesSchema>

export const ManualEliminateSchema = z.object({ playerId: id, force: z.boolean().optional() })
export type ManualEliminateInput = z.infer<typeof ManualEliminateSchema>

export const ManualReturnSchema = z.object({ playerId: z.string().min(1) })
export type ManualReturnInput = z.infer<typeof ManualReturnSchema>

export const SaveNoteSchema = z.object({
  note: z.string().trim().max(500),
  playerId: z.string().min(1).optional()
})
export type SaveNoteInput = z.infer<typeof SaveNoteSchema>

export const UpdateSettingsSchema = z.object({
  settings: z.object({
    minPlayers: z.number().int().min(4).max(15).optional(),
    catastropheId: z.string().nullable().optional(),
    events: optionsSchema.partial().optional(),
    packId: z.string().optional()
  })
})
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>

export const LeaveRoomSchema = z.object({})
export type LeaveRoomInput = z.infer<typeof LeaveRoomSchema>

export const ResetToLobbySchema = z.object({})
export type ResetToLobbyInput = z.infer<typeof ResetToLobbySchema>

export const KickFromLobbySchema = z.object({ playerId: z.string().min(1) })
export type KickFromLobbyInput = z.infer<typeof KickFromLobbySchema>

export const CloseRoomSchema = z.object({})
export type CloseRoomInput = z.infer<typeof CloseRoomSchema>

export const HostActionSchema = z.object({ type: z.string().min(1), payload: z.record(z.unknown()) })
export type HostActionInput = z.infer<typeof HostActionSchema>

export const SetCharacteristicSchema = z.object({
  playerId: z.string().min(1),
  key: z.string().min(1),
  value: z.string(),
  entryIndex: z.union([z.number().int(), z.literal('all')]).optional()
})
export type SetCharacteristicInput = z.infer<typeof SetCharacteristicSchema>

export const AddCharacteristicSchema = z.object({
  playerId: z.string().min(1),
  key: z.string().min(1),
  value: z.string().optional(),
  random: z.boolean().optional()
})
export type AddCharacteristicInput = z.infer<typeof AddCharacteristicSchema>

export type ClientToServerEvents = {
  join: JoinRoomInput
  reconnect: ReconnectInput
  start_game: StartGameInput
  reveal: RevealInput
  hide_reveal: HideRevealInput
  chat: ChatInput
  event_action: EventCommand
  use_card: UseCardInput
  host_card: HostCardInput
  vote: VoteInput
  clear_votes: ClearVotesInput
  manual_eliminate: ManualEliminateInput
  manual_return: ManualReturnInput
  save_note: SaveNoteInput
  update_settings: UpdateSettingsInput
  host_action: HostActionInput
  leave_room: LeaveRoomInput
}

export type ServerToClientEvents = {
  state: { view: PlayerView; myToken: string }
  error: { message: string; code?: string }
  vote_cast: { voterId: string; count: number; total: number }
  eliminated: { playerId: string; reason: string }
  returned: { playerId: string }
  log_entry: LogEntry
  note_saved: { playerId: string }
  settings_updated: RoomSettings
  room_closed: { reason: string }
  kicked: { reason: string }
}

export const DEFAULT_SETTINGS: RoomSettings = {
  events: defaultOptions,
  minPlayers: 6,
  catastropheId: null,
  packId: 'base'
}
