import type {InitRsp, LeaderRow, ScoreRsp} from '../shared/api.ts'
import {dayInfo} from '../shared/day.ts'
import {
  Junction,
  type L1Example,
  LEVEL1,
  LEVEL2,
  LEVEL3,
  type Level,
  type LevelResult,
  type ShiftResult,
} from './engine.ts'
import {fetchInit, fetchScore} from './fetch.ts'
import type {L2Example} from './level2.ts'
import {type L3Example, LIMITS} from './level3.ts'
import {type CheerKey, GameAudio} from './sound.ts'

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
let toastTimer = 0
let avTimer = 0
/** Text of the Level 1 start button, after Agree. */
let startLabel = 'Start Level 1'

const engine = new Junction($<HTMLCanvasElement>('cv'), $('game'), {
  onToast: toast,
  onFlash: flash,
  onEnd: r => void onEnd(r),
  onAvatar: () => {
    // Riders in the pictures: our Snoovatars, once they are loaded.
    clearTimeout(avTimer)
    avTimer = window.setTimeout(() => {
      if (!$('startS').classList.contains('hide')) brief1.paint()
      if (!$('l3S').classList.contains('hide')) brief3.paint()
    }, 150)
  },
  onCheer: cheer,
  onLevel: (lv, done) => {
    $('rulechip').textContent = lv.rules
    // First the score and stars of the level that ended, then the next
    // level's briefing. The game waits until the player starts.
    $('hud').classList.add('dim')
    showLevelCard(lv, done)
  },
})

/**
 * Cheers for a player who does well. One comes at random. Each has the
 * words the voice says.
 */
/**
 * Cheers: on-screen text, the words for the device voice, and the recorded
 * voice (public/sounds/<key>.mp3). Only cheers with a recording are used,
 * so the voice always matches. GOATed! comes back when it has a recording:
 * add public/sounds/goated.mp3, then its key here and in sound.ts.
 */
const ALL_CHEERS: readonly [string, string, CheerKey | null][] = [
  ['BRAVO!', 'Bravo!', 'bravo'],
  ['LessGo!!', "Let's go!", 'letsgo'],
  ['Well Done!', 'Well done!', 'welldone'],
  ['Nailed It!', 'Nailed it!', 'nailedit'],
  ['GOATed!', 'Goated!', null],
]
const CHEERS = ALL_CHEERS.filter(c => c[2] !== null)
/** Background music and the recorded cheer voices. */
const audio = new GameAudio()
audio.prefetch()

/**
 * Starts the sound: the engine's audio context, the music and the cheer
 * voices. Safe to call again. Browsers allow sound only after a tap, so
 * this runs at page open (where it is allowed) and again at the first tap.
 */
function startAudio(): void {
  engine.unlockAudio()
  // Music and recorded voices use the engine's audio context; the sound
  // effects go through the music player, so a cheer voice can quiet them.
  const ac = engine.audioContext
  if (!ac) return
  engine.setSfxOut(audio.attach(ac))
  audio.setMuted(engine.muted)
  audio.startMusic()
}
let lastCheer = -1

/** An English voice of the device, picked once the voices are loaded. */
let cheerVoice: SpeechSynthesisVoice | null = null
/** The utterance that plays now. Kept, so the browser does not drop it. */
let cheerUtter: SpeechSynthesisUtterance | null = null
let voicePrimed = false
const hasSpeech = 'speechSynthesis' in window

/**
 * Picks an English voice. Voices on the device come first: the online
 * voices (for example "Google US English") can fail without a sound.
 */
function pickVoice(): void {
  if (!hasSpeech) return
  const en = window.speechSynthesis
    .getVoices()
    .filter(v => v.lang.toLowerCase().startsWith('en'))
  const local = en.filter(v => v.localService)
  cheerVoice =
    local.find(v => v.lang === 'en-US') ??
    local[0] ??
    en.find(v => v.lang === 'en-US') ??
    en[0] ??
    null
}
if (hasSpeech) {
  pickVoice()
  window.speechSynthesis.addEventListener('voiceschanged', pickVoice)
}

/**
 * Unlocks the voice. Call it from a tap (the start button): some phones
 * speak only after a first utterance that comes from a tap.
 */
function primeVoice(): void {
  if (!hasSpeech || voicePrimed) return
  voicePrimed = true
  try {
    const u = new SpeechSynthesisUtterance(' ')
    u.volume = 0
    window.speechSynthesis.speak(u)
  } catch {
    // Speech is optional.
  }
}

/**
 * Says the cheer with the device's own voice (Web Speech API). No sound
 * when the game is muted or the device has no voice. When it fails, the
 * reason goes to the browser console ("[cheer voice]").
 */
