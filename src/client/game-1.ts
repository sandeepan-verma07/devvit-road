import type {InitRsp, LeaderRow, ScoreRsp} from '../shared/api.ts'
import {dayInfo} from '../shared/day.ts'
import {Junction, LEVEL1, type ShiftResult} from './engine.ts'
import {fetchInit, fetchScore} from './fetch.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw Error(`missing #${id}`)
  return el as T
}

// Local values first, so the game works even if the server does not answer.
const local = dayInfo(Date.now())
let day = {
  dayKey: local.dayKey,
  dayNum: local.dayNum,
  seed: local.seed,
}
let init: InitRsp | undefined
let played = false
let dailyRun = false
let runs = 0
let toastTimer = 0

const engine = new Junction($<HTMLCanvasElement>('cv'), $('game'), {
  onToast: toast,
  onFlash: flash,
  onEnd: r => void onEnd(r),
  onLevel: lv => {
    $('rulechip').textContent = `Level ${lv.num} · ${lv.rules}`
    // The briefing screen: the game waits until the player starts.
    $('hud').classList.add('dim')
    $('l2S').classList.remove('hide')
    requestAnimationFrame(() =>
      engine.drawExamples([
        [$<HTMLCanvasElement>('exHelmet'), 'helmet'],
        [$<HTMLCanvasElement>('exNoHelmet'), 'nohelmet'],
        [$<HTMLCanvasElement>('exBelt'), 'belt'],
        [$<HTMLCanvasElement>('exNoBelt'), 'nobelt'],
        [$<HTMLCanvasElement>('exPhone'), 'phone'],
      ]),
    )
  },
})

function toast(text: string, kind?: 'ok' | 'bad'): void {
  const el = $('toast')
  el.textContent = text
  el.className = `toast show${kind ? ` ${kind}` : ''}`
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    el.className = 'toast'
  }, 1700)
}

function flash(): void {
  const f = $('flash')
  f.classList.remove('on')
  void f.offsetWidth
  f.classList.add('on')
}

function fmt(n: number): string {
  return n.toLocaleString('en-US')
}

function streakText(streak: number, best: number): string {
  return `Streak ${streak} day${streak === 1 ? '' : 's'} · Best ${fmt(best)}`
}

function renderStart(): void {
  $('dayline').textContent = `Shift #${day.dayNum} · ${day.dayKey}`
  $('goalT').textContent = `Fine ${LEVEL1.goal} rule-breakers`
  $('rulechip').textContent = `Level ${LEVEL1.num} · ${LEVEL1.rules}`
  const note = $('startNote')
  const go = $('go')
  if (!init) {
    note.textContent = 'Offline. Your score will not be saved.'
    return
  }
  go.textContent = played ? 'Play Level 1 again' : 'Start Level 1'
  const parts: string[] = []
  if (played && init.dailyScore !== null)
    parts.push(`Your best today: ${fmt(init.dailyScore)}.`)
  if (!init.username) parts.push('Log in to save your score.')
  const leader = init.top[0]
  parts.push(
    init.players
      ? `${fmt(init.players)} warden${init.players === 1 ? '' : 's'} on duty today. Top: ${leader ? `${leader.name} ${fmt(leader.score)}` : '-'}.`
      : 'Be the first warden on duty today.',
  )
  if (init.username) parts.push(streakText(init.streak, init.best))
  note.textContent = parts.join(' ')
}

function start(): void {
  engine.unlockAudio()
  runs++
  dailyRun = !played
  engine.startShift(dailyRun ? day.seed : day.seed * 31 + runs)
  $('startS').classList.add('hide')
  $('endS').classList.add('hide')
  $('hud').classList.remove('dim')
  $('rulechip').textContent = `Level ${LEVEL1.num} · ${LEVEL1.rules}`
  $('l2S').classList.add('hide')
  toast(
    dailyRun
      ? `Level ${LEVEL1.num}. Fine ${LEVEL1.goal} rule-breakers.`
      : 'New traffic. Beat your best score of today.',
  )
}

