import {redis} from '@devvit/web/server'
import type {LeaderRow} from '../shared/api.ts'

/** Keep daily keys for 30 days, then Redis removes them. */
const KEEP_SECONDS = 60 * 60 * 24 * 30

/** Sorted set: member = username, score = daily score. */
const boardKey = (day: string): string => `lb:${day}`
/** Hash: field = userId, value = daily score. Marks who played the daily. */
const playedKey = (day: string): string => `played:${day}`
/** Hash per user: last daily day, streak, best daily score. */
const userKey = (userId: string): string => `user:${userId}`
/**
 * Hash per day: field = username, value = Snoovatar URL ('' = no Snoovatar).
 * A new day starts an empty cache, so changed avatars show the next day.
 */
const snooKey = (day: string): string => `snoo:${day}`
const SNOO_SECONDS = 60 * 60 * 24 * 2

export type UserStats = {last: string | null; streak: number; best: number}

export async function dbGetUser(userId: string): Promise<UserStats> {
  const h = await redis.hGetAll(userKey(userId))
  return {
    last: h.last ?? null,
    streak: Number(h.streak ?? 0),
    best: Number(h.best ?? 0),
  }
}

export async function dbGetDailyScore(
  day: string,
  userId: string,
): Promise<number | null> {
  const v = await redis.hGet(playedKey(day), userId)
  return v === undefined ? null : Number(v)
}

export async function dbBoard(
  day: string,
  size: number = 10,
): Promise<{players: number; top: LeaderRow[]}> {
  const key = boardKey(day)
  const players = await redis.zCard(key)
  const rows = await redis.zRange(key, 0, size - 1, {reverse: true, by: 'rank'})
  return {players, top: rows.map(r => ({name: r.member, score: r.score}))}
}

/** Cached Snoovatar URLs of the day. '' means the user has no Snoovatar. */
export async function dbGetSnoos(
  day: string,
): Promise<{[name: string]: string}> {
  return await redis.hGetAll(snooKey(day))
}

export async function dbSetSnoos(
  day: string,
  values: {[name: string]: string},
): Promise<void> {
  if (!Object.keys(values).length) return
  await redis.hSet(snooKey(day), values)
  await redis.expire(snooKey(day), SNOO_SECONDS)
}

/** Rank on today's board, 1 = top. */
export async function dbRank(
  day: string,
  name: string,
): Promise<number | null> {
  const key = boardKey(day)
  const asc = await redis.zRank(key, name)
  if (asc === undefined) return null
  return (await redis.zCard(key)) - asc
}

/**
 * Saves a run of today. The first run starts the day: it sets the streak.
 * A later run counts only when its score is higher than today's score. Then
 * the board, today's score and the best score get the new value.
 */
export async function dbSaveDaily(
  day: string,
  prevDay: string,
  userId: string,
  name: string,
  score: number,
): Promise<{saved: boolean; dailyScore: number; stats: UserStats}> {
  const first = await redis.hSetNX(playedKey(day), userId, String(score))
  const before = await dbGetUser(userId)
  if (first !== 1) {
    const old = (await dbGetDailyScore(day, userId)) ?? score
    if (score <= old) return {saved: false, dailyScore: old, stats: before}
    const best = Math.max(before.best, score)
    const stats: UserStats = {...before, best}
    await redis.hSet(playedKey(day), {[userId]: String(score)})
    await redis.hSet(userKey(userId), {best: String(best)})
    await redis.zAdd(boardKey(day), {member: name, score})
    return {saved: true, dailyScore: score, stats}
  }

  const streak =
    before.last === day
      ? before.streak
      : before.last === prevDay
        ? before.streak + 1
        : 1
  const best = before.last === null ? score : Math.max(before.best, score)
  const stats: UserStats = {last: day, streak, best}
  await redis.hSet(userKey(userId), {
    last: day,
    streak: String(streak),
    best: String(best),
  })
  await redis.zAdd(boardKey(day), {member: name, score})
  await redis.expire(boardKey(day), KEEP_SECONDS)
  await redis.expire(playedKey(day), KEEP_SECONDS)
  return {saved: true, dailyScore: score, stats}
}