function say(text: string): void {
  if (engine.muted) return
  if (!hasSpeech) {
    console.warn('[cheer voice] This browser has no speech (speechSynthesis).')
    return
  }
  try {
    const ss = window.speechSynthesis
    // Cancel only when something plays: cancel() right before speak()
    // can drop the new utterance in some browsers.
    if (ss.speaking || ss.pending) ss.cancel()
    ss.resume()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'en-US'
    u.rate = 1.1
    u.pitch = 1.3
    u.volume = 1
    if (cheerVoice) u.voice = cheerVoice
    u.onerror = e =>
      console.warn(
        `[cheer voice] ${e.error}. Voices: ${ss.getVoices().length}, voice: ${cheerVoice?.name ?? 'default'}`,
      )
    u.onend = () => {
      if (cheerUtter === u) cheerUtter = null
    }
    cheerUtter = u
    ss.speak(u)
  } catch (e) {
    console.warn('[cheer voice] failed:', e)
  }
}

/** Shows a random cheer (never the same one twice in a row). */
function cheer(): void {
  let i = Math.floor(Math.random() * CHEERS.length)
  if (i === lastCheer) i = (i + 1) % CHEERS.length
  lastCheer = i
  const [text, words, key] = CHEERS[i] ?? ['BRAVO!', 'Bravo!', 'bravo']
  const el = $('cheer')
  el.textContent = text
  // The recorded voice; the device voice only if the recording is missing.
  if (!key || !audio.cheer(key)) say(words)
  // Restart the animation.
  el.classList.remove('show')
  void el.offsetWidth
  el.classList.add('show')
}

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
  $('goalT').textContent =
    `Tap a rule-breaker to fine them. Fine ${LEVEL1.goal} to clear Level 1.`
  $('rulechip').textContent = LEVEL1.rules
  const note = $('startNote')
  startLabel = played ? 'Play Level 1 again' : 'Start Level 1'
  brief1.sync()
  if (!init) {
    note.textContent = 'Offline. Your score will not be saved.'
    return
  }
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

/** A random seed for the traffic of one run. */
function newSeed(): number {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now()
  } catch {
    return Math.floor(Math.random() * 2 ** 32)
  }
}

function start(): void {
  startAudio()
  primeVoice()
  $('lvS').classList.add('hide')
  nextLevel = null
  dailyRun = !played
  // New random traffic on every run and every open (all levels).
  engine.startShift(newSeed())
  $('startS').classList.add('hide')
  $('endS').classList.add('hide')
  $('hud').classList.remove('dim')
  $('rulechip').textContent = LEVEL1.rules
  $('l2S').classList.add('hide')
  $('l3S').classList.add('hide')
  toast(
    dailyRun
      ? `Level ${LEVEL1.num}. Fine ${LEVEL1.goal} rule-breakers.`
      : 'New traffic. Beat your best score of today.',
  )
}

async function onEnd(r: ShiftResult): Promise<void> {
  $('corr').classList.remove('show')
  $('lvS').classList.add('hide')
  $('l2S').classList.add('hide')
  $('l3S').classList.add('hide')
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
        r.level >= 3
          ? 'You finished Level 1, 2 and 3.'
          : `Level ${r.level + 1} starts after 10 fines.`,
    }),
    r.level >= 3 ? ' More levels are coming soon.' : '',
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
    `devvit-road #${day.dayNum} · Level ${r.level}: ${r.score} points in ${time}, ${acc}% accuracy`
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

/** Accuracy in %: correct fines of all fines and misses. */
function accuracy(ok: number, wrong: number, missed: number): number {
  const n = ok + wrong + missed
  return n ? Math.round((ok / n) * 100) : 0
}

const clock = (secs: number): string =>
  `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`

/** The next level, while its level card shows. */
let nextLevel: Level | null = null

/**
 * Level card between levels: the score and the stars of the level that
 * ended (same stars as the end card), then the button to the next level's
 * instructions.
 */
