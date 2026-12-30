import type { EventOptions, EventState, EventView } from './events'
import type { PlayerCards, CardInfo, CardRecord } from './cards'
export type Gender = 'm' | 'f'

export type PlayerStatus = 'alive' | 'eliminated' | 'offline' | 'spectator'

export type HealthType = 'healthy' | 'diagnosis'
export type HealthSeverity = 'лёгкая' | 'средняя' | 'тяжелая' | 'критическая'

export type PhobiaDegree = 'лёгкая' | 'выраженная' | 'паническая'

export type FoodStatus = 'enough' | 'scarce' | 'none'

export interface Experience {
  months: number
  label: string
}

export interface Health {
  type: HealthType
  text: string
  severity?: HealthSeverity
}

export interface Hobby {
  name: string
  level: string
  months: number
}

export interface Phobia {
  name: string
  degree: PhobiaDegree
}

export interface ProfessionEntry {
  entryId: string
  professionId: string
  experienceMonths: number
}

export interface Character {
  gender: Gender
  age: number
  height: number
  orientation: string
  trait: string
  professions: ProfessionEntry[]
  health: string
  healthSeverity: HealthSeverity | null
  hobby: string
  phobia: string
  bigInventory: string
  backpack: string
  fact: string
  specialCardId: string
  specialCardId2: string
}

export interface RevealedFlags {
  gender: boolean
  age: boolean
  orientation: boolean
  trait: boolean
  profession: boolean
  health: boolean
  hobby: boolean
  phobia: boolean
  bigInventory: boolean
  backpack: boolean
  fact: boolean
  specialCard: boolean
  specialCard2: boolean
  height: boolean
  [key: string]: boolean
}

export interface Player {
  cards?: PlayerCards
  hostNotes?: Record<string, string>
  id: string
  name: string
  token: string
  isHost: boolean
  status: PlayerStatus
  offline: boolean
  character: Character | null
  revealed: RevealedFlags
  voteTarget: string | null
  cardsUsed: string[]
  notes: string
  lastSeen: number
  _voteWeight?: number
  _voteBanned?: boolean
}

export interface Catastrophe {
  id: string
  name: string
  description: string
  surfaceDanger: string
  survivalRate: number
  stayDuration: string
}

export interface Bunker {
  year: number
  location: string
  areaM2: number
  bedrooms: number
  stayDuration: string
  food: FoodStatus
  foodNote: string
  contents: string[]
  features: string[]
}

export interface RoomSettings {
  events?: EventOptions
  minPlayers: number
  catastropheId: string | null
  packId: string
}

export interface LogEntry {
  t: number
  actor: string | null
  actorName: string | null
  action: string
  details: string
}

export interface SpecialCard {
  id: string
  name: string
  description: string
  voteAffecting: boolean
}

export interface VoteTally {
  candidates: string[]
  counts: Record<string, number>
  details: string
  eligible: number
  voted: number
}

export interface Room {
  events?: EventState
  votingId?: string
  code: string
  hostToken: string
  players: Map<string, Player>
  seats: number
  catastrophe: Catastrophe
  bunker: Bunker
  settings: RoomSettings
  speakingOrder: string[]
  playerOrder: string[]
  currentSpeakerIndex: number
  votes: Map<string, string>
  log: LogEntry[]
  createdAt: number
  lastActivity: number
  started: boolean
  finished: boolean
  voting: boolean
  finalTally: VoteTally | null
  preFinish?: {
    revealed: Record<string, RevealedFlags>
    voting: boolean
    finalTally: VoteTally | null
  }
}

export interface PlayerViewSelf {
  cardHistory: CardRecord[]
  cardInfo?: CardInfo
  id: string
  name: string
  token: string
  isHost: boolean
  status: PlayerStatus
  offline: boolean
  character: Character | null
  revealed: RevealedFlags
  voteTarget: string | null
  cardsUsed: string[]
  notes: string
  lastSeen: number
  _voteWeight?: number
  _voteBanned?: boolean
}

export interface PlayerViewOther {
  cardInfo?: CardInfo
  id: string
  name: string
  isHost: boolean
  status: PlayerStatus
  offline: boolean
  character: Character | null
  revealed: RevealedFlags
  cardsUsed: string[]
  notes: string
  voteTarget: string | null
  _voteWeight?: number
  _voteBanned?: boolean
}

export interface PlayerView {
  events?: EventView
  votingId?: string
  code: string
  me: PlayerViewSelf
  players: PlayerViewOther[]
  seats: number
  catastrophe: Catastrophe
  bunker: Bunker
  settings: RoomSettings
  speakingOrder: string[]
  playerOrder: string[]
  currentSpeakerId: string | null
  votesCount: number
  voters: string[]
  myVote: string | null
  voteCounts: Record<string, number>
  pendingElimination: string[]
  eligibleVoters: number
  votedCount: number
  log: LogEntry[]
  started: boolean
  finished: boolean
  voting: boolean
}

export interface HostView extends Omit<Room, 'players'> {
  players: Player[]
}

export interface FullCharacterData {
  id: string
  name: string
  character: Character
}