async function onEnd(r: ShiftResult): Promise<void> {
  $('corr').classList.remove('show')
  $('l2S').classList.add('hide')
  $('hud').classList.add('dim')
  const acc =
    r.ok + r.wrong + r.missed
      ? Math.round((r.ok / (r.ok + r.wrong + r.missed)) * 100)
      : 0
  const time = `${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}`
  $('rDay').textContent = `Shift #${day.dayNum} · Level ${r.level}`
  $('rTitle').textContent = `Level ${r.level} complete`
  $('rNext').replaceChildren(
    Object.assign(document.createElement('b'), {
      textContent:
        r.level >= 2
          ? 'You finished Level 1 and Level 2.'
          : 'Level 2 starts after 10 fines.',
    }),
    r.level >= 2 ? ' More levels are coming soon.' : '',
  )
  $('rScore').textContent = fmt(r.score)
  renderStars(starsFor(acc))
  const stats: [string, string][] = [
    ['Time', time],
    ['Accuracy', `${acc}%`],
  ]
  const grid = $('rStats')
  grid.replaceChildren(
    ...stats.map(([label, value]) => {
      const d = document.createElement('div')
      d.className = 'stat'
      const b = document.createElement('b')
      b.textContent = value
      const s = document.createElement('span')
      s.textContent = label
      d.append(b, s)
      return d
    }),
  )
  $('copy').dataset.t =
    `Junction Duty #${day.dayNum} · Level ${r.level}: ${r.score} points in ${time}, ${acc}% accuracy`
  const tag = $('rTag')
  tag.textContent = 'Saving score…'
  tag.className = 'tag pr'
  $('rRank').textContent = ''
  $('rBoard').replaceChildren()
  $('rStreak').textContent = ''
  $('endS').classList.remove('hide')
  fitEnd()

  // Every run is sent. The server keeps the highest score of the day.
  const first = dailyRun
  played = true
  const rsp = await fetchScore({
    dayKey: day.dayKey,
    score: r.score,
    ok: r.ok,
    wrong: r.wrong,
    missed: r.missed,
    ambOk: r.ambOk,
    ambTotal: r.ambTotal,
    bestCombo: r.bestCombo,
  })
  showSaved(rsp, first)
}

/** 1 star for a finished shift, 2 at 50 % accuracy, 3 at 75 %. */
function starsFor(acc: number): number {
  return acc >= 75 ? 3 : acc >= 50 ? 2 : 1
}

const STAR =
  '<path d="M12 1.6l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.7l-6.4 3.5L7 14.1 1.7 9.1l7.2-.9z" fill="#f5b301" stroke="#c98a00" stroke-width="1.2" stroke-linejoin="round"/>'
/** Sparkles around the stars: left %, top px, size px. */
const SPARKS: [number, number, number][] = [
  [26, 4, 10],
  [33, 34, 7],
  [70, 0, 12],
  [76, 30, 8],
]

function renderStars(n: number): void {
  const box = $('rStars')
  box.setAttribute('aria-label', `${n} of 3 stars`)
  box.replaceChildren()
  for (let i = 0; i < 3; i++) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.innerHTML = STAR
    if (i >= n) svg.classList.add('off')
    box.append(svg)
  }
  if (n < 3) return
  for (const [x, y, sz] of SPARKS) {
    const sp = document.createElement('i')
    sp.style.cssText = `left:${x}%;top:${y}px;width:${sz}px;height:${sz}px;animation-delay:${(x % 7) / 5}s`
    box.append(sp)
  }
}

function showSaved(rsp: ScoreRsp | undefined, first: boolean): void {
  const tag = $('rTag')
  if (!rsp) {
    tag.textContent = 'Could not save. Check your connection.'
    tag.className = 'tag pr'
    return
  }
  tag.textContent = !init?.username
    ? 'Not saved. Log in to save.'
    : rsp.daily
      ? first
        ? 'Daily score saved'
        : 'New best of today saved'
      : `Practice run · today's best ${fmt(rsp.dailyScore ?? 0)}`
  tag.className = rsp.daily ? 'tag' : 'tag pr'
  if (init) {
    init.played = true
    init.dailyScore = rsp.dailyScore
    init.streak = rsp.streak
    init.best = rsp.best
    init.players = rsp.players
    init.top = rsp.top
  }
  renderBoard(rsp.top, init?.username ?? null, rsp.rank, rsp.players)
  if (init?.username)
    $('rStreak').textContent = streakText(rsp.streak, rsp.best)
  fitEnd()
}