function showLevelCard(next: Level, done: LevelResult): void {
  nextLevel = next
  const acc = accuracy(done.ok, done.wrong, done.missed)
  $('lvDay').textContent = `Shift #${day.dayNum} · Level ${done.level}`
  $('lvTitle').textContent = `Level ${done.level} complete`
  $('lvScore').textContent = fmt(done.score)
  $('lvSub').textContent = `points in Level ${done.level}`
  renderStars(starsFor(acc), 'lvStars')
  const stats: [string, string][] = [
    ['Time', clock(done.secs)],
    ['Accuracy', `${acc}%`],
    ['Mistakes', `${done.wrong + done.missed}`],
    ['Total score', fmt(done.total)],
  ]
  $('lvStats').replaceChildren(
    ...stats.map(([label, value]) => {
      const d = document.createElement('div')
      d.className = 'stat'
      const b = document.createElement('b')
      b.textContent = value
      const sp = document.createElement('span')
      sp.textContent = label
      d.append(b, sp)
      return d
    }),
  )
  $('lvNext').textContent = `Next: Level ${next.num}`
  $('lvS').classList.remove('hide')
  fitCard('lvS')
}

$('lvNext').addEventListener('click', () => {
  const lv = nextLevel
  nextLevel = null
  $('lvS').classList.add('hide')
  if (!lv) return
  if (lv.num === 3) {
    $('l3S').classList.remove('hide')
    brief3.open()
  } else {
    $('l2S').classList.remove('hide')
    brief2.open()
  }
})

const STAR =
  '<path d="M12 1.6l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.7l-6.4 3.5L7 14.1 1.7 9.1l7.2-.9z" fill="#f5b301" stroke="#c98a00" stroke-width="1.2" stroke-linejoin="round"/>'
/** Sparkles around the stars: left %, top px, size px. */
const SPARKS: [number, number, number][] = [
  [26, 4, 10],
  [33, 34, 7],
  [70, 0, 12],
  [76, 30, 8],
]

function renderStars(n: number, id = 'rStars'): void {
  const box = $(id)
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
 * Shrinks a card so that it fits the screen with no scroll. Small screens
 * get a zoom below 1; big screens keep the full size.
 */
function fitCard(id: string): void {
  const scr = $(id)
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

function fitEnd(): void {
  fitCard('endS')
}

type Brief = {
  /** Shows the first slide and draws the pictures. */
  open: () => void
  /** Updates the dots and the button text. */
  sync: () => void
  /** Draws the pictures of the slide on screen again. */
  paint: () => void
}

/**
 * Swipe instructions. The button says Next until the player has seen the
 * last slide; then it says Agree. A player who agreed once (this browser)
 * gets Agree at once.
 */
function makeBrief(
  id: string,
  btnId: string,
  agreeText: () => string,
  draw: (cvs: HTMLCanvasElement[]) => void,
  onAgree: () => void,
): Brief {
  const root = $(id)
  const btn = $(btnId)
  const track = root.querySelector<HTMLElement>('.swipe')
  const dotBox = root.querySelector<HTMLElement>('.dots')
  if (!track || !dotBox) throw Error(`bad brief #${id}`)
  const slides = [...track.children] as HTMLElement[]
  const last = slides.length - 1
  const key = `jd-agreed-${id}`
  let agreed = false
  try {
    agreed = localStorage.getItem(key) === '1'
  } catch {}
  let idx = 0
  let seen = 0
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const go = (i: number): void => {
    track.scrollTo({
      left: i * track.clientWidth,
      behavior: reduced ? 'auto' : 'smooth',
    })
  }
  const dots = slides.map((_, i) => {
    const d = document.createElement('button')
    d.type = 'button'
    d.setAttribute('aria-label', `Instruction ${i + 1} of ${slides.length}`)
    d.addEventListener('click', () => go(i))
    return d
  })
  // Arrows on both sides of the dots: a laptop can go back and forward
  // with a click. Swipe still works.
  const arrow = (dir: -1 | 1): HTMLButtonElement => {
    const a = document.createElement('button')
    a.type = 'button'
    a.className = 'nav'
    a.setAttribute('aria-label', dir < 0 ? 'Back' : 'Forward')
    a.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${
      dir < 0 ? 'M10 3 5 8l5 5' : 'M6 3l5 5-5 5'
    }"/></svg>`
    a.addEventListener('click', () =>
      go(Math.max(0, Math.min(last, idx + dir))),
    )
    return a
  }
  const prev = arrow(-1)
  const next = arrow(1)
  dotBox.replaceChildren(prev, ...dots, next)
  const paint = (): void => {
    const sl = slides[idx]
    if (sl) draw([...sl.querySelectorAll('canvas')])
  }
  const sync = (): void => {
    for (const [i, d] of dots.entries()) {
      d.classList.toggle('on', i === idx)
      d.setAttribute('aria-current', i === idx ? 'step' : 'false')
    }
    prev.disabled = idx <= 0
    next.disabled = idx >= last
    btn.textContent = agreed || seen >= last ? `Agree · ${agreeText()}` : 'Next'
  }
  track.addEventListener(
    'scroll',
    () => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth))
      if (i === idx || i < 0 || i > last) return
      idx = i
      seen = Math.max(seen, i)
      sync()
      paint()
    },
    {passive: true},
  )
  btn.addEventListener('click', () => {
    if (agreed || seen >= last) {
      agreed = true
      try {
        localStorage.setItem(key, '1')
      } catch {}
      onAgree()
    } else go(Math.min(last, idx + 1))
  })
  return {
    open: () => {
      track.scrollLeft = 0
      idx = 0
      sync()
      requestAnimationFrame(() => {
        fitCard(id)
        // All slides: the next ones are ready before the swipe.
        draw([...track.querySelectorAll('canvas')])
      })
    },
    sync,
    paint,
  }
}

