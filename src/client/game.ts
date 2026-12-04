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
  go.textContent = played ? 'Practice Level 1' : 'Start Level 1'
  const parts: string[] = []
  if (played && init.dailyScore !== null)
    parts.push(`Your daily score: ${fmt(init.dailyScore)}.`)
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
  toast(
    dailyRun
      ? `Level ${LEVEL1.num}. Fine ${LEVEL1.goal} rule-breakers.`
      : 'Practice run. New traffic.',
  )
}

async function onEnd(r: ShiftResult): Promise<void> {
  $('corr').classList.remove('show')
  $('hud').classList.add('dim')
  const acc =
    r.ok + r.wrong + r.missed
      ? Math.round((r.ok / (r.ok + r.wrong + r.missed)) * 100)
      : 0
  const time = `${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}`
  $('rDay').textContent = `Shift #${day.dayNum} · Level ${LEVEL1.num}`
  $('rScore').textContent = fmt(r.score)
  const stats: [string, string][] = [
    ['Time', time],
    ['Accuracy', `${acc}%`],
    ['Correct fines', `${r.ok}`],
    ['Wrong fines', `${r.wrong}`],
    ['Missed', `${r.missed}`],
    ['Best combo', `×${1 + Math.min(r.bestCombo, 8) * 0.25}`],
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
    `Junction Duty #${day.dayNum} · Level ${LEVEL1.num}: ${r.score} points in ${time}, ${acc}% accuracy`
  const tag = $('rTag')
  tag.textContent = dailyRun ? 'Saving daily score…' : 'Practice run'
  tag.className = dailyRun ? 'tag' : 'tag pr'
  $('rRank').textContent = ''
  $('rBoard').replaceChildren()
  $('rStreak').textContent = ''
  $('endS').classList.remove('hide')

  if (!dailyRun) {
    if (init) renderBoard(init.top, init.username, null, init.players)
    return
  }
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
  showSaved(rsp)
}

function showSaved(rsp: ScoreRsp | undefined): void {
  const tag = $('rTag')
  if (!rsp) {
    tag.textContent = 'Could not save. Check your connection.'
    tag.className = 'tag pr'
    return
  }
  tag.textContent = rsp.daily
    ? 'Daily score saved'
    : init?.username
      ? 'Practice run'
      : 'Not saved. Log in to save.'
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
}

function renderBoard(
  top: LeaderRow[],
  me: string | null,
  rank: number | null,
  players: number,
): void {
  $('rRank').textContent = rank
    ? `Rank #${rank} of ${fmt(players)} today`
    : players
      ? `Today's top wardens (${fmt(players)} played)`
      : ''
  $('rBoard').replaceChildren(
    ...top.slice(0, 5).map((row, i) => {
      const li = document.createElement('li')
      if (row.name === me) li.className = 'me'
      const n = document.createElement('span')
      n.className = 'name'
      n.textContent = `${i + 1}. ${row.name}`
      const s = document.createElement('b')
      s.textContent = fmt(row.score)
      li.append(n, s)
      return li
    }),
  )
}

function hud(): void {
  if (engine.state === 'play') {
    $('score').textContent = fmt(engine.score)
    const done = Math.min(engine.progress, engine.goal)
    $('plabel').textContent =
      `Level ${LEVEL1.num} · ${done}/${engine.goal} fines`
    $('pbar').style.width = `${((done / engine.goal) * 100).toFixed(1)}%`
    $('combo').textContent = `×${Math.round(engine.mult * 100) / 100}`
    $('combo').classList.toggle('hot', engine.combo >= 2)
    $('corr').classList.toggle('show', engine.corridorNeeded)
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
document.addEventListener('visibilitychange', () =>
  engine.setPaused(document.hidden),
)

requestAnimationFrame(hud)
void load()