function renderBoard(
  top: LeaderRow[],
  me: string | null,
  rank: number | null,
  players: number,
): void {
  $('rRank').textContent = players
    ? `Today's top wardens (${fmt(players)} played)`
    : ''
  const row = (pos: number, name: string, score: number): HTMLLIElement => {
    const li = document.createElement('li')
    if (pos <= 3) li.classList.add(`m${pos}`)
    if (name === me) li.classList.add('me')
    const p = document.createElement('span')
    p.className = 'pos'
    p.textContent = `${pos}`
    const n = document.createElement('span')
    n.className = 'name'
    n.textContent = name
    const s = document.createElement('b')
    s.textContent = fmt(score)
    li.append(p, n, s)
    return li
  }
  const rows = top.slice(0, 5).map((r, i) => row(i + 1, r.name, r.score))
  // Below the top 5: show the player's own row too.
  const mine = init?.dailyScore
  if (me && rank && rank > 5 && mine !== null && mine !== undefined)
    rows.push(row(rank, me, mine))
  $('rBoard').hidden = rows.length === 0
  $('rBoard').replaceChildren(...rows)
  fitEnd()
}

/**
 * Shrinks the end card so that it fits the screen with no scroll. Small
 * screens get a zoom below 1; big screens keep the full size.
 */
function fitEnd(): void {
  const scr = $('endS')
  if (scr.classList.contains('hide')) return
  const card = scr.querySelector<HTMLElement>('.card')
  if (!card) return
  card.style.zoom = ''
  card.style.maxHeight = 'none'
  const pad = Number.parseFloat(getComputedStyle(scr).paddingTop) * 2
  const room = scr.clientHeight - pad
  // Zoom changes the line breaks a little, so measure again after each step.
  let k = 1
  for (let i = 0; i < 4; i++) {
    const h = card.getBoundingClientRect().height
    if (h <= room + 0.5 || k <= 0.6) break
    k = Math.max(0.6, (k * room) / h - 0.002)
    card.style.zoom = k.toFixed(3)
  }
  card.style.maxHeight = ''
}

function hud(): void {
  if (engine.state === 'play') {
    $('score').textContent = fmt(engine.score)
    const done = Math.min(engine.progress, engine.goal)
    $('plabel').textContent =
      `Level ${engine.level.num} · ${done}/${engine.goal} fines`
    const tl = $('tl')
    tl.hidden = engine.level.num !== 2
    tl.dataset.st = engine.light
    $('pbar').style.width = `${((done / engine.goal) * 100).toFixed(1)}%`
    $('combo').textContent = `×${Math.round(engine.mult * 100) / 100}`
    $('combo').classList.toggle('hot', engine.combo >= 2)
    $('corr').classList.toggle('show', engine.corridorNeeded)
    $('corrT').textContent =
      engine.level.num === 2 ? 'Clear for ambulance' : 'Green corridor'
  }
  requestAnimationFrame(hud)
}

async function load(): Promise<void> {
  renderStart()
  init = await fetchInit()
  if (init) {
    day = {dayKey: init.dayKey, dayNum: init.dayNum, seed: init.seed}
    played = init.played
    // Scooter riders: the player's Snoovatar and the top wardens' ones.
    engine.setAvatars(init.riders, init.avatar)
  }
  renderStart()
}

$('go').addEventListener('click', start)
$('l2go').addEventListener('click', () => {
  $('l2S').classList.add('hide')
  $('hud').classList.remove('dim')
  engine.beginLevel2()
  toast('Level 2. Fine 10 rule-breakers.')
})
$('again').addEventListener('click', start)
$('corr').addEventListener('click', () => engine.pressCorridor())
$('mute').addEventListener('click', () => {
  engine.muted = !engine.muted
  $('wave').style.display = engine.muted ? 'none' : ''
  $('slash').style.display = engine.muted ? '' : 'none'
  $('mute').setAttribute(
    'aria-label',
    engine.muted ? 'Turn sound on' : 'Mute sound',
  )
})
$('copy').addEventListener('click', async () => {
  const b = $('copy')
  try {
    await navigator.clipboard.writeText(b.dataset.t ?? '')
    b.textContent = 'Copied'
  } catch {
    b.textContent = 'Copy is blocked here'
  }
  setTimeout(() => {
    b.textContent = 'Copy result'
  }, 1600)
})
addEventListener('resize', fitEnd)
document.addEventListener('visibilitychange', () =>
  engine.setPaused(document.hidden),
)

requestAnimationFrame(hud)
void load()
