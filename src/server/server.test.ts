import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import type {AddressInfo, Server} from 'node:net'
import {after, before, beforeEach, test} from 'node:test'
import {type Context, reddit, redis, runWithContext} from '@devvit/web/server'
import {
  Endpoint,
  type ErrorRsp,
  type InitRsp,
  type ScoreReq,
  type ScoreRsp,
} from '../shared/api.ts'
import {dayInfo} from '../shared/day.ts'
import {onReq, validScore} from './server.ts'

let server: Server
let serverURL: string

// In-memory stand-in for the Redis commands the server uses.
const hashes = new Map<string, Map<string, string>>()
const zsets = new Map<string, Map<string, number>>()
const original = {...redis}
const originalSnoo = reddit.getSnoovatarUrl
/** Usernames with a Snoovatar in the tests. */
const SNOOS: {[name: string]: string} = {
  warden: 'https://i.redd.it/snoovatar/warden.png',
  chief: 'https://i.redd.it/snoovatar/chief.png',
}
let snooCalls = 0
const hash = (key: string): Map<string, string> => {
  const h = hashes.get(key) ?? new Map<string, string>()
  hashes.set(key, h)
  return h
}
const zset = (key: string): Map<string, number> => {
  const z = zsets.get(key) ?? new Map<string, number>()
  zsets.set(key, z)
  return z
}
const sortedAsc = (key: string): [string, number][] =>
  [...zset(key).entries()].sort(
    (a, b) => a[1] - b[1] || a[0].localeCompare(b[0]),
  )

before(async () => {
  redis.hGetAll = (async (key: string) =>
    Object.fromEntries(hash(key))) as typeof redis.hGetAll
  redis.hGet = (async (key: string, field: string) =>
    hash(key).get(field)) as typeof redis.hGet
  redis.hSetNX = (async (key: string, field: string, value: string) => {
    const h = hash(key)
    if (h.has(field)) return 0
    h.set(field, value)
    return 1
  }) as typeof redis.hSetNX
  redis.hSet = (async (key: string, values: {[field: string]: string}) => {
    const h = hash(key)
    for (const [k, v] of Object.entries(values)) h.set(k, v)
    return Object.keys(values).length
  }) as typeof redis.hSet
  redis.zAdd = (async (
    key: string,
    ...members: {member: string; score: number}[]
  ) => {
    for (const m of members) zset(key).set(m.member, m.score)
    return members.length
  }) as typeof redis.zAdd
  redis.zCard = (async (key: string) => zset(key).size) as typeof redis.zCard
  redis.zRank = (async (key: string, member: string) => {
    const i = sortedAsc(key).findIndex(([m]) => m === member)
    return i < 0 ? undefined : i
  }) as typeof redis.zRank
  redis.zRange = (async (key: string, start: number, stop: number) =>
    sortedAsc(key)
      .reverse()
      .slice(start, stop + 1)
      .map(([member, score]) => ({member, score}))) as typeof redis.zRange
  redis.expire = (async () => {}) as typeof redis.expire
  reddit.getSnoovatarUrl = async (name: string) => {
    snooCalls++
    if (name === 'gone') throw Error('account unavailable')
    return SNOOS[name]
  }

  server = createServer(async (req, rsp) => {
    await runWithContext(
      {
        appName: 'devvit-road',
        postId: 't3_123',
        userId: 't2_123',
        username: 'warden',
      } as unknown as Context,
      () => onReq(req, rsp),
    )
  })
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const info = server.address() as AddressInfo
  serverURL = `http://127.0.0.1:${info.port}`
})

after(async () => {
  Object.assign(redis, original)
  reddit.getSnoovatarUrl = originalSnoo
  if (!server.listening) return
  await new Promise<void>((resolve, reject) => {
    server.close(err => (err ? reject(err) : resolve()))
  })
})

beforeEach(() => {
  hashes.clear()
  zsets.clear()
  snooCalls = 0
})

function goodScore(): ScoreReq {
  return {
    dayKey: dayInfo(Date.now()).dayKey,
    score: 640,
    ok: 6,
    wrong: 1,
    missed: 2,
    ambOk: 1,
    ambTotal: 2,
    bestCombo: 4,
  }
}

async function postScore(req: ScoreReq): Promise<Response> {
  return fetch(`${serverURL}/${Endpoint.Score}`, {
    body: JSON.stringify(req),
    headers: {'Content-Type': 'application/json'},
    method: 'POST',
  })
}

test('init gives today and an empty board', async () => {
  const rsp = await fetch(`${serverURL}/${Endpoint.Init}`)
  assert.equal(rsp.status, 200)
  const body = (await rsp.json()) as InitRsp
  const day = dayInfo(Date.now())
  assert.equal(body.dayKey, day.dayKey)
  assert.equal(body.seed, day.seed)
  assert.equal(body.ruleId, day.rule.id)
  assert.equal(body.username, 'warden')
  assert.equal(body.played, false)
  assert.equal(body.streak, 0)
  assert.equal(body.players, 0)
})

