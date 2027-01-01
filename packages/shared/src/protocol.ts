import { z } from 'zod'
import type { PlayerView, RoomSettings, LogEntry } from './types'
import type { Pack } from './packs/schema'
import type { PackManifest } from './packs/schema'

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

export const VoteSchema = z.object({ targetId: z.string().min(1) })
export type VoteInput = z.infer<typeof VoteSchema>

export const ClearVotesSchema = z.object({})
export type ClearVotesInput = z.infer<typeof ClearVotesSchema>

export const ManualEliminateSchema = z.object({ playerId: z.string().min(1) })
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
    packId: z.string().optional()
  })
})
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>

export const GetPackSchema = z.object({
  packId: z.string().optional()
})
export type GetPackInput = z.infer<typeof GetPackSchema>

export const PackDataSchema = z.object({
  pack: z.custom<Pack>((val) => Boolean(val && typeof val === 'object' && 'id' in val), {
    message: 'pack must be a valid Pack object'
  })
})
export type PackDataInput = z.infer<typeof PackDataSchema>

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

export const GetPackListSchema = z.object({})
export type GetPackListInput = z.infer<typeof GetPackListSchema>

export const PackListSchema = z.object({
  packs: z.array(
    z.custom<PackManifest>((val) => Boolean(val && typeof val === 'object' && 'id' in val), {
      message: 'packs must be an array of PackManifest objects'
    })
  )
})
export type PackListInput = z.infer<typeof PackListSchema>

export type ClientToServerEvents = {
  join: JoinRoomInput
  reconnect: ReconnectInput
  start_game: StartGameInput
  reveal: RevealInput
  hide_reveal: HideRevealInput
  chat: ChatInput
  vote: VoteInput
  clear_votes: ClearVotesInput
  manual_eliminate: ManualEliminateInput
  manual_return: ManualReturnInput
  save_note: SaveNoteInput
  update_settings: UpdateSettingsInput
  get_pack: GetPackInput
  get_pack_list: GetPackListInput
  host_action: HostActionInput
  leave_room: LeaveRoomInput
}

export type ServerToClientEvents = {
  state: { view: PlayerView; myToken: string }
  error: { message: string; code?: string }
  eliminated: { playerId: string; reason: string }
  returned: { playerId: string }
  log_entry: LogEntry
  note_saved: { playerId: string }
  settings_updated: RoomSettings
  room_closed: { reason: string }
  kicked: { reason: string }
  pack_data: PackDataInput
  pack_list: PackListInput
  private_peek: { id: string; sourceName: string; key: string; value: string; expiresAt: number }
}

export const DEFAULT_SETTINGS: RoomSettings = {
  minPlayers: 6,
  catastropheId: null,
  packId: 'base'
}
