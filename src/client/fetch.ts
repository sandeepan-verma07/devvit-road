import {
  Endpoint,
  type InitRsp,
  type ScoreReq,
  type ScoreRsp,
} from '../shared/api.ts'

export function fetchInit(): Promise<InitRsp | undefined> {
  return getJson<InitRsp>(Endpoint.Init)
}

export function fetchScore(req: ScoreReq): Promise<ScoreRsp | undefined> {
  return getJson<ScoreRsp>(Endpoint.Score, {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    method: 'POST',
    body: JSON.stringify(req),
  })
}

/** Returns undefined on any network or HTTP error, so the game keeps working. */
async function getJson<T>(
  url: string,
  init: RequestInit = {headers: {Accept: 'application/json'}},
): Promise<T | undefined> {
  let rsp
  try {
    rsp = await fetch(url, init)
  } catch (err) {
    console.error(`HTTP error: ${err instanceof Error ? err.message : err}`)
    return
  }
  if (!rsp.ok) {
    const text = await rsp.text().catch(() => '')
    console.error(`HTTP status ${rsp.status}: ${rsp.statusText}; ${text}`)
    return
  }
  return (await rsp.json()) as T
}
