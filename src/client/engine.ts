/**
 * Junction Duty game engine: a voxel junction drawn on a 2D canvas with a
 * tilted perspective camera. It runs the traffic simulation, the rules, the
 * scoring and the drawing. The HUD and the menus live in game.ts.
 */
import {RULES, type Rule, SHIFT_SECONDS} from '../shared/day.ts'

type Dir = 'S' | 'N' | 'E' | 'W'
type Kind = 'car' | 'bike' | 'truck' | 'amb'
type Vio = 'red' | 'speed' | 'helmet' | 'zebra' | 'truck' | 'school' | 'pillion'
type Pt = readonly [number, number]
/** Screen box: min x, min y, max x, max y. */
type BB = [number, number, number, number]
type Light = 'g' | 'a' | 'r'

type Spec = {
  t: number
  dir: Dir
  lane: 0 | 1
  kind: Kind
  vio: Vio | null
  col: string
  bare: boolean
  pil: 0 | 1 | 2
  r: number
}

type Veh = {
  id: number
  d: Dir
  lane: 0 | 1
  kind: Kind
  vio: Vio | null
  hit: string | null
  fined: boolean
  s: number
  v: number
  sp: number
  len: number
  w: number
  top: number
  col: string
  t0: number
  bare: boolean
  pil: 0 | 1 | 2
  lc: number
  ideal: number
  bb: BB | null
}

type Ped = {x: number; y: number; vx: number; vy: number; dn: number; c: string}
type Building = {
  x0: number
  y0: number
  x1: number
  y1: number
  h: number
  c: string
  lit: boolean[]
}
type Float = {
  x: number
  y: number
  txt: string
  sub?: string
  c: string
  t: number
  big: boolean
}
type Stamp = {v: Veh; t: number; txt: string; c: string}

export type ShiftResult = {
  score: number
  ok: number
  wrong: number
  missed: number
  ambOk: number
  ambTotal: number
  bestCombo: number
}

export type EngineHooks = {
  onToast?: (text: string, kind?: 'ok' | 'bad') => void
  onFlash?: () => void
  onEnd?: (result: ShiftResult) => void
}

const TILT = 0.8
const CA = Math.cos(TILT)
const SA = Math.sin(TILT)
const DD = 1150
const STOP = -120
const ZSTOP = -72
const S0 = -620
const SEND = 660
const DIRS: readonly Dir[] = ['S', 'N', 'E', 'W']
const CARC = [
  '#e8505b',
  '#f9c74f',
  '#4d96ff',
  '#2ec4b6',
  '#f1efe6',
  '#7b6cf6',
  '#ff8c42',
  '#35506b',
  '#9bd36a',
]
const PC = ['#e76f51', '#2a9d8f', '#264653', '#f4a261', '#6d597a', '#457b9d']
const HELM = ['#ffd23f', '#ffffff', '#4d96ff']
const SKIN = '#d9a07a'
const VT: Record<Vio, string> = {
  red: 'Red light jump',
  speed: 'Speeding',
  helmet: 'No helmet',
  zebra: 'Blocking the zebra',
  truck: 'Truck in banned hours',
  school: 'Over the school-zone limit',
  pillion: 'Pillion without helmet',
}
const FROM: Record<Dir, string> = {S: 'north', N: 'south', E: 'west', W: 'east'}

const axisOf = (d: Dir): 'NS' | 'EW' => (d === 'S' || d === 'N' ? 'NS' : 'EW')
const laneC = (d: Dir, l: 0 | 1): number => {
  const o = l ? 60 : 20
  return d === 'S' || d === 'W' ? -o : o
}
const pick = <T>(arr: readonly T[], r: number): T =>
  arr[Math.min(arr.length - 1, Math.floor(r * arr.length))] as T

/** Small seeded random generator (mulberry32). Same seed, same traffic. */
export function rng(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
}

function hull(pts: Pt[]): Pt[] {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: Pt[]): Pt[] => {
    const out: Pt[] = []
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2]
        const b = out[out.length - 1]
        if (a && b && cross(a, b, p) <= 0) out.pop()
        else break
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half([...sorted].reverse())]
}

function area(p: readonly Pt[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[i]
    const r = p[(i + 1) % p.length]
    if (q && r) a += q[0] * r[1] - r[0] * q[1]
  }
  return a
}

const shadeCache = new Map<string, string>()
function shade(hex: string, f: number): string {
  const key = hex + f
  const hit = shadeCache.get(key)
  if (hit) return hit
  const n = Number.parseInt(hex.slice(1), 16)
  const ch = (x: number): number => Math.min(255, Math.round(x * f))
  const c = `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`
  shadeCache.set(key, c)
  return c
}

function makeScene(): {bld: Building[]; trees: Pt[]} {
  const r = rng(7)
  const raw: [number, number, number, number, number, string][] = [
    [-480, -470, -290, -145, 150, '#e9c46a'],
    [-275, -400, -145, -145, 95, '#a8c5da'],
    [145, -380, 290, -145, 120, '#e4a691'],
    [305, -480, 480, -145, 170, '#c3b6e8'],
    [-440, 145, -270, 300, 38, '#cfe0b0'],
    [-255, 145, -145, 250, 26, '#f1d3a6'],
    [145, 145, 265, 255, 30, '#b9d7ea'],
    [280, 145, 450, 320, 46, '#efc2c2'],
    [-760, -900, -520, -600, 130, '#cdd6e0'],
    [-470, -860, -180, -620, 90, '#e2cfc0'],
    [180, -880, 450, -600, 110, '#d6dccb'],
    [500, -900, 760, -620, 140, '#e3d3e8'],
  ]
  const bld = raw.map(([x0, y0, x1, y1, h, c]) => ({
    x0,
    y0,
    x1,
    y1,
    h,
    c,
    lit: Array.from({length: 41}, () => r() < 0.22),
  }))
  const trees: Pt[] = []
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    for (const k of [175, 245, 315]) {
      trees.push([sx * 124, sy * k], [sx * k, sy * 124])
    }
  }
  return {bld, trees}
}

