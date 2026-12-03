/** Daily shift data that the client and the server both compute. */

export type RuleId = 'trucks' | 'school' | 'pillion'
export type Rule = {id: RuleId; title: string; detail: string}

export const RULES = [
  {
    id: 'trucks',
    title: 'Trucks banned today',
    detail: 'Fine every truck that enters the junction.',
  },
  {
    id: 'school',
    title: 'School zone: slow down',
    detail: 'The limit is lower today. Even quick cars break it.',
  },
  {
    id: 'pillion',
    title: 'Helmet day',
    detail: 'The rider and the pillion both need a helmet.',
  },
] as const satisfies readonly Rule[]

/** Length of one shift in seconds. */
export const SHIFT_SECONDS = 75

/** Shift #1 is 1 Dec 2026 (UTC). */
const EPOCH_MS = Date.UTC(2026, 11, 1)
const DAY_MS = 86_400_000

export type DayInfo = {
  /** UTC date, for example 2026-12-03. A new shift starts at 00:00 UTC. */
  dayKey: string
  /** Shift number shown to players. */
  dayNum: number
  /** Seed for the traffic. All players get the same traffic on one day. */
  seed: number
  rule: Rule
}

export function dayInfo(nowMs: number): DayInfo {
  const d = new Date(nowMs)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth() + 1
  const day = d.getUTCDate()
  const dayNum = Math.floor((Date.UTC(y, m - 1, day) - EPOCH_MS) / DAY_MS) + 1
  return {
    dayKey: `${y}-${pad(m)}-${pad(day)}`,
    dayNum,
    seed: y * 10_000 + m * 100 + day,
    rule: ruleFor(dayNum),
  }
}

export function ruleFor(dayNum: number): Rule {
  return RULES[((dayNum % 3) + 3) % 3] ?? RULES[0]
}

export function ruleById(id: string): Rule {
  return RULES.find(r => r.id === id) ?? RULES[0]
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}