const brief1 = makeBrief(
  'startS',
  'go',
  () => startLabel,
  cvs =>
    engine.drawL1Examples(
      cvs.map(c => [c, (c.dataset.l1 ?? 'red') as L1Example] as const),
    ),
  start,
)
const brief2 = makeBrief(
  'l2S',
  'l2go',
  () => `Start Level ${LEVEL2.num}`,
  cvs =>
    engine.drawExamples(
      cvs.map(c => [c, (c.dataset.l2 ?? 'helmet') as L2Example] as const),
    ),
  () => {
    $('l2S').classList.add('hide')
    $('hud').classList.remove('dim')
    engine.beginLevel2()
    toast(`Level ${LEVEL2.num}. Fine ${LEVEL2.goal} rule-breakers.`)
  },
)

const brief3 = makeBrief(
  'l3S',
  'l3go',
  () => `Start Level ${LEVEL3.num}`,
  cvs =>
    engine.drawExamples3(
      cvs.map(c => [c, (c.dataset.l3 ?? 'speed') as L3Example] as const),
    ),
  () => {
    $('l3S').classList.add('hide')
    $('hud').classList.remove('dim')
    engine.beginLevel3()
    // The limits once more, at the start of the level.
    toast(
      `Limits: car ${LIMITS.car} · bike ${LIMITS.bike} · truck ${LIMITS.truck}`,
    )
  },
)

function hud(): void {
  if (engine.state === 'play') {
    $('score').textContent = fmt(engine.score)
    const done = Math.min(engine.progress, engine.goal)
    $('plabel').textContent =
      `Level ${engine.level.num} · ${done}/${engine.goal} fines`
    const tl = $('tl')
    tl.hidden = engine.level.num !== 2
    $('spd').hidden = engine.level.num !== 3
    tl.dataset.st = engine.light
    $('pbar').style.width = `${((done / engine.goal) * 100).toFixed(1)}%`
    $('combo').textContent = `×${Math.round(engine.mult * 100) / 100}`
    $('corr').classList.toggle('show', engine.corridorNeeded)
    $('corrT').textContent =
      engine.level.num === 1
        ? 'Green corridor'
        : engine.level.num === 3 && engine.emergency === 'fire'
          ? 'Clear for fire engine'
          : 'Clear for ambulance'
  }
  requestAnimationFrame(hud)
}

async function load(): Promise<void> {
  // Load the cheer font now, so the first cheer is in Bungee too.
  void document.fonts.load('40px Bungee').catch(() => undefined)
  renderStart()
  brief1.open()
  init = await fetchInit()
  if (init) {
    day = {dayKey: init.dayKey, dayNum: init.dayNum, seed: init.seed}
    played = init.played
    // Scooter riders: the player's Snoovatar and the top wardens' ones.
    engine.setAvatars(init.riders, init.avatar)
  }
  renderStart()
}

$('again').addEventListener('click', start)
$('corr').addEventListener('click', () => engine.pressCorridor())
$('mute').addEventListener('click', () => {
  engine.muted = !engine.muted
  audio.setMuted(engine.muted)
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
addEventListener('resize', () => {
  fitCard('startS')
  fitCard('lvS')
  fitCard('l2S')
  fitCard('l3S')
  fitEnd()
})
document.addEventListener('visibilitychange', () => {
  engine.setPaused(document.hidden)
  audio.setHidden(document.hidden)
})

// Music from the moment the Level 1 instructions show. Where the browser
// waits for a tap, the first tap on the page starts it (for example Next).
startAudio()
const firstTap = (): void => {
  startAudio()
  primeVoice()
  for (const t of ['pointerdown', 'keydown', 'touchend'] as const)
    removeEventListener(t, firstTap, true)
}
for (const t of ['pointerdown', 'keydown', 'touchend'] as const)
  addEventListener(t, firstTap, true)

requestAnimationFrame(hud)
void load()
