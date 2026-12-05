import type {RuleId} from './day.ts'

/** Generic error detail for all responses. */
export type ErrorRsp = {error: string; status: number}

/** One row of the daily leaderboard. */
export type LeaderRow = {name: string; score: number}

/** Data the game needs when it opens. */
export type InitRsp = {
  dayKey: string
  dayNum: number
  seed: number
  ruleId: RuleId
  /** Null when the player is not logged in. Nothing is saved for them. */
  username: string | null
  /** True when this player already played today's daily shift. */
  played: boolean
  dailyScore: number | null
  streak: number
  best: number
  players: number
  top: LeaderRow[]
  /** The player's Snoovatar image URL. Null if they have none. */
  avatar: string | null
  /**
   * Snoovatar image URLs for the scooter riders: the player first, then
   * today's and yesterday's top wardens. Empty if nobody has a Snoovatar.
   */
  riders: string[]
}

/** Result of one finished shift. */
export type ScoreReq = {
  dayKey: string
  score: number
  ok: number
  wrong: number
  missed: number
  ambOk: number
  ambTotal: number
  bestCombo: number
}

export type ScoreRsp = {
  /** True when this run is now the player's score on today's board: the
   * first run of the day, or a run with a higher score. */
  daily: boolean
  dailyScore: number | null
  streak: number
  best: number
  /** 1 is the top. Null when the score was not saved. */
  rank: number | null
  players: number
  top: LeaderRow[]
}

export type Endpoint = (typeof Endpoint)[keyof typeof Endpoint]
export const Endpoint = {
  Init: 'api/init',
  Score: 'api/score',
  OnAppInstall: 'internal/on/app/install',
  OnMenuNewPost: 'internal/on/menu/new-post',
} as const

export const EndpointMethod = {
  [Endpoint.Init]: 'GET',
  [Endpoint.Score]: 'POST',
  [Endpoint.OnAppInstall]: 'POST',
  [Endpoint.OnMenuNewPost]: 'POST',
} as const satisfies {[endpoint: string]: 'GET' | 'POST'}