const SCENE = makeScene()
const POLES: readonly {x: number; y: number; d: Dir}[] = [
  {x: -100, y: -100, d: 'S'},
  {x: 100, y: -100, d: 'W'},
  {x: 100, y: 100, d: 'N'},
  {x: -100, y: 100, d: 'E'},
]

export class Junction {
  state: 'attract' | 'play' | 'end' = 'attract'
  score = 0
  combo = 0
  clk = 0
  muted = false

  readonly #canvas: HTMLCanvasElement
  readonly #ctx: CanvasRenderingContext2D
  readonly #host: HTMLElement
  readonly #hooks: EngineHooks
  readonly #reduced: boolean
  readonly #ro: ResizeObserver
  #rule: Rule = RULES[0]
  #W = 400
  #H = 700
  #DPR = 1
  #K = 1
  #CX = 200
  #CY = 380
  #raf = 0
  #last = 0
  #Q: Spec[] = []
  #pend: Spec[] = []
  #V: Veh[] = []
  #peds: Ped[] = []
  #floats: Float[] = []
  #stamps: Stamp[] = []
  #glows: [Pt, string][] = []
  #vid = 0
  #stats = {ok: 0, wrong: 0, missed: 0, ambOk: 0, ambTotal: 0, bestCombo: 0}
  #light: {axis: 'NS' | 'EW'; st: Light | 'x'; t: number} = {
    axis: 'NS',
    st: 'g',
    t: 5.5,
  }
  #hold: 'NS' | 'EW' | null = null
  #holdAmb: Veh | null = null
  #pedT = 0
  #shake = 0
  #hitstop = 0
  #sirenT = 0
  #sirenHi = false
  #audio: AudioContext | null = null
  #paused = false

  constructor(
    canvas: HTMLCanvasElement,
    box: HTMLElement,
    hooks: EngineHooks = {},
  ) {
    this.#canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('no 2d context')
    this.#ctx = ctx
    this.#host = box
    this.#hooks = hooks
    this.#reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.#ro = new ResizeObserver(() => this.#resize())
    this.#ro.observe(box)
    this.#resize()
    canvas.addEventListener('pointerdown', ev => this.#tap(ev))
    this.#last = performance.now()
    this.#raf = requestAnimationFrame(t => this.#frame(t))
  }

  setRule(rule: Rule): void {
    this.#rule = rule
  }

  /** Stops the loop when the post is off screen. */
  setPaused(paused: boolean): void {
    if (paused === this.#paused) return
    this.#paused = paused
    cancelAnimationFrame(this.#raf)
    if (!paused) {
      this.#last = performance.now()
      this.#raf = requestAnimationFrame(t => this.#frame(t))
    }
  }

  get mult(): number {
    return 1 + Math.min(this.combo, 8) * 0.25
  }

  get remaining(): number {
    return Math.max(0, SHIFT_SECONDS - this.clk)
  }

  /** The ambulance that the Green corridor button would help, if any. */
  get corridorNeeded(): boolean {
    if (this.state !== 'play') return false
    const amb = this.#corridorAmb()
    return !!amb && this.#hold !== axisOf(amb.d)
  }

  /** Creates the audio context. Call it from a click handler. */
  unlockAudio(): void {
    if (!this.#audio) {
      try {
        this.#audio = new AudioContext()
      } catch {
        this.#audio = null
      }
    }
    if (this.#audio?.state === 'suspended') void this.#audio.resume()
  }

  startShift(seed: number): void {
    this.state = 'play'
    this.clk = 0
    this.score = 0
    this.combo = 0
    this.#stats = {
      ok: 0,
      wrong: 0,
      missed: 0,
      ambOk: 0,
      ambTotal: 0,
      bestCombo: 0,
    }
    this.#V = []
    this.#peds = []
    this.#floats = []
    this.#stamps = []
    this.#pend = []
    this.#Q = this.#schedule(seed)
    this.#light = {axis: 'NS', st: 'g', t: 5.5}
    this.#hold = null
    this.#holdAmb = null
  }

  pressCorridor(): void {
    const amb = this.#corridorAmb()
    if (!amb || this.state !== 'play') return
    const axis = axisOf(amb.d)
    this.#hold = axis
    this.#holdAmb = amb
    if (this.#light.axis !== axis && this.#light.st === 'g') {
      this.#light.st = 'a'
      this.#light.t = 0.6
    }
    this.#tone(880, 0.1, 'square', 0.05)
    this.#hooks.onToast?.('Green corridor open', 'ok')
  }

  destroy(): void {
    cancelAnimationFrame(this.#raf)
    this.#ro.disconnect()
    void this.#audio?.close()
  }

  // ---------------------------------------------------------------- setup

  #resize(): void {
    const r = this.#host.getBoundingClientRect()
    this.#W = Math.max(240, r.width)
    this.#H = Math.max(200, r.height)
    this.#DPR = Math.min(2, window.devicePixelRatio || 1)
    this.#canvas.width = Math.round(this.#W * this.#DPR)
    this.#canvas.height = Math.round(this.#H * this.#DPR)
    this.#canvas.style.width = `${this.#W}px`
    this.#canvas.style.height = `${this.#H}px`
    this.#K = Math.min(this.#W / 470, this.#H / 800)
    this.#CX = this.#W / 2
    this.#CY = this.#H * 0.54
  }

  #spec(R: () => number, t: number): Spec {
    const r = R()
    const dir = pick(DIRS, R())
    const lane: 0 | 1 = R() < 0.5 ? 0 : 1
    const col = pick(CARC, R())
    const rr = R()
    const rp = R()
    const rs = R()
    let kind: Kind = 'car'
    let vio: Vio | null = null
    let bare = false
    let pil: 0 | 1 | 2 = 0
    const rule = this.#rule.id
    if (r < 0.09 && rule === 'trucks') {
      kind = 'truck'
      vio = 'truck'
    } else if (r < 0.05) {
      kind = 'truck'
    } else if (r < 0.44) {
      kind = 'bike'
      if (rr < 0.22) {
        bare = true
        vio = 'helmet'
      } else if (rr < 0.3) vio = 'red'
      if (rule === 'pillion' && rp < 0.45) {
        pil = rp < 0.25 ? 2 : 1
        if (pil === 2 && !vio) vio = 'pillion'
      }
    } else if (rr < 0.09) vio = 'red'
    else if (rr < 0.16) vio = 'zebra'
    else if (rr < 0.23) vio = 'speed'
    else if (rule === 'school' && rr < 0.37) vio = 'school'
    return {t, dir, lane, kind, vio, col, bare, pil, r: rs}
  }

  #schedule(seed: number): Spec[] {
    const R = rng(seed)
    const ev: Spec[] = []
    let t = 0.3
    while (t < SHIFT_SECONDS - 6) {
      ev.push(this.#spec(R, t))
      t += 0.42 + R() * 0.5
    }
    for (const at of [15 + R() * 5, 46 + R() * 7]) {
      ev.push({
        t: at,
        dir: pick(DIRS, R()),
        lane: 0,
        kind: 'amb',
        vio: null,
        col: '#f4f4f1',
        bare: false,
        pil: 0,
        r: 0.5,
      })
    }
    return ev.sort((a, b) => a.t - b.t)
  }

  #makeV(sp: Spec): Veh {
    const size: Record<Kind, [number, number, number, number]> = {
      bike: [26, 10, 88, 26],
      truck: [68, 26, 62, 30],
      amb: [52, 26, 130, 29],
      car: [42, 22, 80, 20],
    }
    const [len, w, base, top] = size[sp.kind]
    let speed = base
    if (sp.vio === 'speed') speed = 170
    if (sp.vio === 'school') speed = 118
    speed *= 0.94 + sp.r * 0.12
    return {
      id: this.#vid++,
      d: sp.dir,
      lane: sp.lane,
      kind: sp.kind,
      vio: sp.vio,
      hit: null,
      fined: false,
      s: S0,
      v: speed * 0.8,
      sp: speed,
      len,
      w,
      top,
      col: sp.col,
      t0: this.clk,
      bare: sp.bare,
      pil: sp.pil,
      lc: laneC(sp.dir, sp.lane),
      ideal: (SEND - S0) / speed,
      bb: null,
    }
  }

  // ----------------------------------------------------------- simulation

  #laneFree(d: Dir, l: 0 | 1): boolean {
    return !this.#V.some(
      v => v.d === d && v.lane === l && v.s - v.len < S0 + 14,
    )
  }

  #spawnDue(): void {
    while (this.#Q.length && (this.#Q[0]?.t ?? Infinity) <= this.clk) {
      const sp = this.#Q.shift()
      if (sp) this.#pend.push(sp)
    }
    this.#pend = this.#pend.filter(sp => {
      if (this.#laneFree(sp.dir, sp.lane)) {
        const v = this.#makeV(sp)
        this.#V.push(v)
        if (v.kind === 'amb' && this.state === 'play') {
          this.#stats.ambTotal++
          this.#hooks.onToast?.(`Ambulance coming from the ${FROM[v.d]}`, 'bad')
        }
        return false
      }
      return this.clk - sp.t < (sp.kind === 'amb' ? 20 : 3)
    })
  }

  #lightOf(d: Dir): Light {
    if (this.#light.st === 'x') return 'r'
    return this.#light.axis === axisOf(d) ? this.#light.st : 'r'
  }

  #stepLights(dt: number): void {
    const L = this.#light
    if (this.#hold && L.axis === this.#hold && L.st === 'g') {
      L.t = Math.max(L.t, 1.5)
      return
    }
    L.t -= dt
    if (L.t > 0) return
    if (L.st === 'g') {
      L.st = 'a'
      L.t = 1.3
    } else if (L.st === 'a') {
      L.st = 'x'
      L.t = 0.7
    } else {
      L.axis = this.#hold ?? (L.axis === 'NS' ? 'EW' : 'NS')
      L.st = 'g'
      L.t = 5.5
    }
  }

  #seg(v: Veh, a0: number, a1: number, c0: number, c1: number): BB {
    const L = v.lc
    const s = v.s
    switch (v.d) {
      case 'S':
        return [L + c0, s - a1, L + c1, s - a0]
      case 'N':
        return [L + c0, -s + a0, L + c1, -s + a1]
      case 'E':
        return [s - a1, L + c0, s - a0, L + c1]
      default:
        return [-s + a0, L + c0, -s + a1, L + c1]
    }
  }

  #mark(v: Veh): void {
    if (v.vio) v.hit = VT[v.vio]
  }

  #update(dt: number): void {
    for (const v of this.#V) {
      let lim = 1e9
      let ahead: Veh | null = null
      for (const o of this.#V) {
        if (
          o !== v &&
          o.d === v.d &&
          o.lane === v.lane &&
          o.s > v.s &&
          (!ahead || o.s < ahead.s)
        )
          ahead = o
      }
      if (ahead) lim = ahead.s - ahead.len - 9
      const L = this.#lightOf(v.d)
      if (v.kind !== 'amb' && L !== 'g') {
        if (v.vio === 'zebra') {
          if (v.s <= ZSTOP + 0.01) lim = Math.min(lim, ZSTOP)
        } else if (
          v.vio !== 'red' &&
          v.s <= STOP + 0.01 &&
          !(L === 'a' && v.s > STOP - 28)
        ) {
          lim = Math.min(lim, STOP)
        }
      }
      v.v = Math.min(v.sp, v.v + 240 * dt)
      const room = lim - v.s
      if (room < 220)
        v.v = Math.min(v.v, Math.sqrt(2 * 340 * Math.max(0, room)))
      const ns = Math.min(v.s + v.v * dt, Math.max(v.s, lim))
      if (v.vio === 'red' && !v.hit && v.s <= STOP && ns > STOP) {
        if (L === 'r') this.#mark(v)
        else v.vio = null
      }
      if (v.vio === 'zebra' && !v.hit) {
        if (v.s <= ZSTOP && ns > ZSTOP && L === 'g') v.vio = null
        else if (ns >= ZSTOP - 2 && ns <= ZSTOP + 1 && L !== 'g' && v.v < 8)
          this.#mark(v)
      }
      v.s = ns
      if (v.vio && !v.hit && v.s > -520 && v.vio !== 'red' && v.vio !== 'zebra')
        this.#mark(v)
    }
    this.#V = this.#V.filter(v => {
      if (v.s > SEND) {
        this.#exit(v)
        return false
      }
      return true
    })
    const ha = this.#holdAmb
    if (ha && (ha.s > 140 || !this.#V.includes(ha))) {
      this.#hold = null
      this.#holdAmb = null
    }
  }

  #exit(v: Veh): void {
    if (this.state !== 'play') return
    if (v.kind === 'amb') {
      if (this.clk - v.t0 < v.ideal + 2.2) {
        this.score += 200
        this.#stats.ambOk++
        this.#hooks.onToast?.('Patient on time +200', 'ok')
        this.#sfxGood()
      } else {
        this.score -= 100
        this.combo = 0
        this.#hooks.onToast?.('Ambulance delayed −100', 'bad')
        this.#sfxBad()
      }
      return
    }
    if (v.hit && !v.fined) {
      this.#stats.missed++
      this.score -= 25
      this.combo = 0
      this.#hooks.onToast?.(`Missed: ${v.hit} −25`, 'bad')
    }
  }

  #updPeds(dt: number): void {
    this.#pedT -= dt
    const L = this.#light
    if (this.#pedT <= 0) {
      this.#pedT = 0.45 + Math.random() * 0.7
      if (L.st === 'g' && L.t > 2 && this.#peds.length < 10) {
        const side = Math.random() < 0.5 ? -1 : 1
        const dn = Math.random() < 0.5 ? -1 : 1
        const j = Math.random() * 8 - 4
        const c = pick(PC, Math.random())
        if (L.axis === 'NS')
          this.#peds.push({
            x: side * 98 + j,
            y: -92 * dn,
            vx: 0,
            vy: 32 * dn,
            dn,
            c,
          })
        else
          this.#peds.push({
            x: -92 * dn,
            y: side * 98 + j,
            vx: 32 * dn,
            vy: 0,
            dn,
            c,
          })
      }
    }
    for (const p of this.#peds) {
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    this.#peds = this.#peds.filter(p => (p.vx ? p.x * p.dn : p.y * p.dn) < 94)
  }

  #corridorAmb(): Veh | undefined {
    return this.#V.find(v => v.kind === 'amb' && v.s < STOP - 4)
  }

  #endShift(): void {
    this.state = 'end'
    this.#hooks.onEnd?.({score: this.score, ...this.#stats})
  }

  // ---------------------------------------------------------------- input

  #tap(ev: PointerEvent): void {
    if (this.state !== 'play') return
    const r = this.#canvas.getBoundingClientRect()
    const x = ev.clientX - r.left
    const y = ev.clientY - r.top
    let best: Veh | null = null
    let bd = 1e9
    for (const v of this.#V) {
      if (!v.bb || v.fined) continue
      const [a, b, c, d] = v.bb
      const cx = (a + c) / 2
      const cy = (b + d) / 2
      const hw = Math.max(24, (c - a) / 2 + 6)
      const hh = Math.max(24, (d - b) / 2 + 6)
      if (Math.abs(x - cx) <= hw && Math.abs(y - cy) <= hh) {
        const dd = Math.hypot(x - cx, y - cy)
        if (dd < bd) {
          bd = dd
          best = v
        }
      }
    }
    if (best) this.#fine(best, x, y)
  }

  #fine(v: Veh, x: number, y: number): void {
    const s = this.#stats
    if (v.kind === 'amb') {
      this.score -= 150
      this.combo = 0
      s.wrong++
      this.#stamps.push({v, t: 0, txt: 'NO!', c: '#e63946'})
      this.#floats.push({
        x,
        y: y - 20,
        txt: '−150',
        sub: 'Never fine an ambulance',
        c: '#ff6b6b',
        t: 0,
        big: true,
      })
      this.#shake = 10
      this.#hooks.onFlash?.()
      this.#sfxBad()
      return
    }
    if (v.hit) {
      const pts = Math.round(100 * this.mult)
      v.fined = true
      this.score += pts
      this.combo++
      s.ok++
      s.bestCombo = Math.max(s.bestCombo, this.combo)
      this.#stamps.push({v, t: 0, txt: 'FINED', c: '#e63946'})
      this.#floats.push({
        x,
        y: y - 24,
        txt: `+${pts}`,
        sub: v.hit,
        c: '#7CFFB2',
        t: 0,
        big: this.combo > 3,
      })
      this.#hitstop = 0.16
      this.#sfxGood()
    } else {
      this.score -= 50
      this.combo = 0
      s.wrong++
      this.#floats.push({
        x,
        y: y - 20,
        txt: '−50',
        sub: v.vio ? 'Not yet. Clean so far' : 'Clean driver',
        c: '#ff6b6b',
        t: 0,
        big: false,
      })
      this.#shake = 8
      this.#hooks.onFlash?.()
      this.#sfxBad()
    }
  }

  // ---------------------------------------------------------------- sound

  #tone(
    f: number,
    d: number,
    type: OscillatorType,
    vol: number,
    f2?: number,
  ): void {
    const ac = this.#audio
    if (!ac || this.muted) return
    try {
      const t = ac.currentTime
      const o = ac.createOscillator()
      const g = ac.createGain()
      o.type = type
      o.frequency.setValueAtTime(f, t)
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d)
      g.gain.setValueAtTime(vol, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + d)
      o.connect(g)
      g.connect(ac.destination)
      o.start(t)
      o.stop(t + d + 0.03)
    } catch {
      // Sound is optional.
    }
  }

  #sfxGood(): void {
    this.#tone(150, 0.12, 'triangle', 0.18, 60)
    this.#tone(660, 0.08, 'square', 0.04)
    setTimeout(() => this.#tone(990, 0.12, 'square', 0.04), 70)
  }

  #sfxBad(): void {
    this.#tone(190, 0.28, 'sawtooth', 0.06, 90)
  }

  #siren(dt: number): void {
    if (this.state !== 'play' || !this.#V.some(v => v.kind === 'amb')) return
    this.#sirenT -= dt
    if (this.#sirenT <= 0) {
      this.#tone(this.#sirenHi ? 960 : 740, 0.42, 'triangle', 0.025)
      this.#sirenHi = !this.#sirenHi
      this.#sirenT = 0.45
    }
  }

  // ----------------------------------------------------------------- loop

  #frame(t: number): void {
    const rdt = Math.min(0.05, (t - this.#last) / 1000 || 0)
    this.#last = t
    let dt = rdt
    if (this.#hitstop > 0) {
      this.#hitstop -= rdt
      dt *= 0.3
    }
    this.clk += dt
    if (this.state === 'play' && this.clk >= SHIFT_SECONDS) this.#endShift()
    if (this.state !== 'play' && !this.#Q.length && !this.#pend.length) {
      this.clk = 0
      this.#Q = this.#schedule((Math.random() * 1e9) | 0)
    }
    this.#stepLights(dt)
    this.#spawnDue()
    this.#update(dt)
    this.#updPeds(dt)
    this.#siren(dt)
    this.#render(rdt)
    if (!this.#paused) this.#raf = requestAnimationFrame(n => this.#frame(n))
  }

  // -------------------------------------------------------------- drawing

  #P(x: number, y: number, z: number): Pt {
    const s = (DD / (DD - y * SA - z * CA)) * this.#K
    return [this.#CX + x * s, this.#CY + (y * CA - z * SA) * s]
  }

  #poly(p: readonly Pt[], c: string): void {
    const ctx = this.#ctx
    const first = p[0]
    if (!first) return
    ctx.beginPath()
    ctx.moveTo(first[0], first[1])
    for (let i = 1; i < p.length; i++) {
      const q = p[i]
      if (q) ctx.lineTo(q[0], q[1])
    }
    ctx.closePath()
    ctx.fillStyle = c
    ctx.fill()
  }

  #gq(x0: number, y0: number, x1: number, y1: number, c: string, z = 0): void {
    this.#poly(
      [
        this.#P(x0, y0, z),
        this.#P(x1, y0, z),
        this.#P(x1, y1, z),
        this.#P(x0, y1, z),
      ],
      c,
    )
  }

  #box(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z0: number,
    z1: number,
    col: string,
    side?: string,
  ): BB {
    const P = (x: number, y: number, z: number): Pt => this.#P(x, y, z)
    const a = P(x0, y0, z1)
    const b = P(x1, y0, z1)
    const c = P(x1, y1, z1)
    const d = P(x0, y1, z1)
    const a0 = P(x0, y0, z0)
    const b0 = P(x1, y0, z0)
    const c0 = P(x1, y1, z0)
    const d0 = P(x0, y1, z0)
    const s = side ?? col
    const faces: [Pt[], string][] = [
      [[d, c, c0, d0], shade(s, 0.86)],
      [[b, a, a0, b0], shade(s, 0.62)],
      [[c, b, b0, c0], shade(s, 0.72)],
      [[a, d, d0, a0], shade(s, 0.72)],
    ]
    for (const [f, fc] of faces) if (area(f) > 0) this.#poly(f, fc)
    this.#poly([a, b, c, d], shade(col, 1.1))
    let mnx = 1e9
    let mny = 1e9
    let mxx = -1e9
    let mxy = -1e9
    for (const p of [a, b, c, d, a0, b0, c0, d0]) {
      mnx = Math.min(mnx, p[0])
      mxx = Math.max(mxx, p[0])
      mny = Math.min(mny, p[1])
      mxy = Math.max(mxy, p[1])
    }
    return [mnx, mny, mxx, mxy]
  }

  #shadow(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    h: number,
    al: number,
  ): void {
    const dx = h * 0.5
    const dy = h * 0.32
    const pts: Pt[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0 + dx, y0 + dy],
      [x1 + dx, y0 + dy],
      [x1 + dx, y1 + dy],
      [x0 + dx, y1 + dy],
    ]
    this.#poly(
      hull(pts).map(p => this.#P(p[0], p[1], 0.3)),
      `rgba(20,28,40,${al})`,
    )
  }

  #ground(): void {
    const gq = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      c: string,
    ): void => this.#gq(x0, y0, x1, y1, c)
    gq(-1400, -104, 1400, 104, '#cfc9bb')
    gq(-104, -1600, 104, 1000, '#cfc9bb')
    gq(-1400, -80, 1400, 80, '#454a52')
    gq(-80, -1600, 80, 1000, '#454a52')
    for (const sg of [-1, 1]) {
      const ys = sg < 0 ? [-1500, -122] : [122, 960]
      const xs = sg < 0 ? [-1400, -122] : [122, 1400]
      const [y0 = 0, y1 = 0] = ys
      const [x0 = 0, x1 = 0] = xs
      gq(-3, y0, -1, y1, '#f2c230')
      gq(1, y0, 3, y1, '#f2c230')
      gq(x0, -3, x1, -1, '#f2c230')
      gq(x0, 1, x1, 3, '#f2c230')
      for (let y = y0; y < y1 - 14; y += 34) {
        gq(-41, y, -39, y + 16, '#e9e9e4')
        gq(39, y, 41, y + 16, '#e9e9e4')
      }
      for (let x = x0; x < x1 - 14; x += 34) {
        gq(x, -41, x + 16, -39, '#e9e9e4')
        gq(x, 39, x + 16, 41, '#e9e9e4')
      }
    }
    gq(-80, -119, 0, -114, '#f4f4ef')
    gq(0, 114, 80, 119, '#f4f4ef')
    gq(-119, 0, -114, 80, '#f4f4ef')
    gq(114, -80, 119, 0, '#f4f4ef')
    for (let x = -76; x < 76; x += 12) {
      gq(x, -109, x + 7, -87, '#efefea')
      gq(x, 87, x + 7, 109, '#efefea')
    }
    for (let y = -76; y < 76; y += 12) {
      gq(-109, y, -87, y + 7, '#efefea')
      gq(87, y, 109, y + 7, '#efefea')
    }
  }

  #shadows(): void {
    for (const b of SCENE.bld) this.#shadow(b.x0, b.y0, b.x1, b.y1, b.h, 0.18)
    for (const [x, y] of SCENE.trees)
      this.#shadow(x - 9, y - 9, x + 9, y + 9, 26, 0.15)
    for (const p of POLES)
      this.#shadow(p.x - 2, p.y - 2, p.x + 2, p.y + 2, 50, 0.13)
    for (const v of this.#V) {
      const f = this.#seg(v, 0, v.len, -v.w / 2, v.w / 2)
      this.#shadow(f[0], f[1], f[2], f[3], v.top * 0.6, 0.2)
    }
  }

  #rings(): void {
    const ctx = this.#ctx
    for (const v of this.#V) {
      if (v.kind !== 'amb') continue
      const f = this.#seg(v, 0, v.len, -v.w / 2, v.w / 2)
      const cx = (f[0] + f[2]) / 2
      const cy = (f[1] + f[3]) / 2
      for (let k = 0; k < 2; k++) {
        const ph = (this.clk * 1.4 + k * 0.5) % 1
        const r = 30 + ph * 70
        ctx.beginPath()
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * Math.PI * 2
          const p = this.#P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.4)
          if (i) ctx.lineTo(p[0], p[1])
          else ctx.moveTo(p[0], p[1])
        }
        ctx.strokeStyle = `rgba(${k ? '77,150,255' : '230,57,70'},${((1 - ph) * 0.55).toFixed(3)})`
        ctx.lineWidth = 2.5
        ctx.stroke()
      }
    }
  }

  #streaks(): void {
    const ctx = this.#ctx
    ctx.lineCap = 'round'
    ctx.lineWidth = 2
    for (const v of this.#V) {
      if (v.vio !== 'speed' && v.vio !== 'school') continue
      ctx.strokeStyle =
        v.vio === 'speed' ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.45)'
      for (const c of [-7, 0, 7]) {
        const e = v.len + (c ? 22 : 40)
        const r1 = this.#seg(v, v.len + 4, v.len + 4, c, c)
        const r2 = this.#seg(v, e, e, c, c)
        const p1 = this.#P(r1[0], r1[1], 3)
        const p2 = this.#P(r2[0], r2[1], 3)
        ctx.beginPath()
        ctx.moveTo(p1[0], p1[1])
        ctx.lineTo(p2[0], p2[1])
        ctx.stroke()
      }
    }
  }

  #drawBuilding(b: Building): void {
    this.#box(b.x0, b.y0, b.x1, b.y1, 0, b.h, b.c)
    for (let z = 12, row = 0; z < b.h - 10; z += 18, row++) {
      for (let x = b.x0 + 10, i = 0; x < b.x1 - 14; x += 22, i++) {
        const lit = b.lit[(row * 13 + i) % b.lit.length] ?? false
        const y = b.y1 + 0.2
        this.#poly(
          [
            this.#P(x, y, z),
            this.#P(x + 12, y, z),
            this.#P(x + 12, y, z + 9),
            this.#P(x, y, z + 9),
          ],
          lit ? '#ffe7a3' : 'rgba(40,55,75,.5)',
        )
      }
    }
    if (b.h > 80)
      this.#box(
        b.x0 + 16,
        b.y0 + 16,
        b.x0 + 42,
        b.y0 + 36,
        b.h,
        b.h + 10,
        '#9aa3ad',
      )
  }

  #drawTree([x, y]: Pt): void {
    this.#box(x - 2, y - 2, x + 2, y + 2, 0, 10, '#7a5230')
    this.#box(x - 9, y - 9, x + 9, y + 9, 10, 26, '#4f9d45')
    this.#box(x - 6, y - 6, x + 6, y + 6, 26, 32, '#6cbf5c')
  }

  #drawPole(p: {x: number; y: number; d: Dir}): void {
    const st = this.#lightOf(p.d)
    const col = st === 'g' ? '#39e27a' : st === 'a' ? '#ffc53d' : '#ff4d4d'
    this.#box(p.x - 1.5, p.y - 1.5, p.x + 1.5, p.y + 1.5, 0, 46, '#59626f')
    this.#box(p.x - 4, p.y - 4, p.x + 4, p.y + 4, 46, 58, '#252a33')
    this.#box(p.x - 3, p.y - 3, p.x + 3, p.y + 3, 58, 60, col)
    this.#glows.push([this.#P(p.x, p.y, 60), col])
  }

  #vb(
    v: Veh,
    a0: number,
    a1: number,
    c0: number,
    c1: number,
    z0: number,
    z1: number,
    col: string,
    side?: string,
  ): void {
    const r = this.#seg(v, a0, a1, c0, c1)
    const b = this.#box(r[0], r[1], r[2], r[3], z0, z1, col, side)
    if (!v.bb) v.bb = b
    else {
      v.bb[0] = Math.min(v.bb[0], b[0])
      v.bb[1] = Math.min(v.bb[1], b[1])
      v.bb[2] = Math.max(v.bb[2], b[2])
      v.bb[3] = Math.max(v.bb[3], b[3])
    }
  }

  #wheels(v: Veh, a0: number, a1: number, w: number): void {
    this.#vb(v, a0, a1, -w - 0.5, -w + 4, 0, 6, '#1b1f26')
    this.#vb(v, a0, a1, w - 4, w + 0.5, 0, 6, '#1b1f26')
  }

  #drawV(v: Veh): void {
    v.bb = null
    const w = v.w / 2
    const back = v.d === 'S'
    const vb = (
      a0: number,
      a1: number,
      c0: number,
      c1: number,
      z0: number,
      z1: number,
      col: string,
      side?: string,
    ): void => this.#vb(v, a0, a1, c0, c1, z0, z1, col, side)
    if (v.kind === 'car') {
      this.#wheels(v, 7, 13, w)
      this.#wheels(v, v.len - 13, v.len - 7, w)
      vb(0, v.len, -w, w, 4, 12, v.col)
      vb(12, 30, -w + 2, w - 2, 12, 20, v.col, '#26313d')
    } else if (v.kind === 'bike') {
      vb(3, 8, -1.5, 1.5, 0, 7, '#1b1f26')
      vb(v.len - 8, v.len - 3, -1.5, 1.5, 0, 7, '#1b1f26')
      vb(4, v.len - 4, -3, 3, 5, 10, v.col)
      const rider = (): void => {
        vb(8, 15, -4, 4, 10, 19, '#33415c')
        vb(
          8.5,
          14.5,
          -3.5,
          3.5,
          19,
          26,
          v.bare ? SKIN : pick(HELM, (v.id % 3) / 3),
        )
      }
      const pillion = (): void => {
        if (!v.pil) return
        vb(15, 21, -4, 4, 10, 18, '#6b4f7a')
        vb(15.5, 20.5, -3.3, 3.3, 18, 24, v.pil === 2 ? SKIN : '#ffffff')
      }
      if (back) {
        pillion()
        rider()
      } else {
        rider()
        pillion()
      }
    } else if (v.kind === 'truck') {
      this.#wheels(v, 6, 14, w)
      this.#wheels(v, 30, 38, w)
      this.#wheels(v, v.len - 14, v.len - 6, w)
      const cab = (): void => {
        vb(0, 18, -w, w, 4, 24, '#e76f51')
        vb(1, 7, -w + 2, w - 2, 14, 22, '#26313d', '#26313d')
      }
      const cargo = (): void => vb(20, v.len, -w, w, 4, 30, '#dcdde0')
      if (back) {
        cargo()
        cab()
      } else {
        cab()
        cargo()
      }
    } else {
      this.#wheels(v, 7, 14, w)
      this.#wheels(v, v.len - 14, v.len - 7, w)
      vb(0, v.len, -w, w, 4, 13, '#f4f4f1')
      vb(0, v.len, -w, w, 13, 16, '#e63946')
      vb(0, v.len, -w, w, 16, 26, '#f4f4f1')
      const on = Math.floor(this.clk * 6) % 2 === 0
      vb(8, 14, -w + 3, 0, 26, 29, on ? '#ff3b3b' : '#4d96ff')
      vb(8, 14, 0, w - 3, 26, 29, on ? '#4d96ff' : '#ff3b3b')
      const r1 = this.#seg(v, 26, 40, -2.5, 2.5)
      const r2 = this.#seg(v, 30.5, 35.5, -7, 7)
      this.#gq(r1[0], r1[1], r1[2], r1[3], '#e63946', 26.1)
      this.#gq(r2[0], r2[1], r2[2], r2[3], '#e63946', 26.1)
    }
    if (v.fined) {
      const z = v.top + 6 + Math.sin(this.clk * 8) * 1.5
      vb(v.len / 2 - 6, v.len / 2 + 6, -5, 5, z, z + 3, '#ff3b30')
    }
  }

  #drawPed(p: Ped): void {
    this.#box(p.x - 3, p.y - 3, p.x + 3, p.y + 3, 0, 11, p.c)
    this.#box(p.x - 2.2, p.y - 2.2, p.x + 2.2, p.y + 2.2, 11, 15, SKIN)
  }

  #drawGlows(): void {
    const ctx = this.#ctx
    for (const [p, c] of this.#glows) {
      const r = 14 * this.#K
      const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r)
      g.addColorStop(0, c)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.55
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(p[0], p[1], r, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  #drawStamps(dt: number): void {
    const ctx = this.#ctx
    for (const s of this.#stamps) s.t += dt
    this.#stamps = this.#stamps.filter(s => s.t < 1.3)
    for (const s of this.#stamps) {
      const b = s.v.bb
      if (!b) continue
      const k = Math.min(1, s.t / 0.14)
      const sc = 1 + (1 - k) * 1.2
      const a = s.t > 1 ? 1 - (s.t - 1) / 0.3 : 1
      ctx.save()
      ctx.globalAlpha = Math.max(0, a)
      ctx.translate((b[0] + b[2]) / 2, b[1] - 16)
      ctx.rotate(-0.18)
      ctx.scale(sc, sc)
      ctx.fillStyle = '#fff'
      ctx.strokeStyle = s.c
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.rect(-38, -13, 76, 26)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = s.c
      ctx.font = '800 16px Helvetica, Arial, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(s.txt, 0, 1)
      ctx.restore()
    }
  }

  #drawFloats(dt: number): void {
    const ctx = this.#ctx
    for (const f of this.#floats) f.t += dt
    this.#floats = this.#floats.filter(f => f.t < 1.2)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (const f of this.#floats) {
      const y = f.y - f.t * 46
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.2)
      ctx.font = `800 ${f.big ? 24 : 19}px Helvetica, Arial, sans-serif`
      ctx.lineWidth = 4
      ctx.strokeStyle = 'rgba(15,20,28,.85)'
      ctx.strokeText(f.txt, f.x, y)
      ctx.fillStyle = f.c
      ctx.fillText(f.txt, f.x, y)
      if (f.sub) {
        ctx.font = '700 13px Helvetica, Arial, sans-serif'
        ctx.strokeText(f.sub, f.x, y + 19)
        ctx.fillStyle = '#fff'
        ctx.fillText(f.sub, f.x, y + 19)
      }
    }
    ctx.globalAlpha = 1
  }

  #render(rdt: number): void {
    const ctx = this.#ctx
    const dpr = this.#DPR
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#9cc97a'
    ctx.fillRect(0, 0, this.#W, this.#H)
    let ox = 0
    let oy = 0
    if (this.#shake > 0) {
      if (!this.#reduced) {
        ox = (Math.random() - 0.5) * this.#shake
        oy = (Math.random() - 0.5) * this.#shake
      }
      this.#shake *= 0.86
      if (this.#shake < 0.3) this.#shake = 0
    }
    ctx.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr)
    this.#ground()
    this.#shadows()
    this.#rings()
    this.#streaks()

    const objs: [number, () => void][] = []
    for (const b of SCENE.bld) objs.push([b.y1, () => this.#drawBuilding(b)])
    for (const t of SCENE.trees) objs.push([t[1] + 9, () => this.#drawTree(t)])
    for (const p of POLES) objs.push([p.y + 2, () => this.#drawPole(p)])
    for (const v of this.#V) {
      const f = this.#seg(v, 0, v.len, -v.w / 2, v.w / 2)
      objs.push([f[3], () => this.#drawV(v)])
    }
    for (const p of this.#peds) objs.push([p.y + 3, () => this.#drawPed(p)])
    objs.sort((a, b) => a[0] - b[0])
    this.#glows = []
    for (const [, draw] of objs) draw()
    this.#drawGlows()
    this.#drawStamps(rdt)
    this.#drawFloats(rdt)
  }
}
