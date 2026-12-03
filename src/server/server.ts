import {once} from 'node:events'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {context, reddit} from '@devvit/web/server'
import type {
  PartialJsonValue,
  TriggerResponse,
  UiResponse,
} from '@devvit/web/shared'
import {
  Endpoint,
  EndpointMethod,
  type ErrorRsp,
  type InitRsp,
  type ScoreReq,
  type ScoreRsp,
} from '../shared/api.ts'
import {dayInfo} from '../shared/day.ts'
import {
  dbBoard,
  dbGetDailyScore,
  dbGetUser,
  dbRank,
  dbSaveDaily,
  type UserStats,
} from './db.ts'

type AnyRsp = InitRsp | ScoreRsp | UiResponse | TriggerResponse | ErrorRsp

const DAY_MS = 86_400_000

export async function onReq(
  reqMsg: IncomingMessage,
  rspMsg: ServerResponse,
): Promise<void> {
  try {
    await route(reqMsg, rspMsg)
  } catch (err) {
    const msg = `server error; ${err instanceof Error ? err.stack : err}`
    console.error(msg)
    writeJson<ErrorRsp>(500, {error: msg, status: 500}, rspMsg)
  }
}

async function route(
  reqMsg: IncomingMessage,
  rspMsg: ServerResponse,
): Promise<void> {
  const endpoint = reqMsg.url?.slice(1) as Endpoint
  const method = EndpointMethod[endpoint]

  let rsp: AnyRsp
  if (method !== reqMsg.method) {
    rsp = {error: 'not found', status: 404}
  } else {
    switch (endpoint) {
      case Endpoint.Init:
        rsp = await routeInit()
        break
      case Endpoint.Score:
        rsp = await routeScore(reqMsg)
        break
      case Endpoint.OnMenuNewPost:
        rsp = await routeMenuNewPost()
        break
      case Endpoint.OnAppInstall:
        rsp = await routeAppInstall()
        break
      default:
        endpoint satisfies never
        rsp = {error: 'not found', status: 404}
        break
    }
  }

  writeJson<PartialJsonValue>('status' in rsp ? rsp.status : 200, rsp, rspMsg)
}

async function routeInit(): Promise<InitRsp> {
  const now = Date.now()
  const day = dayInfo(now)
  const prev = dayInfo(now - DAY_MS).dayKey
  const userId = context.userId
  const board = await dbBoard(day.dayKey)

  let stats: UserStats = {last: null, streak: 0, best: 0}
  let dailyScore: number | null = null
  if (userId) {
    stats = await dbGetUser(userId)
    dailyScore = await dbGetDailyScore(day.dayKey, userId)
  }

  return {
    dayKey: day.dayKey,
    dayNum: day.dayNum,
    seed: day.seed,
    ruleId: day.rule.id,
    username: userId ? (context.username ?? null) : null,
    played: dailyScore !== null,
    dailyScore,
    streak: liveStreak(stats, day.dayKey, prev),
    best: stats.best,
    players: board.players,
    top: board.top,
  }
}

async function routeScore(
  reqMsg: IncomingMessage,
): Promise<ScoreRsp | ErrorRsp> {
  const req = await readJson<unknown>(reqMsg)
  if (!isScoreReq(req) || !validScore(req))
    return {error: 'invalid score', status: 400}

  const now = Date.now()
  const day = dayInfo(now)
  const prev = dayInfo(now - DAY_MS).dayKey
  const userId = context.userId
  const name = context.username

  // Logged out, or a shift that started before midnight UTC: not saved.
  if (!userId || !name || req.dayKey !== day.dayKey) {
    const board = await dbBoard(day.dayKey)
    const stats = userId
      ? await dbGetUser(userId)
      : {last: null, streak: 0, best: 0}
    return {
      daily: false,
      dailyScore: userId ? await dbGetDailyScore(day.dayKey, userId) : null,
      streak: liveStreak(stats, day.dayKey, prev),
      best: stats.best,
      rank: null,
      players: board.players,
      top: board.top,
    }
  }

  const saved = await dbSaveDaily(day.dayKey, prev, userId, name, req.score)
  const board = await dbBoard(day.dayKey)
  return {
    daily: saved.saved,
    dailyScore: saved.dailyScore,
    streak: liveStreak(saved.stats, day.dayKey, prev),
    best: saved.stats.best,
    rank: await dbRank(day.dayKey, name),
    players: board.players,
    top: board.top,
  }
}

/** A streak counts only if the last daily run was today or yesterday. */
function liveStreak(stats: UserStats, today: string, prev: string): number {
  return stats.last === today || stats.last === prev ? stats.streak : 0
}

function isScoreReq(v: unknown): v is ScoreReq {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Record<string, unknown>
  const nums = [
    'score',
    'ok',
    'wrong',
    'missed',
    'ambOk',
    'ambTotal',
    'bestCombo',
  ]
  return (
    typeof r.dayKey === 'string' && nums.every(k => typeof r[k] === 'number')
  )
}

/**
 * Rejects results that the game cannot produce. A correct fine gives at most
 * 300 points (×3 combo), an ambulance on time gives 200. The lowest possible
 * score comes from wrong fines (up to −150), misses (−25) and late
 * ambulances (−100).
 */
export function validScore(r: ScoreReq): boolean {
  const counts = [r.ok, r.wrong, r.missed, r.ambOk, r.ambTotal, r.bestCombo]
  if (![r.score, ...counts].every(Number.isInteger)) return false
  if (counts.some(n => n < 0)) return false
  if (r.ok > 200 || r.wrong > 500 || r.missed > 200) return false
  if (r.ambTotal > 4 || r.ambOk > r.ambTotal || r.bestCombo > r.ok) return false
  const max = r.ok * 300 + r.ambOk * 200
  const min = -(r.wrong * 150 + r.missed * 25 + r.ambTotal * 100)
  return r.score <= max && r.score >= min
}

async function routeMenuNewPost(): Promise<UiResponse> {
  const post = await reddit.submitCustomPost({title: postTitle()})
  return {
    showToast: {text: `Post ${post.id} created.`, appearance: 'success'},
    navigateTo: post.url,
  }
}

async function routeAppInstall(): Promise<TriggerResponse> {
  await reddit.submitCustomPost({title: postTitle()})
  return {}
}

function postTitle(): string {
  const day = dayInfo(Date.now())
  return `Junction Duty: Shift #${day.dayNum}. ${day.rule.title}`
}

async function readJson<T>(reqMsg: IncomingMessage): Promise<T> {
  const chunks: Uint8Array[] = []
  reqMsg.on('data', chunk => chunks.push(chunk))
  await once(reqMsg, 'end')
  return JSON.parse(`${Buffer.concat(chunks)}`)
}

function writeJson<T extends PartialJsonValue>(
  status: number,
  json: Readonly<T>,
  rsp: ServerResponse,
): void {
  const body = JSON.stringify(json)
  const len = Buffer.byteLength(body)
  rsp.writeHead(status, {
    'Content-Length': len,
    'Content-Type': 'application/json',
  })
  rsp.end(body)
}