test('init gives Snoovatars for the riders, player first', async () => {
  const today = dayInfo(Date.now()).dayKey
  const prev = dayInfo(Date.now() - 86_400_000).dayKey
  zset(`lb:${today}`).set('rookie', 300)
  zset(`lb:${prev}`).set('chief', 900)
  zset(`lb:${prev}`).set('gone', 800)
  const body = (await (
    await fetch(`${serverURL}/${Endpoint.Init}`)
  ).json()) as InitRsp
  assert.equal(body.avatar, SNOOS.warden)
  // rookie has no Snoovatar, gone fails: both are left out.
  assert.deepEqual(body.riders, [SNOOS.warden, SNOOS.chief])
  assert.equal(snooCalls, 4)

  // Second visit the same day: other players come from the cache. Only the
  // player (always fresh) and the failed name are asked again.
  await fetch(`${serverURL}/${Endpoint.Init}`)
  assert.equal(snooCalls, 6)
})

test('a new avatar of the player shows at once', async () => {
  await fetch(`${serverURL}/${Endpoint.Init}`)
  const old = SNOOS.warden
  SNOOS.warden = 'https://i.redd.it/snoovatar/warden-new.png'
  try {
    const body = (await (
      await fetch(`${serverURL}/${Endpoint.Init}`)
    ).json()) as InitRsp
    assert.equal(body.avatar, SNOOS.warden)
    assert.equal(body.riders[0], SNOOS.warden)
  } finally {
    SNOOS.warden = old as string
  }
})

test('a higher score later today replaces the daily score', async () => {
  const first = (await (await postScore(goodScore())).json()) as ScoreRsp
  assert.equal(first.daily, true)
  assert.equal(first.dailyScore, 640)
  assert.equal(first.streak, 1)
  assert.equal(first.rank, 1)
  assert.equal(first.players, 1)
  assert.deepEqual(first.top, [{name: 'warden', score: 640}])

  const lower = (await (
    await postScore({...goodScore(), score: 300})
  ).json()) as ScoreRsp
  assert.equal(lower.daily, false)
  assert.equal(lower.dailyScore, 640)
  assert.deepEqual(lower.top, [{name: 'warden', score: 640}])

  const higher = (await (
    await postScore({...goodScore(), score: 900, ok: 9})
  ).json()) as ScoreRsp
  assert.equal(higher.daily, true)
  assert.equal(higher.dailyScore, 900)
  assert.equal(higher.best, 900)
  assert.equal(higher.streak, 1)
  assert.equal(higher.players, 1)
  assert.deepEqual(higher.top, [{name: 'warden', score: 900}])

  const init = (await (
    await fetch(`${serverURL}/${Endpoint.Init}`)
  ).json()) as InitRsp
  assert.equal(init.played, true)
  assert.equal(init.dailyScore, 900)
  assert.equal(init.streak, 1)
  assert.equal(init.best, 900)
})

test('streak grows after a run yesterday', async () => {
  const prev = dayInfo(Date.now() - 86_400_000).dayKey
  hash('user:t2_123').set('last', prev)
  hash('user:t2_123').set('streak', '4')
  hash('user:t2_123').set('best', '100')
  const rsp = (await (await postScore(goodScore())).json()) as ScoreRsp
  assert.equal(rsp.streak, 5)
  assert.equal(rsp.best, 640)
})

test('impossible score is refused', async () => {
  const rsp = await postScore({...goodScore(), score: 99_999})
  assert.equal(rsp.status, 400)
  assert.deepEqual<ErrorRsp>(await rsp.json(), {
    error: 'invalid score',
    status: 400,
  })
})

test('score from another day is not saved', async () => {
  const rsp = (await (
    await postScore({...goodScore(), dayKey: '2020-01-01'})
  ).json()) as ScoreRsp
  assert.equal(rsp.daily, false)
  assert.equal(rsp.players, 0)
})

test('validScore limits', () => {
  assert.equal(validScore(goodScore()), true)
  assert.equal(validScore({...goodScore(), score: 1.5}), false)
  assert.equal(validScore({...goodScore(), ok: -1}), false)
  assert.equal(validScore({...goodScore(), ambOk: 3, ambTotal: 2}), false)
  assert.equal(validScore({...goodScore(), ambTotal: 12}), true)
  assert.equal(validScore({...goodScore(), ambTotal: 13}), false)
  assert.equal(validScore({...goodScore(), score: -10_000}), false)
})

test('wrong method', async () => {
  const rsp = await fetch(`${serverURL}/${Endpoint.Score}`)
  assert.equal(rsp.status, 404)
})

test('404', async () => {
  const rsp = await fetch(serverURL)
  assert.equal(rsp.status, 404)
  assert.deepEqual<ErrorRsp>(await rsp.json(), {
    error: 'not found',
    status: 404,
  })
})
