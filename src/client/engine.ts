/**
 * devvit-road game engine, single-road view.
 *
 * One wide 3-lane road runs diagonally up the screen (traffic moves left to
 * right). A large traffic light stands beside the zebra crossing in the
 * middle. Bright buildings are behind the road, a flower lawn is in front.
 * Everything is drawn as voxels on a 2D canvas with a tilted, turned camera.
 * The HUD and the menus live in game.ts.
 *
 * Level 1 has no time limit. The level ends after LEVEL1.goal correct fines.
 * Rules: riders without a helmet, red light jumps, people who drop litter.
 *
 * Then Level 2 starts in the same shift (level2.ts, level2game.ts): a front
 * view from the middle lane. Rules: phone, seatbelt, helmet, red light (the
 * light shows in the top bar), blocking the ambulance. The shift ends after
 * LEVEL2.goal correct fines.
 *
 * Then Level 3 starts (level3.ts, level3game.ts): the same front view on a
 * highway, with no traffic light. Every vehicle shows its speed. Rules:
 * speed (car 80, bike 60, truck 40 km/h), phone, seatbelt, helmet,
 * blocking the ambulance or the fire engine. The shift ends after
 * LEVEL3.goal correct fines.
 *
 * Scooter riders show real Snoovatars (from the Reddit API) when the server
 * sends them. Without them, riders use our own look.
 */

import {type Avatar, loadImage, makeAvatar} from './avatar.ts'
import {
  CAR_FRONT_TYRE,
  CAR_REAR_TYRE,
  carsReady,
  drawCarSprite,
  loadCars,
} from './cars.ts'
import {drawExample, FrontView, type L2Example} from './level2.ts'
import {Street2, type V2} from './level2game.ts'
import {drawExample3, HighwayView, type L3Example} from './level3.ts'
import {Highway3, type V3} from './level3game.ts'
import {
  BODY_Z,
  type Dir,
  DOG_STEP,
  DOG_Z,
  dogScale,
  drawSheet,
  loadPeds,
  PED_SETS,
  pedScale,
  pedsReady,
  STEP,
} from './peds.ts'

export type {Avatar}

type Kind = 'car' | 'bike' | 'truck' | 'amb'
type Vio = 'red' | 'speed' | 'helmet' | 'zebra' | 'truck' | 'school' | 'pillion'
type Lane = 0 | 1 | 2
type Pt = readonly [number, number]
/** Screen box: min x, min y, max x, max y. */
type BB = [number, number, number, number]
type Light = 'g' | 'a' | 'r'

type Spec = {
  t: number
  lane: Lane
  kind: Kind
  vio: Vio | null
  col: string
  bare: boolean
  pil: 0 | 1 | 2
  r: number
}

type Veh = {
  id: number
  lane: Lane
  kind: Kind
  vio: Vio | null
  hit: string | null
  fined: boolean
  /** World x of the front of the vehicle. Traffic moves toward +x. */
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
  ideal: number
  bb: BB | null
  /** Snoovatar of the rider. Undefined until one is picked. */
  av?: Avatar | null
}

type Ped = {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  /** Drawn design: used until the sprites load (and if they fail). */
  lk: Look
  /** Sprite set from the sprite sheets (1 to PED_SETS). */
  sp: number
  /** True for a walker with a dog on a leash. */
  dog: boolean
  /** True for people on the zebra. They are not tap targets. */
  cross: boolean
  /** 0 = clean walker, 1 = will drop litter, 2 = has dropped litter. */
  lit: 0 | 1 | 2
  /** The walker drops the litter when |x| is less than this. */
  tx: number
  hit: string | null
  fined: boolean
  /** World units walked: picks the walk-cycle frame. */
  ph: number
  /** Clock time of the throw, for the throwing arm. -1 = no throw yet. */
  thr: number
  bb: BB | null
}
type Litter = {
  pid: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  t: number
  c: string
  landed: boolean
  trail: [number, number, number][]
}
type Tower = {
  x0: number
  y0: number
  x1: number
  y1: number
  h: number
  c: string
  i: number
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
/** Anything that can be tapped: a vehicle or a walker. */
type Target = {bb: BB | null}
type Stamp = {o: Target; t: number; txt: string; c: string}

/** Pictures for the Level 1 instructions. */
export type L1Example =
  | 'red'
  | 'wait'
  | 'helmet'
  | 'nohelmet'
  | 'litter'
  | 'clean'

export type ShiftResult = {
  score: number
  ok: number
  wrong: number
  missed: number
  ambOk: number
  ambTotal: number
  bestCombo: number
  /** Last level the player reached. */
  level: number
  /** Seconds that the player took to finish the level. */
  secs: number
}

/** One finished level, for the level card between levels. */
export type LevelResult = {
  /** The level that ended. */
  level: number
  /** Points won in this level. */
  score: number
  /** Score of the whole shift so far. */
  total: number
  ok: number
  wrong: number
  missed: number
  /** Seconds of play in this level (the clock waits on instruction pages). */
  secs: number
}

export type Level = {
  num: number
  goal: number
  rules: string
  /** Most people on the pavements at one time. Higher levels get more. */
  walkers: number
  /** Most people on the zebra at one time. */
  crossers: number
  /** Seconds between new walkers: min and max. */
  walkGap: readonly [number, number]
  /** Share of walkers who drop litter. */
  litter: number
}

/**
 * Level 1: busy, so all 3 levels fit in about 1 minute (6 Dec 2026). Up to
 * 5 walkers, a new one every 0.9-1.5 s, 90 % drop litter.
 */
export const LEVEL1: Level = {
  num: 1,
  goal: 10,
  rules: 'Helmets · Red lights · Litter',
  walkers: 5,
  crossers: 3,
  walkGap: [0.9, 1.5],
  litter: 0.9,
}

/**
 * Level 1 pace: vehicles and walkers move this much faster than the first
 * design, and vehicles come this much more often. 1.75 = 75% faster.
 */
const L1_PACE = 1.75

/** Level 2: the checkpoint, front view. No walkers. */
export const LEVEL2: Level = {
  num: 2,
  goal: 10,
  rules: 'Phone · Belt · Helmet · Red light · Ambulance',
  walkers: 0,
  crossers: 0,
  walkGap: [9, 9],
  litter: 0,
}

/** Level 3: the highway, front view. No traffic light: speed instead. */
export const LEVEL3: Level = {
  num: 3,
  goal: 10,
  rules: 'Speed · Phone · Belt · Helmet · Sirens',
  walkers: 0,
  crossers: 0,
  walkGap: [9, 9],
  litter: 0,
}

/**
 * Where a Snoovatar sits on a scooter. Tune these after a playtest.
 * seat, h: bottom and height of the drawn avatar (world units).
 * The cut of the image and the helmet place are in avatar.ts.
 */
const AV = {
  seat: 14,
  h: 46,
} as const

export type EngineHooks = {
  onToast?: (text: string, kind?: 'ok' | 'bad') => void
  onFlash?: () => void
  onEnd?: (result: ShiftResult) => void
  /** A new level starts in the shift. done: the level that just ended. */
  onLevel?: (level: Level, done: LevelResult) => void
  /** A Snoovatar image is ready (to draw the instruction pictures again). */
  onAvatar?: () => void
  /** The player does well: show a cheer (a random phrase). */
  onCheer?: () => void
}

// Camera: tilted down and turned so the road runs up the screen.
const TILT = 0.86
const CA = Math.cos(TILT)
const SA = Math.sin(TILT)
const YAW = -0.86
const CY = Math.cos(YAW)
const SY = Math.sin(YAW)
const DD = 900

// Road layout (world units). The road is y in [-64, 64].
const LANES = [-40, 0, 40] as const
const laneY = (l: Lane): number => LANES[l]
const S0 = -760
const SEND = 760
/** Where a stopped vehicle's front waits, just before the stop line. */
const STOP = -68
/** Where a zebra-blocking vehicle's front stops (body covers the zebra). */
const ZSTOP = -24
/** Marks rule-breakers once they are on screen. */
const VISIBLE = -380

// Traffic light: pole on the far pavement, head turned toward the queue.
const SX = -16
const SY_ = -84
const SANG = 1.05

const CARC = [
  '#2f6fe0',
  '#e84a2e',
  '#f6b93b',
  '#27c26c',
  '#8e5cf0',
  '#17b8a6',
  '#ff6f91',
]
const PC = [
  '#e8553f',
  '#f2b134',
  '#2f80ed',
  '#7b5ce0',
  '#3cb371',
  '#ff8a4c',
  '#e95f9b',
  '#1fb5c9',
]
const JEANS = ['#34477a', '#2c3550', '#4a5a8c']
/**
 * One pedestrian design, from Sandeepan's pedestrian sheet. Chunky people
 * with a big rounded-cube head, dot eyes, simple hair, and a jacket over a
 * white T-shirt, a hoodie (hood down or up) or a plain sweater.
 */
type Look = {
  top: 'jacket' | 'hoodie' | 'hood' | 'sweater'
  /** Colour of the jacket, hoodie or sweater. */
  c: string
  pants: string
  shoes: string
  skin: string
  /** Hair style. Null for a hood that is up. */
  hair: 'short' | 'pony' | 'bun' | 'curly' | null
  hc: string
  /** Backpack colour, or null for no backpack. */
  bag: string | null
  /** This person walks a dog (on the pavement only). */
  dog?: boolean
}

const TEE = '#f3f1ea'
const SOLE = '#f4f4f0'
/** Pedestrian head size. 1 = the first design. Bigger looks more like the sheet. */
const HEAD = 1.22
/** The 9 people on the sheet, in order. */
const LOOKS: readonly Look[] = [
  // Red jacket, white T-shirt, red backpack, short brown hair.
  {
    top: 'jacket',
    c: '#d23a2f',
    pants: '#3f6ea8',
    shoes: '#c8403c',
    skin: '#f2c6a0',
    hair: 'short',
    hc: '#6b3f22',
    bag: '#a8483a',
  },
  // Red jacket, brown ponytail with a red tie, blue backpack, a dog.
  {
    top: 'jacket',
    c: '#c9333a',
    pants: '#3f6ea8',
    shoes: '#c8403c',
    skin: '#f2c6a0',
    hair: 'pony',
    hc: '#8a4f2a',
    bag: '#5b6f8f',
    dog: true,
  },
  // Green hoodie with the hood up, dark trousers.
  {
    top: 'hood',
    c: '#45b337',
    pants: '#2e333b',
    shoes: '#3a3434',
    skin: '#f0c09c',
    hair: null,
    hc: '#6b3f22',
    bag: null,
  },
  // Blue jacket, white T-shirt, grey trousers, short brown hair.
  {
    top: 'jacket',
    c: '#2f6aa8',
    pants: '#7a8088',
    shoes: '#c9ced6',
    skin: '#f2c6a0',
    hair: 'short',
    hc: '#7a4a2a',
    bag: null,
  },
  // Purple hoodie, auburn bun, dark backpack.
  {
    top: 'hoodie',
    c: '#8e5ccf',
    pants: '#4a78b0',
    shoes: '#6a5a8a',
    skin: '#c68a5e',
    hair: 'bun',
    hc: '#9a4a1e',
    bag: '#3e3550',
  },
  // Yellow hoodie, short brown hair.
  {
    top: 'hoodie',
    c: '#f2c230',
    pants: '#4a78b0',
    shoes: '#d0a640',
    skin: '#f2c6a0',
    hair: 'short',
    hc: '#6b4528',
    bag: null,
  },
  // Orange sweater, short dark hair, dark trousers.
  {
    top: 'sweater',
    c: '#ff7a1a',
    pants: '#2e3440',
    shoes: '#5a3a30',
    skin: '#a8714c',
    hair: 'short',
    hc: '#1f2430',
    bag: null,
  },
  // Brown jacket, white T-shirt, jeans, short dark brown hair.
  {
    top: 'jacket',
    c: '#8a5a44',
    pants: '#4a78b0',
    shoes: '#6b3f22',
    skin: '#7a4a2e',
    hair: 'short',
    hc: '#2a1a12',
    bag: null,
  },
  // Yellow jacket, white T-shirt, red backpack, curly black hair.
  {
    top: 'jacket',
    c: '#f2c230',
    pants: '#4a78b0',
    shoes: '#8a3a30',
    skin: '#6a4128',
    hair: 'curly',
    hc: '#1c1a1a',
    bag: '#a8483a',
  },
]
/** The person on the bench: yellow hoodie, seen from the back. */
const SITTER: {x: number; y: number; lk: Look} = {
  x: -110,
  y: 98.5,
  lk: LOOKS[5] as Look,
}
/**
 * Bench sitters drawn from the sprite sheets (decor, not targets). The
 * benches face the road, so we see their backs: f = 3 (NW) or 2 (NE).
 */
const SITTERS: readonly {x: number; sp: number; f: number}[] = [
  {x: -250, sp: 4, f: 3},
  {x: -110, sp: 1, f: 3},
  {x: 150, sp: 6, f: 2},
]
/** How long a walker holds the throwing arm out (and stands still). */
const THROW_T = 0.7

/** Shades a hex colour and returns hex (for parts that shade again). */
function tone(hex: string, f: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  const ch = (v: number): string =>
    Math.min(255, Math.round(v * f))
      .toString(16)
      .padStart(2, '0')
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`
}

/** Scooter body and seat colours. White with a red seat is most common. */
const SCOOTERS: readonly [string, string][] = [
  ['#f4f4f2', '#e2403a'],
  ['#f4f4f2', '#e2403a'],
  ['#9ee0cf', '#4a3328'],
  ['#f6c445', '#3a3434'],
  ['#e8453c', '#f4efe6'],
  ['#7fb2ff', '#3a3434'],
]
const HAIR = ['#2b1d14', '#4a2c1a', '#1c1c1c', '#7a4a2a', '#b98a4a']
const HELM = ['#f2c230', '#e8453c', '#2f6fe0', '#f4f4f2', '#17b8a6']
const LITTER = ['#ff3b30', '#ffffff', '#2ecc71', '#ffd60a']
const SKIN = '#e5a882'
/** Colour behind the scene, where no ground is drawn. */
const BACK = '#d6cebe'
const VT: Record<Vio, string> = {
  red: 'Red light jump',
  speed: 'Speeding',
  helmet: 'No helmet',
  zebra: 'Blocking the zebra',
  truck: 'Truck in banned hours',
  school: 'Over the school-zone limit',
  pillion: 'Pillion without helmet',
}
const LIGHT_COL: Record<Light, string> = {
  g: '#39e27a',
  a: '#ffc53d',
  r: '#ff4d4d',
}
const LIGHT_OFF: Record<Light, string> = {
  g: '#1d4229',
  a: '#4e4220',
  r: '#4e2626',
}

const yrOf = (x: number, y: number): number => x * SY + y * CY
/**
 * Sprite direction of a walker: toward the camera (S) or away (N), then
 * right (E) or left (W) on screen.
 */
const dirOf = (vx: number, vy: number): Dir =>
  `${yrOf(vx, vy) > 0 ? 'S' : 'N'}${vx * CY - vy * SY > 0 ? 'E' : 'W'}`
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

function area(p: readonly Pt[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[i]
    const r = p[(i + 1) % p.length]
    if (q && r) a += q[0] * r[1] - r[0] * q[1]
  }
  return a
}

/** Rounded rectangle footprint, in the same turn order as a box. */
function rrect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
): Pt[] {
  const k = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2))
  const cs: [number, number, number][] = [
    [x0 + k, y0 + k, Math.PI],
    [x1 - k, y0 + k, Math.PI * 1.5],
    [x1 - k, y1 - k, 0],
    [x0 + k, y1 - k, Math.PI * 0.5],
  ]
  const out: Pt[] = []
  for (const [cx, cy, a0] of cs)
    for (let i = 0; i <= 3; i++) {
      const a = a0 + (i / 3) * (Math.PI / 2)
      out.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k])
    }
  return out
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

function makeTowers(): Tower[] {
  // Colours picked from the reference image.
  const cols = [
    '#45378d',
    '#28c313',
    '#f5ae53',
    '#ada3db',
    '#01a394',
    '#ea5a19',
  ]
  const out: Tower[] = []
  let x = -720
  let i = 0
  while (x < 720) {
    const w = 80 + ((i * 29) % 50)
    out.push({
      x0: x,
      x1: x + w,
      y0: -230 - ((i * 17) % 40),
      y1: -130,
      h: 110 + ((i * 53) % 120),
      c: pick(cols, (i % cols.length) / cols.length),
      i,
    })
    x += w + 14
    i++
  }
  return out
}

const TOWERS = makeTowers()

/** Shrubs, bushes and flowers on the lawn. Fixed, so the same every time. */
const LAWN_R = rng(7)
const CONES: readonly [number, number, number][] = Array.from(
  {length: 520},
  () =>
    [-560 + LAWN_R() * 1040, 122 + LAWN_R() * 290, LAWN_R()] as [
      number,
      number,
      number,
    ],
).sort((a, b) => yrOf(a[0], a[1]) - yrOf(b[0], b[1]))
const BUSHES: readonly [number, number, number][] = Array.from(
  {length: 22},
  () =>
    [-520 + LAWN_R() * 960, 130 + LAWN_R() * 260, LAWN_R()] as [
      number,
      number,
      number,
    ],
)
const FLOWERS: readonly [number, number, string][] = Array.from(
  {length: 150},
  () =>
    [
      -560 + LAWN_R() * 1040,
      118 + LAWN_R() * 290,
      pick(['#ff3b30', '#ff6a1a', '#ff3b30', '#ffb03a'], LAWN_R()),
    ] as [number, number, string],
)
const FAR_LAMPS: readonly Pt[] = [-470, -330, -190, 120, 280, 440].map(
  x => [x, -98] as const,
)
const NEAR_LAMPS: readonly Pt[] = [-440, -300, -160, 60, 220, 360].map(
  x => [x, 90] as const,
)
const BENCHES: readonly Pt[] = [-390, -250, -110, 150, 310].map(
  x => [x, 98] as const,
)

export class Junction {
  state: 'attract' | 'play' | 'end' = 'attract'
  score = 0
  combo = 0
  clk = 0
  muted = false

  readonly #canvas: HTMLCanvasElement
  readonly #main: CanvasRenderingContext2D
  readonly #bg: HTMLCanvasElement
  readonly #bgCtx: CanvasRenderingContext2D
  /** The context that the draw helpers paint on (main or background). */
  #g: CanvasRenderingContext2D
  readonly #host: HTMLElement
  readonly #hooks: EngineHooks
  readonly #reduced: boolean
  readonly #ro: ResizeObserver
  #W = 360
  #H = 720
  #DPR = 1
  #K = 1
  #CX = 200
  #CYc = 400
  #bgDirty = true
  #raf = 0
  #last = 0
  /** Traffic random stream. Same seed, same traffic. */
  #R: () => number
  /** Walker random stream. */
  #PR: () => number
  /** Time of the next vehicle in the endless schedule. */
  #nextT = 0.2
  #run = 0
  #runKind: Kind = 'car'
  #Q: Spec[] = []
  #pend: Spec[] = []
  #V: Veh[] = []
  #peds: Ped[] = []
  #litter: Litter[] = []
  #pid = 0
  #level: Level = LEVEL1
  #goal = LEVEL1.goal
  /** Loaded Snoovatars for the scooter riders. */
  #avs: Avatar[] = []
  /** The Snoovatar picked last, so the next pick is a different one. */
  #lastAv: Avatar | null = null
  /** The player's own Snoovatar. */
  #me: Avatar | null = null
  #avGen = 0
  /** Clock time when the level ends, or -1 while it runs. */
  #endAt = -1
  #secs = 0
  #floats: Float[] = []
  #stamps: Stamp[] = []
  #glows: [Pt, string, number][] = []
  #vid = 0
  #stats = {ok: 0, wrong: 0, missed: 0, ambOk: 0, ambTotal: 0, bestCombo: 0}
  #light: {st: Light; t: number} = {st: 'g', t: 5.5}
  #hold = false
  #holdAmb: Veh | null = null
  #crossT = 0
  #walkT = 0
  #shake = 0
  #hitstop = 0
  #sirenT = 0
  #sirenHi = false
  #audio: AudioContext | null = null
  /** Where the sound effects go (sound.ts mutes it under a cheer voice). */
  #sfxOut: AudioNode | null = null
  #paused = false
  /** Level 2 traffic and its front view. */
  readonly #street: Street2
  #fv: FrontView | null = null
  /** Level 3 traffic and its highway view. */
  readonly #hw: Highway3
  #hv: HighwayView | null = null
  #bellT = 0
  /** The last emergency vehicle in Level 3: ambulance or fire engine. */
  #emKind: 'amb' | 'fire' = 'amb'
  /** Seed of this shift, for Level 2 traffic. */
  #seed = 0
  /** Correct fines before this level started. */
  #lvBase = 0
  /** Clock time when Level 2 starts, or -1. */
  #switchAt = -1
  /** True while the Level 2 briefing screen shows. The clock waits. */
  #brief = false
  /**
   * Level 1 guide arrows: rules the player has fined once in this run (no
   * arrow for them any more), and the offender each rule's arrow is on.
   */
  #guided = new Set<string>()
  #guideOn = new Map<string, Veh | Ped>()
  /** Level results: score, fines and clock when the level started. */
  #lv0 = {score: 0, ok: 0, wrong: 0, missed: 0, clk: 0}
  /** Clock time of the level's last fine (the level is won). */
  #lvEnd = 0

  constructor(
    canvas: HTMLCanvasElement,
    box: HTMLElement,
    hooks: EngineHooks = {},
  ) {
    this.#canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('no 2d context')
    this.#main = ctx
    this.#g = ctx
    this.#bg = document.createElement('canvas')
    const bgCtx = this.#bg.getContext('2d')
    if (!bgCtx) throw Error('no 2d context')
    this.#bgCtx = bgCtx
    this.#host = box
    this.#hooks = hooks
    this.#R = rng((Math.random() * 1e9) | 0)
    this.#PR = rng((Math.random() * 1e9) | 0)
    this.#reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.#street = new Street2({
      onMiss: v => {
        this.#stats.missed++
        this.score -= 25
        this.combo = 0
        this.#hooks.onToast?.(`Missed: ${v.hit} −25`, 'bad')
      },
      onAmbExit: onTime => this.#ambDone(onTime),
      onAmbSpawn: () => {
        this.#stats.ambTotal++
        this.#hooks.onToast?.('Ambulance! Clear the road!', 'bad')
      },
      pickAvatar: id => this.#pickAvatar(id),
    })
    this.#hw = new Highway3({
      onMiss: v => {
        this.#stats.missed++
        this.score -= 25
        this.combo = 0
        this.#hooks.onToast?.(`Missed: ${v.hit} −25`, 'bad')
      },
      onAmbExit: onTime => this.#ambDone(onTime),
      onAmbSpawn: kind => {
        this.#emKind = kind
        this.#stats.ambTotal++
        this.#hooks.onToast?.(
          kind === 'fire'
            ? 'Fire engine! Clear the road!'
            : 'Ambulance! Clear the road!',
          'bad',
        )
      },
      pickAvatar: id => this.#pickAvatar(id),
    })
    this.#ro = new ResizeObserver(() => this.#resize())
    this.#ro.observe(box)
    this.#resize()
    canvas.addEventListener('pointerdown', ev => this.#tap(ev))
    // Pedestrian and car sprites: the drawn ones stay until they load.
    loadPeds(() => this.#hooks.onAvatar?.())
    loadCars(() => this.#hooks.onAvatar?.())
    this.#last = performance.now()
    this.#raf = requestAnimationFrame(t => this.#frame(t))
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

  /**
   * Snoovatar image URLs for the scooter riders. mine is the player's own
   * URL: it rides more often. URLs that fail to load are skipped.
   */
  setAvatars(urls: readonly string[], mine: string | null = null): void {
    const gen = ++this.#avGen
    this.#avs = []
    this.#me = null
    for (const url of urls.slice(0, 12)) {
      void loadImage(url, true)
        .catch(() => loadImage(url, false))
        .then(img => {
          if (gen !== this.#avGen) return
          const av = makeAvatar(img)
          if (!av) return
          this.#avs.push(av)
          if (url === mine) this.#me = av
          this.#hooks.onAvatar?.()
        })
        .catch(() => {
          // Blocked or missing image: riders keep our own look.
        })
    }
  }

  /** Picks the Snoovatar of a rider. The player's own one rides 1 in 3. */
  /**
   * Picks the Snoovatar of a rider or driver at random. The player's own
   * one comes about 1 in 4. The same Snoovatar does not come twice in a
   * row when there are 2 or more.
   */
  #pickAvatar(_id: number): Avatar | null {
    const n = this.#avs.length
    if (!n) return null
    if (n === 1) return this.#avs[0] ?? null
    let av: Avatar | null = null
    for (let i = 0; i < 4; i++) {
      av =
        this.#me && Math.random() < 0.25
          ? this.#me
          : (this.#avs[Math.floor(Math.random() * n)] ?? null)
      if (av !== this.#lastAv) break
    }
    this.#lastAv = av
    return av
  }

  get mult(): number {
    return 1 + Math.min(this.combo, 8) * 0.25
  }

  /** Correct fines in this level. */
  get progress(): number {
    return this.#stats.ok - this.#lvBase
  }

  get level(): Level {
    return this.#level
  }

  /** True while the Level 2 or Level 3 briefing screen shows. */
  get briefing(): boolean {
    return this.#brief
  }

  /** The player closed the Level 2 briefing: traffic starts. */
  beginLevel2(): void {
    if (!this.#brief) return
    this.#brief = false
    this.#street.reset(this.#seed, this.clk)
  }

  /** The player closed the Level 3 briefing: traffic starts. */
  beginLevel3(): void {
    if (!this.#brief) return
    this.#brief = false
    this.#hw.reset(this.#seed, this.clk)
  }

  /** Draws the Level 3 instruction pictures with the game's own code. */
  drawExamples3(list: readonly [HTMLCanvasElement, L3Example][]): void {
    for (const [i, [cv, kind]] of list.entries())
      drawExample3(cv, kind, this.#me ?? this.#pickAvatar(i))
  }

  /** Draws the briefing examples with the game's own drawing code. */
  drawExamples(list: readonly [HTMLCanvasElement, L2Example][]): void {
    for (const [i, [cv, kind]] of list.entries())
      drawExample(cv, kind, this.#me ?? this.#pickAvatar(i))
  }

  /**
   * Draws the Level 1 instruction pictures with the game's own drawing code:
   * a close camera on one example. The game state is not changed.
   */
  drawL1Examples(list: readonly [HTMLCanvasElement, L1Example][]): void {
    const keep = {
      g: this.#g,
      K: this.#K,
      CX: this.#CX,
      CY: this.#CYc,
      light: this.#light,
      glows: this.#glows,
    }
    try {
      for (const [cv, kind] of list) this.#drawL1Example(cv, kind)
    } finally {
      this.#g = keep.g
      this.#K = keep.K
      this.#CX = keep.CX
      this.#CYc = keep.CY
      this.#light = keep.light
      this.#glows = keep.glows
    }
  }

  #drawL1Example(cv: HTMLCanvasElement, kind: L1Example): void {
    const r = cv.getBoundingClientRect()
    const W = Math.max(60, r.width)
    const H = Math.max(50, r.height)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
    const g = cv.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = BACK
    g.fillRect(0, 0, W, H)
    this.#g = g
    this.#glows = []
    const car = kind === 'red' || kind === 'wait'
    const bike = kind === 'helmet' || kind === 'nohelmet'
    // Camera: world point in the middle of the picture, world units across.
    const [tx, ty, tz, span] = car
      ? [-50, -18, 60, 250]
      : bike
        ? [-16, 2, 16, 96]
        : [20, 84, 10, 74]
    this.#K = W / span
    this.#CX = 0
    this.#CYc = 0
    const c = this.#P(tx, ty, tz)
    this.#CX = W / 2 - c[0]
    this.#CYc = H / 2 - c[1]
    this.#light = {st: car ? 'r' : 'g', t: 9}
    this.#drawGround()
    const veh = (k: Kind, s: number, bare: boolean): Veh => ({
      id: 9000 + (k === 'car' ? 1 : 2),
      lane: 1,
      kind: k,
      vio: null,
      hit: null,
      fined: false,
      s,
      v: 0,
      sp: 0,
      len: k === 'car' ? 46 : 36,
      w: k === 'car' ? 24 : 12,
      top: k === 'car' ? 19 : 36,
      col: kind === 'red' ? '#e84a2e' : '#2f6fe0',
      t0: 0,
      bare,
      pil: 0,
      ideal: 1,
      bb: null,
    })
    if (car) {
      this.#gq(-66, -60, -60, 60, shade(LIGHT_COL.r, 0.95))
      const v = veh('car', kind === 'red' ? STOP + 36 : STOP - 2, false)
      this.#softShadow(v.s - v.len, -v.w / 2, v.s, v.w / 2)
      this.#drawSignal()
      this.#drawV(v)
      this.#drawGlows(g)
    } else if (bike) {
      const v = veh('bike', 2, kind === 'nohelmet')
      this.#softShadow(v.s - v.len, -v.w / 2, v.s, v.w / 2)
      this.#drawV(v)
    } else {
      const p: Ped = {
        id: 9003,
        x: 18,
        y: 82,
        vx: 1,
        vy: 0,
        lk: LOOKS[kind === 'litter' ? 2 : 0] as Look,
        sp: kind === 'litter' ? 5 : 3,
        dog: false,
        cross: false,
        lit: kind === 'litter' ? 2 : 0,
        tx: 0,
        hit: null,
        fined: false,
        ph: 1,
        thr: kind === 'litter' ? this.clk - 0.15 : -1,
        bb: null,
      }
      this.#softShadow(p.x - 4, p.y - 4, p.x + 4, p.y + 4)
      this.#drawPed(p)
      if (kind === 'litter') {
        const l: Litter = {
          pid: p.id,
          x: 28,
          y: 92,
          z: 14,
          vx: 0,
          vy: 0,
          vz: 0,
          t: 0,
          c: '#f2c230',
          landed: false,
          trail: [
            [21, 85, 20],
            [24, 88, 19],
            [26, 90, 17],
          ],
        }
        // White dots behind the litter, as in #drawTrails.
        for (const [i, [x, y, z]] of l.trail.entries()) {
          const q = this.#P(x, y, z + 1.6)
          g.globalAlpha = ((i + 1) / l.trail.length) * 0.85
          g.fillStyle = '#ffffff'
          g.beginPath()
          g.arc(q[0], q[1], (0.8 + i * 0.45) * this.#scaleAt(x, y, z), 0, 7)
          g.fill()
        }
        g.globalAlpha = 1
        this.#drawLitter(l)
      }
    }
  }

  /** Level 2 traffic light, for the top bar. */
  get light(): Light {
    return this.#street.light.st
  }

  get goal(): number {
    return this.#goal
  }

  /**
   * True when an ambulance waits for the button: "Green corridor" in
   * Level 1, "Clear for ambulance" in Level 2, "Clear for ambulance" or
   * "Clear for fire engine" in Level 3.
   */
  get corridorNeeded(): boolean {
    if (this.state !== 'play' || this.#brief) return false
    if (this.#level.num === 2) return this.#street.corridorNeeded
    if (this.#level.num === 3) return this.#hw.corridorNeeded
    return !this.#hold && !!this.#corridorAmb()
  }

  /** Level 3: the emergency vehicle on the road (for the button text). */
  get emergency(): 'amb' | 'fire' {
    return this.#hw.emergency ?? this.#emKind
  }

  /** The audio context, once unlockAudio has made it. */
  get audioContext(): AudioContext | null {
    return this.#audio
  }

  /** Sends the sound effects through this node (null: straight out). */
  setSfxOut(node: AudioNode | null): void {
    this.#sfxOut = node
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
    this.#litter = []
    this.#floats = []
    this.#stamps = []
    this.#pend = []
    this.#Q = []
    this.#R = rng(seed)
    this.#PR = rng(seed ^ 0x5bd1e995)
    this.#nextT = 0.2
    this.#run = 0
    this.#runKind = 'car'
    this.#endAt = -1
    this.#secs = 0
    this.#level = LEVEL1
    this.#goal = LEVEL1.goal
    this.#seed = seed
    this.#lvBase = 0
    this.#switchAt = -1
    this.#brief = false
    this.#guided.clear()
    this.#guideOn.clear()
    this.#lv0 = {score: 0, ok: 0, wrong: 0, missed: 0, clk: 0}
    this.#lvEnd = 0
    this.#street.V = []
    this.#hw.V = []
    this.#bgDirty = true
    this.#light = {st: 'g', t: 2}
    this.#hold = false
    this.#holdAmb = null
    // Two clean walkers are on the pavements from the start.
    const first = Math.min(2, this.#level.walkers)
    for (let i = 0; i < first; i++) this.#addWalker(-300 + i * 420, false)
    this.#walkT = this.#level.walkGap[0]
  }

  /** The result of the level that just ended. Starts the next level's count. */
  #levelDone(): LevelResult {
    const s = this.#stats
    const b = this.#lv0
    const done: LevelResult = {
      level: this.#level.num,
      score: this.score - b.score,
      total: this.score,
      ok: s.ok - b.ok,
      wrong: s.wrong - b.wrong,
      missed: s.missed - b.missed,
      secs: Math.max(0, Math.round(this.#lvEnd - b.clk)),
    }
    this.#lv0 = {
      score: this.score,
      ok: s.ok,
      wrong: s.wrong,
      missed: s.missed,
      clk: this.clk,
    }
    return done
  }

  /** Level 2 starts: the front view. Score and combo carry on. */
  #startLevel2(): void {
    const done = this.#levelDone()
    this.#switchAt = -1
    this.#level = LEVEL2
    this.#goal = LEVEL2.goal
    this.#lvBase = this.#stats.ok
    this.#V = []
    this.#peds = []
    this.#litter = []
    this.#pend = []
    this.#Q = []
    this.#hold = false
    this.#holdAmb = null
    this.#street.reset(this.#seed, this.clk)
    // The briefing screen shows first. Traffic waits for beginLevel2().
    this.#brief = true
    this.#bgDirty = true
    this.#hooks.onLevel?.(LEVEL2, done)
  }

  /** Level 3 starts: the highway. Score and combo carry on. */
  #startLevel3(): void {
    const done = this.#levelDone()
    this.#switchAt = -1
    this.#level = LEVEL3
    this.#goal = LEVEL3.goal
    this.#lvBase = this.#stats.ok
    this.#street.V = []
    this.#hw.reset(this.#seed, this.clk)
    // The briefing screen shows first. Traffic waits for beginLevel3().
    this.#brief = true
    this.#bgDirty = true
    this.#hooks.onLevel?.(LEVEL3, done)
  }

  /** The ambulance (or fire engine) leaves the road: on time or late. */
  #ambDone(onTime: boolean): void {
    const fire = this.#level.num === 3 && this.#emKind === 'fire'
    if (onTime) {
      this.score += 200
      this.#stats.ambOk++
      this.#hooks.onCheer?.()
      this.#hooks.onToast?.(
        fire ? 'Fire engine on time +200' : 'Patient on time +200',
        'ok',
      )
      this.#sfxGood()
    } else {
      this.score -= 100
      this.combo = 0
      this.#hooks.onToast?.(
        fire ? 'Fire engine delayed −100' : 'Ambulance delayed −100',
        'bad',
      )
      this.#sfxBad()
    }
  }

  pressCorridor(): void {
    if (this.#level.num === 3) {
      if (this.state !== 'play' || !this.#hw.clearRoad()) return
      this.#tone(880, 0.1, 'square', 0.05)
      this.#hooks.onToast?.(
        this.emergency === 'fire'
          ? 'Road cleared for the fire engine'
          : 'Road cleared for the ambulance',
        'ok',
      )
      return
    }
    if (this.#level.num === 2) {
      if (this.state !== 'play' || !this.#street.clearRoad()) return
      this.#tone(880, 0.1, 'square', 0.05)
      this.#hooks.onToast?.('Road cleared for the ambulance', 'ok')
      return
    }
    const amb = this.#corridorAmb()
    if (!amb || this.state !== 'play') return
    this.#hold = true
    this.#holdAmb = amb
    if (this.#light.st !== 'g') this.#light = {st: 'g', t: 3}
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
    for (const c of [this.#canvas, this.#bg]) {
      c.width = Math.round(this.#W * this.#DPR)
      c.height = Math.round(this.#H * this.#DPR)
    }
    this.#canvas.style.width = `${this.#W}px`
    this.#canvas.style.height = `${this.#H}px`
    // Portrait: fit the road to the width. Landscape: fit to the height.
    // Close camera, like the reference image: vehicles look big.
    this.#K = Math.min(this.#W / 290, this.#H / 540) * 1.3
    this.#CX = this.#W * 0.55
    this.#CYc = this.#H * 0.6
    this.#fv?.resize(this.#W, this.#H)
    this.#hv?.resize(this.#W, this.#H)
    this.#bgDirty = true
  }

  /** Level 1 traffic: helmets and red lights. */
  #spec(R: () => number, t: number): Spec {
    const r = R()
    const lane = pick([0, 1, 2] as const, R())
    const col = pick(CARC, R())
    const rr = R()
    const rs = R()
    let kind: Kind = 'car'
    let vio: Vio | null = null
    let bare = false
    // No more than 3 scooters or 3 cars in a row: the road looks mixed.
    let r2 = r
    if (this.#run >= 3 && this.#runKind === 'bike' && r2 >= 0.05) r2 = 0.75
    else if (this.#run >= 3 && this.#runKind === 'car') r2 = 0.3
    // Level 1 is calm: few vehicles, but a larger share break a rule.
    if (r2 < 0.05) kind = 'truck'
    else if (r2 < 0.5) {
      kind = 'bike'
      // Rule-breakers: 70% no helmet, 20% red light (scooters), 60% red
      // light (cars), so all 3 levels fit in about 1 minute.
      if (rr < 0.7) {
        bare = true
        vio = 'helmet'
      } else if (rr < 0.9) vio = 'red'
    } else if (rr < 0.6) vio = 'red'
    this.#run = kind === this.#runKind ? this.#run + 1 : 1
    this.#runKind = kind
    return {t, lane, kind, vio, col, bare, pil: 0, r: rs}
  }

  /** Keeps 8 seconds of traffic in the queue. The level has no end time. */
  #fill(): void {
    while (this.#nextT < this.clk + 8) {
      this.#Q.push(this.#spec(this.#R, this.#nextT))
      this.#nextT += (1.2 + this.#R() * 1.0) / L1_PACE
    }
  }

  #makeV(sp: Spec): Veh {
    const size: Record<Kind, [number, number, number, number]> = {
      bike: [36, 12, 58, 36],
      truck: [68, 26, 42, 30],
      amb: [52, 26, 130, 29],
      car: [46, 24, 52, 19],
    }
    const [len, w, base, top] = size[sp.kind]
    let speed = base * L1_PACE
    if (sp.vio === 'speed') speed = 170
    if (sp.vio === 'school') speed = 118
    speed *= 0.94 + sp.r * 0.12
    return {
      id: this.#vid++,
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
      ideal: (SEND - S0) / speed,
      bb: null,
    }
  }

  // ----------------------------------------------------------- simulation

  #laneFree(l: Lane): boolean {
    return !this.#V.some(v => v.lane === l && v.s - v.len < S0 + 14)
  }

  #spawnDue(): void {
    while (this.#Q.length && (this.#Q[0]?.t ?? Infinity) <= this.clk) {
      const sp = this.#Q.shift()
      if (sp) this.#pend.push(sp)
    }
    this.#pend = this.#pend.filter(sp => {
      if (this.#laneFree(sp.lane)) {
        const v = this.#makeV(sp)
        this.#V.push(v)
        if (v.kind === 'amb' && this.state === 'play') {
          this.#stats.ambTotal++
          this.#hooks.onToast?.('Ambulance coming. Clear the way!', 'bad')
        }
        return false
      }
      return this.clk - sp.t < (sp.kind === 'amb' ? 20 : 3)
    })
  }

  #stepLights(dt: number): void {
    const L = this.#light
    if (this.#hold && L.st === 'g') {
      L.t = Math.max(L.t, 1.5)
      return
    }
    L.t -= dt
    if (L.t > 0) return
    if (L.st === 'g') this.#light = {st: 'a', t: 1.4}
    else if (L.st === 'a') this.#light = {st: 'r', t: 4.8}
    // Short green (3 s), so red light jumps come often.
    else this.#light = {st: 'g', t: 3}
  }

  /** A pedestrian on the zebra in front of this lane. */
  #pedInLane(l: Lane): boolean {
    const y = laneY(l)
    return this.#peds.some(p => p.cross && Math.abs(p.y - y) < 20)
  }

  #mark(v: Veh): void {
    if (v.vio) v.hit = VT[v.vio]
  }

  #update(dt: number): void {
    const L = this.#light.st
    for (const v of this.#V) {
      let lim = 1e9
      let ahead: Veh | null = null
      for (const o of this.#V) {
        if (
          o !== v &&
          o.lane === v.lane &&
          o.s > v.s &&
          (!ahead || o.s < ahead.s)
        )
          ahead = o
      }
      if (ahead) lim = ahead.s - ahead.len - 9
      if (v.kind !== 'amb') {
        if (L !== 'g') {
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
        // Drivers who keep the rules also wait for people on the zebra.
        if (v.vio !== 'red' && v.s <= STOP + 0.01 && this.#pedInLane(v.lane))
          lim = Math.min(lim, STOP)
      }
      v.v = Math.min(v.sp, v.v + 150 * dt)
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
      if (
        v.vio &&
        !v.hit &&
        v.s > VISIBLE &&
        v.vio !== 'red' &&
        v.vio !== 'zebra'
      )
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
    if (ha && (ha.s > 60 || !this.#V.includes(ha))) {
      this.#hold = false
      this.#holdAmb = null
    }
  }

  #exit(v: Veh): void {
    if (this.state !== 'play') return
    if (v.kind === 'amb') {
      this.#ambDone(this.clk - v.t0 < v.ideal + 2.2)
      return
    }
    if (v.hit && !v.fined) {
      this.#stats.missed++
      this.score -= 25
      this.combo = 0
      this.#hooks.onToast?.(`Missed: ${v.hit} −25`, 'bad')
    }
  }

  /** Adds one walker on a pavement. At x = null it starts off screen. */
  #addWalker(x: number | null, canLitter = true): void {
    const P = this.#PR
    const dir = P() < 0.5 ? -1 : 1
    const near = P() < 0.6
    const y = near ? 78 + P() * 10 : -88 + P() * 10
    const speed = (20 + P() * 10) * L1_PACE
    const lk = pick(LOOKS, P())
    // Dog walkers are the bun girl or the blue jacket.
    const sp = lk.dog ? (P() < 0.5 ? 4 : 3) : 1 + Math.floor(P() * PED_SETS)
    const lit = canLitter && P() < this.#level.litter ? 1 : 0
    const tx = 40 + P() * 200
    this.#peds.push({
      id: this.#pid++,
      x: x ?? -520 * dir,
      y,
      vx: speed * dir,
      vy: 0,
      lk,
      sp,
      dog: !!lk.dog,
      cross: false,
      lit,
      tx,
      hit: null,
      fined: false,
      ph: P() * STEP,
      thr: -1,
      bb: null,
    })
  }

  #updPeds(dt: number): void {
    const L = this.#light
    const P = this.#PR
    // People cross on red, while there is time left to cross.
    this.#crossT -= dt
    if (this.#crossT <= 0) {
      this.#crossT = 0.35 + P() * 0.5
      if (
        L.st === 'r' &&
        L.t > 2.2 &&
        this.#peds.filter(p => p.cross).length < this.#level.crossers
      ) {
        const dn = P() < 0.5 ? -1 : 1
        this.#peds.push({
          id: this.#pid++,
          x: -52 + P() * 24,
          y: -80 * dn,
          vx: 0,
          vy: (34 + P() * 8) * dn,
          lk: pick(LOOKS, P()),
          sp: 1 + Math.floor(P() * PED_SETS),
          dog: false,
          cross: true,
          lit: 0,
          tx: 0,
          hit: null,
          fined: false,
          ph: P() * STEP,
          thr: -1,
          bb: null,
        })
      }
    }
    // People walk along both pavements. Some drop litter. The level sets
    // how many: few in Level 1, more in later levels.
    this.#walkT -= dt
    if (this.#walkT <= 0) {
      const [g0, g1] = this.#level.walkGap
      this.#walkT = g0 + P() * (g1 - g0)
      if (this.#peds.filter(p => !p.cross).length < this.#level.walkers)
        this.#addWalker(null)
    }
    for (const p of this.#peds) {
      // A walker stands still while the throwing arm is out.
      if (p.thr < 0 || this.clk - p.thr >= THROW_T) {
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.ph += Math.hypot(p.vx, p.vy) * dt
      }
      if (p.lit === 1 && Math.abs(p.x) < p.tx && this.#onScreen(p.bb))
        this.#throwLitter(p)
    }
    this.#peds = this.#peds.filter(p => {
      const stay = p.cross ? Math.abs(p.y) < 82 : Math.abs(p.x) < 560
      if (!stay && p.hit && !p.fined && this.state === 'play') {
        this.#stats.missed++
        this.score -= 25
        this.combo = 0
        this.#hooks.onToast?.(`Missed: ${p.hit} −25`, 'bad')
      }
      return stay
    })
    for (const l of this.#litter) {
      l.t += dt
      if (l.landed) continue
      l.trail.push([l.x, l.y, l.z])
      if (l.trail.length > 12) l.trail.shift()
      l.x += l.vx * dt
      l.y += l.vy * dt
      l.vz -= 220 * dt
      l.z += l.vz * dt
      if (l.z <= 0.6) {
        l.z = 0.6
        l.landed = true
        l.t = 0
        l.trail = []
      }
    }
    this.#litter = this.#litter.filter(l => !l.landed || l.t < 9)
  }

  /** True when a box is well inside the play area (below the HUD). */
  #onScreen(bb: BB | null): boolean {
    if (!bb) return false
    const m = 24
    return (
      bb[0] > m && bb[2] < this.#W - m && bb[1] > 130 && bb[3] < this.#H - m
    )
  }

  /** The walker throws litter: onto the lawn, or toward the buildings. */
  #throwLitter(p: Ped): void {
    const P = this.#PR
    p.lit = 2
    p.hit = 'Littering'
    p.thr = this.clk
    const toward = p.y > 0 ? 1 : -1
    const dist = p.y > 0 ? 40 + P() * 50 : 16 + P() * 10
    const T = 0.82
    this.#litter.push({
      pid: p.id,
      x: p.x,
      y: p.y + 4 * toward,
      z: 16,
      vx: p.vx * 0.6,
      vy: (dist / T) * toward,
      vz: 70,
      t: 0,
      c: pick(LITTER, P()),
      landed: false,
      trail: [],
    })
    if (this.state === 'play') this.#tone(520, 0.07, 'triangle', 0.04, 300)
  }

  #corridorAmb(): Veh | undefined {
    return this.#V.find(
      v => v.kind === 'amb' && v.s < STOP - 4 && v.s > VISIBLE - 200,
    )
  }

  #endShift(): void {
    this.state = 'end'
    this.#hooks.onEnd?.({
      score: this.score,
      ...this.#stats,
      secs: Math.round(this.#secs),
      level: this.#level.num,
    })
  }

  // ---------------------------------------------------------------- input

  #tap(ev: PointerEvent): void {
    if (
      this.state !== 'play' ||
      this.#endAt >= 0 ||
      this.#switchAt >= 0 ||
      this.#brief
    )
      return
    const r = this.#canvas.getBoundingClientRect()
    const x = ev.clientX - r.left
    const y = ev.clientY - r.top
    // Vehicles get a larger touch area than walkers.
    const cands: [Veh | Ped | V2 | V3, number][] =
      this.#level.num === 3
        ? this.#hw.V.map(v => [v, 24] as [V3, number])
        : this.#level.num === 2
          ? this.#street.V.map(v => [v, 24] as [V2, number])
          : [
              ...this.#V.map(v => [v, 24] as [Veh, number]),
              ...this.#peds
                .filter(p => !p.cross)
                .map(p => [p, 16] as [Ped, number]),
            ]
    let best: Veh | Ped | V2 | V3 | null = null
    let bd = 1e9
    for (const [o, min] of cands) {
      if (!o.bb || o.fined) continue
      const [a, b, c, d] = o.bb
      const cx = (a + c) / 2
      const cy = (b + d) / 2
      const hw = Math.max(min, (c - a) / 2 + 6)
      const hh = Math.max(min, (d - b) / 2 + 6)
      if (Math.abs(x - cx) <= hw && Math.abs(y - cy) <= hh) {
        const dd = Math.hypot(x - cx, y - cy)
        if (dd < bd) {
          bd = dd
          best = o
        }
      }
    }
    if (best) this.#fine(best, x, y)
  }

  #fine(o: Veh | Ped | V2 | V3, x: number, y: number): void {
    const s = this.#stats
    if ('kind' in o && (o.kind === 'amb' || o.kind === 'fire')) {
      this.score -= 150
      this.combo = 0
      s.wrong++
      this.#stamps.push({o, t: 0, txt: 'NO!', c: '#e63946'})
      this.#floats.push({
        x,
        y: y - 20,
        txt: '−150',
        sub:
          o.kind === 'fire'
            ? 'Never fine a fire engine'
            : 'Never fine an ambulance',
        c: '#ff6b6b',
        t: 0,
        big: true,
      })
      this.#shake = 10
      this.#hooks.onFlash?.()
      this.#sfxBad()
      return
    }
    if (o.hit) {
      const pts = Math.round(100 * this.mult)
      o.fined = true
      // Level 1: the player knows this rule now. No more arrows for it.
      if (this.#level.num === 1) this.#guided.add(o.hit)
      this.score += pts
      this.combo++
      // Every 3 correct fines in a row: a cheer.
      if (this.combo % 3 === 0) this.#hooks.onCheer?.()
      s.ok++
      s.bestCombo = Math.max(s.bestCombo, this.combo)
      // Level 2 stamps show the plate and the rule.
      const txt =
        'kmh' in o
          ? this.#hw.stamp(o)
          : 'plate' in o
            ? this.#street.stamp(o)
            : 'FINED'
      this.#stamps.push({o, t: 0, txt, c: '#ff6a1a'})
      this.#floats.push({
        x,
        // Level 2 vehicles are big: put the points below the plate stamp.
        y: 'plate' in o ? y + 34 : y - 24,
        txt: `+${pts}`,
        sub: o.hit,
        c: '#7CFFB2',
        t: 0,
        big: this.combo > 3,
      })
      // A fined walker's litter is cleaned up soon.
      if (!('kind' in o))
        for (const l of this.#litter)
          if (l.pid === o.id && l.landed) l.t = Math.max(l.t, 7.6)
      this.#hitstop = 0.16
      this.#sfxGood()
      if (this.progress >= this.#goal && this.#endAt < 0) {
        if (this.#level.num < 3) {
          if (this.#switchAt < 0) {
            const n = this.#level.num
            this.#lvEnd = this.clk
            this.#switchAt = this.clk + 1.2
            this.#hooks.onToast?.(
              `Level ${n} complete! Level ${n + 1} next`,
              'ok',
            )
          }
        } else {
          this.#secs = this.clk
          this.#endAt = this.clk + 1
          this.#hooks.onToast?.(`Level ${this.#level.num} complete!`, 'ok')
        }
      }
      return
    }
    const pending = 'kind' in o ? !!o.vio : o.lit === 1
    this.score -= 50
    this.combo = 0
    s.wrong++
    this.#floats.push({
      x,
      y: y - 20,
      txt: '−50',
      sub: pending
        ? 'Not yet. Clean so far'
        : 'kind' in o
          ? 'Clean driver'
          : 'Clean walker',
      c: '#ff6b6b',
      t: 0,
      big: false,
    })
    this.#shake = 8
    this.#hooks.onFlash?.()
    this.#sfxBad()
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
      g.connect(this.#sfxOut ?? ac.destination)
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
    // Level 3 fire engine: a brass bell, two quick high rings.
    if (this.#level.num === 3 && this.state === 'play' && this.#hw.bell) {
      this.#bellT -= dt
      if (this.#bellT <= 0) {
        this.#tone(2093, 0.22, 'triangle', 0.05)
        setTimeout(() => this.#tone(2093, 0.22, 'triangle', 0.05), 120)
        this.#tone(4186, 0.08, 'sine', 0.012)
        this.#bellT = 0.6
      }
    }
    const on =
      this.#level.num === 3
        ? this.#hw.siren
        : this.#level.num === 2
          ? this.#street.siren
          : this.#V.some(v => v.kind === 'amb')
    if (this.state !== 'play' || !on) return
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
    // The clock and the traffic wait while the briefing screen shows.
    if (this.#brief) dt = 0
    this.clk += dt
    if (this.state === 'play' && this.#endAt >= 0 && this.clk >= this.#endAt)
      this.#endShift()
    if (
      this.state === 'play' &&
      this.#switchAt >= 0 &&
      this.clk >= this.#switchAt
    ) {
      if (this.#level.num === 1) this.#startLevel2()
      else this.#startLevel3()
    }
    if (this.#level.num === 3) {
      this.#hw.update(dt, this.clk, this.state === 'play')
      this.#siren(dt)
      this.#renderL3(rdt)
    } else if (this.#level.num === 2) {
      this.#street.update(dt, this.clk, this.state === 'play')
      this.#siren(dt)
      this.#renderL2(rdt)
    } else {
      this.#fill()
      this.#stepLights(dt)
      this.#spawnDue()
      this.#update(dt)
      this.#updPeds(dt)
      this.#siren(dt)
      this.#render(rdt)
    }
    if (!this.#paused) this.#raf = requestAnimationFrame(n => this.#frame(n))
  }

  // -------------------------------------------------------------- drawing

  #P(x: number, y: number, z: number): Pt {
    const xr = x * CY - y * SY
    const yr = x * SY + y * CY
    const s = (DD / (DD - yr * SA - z * CA)) * this.#K
    return [this.#CX + xr * s, this.#CYc + (yr * CA - z * SA) * s]
  }

  #scaleAt(x: number, y: number, z: number): number {
    return (DD / (DD - yrOf(x, y) * SA - z * CA)) * this.#K
  }

  /** Fill, plus a thin stroke in the same colour to hide seams. */
  #polyS(p: readonly Pt[], c: string | CanvasGradient): void {
    this.#poly(p, c)
    const g = this.#g
    g.strokeStyle = c
    g.lineWidth = 0.6
    g.lineJoin = 'round'
    g.stroke()
  }

  #poly(p: readonly Pt[], c: string | CanvasGradient): void {
    const g = this.#g
    const first = p[0]
    if (!first) return
    g.beginPath()
    g.moveTo(first[0], first[1])
    for (let i = 1; i < p.length; i++) {
      const q = p[i]
      if (q) g.lineTo(q[0], q[1])
    }
    g.closePath()
    g.fillStyle = c
    g.fill()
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

  /** Draws a prism from 4 footprint corners (clockwise from the far-left). */
  /**
   * A prism or a frustum. B and T are the bottom and top footprints, with the
   * same number of points in the same turn order. With grad, the side faces
   * get a soft gradient: darker at the bottom, lighter at the top.
   */
  #solid(
    B: readonly Pt[],
    T: readonly Pt[],
    z0: number,
    z1: number,
    col: string,
    side?: string,
    grad = false,
  ): BB {
    const t = T.map(p => this.#P(p[0], p[1], z1))
    const b = B.map(p => this.#P(p[0], p[1], z0))
    const s = side ?? col
    const n = B.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const ti = t[i] as Pt
      const tj = t[j] as Pt
      const bi = b[i] as Pt
      const bj = b[j] as Pt
      const f = [tj, ti, bi, bj]
      if (area(f) <= 0) continue
      const wi = B[i] as Pt
      const wj = B[j] as Pt
      const dx = wj[0] - wi[0]
      const dy = wj[1] - wi[1]
      const ln = Math.hypot(dx, dy) || 1
      // Light comes from the camera side (+y) and a little from +x.
      const nx = dy / ln
      const ny = -dx / ln
      const k = 0.74 + 0.12 * ny + 0.03 * nx
      if (grad) {
        const gr = this.#g.createLinearGradient(
          (bi[0] + bj[0]) / 2,
          (bi[1] + bj[1]) / 2,
          (ti[0] + tj[0]) / 2,
          (ti[1] + tj[1]) / 2,
        )
        gr.addColorStop(0, shade(s, k * 0.78))
        gr.addColorStop(1, shade(s, Math.min(1.2, k * 1.12)))
        this.#polyS(f, gr)
      } else this.#polyS(f, shade(s, k))
    }
    this.#polyS(t, shade(col, 1.1))
    let mnx = 1e9
    let mny = 1e9
    let mxx = -1e9
    let mxy = -1e9
    for (const p of [...t, ...b]) {
      mnx = Math.min(mnx, p[0])
      mxx = Math.max(mxx, p[0])
      mny = Math.min(mny, p[1])
      mxy = Math.max(mxy, p[1])
    }
    return [mnx, mny, mxx, mxy]
  }

  #prism(
    q: readonly [Pt, Pt, Pt, Pt],
    z0: number,
    z1: number,
    col: string,
    side?: string,
    grad = false,
  ): BB {
    return this.#solid(q, q, z0, z1, col, side, grad)
  }

  /** Rounded box. The top can be smaller (inset) for a soft, pillow look. */
  #rbox(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z0: number,
    z1: number,
    r: number,
    col: string,
    side?: string,
    inset = 0,
  ): BB {
    return this.#solid(
      rrect(x0, y0, x1, y1, r),
      rrect(x0 + inset, y0 + inset, x1 - inset, y1 - inset, r - inset),
      z0,
      z1,
      col,
      side,
    )
  }

  /** Shaded ball (a head or a helmet). */
  #ball(x: number, y: number, z: number, r: number, col: string): BB {
    const g = this.#g
    const c = this.#P(x, y, z)
    const R = r * this.#scaleAt(x, y, z)
    const gr = g.createRadialGradient(
      c[0] - R * 0.35,
      c[1] - R * 0.4,
      R * 0.08,
      c[0],
      c[1],
      R,
    )
    gr.addColorStop(0, shade(col, 1.28))
    gr.addColorStop(0.55, col)
    gr.addColorStop(1, shade(col, 0.66))
    g.fillStyle = gr
    g.beginPath()
    g.arc(c[0], c[1], R, 0, 7)
    g.fill()
    return [c[0] - R, c[1] - R, c[0] + R, c[1] + R]
  }

  /**
   * A head: a helmet with a dark visor, or a bare head with hair.
   * (fx, fy) is the way the person faces, in world units.
   */
  #head(
    x: number,
    y: number,
    z: number,
    r: number,
    fx: number,
    fy: number,
    helmet: string | null,
    hair: string,
    skin = SKIN,
  ): BB {
    const g = this.#g
    const c = this.#P(x, y, z)
    const R = (helmet ? r * 1.18 : r) * this.#scaleAt(x, y, z)
    const bb = this.#ball(x, y, z, helmet ? r * 1.18 : r, helmet ?? skin)
    g.save()
    g.beginPath()
    g.arc(c[0], c[1], R, 0, 7)
    g.clip()
    if (helmet) {
      const v = this.#P(x + fx * r * 0.9, y + fy * r * 0.9, z + r * 0.05)
      g.fillStyle = '#1c2333'
      g.beginPath()
      g.ellipse(v[0], v[1], R * 0.62, R * 0.42, 0, 0, 7)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,.55)'
      g.beginPath()
      g.ellipse(v[0] - R * 0.18, v[1] - R * 0.12, R * 0.2, R * 0.08, -0.4, 0, 7)
      g.fill()
    } else {
      const h = this.#P(x - fx * r * 0.35, y - fy * r * 0.35, z + r * 0.62)
      g.fillStyle = hair
      g.beginPath()
      g.arc(h[0], h[1], R * 0.95, 0, 7)
      g.fill()
    }
    g.restore()
    return bb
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
    return this.#prism(
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      z0,
      z1,
      col,
      side,
    )
  }

  #shadow(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    h: number,
    al: number,
  ): void {
    const dx = h * 0.45
    const dy = h * 0.3
    this.#poly(
      [
        this.#P(x0, y0, 0.2),
        this.#P(x1, y0, 0.2),
        this.#P(x1 + dx, y0 + dy, 0.2),
        this.#P(x1 + dx, y1 + dy, 0.2),
        this.#P(x0 + dx, y1 + dy, 0.2),
        this.#P(x0, y1, 0.2),
      ],
      `rgba(20,28,40,${al})`,
    )
  }

  /** Soft round shadow under a vehicle or a person: 3 layers, no blur. */
  #softShadow(x0: number, y0: number, x1: number, y1: number): void {
    const ox = 2.5
    const oy = 2.5
    for (const [e, al] of [
      [3.5, 0.06],
      [1.8, 0.07],
      [0.3, 0.09],
    ] as const) {
      this.#poly(
        rrect(x0 + ox - e, y0 + oy - e, x1 + ox + e, y1 + oy + e, 4 + e).map(
          p => this.#P(p[0], p[1], 0.2),
        ),
        `rgba(25,25,45,${al})`,
      )
    }
  }

  /** Plaza, lawn stripes, pavements, road, lane marks and the zebra. */
  #drawGround(): void {
    const gq = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      c: string,
    ): void => this.#gq(x0, y0, x1, y1, c)
    // Plaza behind the buildings.
    gq(-1200, -330, 1200, -118, '#d6cebe')
    // Lawn in soft mown stripes.
    for (let y = 110, i = 0; y < 420; y += 34, i++)
      gq(-1100, y, 1200, Math.min(420, y + 34), i % 2 ? '#0c8a10' : '#0d9c11')
    gq(-1200, -118, 1200, -64, '#d8d1bf')
    gq(-1100, 64, 1200, 110, '#d8d1bf')
    gq(-1200, -64, 1200, 64, '#4a4f5d')
    gq(-1200, -65, 1200, -62, '#c2b9a6')
    gq(-1100, 62, 1200, 65, '#c2b9a6')
    gq(-1100, 108, 1200, 111, '#c2b9a6')
    gq(-1200, -59, 1200, -57, '#f2c230')
    gq(-1100, 57, 1200, 59, '#f2c230')
    for (let x = -1200; x < 1200; x += 34) {
      if (x > -70 && x < 0) continue
      gq(x, -21.2, x + 16, -18.8, '#f1f1ec')
      gq(x, 18.8, x + 16, 21.2, '#f1f1ec')
    }
    for (let y = -58; y < 58; y += 10) gq(-56, y, -24, y + 6, '#f6f6f1')
    for (let x = -1200; x < 1200; x += 24) {
      gq(x, -118, x + 1, -64, 'rgba(90,80,60,.10)')
      gq(x, 64, x + 1, 110, 'rgba(90,80,60,.10)')
    }
  }

  /** Ground, buildings, lawn and far lamps. Drawn once per resize. */
  #drawStatic(): void {
    const g = this.#bgCtx
    this.#g = g
    g.setTransform(this.#DPR, 0, 0, this.#DPR, 0, 0)
    g.fillStyle = BACK
    g.fillRect(0, 0, this.#W, this.#H)
    this.#drawGround()
    // Soft shadows of the buildings on the plaza and the pavement.
    g.filter = 'blur(6px)'
    for (const b of TOWERS) this.#shadow(b.x0, b.y0, b.x1, b.y1, b.h, 0.2)
    this.#shadow(SX - 15, SY_ - 5, SX + 15, SY_ + 5, 160, 0.14)
    g.filter = 'none'
    this.#drawLawn()
    const towers = [...TOWERS].sort(
      (a, b) => yrOf((a.x0 + a.x1) / 2, a.y1) - yrOf((b.x0 + b.x1) / 2, b.y1),
    )
    for (const b of towers) this.#drawTower(b)
    for (const p of FAR_LAMPS) this.#drawLamp(p)
    this.#g = this.#main
    this.#bgDirty = false
  }

  /** Low-poly cone shrubs, round bushes and flowers. */
  #drawLawn(): void {
    const g = this.#g
    for (const [x, y, c] of FLOWERS) {
      const b = this.#P(x, y, 0)
      const k = this.#scaleAt(x, y, 0)
      const top = this.#P(x, y, 5)
      g.strokeStyle = '#0b6a10'
      g.lineWidth = Math.max(1, 0.5 * k)
      g.beginPath()
      g.moveTo(b[0], b[1])
      g.lineTo(top[0], top[1])
      g.stroke()
      g.fillStyle = c
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2
        g.beginPath()
        g.arc(
          top[0] + Math.cos(a) * 1.5 * k,
          top[1] + Math.sin(a) * 1.1 * k,
          1.3 * k,
          0,
          7,
        )
        g.fill()
      }
      g.fillStyle = '#ffd34d'
      g.beginPath()
      g.arc(top[0], top[1], 0.9 * k, 0, 7)
      g.fill()
    }
    for (const [x, y, r] of BUSHES)
      this.#ball(x, y, 4 + r * 2, 5 + r * 3, '#2fb83a')
    for (const [x, y, r] of CONES) {
      const b = this.#P(x, y, 0)
      const k = this.#scaleAt(x, y, 0)
      const h = (9 + r * 8) * k
      const w = (3 + r * 2) * k
      // Shadow, then a light and a dark half for a low-poly look.
      g.fillStyle = 'rgba(0,40,5,.3)'
      g.beginPath()
      g.ellipse(b[0] + w * 0.5, b[1] + w * 0.2, w * 1.2, w * 0.45, 0, 0, 7)
      g.fill()
      g.fillStyle = '#1aa424'
      g.beginPath()
      g.moveTo(b[0] - w, b[1])
      g.lineTo(b[0], b[1] - h)
      g.lineTo(b[0], b[1] + w * 0.25)
      g.closePath()
      g.fill()
      g.fillStyle = '#0b6a10'
      g.beginPath()
      g.moveTo(b[0] + w, b[1])
      g.lineTo(b[0], b[1] - h)
      g.lineTo(b[0], b[1] + w * 0.25)
      g.closePath()
      g.fill()
    }
  }

  #drawTower(b: Tower): void {
    this.#prism(
      [
        [b.x0, b.y0],
        [b.x1, b.y0],
        [b.x1, b.y1],
        [b.x0, b.y1],
      ],
      0,
      b.h,
      b.c,
      undefined,
      true,
    )
    const win = (lit: number): string =>
      lit < 3 ? '#ffd27a' : lit < 7 ? shade(b.c, 1.35) : shade(b.c, 0.68)
    for (let z = 14, r = 0; z < b.h - 10; z += 15, r++) {
      for (let x = b.x0 + 7, j = 0; x < b.x1 - 11; x += 16, j++) {
        const y = b.y1 + 0.2
        this.#poly(
          [
            this.#P(x, y, z),
            this.#P(x + 10, y, z),
            this.#P(x + 10, y, z + 9),
            this.#P(x, y, z + 9),
          ],
          win((r * 7 + j * 3 + b.i * 5) % 11),
        )
      }
    }
    for (let z = 14, r = 0; z < b.h - 10; z += 15, r++) {
      for (let y = b.y0 + 7, j = 0; y < b.y1 - 9; y += 16, j++) {
        const x = b.x0 - 0.2
        this.#poly(
          [
            this.#P(x, y, z),
            this.#P(x, y + 10, z),
            this.#P(x, y + 10, z + 9),
            this.#P(x, y, z + 9),
          ],
          win((r * 5 + j * 7 + b.i * 3) % 11),
        )
      }
    }
    // Light rim on the roof and a small plant room.
    this.#rbox(
      b.x0 + 10,
      b.y0 + 10,
      b.x0 + 34,
      b.y0 + 28,
      b.h,
      b.h + 8,
      3,
      '#d9dde6',
    )
  }

  #drawLamp([x, y]: Pt): void {
    const toRoad = y < 0 ? 1 : -1
    this.#box(x - 1.2, y - 1.2, x + 1.2, y + 1.2, 0, 44, '#3d4350')
    this.#box(
      x - 1.2,
      Math.min(y, y + 12 * toRoad),
      x + 1.2,
      Math.max(y, y + 12 * toRoad),
      42,
      44,
      '#3d4350',
    )
    const hy = y + 12 * toRoad
    this.#box(x - 3, hy - 3, x + 3, hy + 3, 39, 42, '#fff1a8')
  }

  #drawBench([x, y]: Pt): void {
    this.#box(x - 10, y - 3, x + 10, y + 3, 4, 6, '#70563d')
    this.#box(x - 9, y - 2, x - 7, y + 2, 0, 4, '#444444')
    this.#box(x + 7, y - 2, x + 9, y + 2, 0, 4, '#444444')
    // A sprite sitter sits between the seat and the bench back, so the
    // back covers the hips.
    const s = pedsReady() ? SITTERS.find(s => s.x === x) : undefined
    if (s) this.#spriteSitter(s)
    this.#box(x - 10, y + 2, x + 10, y + 4, 6, 12, '#70563d')
  }

  #rot(lx: number, ly: number): Pt {
    const c = Math.cos(SANG)
    const n = Math.sin(SANG)
    return [SX + lx * c - ly * n, SY_ + lx * n + ly * c]
  }

  /** A disc on the turned front face of the signal head. */
  #disc(z: number, r: number, ly: number): Pt[] {
    const pts: Pt[] = []
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      const w = this.#rot(Math.cos(a) * r, ly)
      pts.push(this.#P(w[0], w[1], z + Math.sin(a) * r))
    }
    return pts
  }

  #drawSignal(): void {
    const st = this.#light.st
    this.#box(SX - 2.5, SY_ - 2.5, SX + 2.5, SY_ + 2.5, 0, 96, '#3d4350')
    this.#box(SX - 3.5, SY_ - 3.5, SX + 3.5, SY_ + 3.5, 0, 6, '#2a2f3a')
    const head = (
      hw: number,
      y0: number,
      y1: number,
      z0: number,
      z1: number,
      col: string,
    ): void => {
      this.#prism(
        [
          this.#rot(-hw, y0),
          this.#rot(hw, y0),
          this.#rot(hw, y1),
          this.#rot(-hw, y1),
        ],
        z0,
        z1,
        col,
      )
    }
    head(15, -5, 5, 92, 172, '#9a7b29')
    head(16, 4.5, 5.6, 92, 172, '#7a6020')
    head(2, -1.5, 1.5, 172, 177, '#3d4350')
    // Round orange sign with a white up arrow on top of the head.
    this.#poly(this.#disc(190, 12.5, 0.4), '#a63e29')
    this.#poly(this.#disc(190, 12, 1.2), '#e8541a')
    const arrow: [number, number][] = [
      [-2.2, 182],
      [2.2, 182],
      [2.2, 191],
      [6.4, 191],
      [0, 199],
      [-6.4, 191],
      [-2.2, 191],
    ]
    this.#poly(
      arrow.map(([lx, z]) => {
        const w = this.#rot(lx, 1.4)
        return this.#P(w[0], w[1], z)
      }),
      '#ffb07a',
    )
    const lamps: [Light, number][] = [
      ['r', 158],
      ['a', 132],
      ['g', 106],
    ]
    for (const [k, z] of lamps) {
      this.#poly(this.#disc(z, 11, 5.8), '#1b1f26')
      this.#poly(
        this.#disc(z, 9.5, 5.9),
        k === st ? LIGHT_COL[k] : LIGHT_OFF[k],
      )
      if (k === st) {
        const c = this.#rot(0, 5.9)
        this.#glows.push([
          this.#P(c[0], c[1], z),
          LIGHT_COL[k],
          56 * this.#scaleAt(c[0], c[1], z),
        ])
      }
    }
  }

  #seg(v: Veh, a0: number, a1: number, c0: number, c1: number): BB {
    const L = laneY(v.lane)
    return [v.s - a1, L + c0, v.s - a0, L + c1]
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
    this.#unite(v, this.#box(r[0], r[1], r[2], r[3], z0, z1, col, side))
  }

  /** Grows the tap box of a vehicle or a walker. */
  #unite(o: Target, b: BB): void {
    if (!o.bb) o.bb = b
    else {
      o.bb[0] = Math.min(o.bb[0], b[0])
      o.bb[1] = Math.min(o.bb[1], b[1])
      o.bb[2] = Math.max(o.bb[2], b[2])
      o.bb[3] = Math.max(o.bb[3], b[3])
    }
  }

  /** Rounded part of a vehicle, in vehicle units (a from the front). */
  #vr(
    v: Veh,
    a0: number,
    a1: number,
    c0: number,
    c1: number,
    z0: number,
    z1: number,
    r: number,
    col: string,
    side?: string,
    inset = 0,
  ): void {
    const q = this.#seg(v, a0, a1, c0, c1)
    this.#unite(
      v,
      this.#rbox(q[0], q[1], q[2], q[3], z0, z1, r, col, side, inset),
    )
  }

  /** A round wheel, standing in the x-z plane at lateral offset c. */
  #wheel(v: Veh, a: number, c: number, r = 3.6): void {
    const x = v.s - a
    const y = laneY(v.lane) + c
    const ring = (rad: number): Pt[] => {
      const pts: Pt[] = []
      for (let i = 0; i < 14; i++) {
        const t = (i / 14) * Math.PI * 2
        pts.push(this.#P(x + Math.cos(t) * rad, y, r + Math.sin(t) * rad))
      }
      return pts
    }
    const tyre = ring(r)
    this.#poly(tyre, '#1f2329')
    this.#poly(ring(r * 0.45), '#c9ced6')
    let mnx = 1e9
    let mny = 1e9
    let mxx = -1e9
    let mxy = -1e9
    for (const p of tyre) {
      mnx = Math.min(mnx, p[0])
      mxx = Math.max(mxx, p[0])
      mny = Math.min(mny, p[1])
      mxy = Math.max(mxy, p[1])
    }
    this.#unite(v, [mnx, mny, mxx, mxy])
  }

  /**
   * Cabin as a frustum with dark windows on each side that faces the camera.
   * Long sides get 2 windows, the ends get 1.
   */
  #cabin(
    v: Veh,
    a0: number,
    a1: number,
    cw: number,
    z0: number,
    z1: number,
    col: string,
  ): void {
    const q = this.#seg(v, a0, a1, -cw, cw)
    const [x0, y0, x1, y1] = q
    const B: Pt[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]
    // The front (+x) slopes more, like a windscreen.
    const T: Pt[] = [
      [x0 + 2.5, y0 + 1.8],
      [x1 - 5, y0 + 1.8],
      [x1 - 5, y1 - 1.8],
      [x0 + 2.5, y1 - 1.8],
    ]
    this.#unite(v, this.#solid(B, T, z0, z1, col))
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      const bi = B[i] as Pt
      const bj = B[j] as Pt
      const ti = T[i] as Pt
      const tj = T[j] as Pt
      const at = (u: number, w: number): Pt => {
        const bx = bi[0] + (bj[0] - bi[0]) * u
        const by = bi[1] + (bj[1] - bi[1]) * u
        const tx = ti[0] + (tj[0] - ti[0]) * u
        const ty = ti[1] + (tj[1] - ti[1]) * u
        return this.#P(
          bx + (tx - bx) * w,
          by + (ty - by) * w,
          z0 + (z1 - z0) * w,
        )
      }
      const face = [at(1, 1), at(0, 1), at(0, 0), at(1, 0)]
      if (area(face) <= 0) continue
      const spans: [number, number][] =
        i % 2 === 0
          ? [
              [0.08, 0.47],
              [0.53, 0.92],
            ]
          : [[0.1, 0.9]]
      for (const [u0, u1] of spans)
        this.#poly(
          [at(u1, 0.86), at(u0, 0.86), at(u0, 0.2), at(u1, 0.2)],
          '#2a3756',
        )
    }
  }

  #drawCar(v: Veh): void {
    const w = v.w / 2
    const n = v.len
    // Far wheels, body, cabin, then the near wheels on top.
    this.#wheel(v, 9, -w + 1)
    this.#wheel(v, n - 9, -w + 1)
    this.#vr(v, 0, n, -w, w, 2.5, 9.5, 5, v.col, undefined, 0.8)
    this.#vb(v, -0.4, 1.2, -w + 2, -w + 5.5, 6, 8.4, '#fff4c4')
    this.#vb(v, -0.4, 1.2, w - 5.5, w - 2, 6, 8.4, '#fff4c4')
    this.#vb(v, n - 1.2, n + 0.4, -w + 2, -w + 5.5, 6, 8.4, '#ff3341')
    this.#vb(v, n - 1.2, n + 0.4, w - 5.5, w - 2, 6, 8.4, '#ff3341')
    this.#cabin(v, 12, 37, w - 1.2, 9.5, 19, '#f7f7f4')
    this.#wheel(v, 9, w - 1)
    this.#wheel(v, n - 9, w - 1)
  }

  /**
   * A Level 1 car from the car sprites: the tyre contact points on the near
   * (right) side are pinned to the car's place in the lane.
   */
  #spriteCar(v: Veh): void {
    const y = laneY(v.lane) + (v.w / 2) * 0.85
    const rear = this.#P(v.s - v.len * CAR_REAR_TYRE, y, 0)
    const front = this.#P(v.s - v.len * CAR_FRONT_TYRE, y, 0)
    const bb = drawCarSprite(this.#g, v.col, rear, front)
    if (bb) this.#unite(v, bb)
  }

  #drawV(v: Veh): void {
    v.bb = null
    const w = v.w / 2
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
      if (carsReady()) this.#spriteCar(v)
      else this.#drawCar(v)
    } else if (v.kind === 'bike') this.#drawScooter(v)
    else if (v.kind === 'truck') {
      for (const a of [9, 34, v.len - 9]) this.#wheel(v, a, -w + 1, 4.2)
      this.#vr(v, 0, 19, -w, w, 3, 24, 4, '#ff7a21', undefined, 1)
      this.#vr(v, 21, v.len, -w, w, 4, 30, 3, '#f3f4f6', undefined, 0.6)
      vb(21, v.len, -w - 0.2, w + 0.2, 16, 20, '#2f6fe0')
      for (const a of [9, 34, v.len - 9]) this.#wheel(v, a, w - 1, 4.2)
    } else {
      this.#wheel(v, 10, -w + 1)
      this.#wheel(v, v.len - 10, -w + 1)
      this.#vr(v, 0, v.len, -w, w, 3, 26, 4, '#f4f4f1', undefined, 0.6)
      vb(0, v.len, -w - 0.2, w + 0.2, 13, 16, '#e63946')
      const on = Math.floor(this.clk * 6) % 2 === 0
      vb(8, 14, -w + 3, 0, 26, 29, on ? '#ff3b3b' : '#4d96ff')
      vb(8, 14, 0, w - 3, 26, 29, on ? '#4d96ff' : '#ff3b3b')
      const r1 = this.#seg(v, 26, 40, -2.5, 2.5)
      const r2 = this.#seg(v, 30.5, 35.5, -7, 7)
      this.#gq(r1[0], r1[1], r1[2], r1[3], '#e63946', 26.1)
      this.#gq(r2[0], r2[1], r2[2], r2[3], '#e63946', 26.1)
      this.#wheel(v, 10, w - 1)
      this.#wheel(v, v.len - 10, w - 1)
    }
    if (v.fined) {
      const z = v.top + 7 + Math.sin(this.clk * 8) * 1.5
      this.#vr(v, v.len / 2 - 5, v.len / 2 + 5, -5, 5, z, z + 3, 2, '#ff3b30')
    }
  }

  /**
   * A classic step-through scooter, side on: a low floorboard, a rounded
   * rear body under a long seat, a leg shield that leans back to the
   * handlebar, a front fender, a headlight and two mirrors.
   * The rider is a Snoovatar, or our own rider when there is none.
   * A bare head is the helmet violation.
   */
  #drawScooter(v: Veh): void {
    const n = v.len
    const L = laneY(v.lane)
    const vr = (
      a0: number,
      a1: number,
      c0: number,
      c1: number,
      z0: number,
      z1: number,
      r: number,
      col: string,
      inset = 0,
    ): void => this.#vr(v, a0, a1, c0, c1, z0, z1, r, col, undefined, inset)
    /** A part whose top is moved along the scooter by lean (a units). */
    const lean = (
      a0: number,
      a1: number,
      cw0: number,
      cw1: number,
      z0: number,
      z1: number,
      d: number,
      col: string,
    ): void => {
      const B = rrect(v.s - a1, L - cw0, v.s - a0, L + cw0, 2)
      const T = rrect(v.s - a1 - d, L - cw1, v.s - a0 - d, L + cw1, 1.5)
      this.#unite(v, this.#solid(B, T, z0, z1, col))
    }
    const [body, seat] = SCOOTERS[v.id % SCOOTERS.length] ?? [
      '#f4f4f2',
      '#e2403a',
    ]
    const dark = '#3a3f4a'
    // Wheels: two discs each, so the tyres look thick from behind.
    for (const c of [-1.3, 1.3]) {
      this.#wheel(v, 6.5, c, 4.4)
      this.#wheel(v, n - 7, c, 4.4)
    }
    // Front: fender, leg shield, steering column, handlebar, lights.
    vr(3, 10.5, -2.4, 2.4, 7.2, 9.6, 2, body, 0.4)
    lean(9, 12.5, 5, 3.6, 5, 18.5, 2.5, body)
    vr(11.6, 13.4, -1.2, 1.2, 18, 22.5, 0.8, dark)
    vr(11.2, 13.6, -2.4, 2.4, 21.5, 24.3, 1.2, body)
    vr(11.8, 13, -7.4, 7.4, 22.6, 23.7, 0.5, dark)
    vr(11.6, 13.2, -8.6, -6.6, 22.4, 23.9, 0.7, '#1f2329')
    vr(11.6, 13.2, 6.6, 8.6, 22.4, 23.9, 0.7, '#1f2329')
    for (const c of [-5.6, 5.6]) {
      vr(12.2, 12.8, c - 0.3, c + 0.3, 23.5, 27, 0.2, dark)
      this.#unite(v, this.#ball(v.s - 12.5, L + c, 27.4, 1.2, '#c9ced6'))
    }
    this.#unite(v, this.#ball(v.s - 10.9, L, 22.9, 1.6, '#fff4c4'))
    // Floorboard with a dark rubber mat.
    vr(11, 21, -4.2, 4.2, 4.2, 6.2, 1.5, '#d5d8de')
    vr(12.5, 20, -3.4, 3.4, 6.2, 6.6, 1, '#4a4f5d')
    // Rear body: high off the road so the rear wheel shows, round, and
    // sloping down at the tail.
    vr(19, 24, -3.4, 3.4, 5, 8, 1.5, '#d5d8de')
    {
      const B = rrect(v.s - (n - 0.5), L - 4.6, v.s - 19, L + 4.6, 4.2)
      const T = rrect(v.s - (n - 4), L - 3.4, v.s - 20.5, L + 3.4, 3)
      this.#unite(v, this.#solid(B, T, 7.5, 13, body, undefined, true))
    }
    // Tail light and number plate.
    this.#vb(v, n - 1, n + 0.1, -1.8, 1.8, 10, 11.6, '#ff3341')
    this.#vb(v, n - 0.8, n + 0.1, -1.5, 1.5, 7.6, 9.6, '#f2f2ea')
    // Long seat, a little wider than the top of the body.
    vr(19.5, n - 4, -3.9, 3.9, 12.8, 15.2, 2.6, seat, 0.8)
    v.top = 30
    if (v.av === undefined || v.av === null) v.av = this.#pickAvatar(v.id)
    if (v.av) {
      this.#avatarRider(v, v.av)
      return
    }
    // Our own rider: legs on the floorboard, hands on the handlebar.
    const jacket = pick(PC, ((v.id * 7) % 10) / 10)
    const jeans = pick(JEANS, ((v.id * 3) % 10) / 10)
    vr(14, 22.5, -5.4, -3.4, 20.5, 22.6, 1, jacket)
    vr(14.5, 17, -3.6, 3.6, 6.6, 14.5, 1.2, jeans)
    vr(15, 24, -3.8, 3.8, 14, 17.5, 1.6, jeans)
    vr(20.5, 27, -4.8, 4.8, 15.5, 26, 2.6, jacket, 0.8)
    vr(14, 22.5, 3.4, 5.4, 20.5, 22.6, 1, jacket)
    const hair = pick(HAIR, ((v.id * 3) % 10) / 10)
    const helmet = v.bare ? null : pick(HELM, ((v.id * 5) % 10) / 10)
    this.#unite(v, this.#head(v.s - 23.5, L, 30, 4.1, 1, 0, helmet, hair))
  }

  /**
   * A Snoovatar sits on the scooter, upright like a standing card. A rider
   * who keeps the rule gets a helmet dome over the avatar's head.
   */
  #avatarRider(v: Veh, av: Avatar): void {
    const x = v.s - 23.5
    const y = laneY(v.lane)
    const b = this.#P(x, y, AV.seat)
    const t = this.#P(x, y, AV.seat + AV.h)
    const h = b[1] - t[1]
    const w = h * av.ar
    const x0 = b[0] - w / 2
    const g = this.#g
    g.drawImage(av.spr, x0, t[1], w, h)
    this.#unite(v, [x0, t[1], x0 + w, b[1]])
    v.top = AV.seat + AV.h
    if (v.bare) return
    const col = pick(HELM, ((v.id * 5) % 10) / 10)
    const cx = x0 + w * av.helm.x
    const cy = t[1] + h * av.helm.y
    const rx = w * av.helm.rx
    const ry = h * av.helm.ry
    const gr = g.createRadialGradient(
      cx - rx * 0.35,
      cy - ry * 0.7,
      rx * 0.08,
      cx,
      cy - ry * 0.3,
      rx * 1.1,
    )
    gr.addColorStop(0, shade(col, 1.3))
    gr.addColorStop(0.55, col)
    gr.addColorStop(1, shade(col, 0.62))
    g.fillStyle = gr
    g.beginPath()
    g.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2)
    g.closePath()
    g.fill()
    // Rim and a shine, so the helmet is easy to see.
    g.fillStyle = shade(col, 0.55)
    g.beginPath()
    g.ellipse(cx, cy, rx * 1.02, ry * 0.12, 0, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(255,255,255,.7)'
    g.lineWidth = Math.max(1, w * 0.03)
    g.lineCap = 'round'
    g.beginPath()
    g.ellipse(cx, cy, rx * 0.68, ry * 0.68, 0, Math.PI * 1.2, Math.PI * 1.45)
    g.stroke()
  }

  /** Where a walker's dog is: 11 units ahead, a little to the side. */
  #dogAt(p: Ped): Pt {
    const fx = Math.sign(p.vx) || 1
    const side = p.y > 0 ? 3 : -3
    return [p.x + fx * 11, p.y + side]
  }

  /** A walker or a zebra crosser. */
  #drawPed(p: Ped): void {
    p.bb = null
    if (pedsReady()) this.#spritePed(p)
    else this.#drawnPed(p)
    if (p.fined) {
      const z = 34 + Math.sin(this.clk * 8) * 1.5
      this.#unite(
        p,
        this.#rbox(
          p.x - 3,
          p.y - 3,
          p.x + 3,
          p.y + 3,
          z,
          z + 3,
          1.5,
          '#ff3b30',
        ),
      )
    }
  }

  /**
   * A walker or a crosser from the sprite sheets: the walk-cycle frame
   * follows the distance walked, so the feet do not slide. A litterer
   * shows the throw frame with the arm toward the litter. A dog walker
   * gets the dog sprite and a leash from the hand to the collar.
   */
  #spritePed(p: Ped): void {
    const g = this.#g
    const dir = dirOf(p.vx, p.vy)
    const throwing = p.thr >= 0 && this.clk - p.thr < THROW_T
    const step = Math.floor((p.ph / STEP) * 4) % 4
    // The body is a little higher when one leg passes the other.
    const bob = !throwing && step % 2 ? 0.7 : 0
    const [bx, by] = this.#P(p.x, p.y, bob)
    const sc = pedScale(this.#P(p.x, p.y, 0)[1], this.#P(p.x, p.y, BODY_Z)[1])
    // Arm on the screen side the litter flies to: right = lawn (near
    // pavement), left = buildings (far pavement). Walkers face SW or NE.
    const sheet = throwing ? `p${p.sp}_throw` : `p${p.sp}_walk_${dir}`
    const fi = throwing ? (dir === 'SW' ? 0 : 2) + (p.y > 0 ? 1 : 0) : step
    if (!p.dog) {
      const d = drawSheet(g, sheet, fi, bx, by, sc)
      if (d) p.bb = d.bb
      return
    }
    const [dx, dy] = this.#dogAt(p)
    const view = dir === 'SW' ? 'dog_SW' : 'dog_NE'
    const dfi = Math.floor((p.ph / DOG_STEP) * 4) % 4
    const [gx, gy] = this.#P(dx, dy, 0)
    const dsc = dogScale(view, dfi, gy, this.#P(dx, dy, DOG_Z)[1])
    const dogDraw = () => drawSheet(g, view, dfi, gx, gy, dsc)
    // The dog is drawn first when it is farther from the camera.
    const dogFirst = yrOf(dx, dy) < yrOf(p.x, p.y)
    const dog1 = dogFirst ? dogDraw() : null
    const d = drawSheet(g, sheet, fi, bx, by, sc)
    const dog2 = dogFirst ? null : dogDraw()
    if (!d) return
    p.bb = d.bb
    const collar = (dog1 ?? dog2)?.hl
    if (!collar) return
    // The hand on the dog's side holds the leash.
    const mid = (d.bb[0] + d.bb[2]) / 2
    const hand = (collar[0] > mid ? d.hr : d.hl) ?? d.hr ?? d.hl
    if (!hand) return
    const k = this.#scaleAt(dx, dy, 6)
    g.strokeStyle = '#2b2f3a'
    g.lineWidth = Math.max(1, 0.5 * k)
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(hand[0], hand[1])
    // A soft sag, like the drawn leash.
    g.quadraticCurveTo(
      (hand[0] + collar[0]) / 2,
      Math.max(hand[1], collar[1]) + 2 * k,
      collar[0],
      collar[1],
    )
    g.stroke()
  }

  /** The drawn walker (before the sprites load, or if they fail). */
  #drawnPed(p: Ped): void {
    const fx = p.cross ? 0 : Math.sign(p.vx) || 1
    const fy = p.cross ? Math.sign(p.vy) || 1 : 0
    const sw = Math.sin(this.clk * 8 + p.ph) * 2.2
    // Throwing arm: on the side the litter flies to (lawn or buildings).
    const throwing = p.thr >= 0 && this.clk - p.thr < THROW_T
    const toward = p.y > 0 ? 1 : -1
    const throwSide = throwing ? Math.sign(fx * toward) || 1 : 0
    if (!p.dog) {
      this.#person(p, p.x, p.y, fx, fy, p.lk, sw, false, throwSide, null)
    } else {
      const [dx, dy] = this.#dogAt(p)
      // The dog is drawn first when it is farther from the camera.
      const dogFirst = yrOf(dx, dy) < yrOf(p.x, p.y)
      if (dogFirst) this.#dog(dx, dy, fx)
      const hand = this.#person(p, p.x, p.y, fx, fy, p.lk, sw, false, 0, dy)
      if (!dogFirst) this.#dog(dx, dy, fx)
      this.#leash(hand, [dx + fx * 2.6, dy, 6.6])
    }
  }

  /** A bench sitter from the sprite sheets: hips on the seat (z 6). */
  #spriteSitter(s: (typeof SITTERS)[number]): void {
    const y = SITTER.y
    const [bx, by] = this.#P(s.x, y, 6)
    const sc = pedScale(this.#P(s.x, y, 0)[1], this.#P(s.x, y, BODY_Z)[1])
    drawSheet(this.#g, `p${s.sp}_sit`, s.f, bx, by, sc)
  }

  /**
   * One person from the pedestrian sheet. (fx, fy) is the way they face.
   * sit: sits on a bench (hips at seat height, legs forward).
   * throwSide: the arm held out after a throw (+1 left, -1 right, 0 none).
   * leashY: for a dog walker, the y of the dog. The hand on that side
   * reaches forward. Returns the world point of that hand.
   */
  #person(
    o: Target,
    x: number,
    y: number,
    fx: number,
    fy: number,
    lk: Look,
    sw: number,
    sit: boolean,
    throwSide: number,
    leashY: number | null,
  ): [number, number, number] {
    const lx = -fy
    const ly = fx
    const wx = (a: number, c: number): number => x + fx * a + lx * c
    const wy = (a: number, c: number): number => y + fy * a + ly * c
    /** A rounded part: a along the facing, c to the left, z up. */
    const part = (
      a0: number,
      a1: number,
      c0: number,
      c1: number,
      z0: number,
      z1: number,
      r: number,
      col: string,
      inset = 0,
    ): void => {
      const xa = wx(a0, c0)
      const xb = wx(a1, c1)
      const ya = wy(a0, c0)
      const yb = wy(a1, c1)
      this.#unite(
        o,
        this.#rbox(
          Math.min(xa, xb),
          Math.min(ya, yb),
          Math.max(xa, xb),
          Math.max(ya, yb),
          z0,
          z1,
          r,
          col,
          undefined,
          inset,
        ),
      )
    }
    const ball = (a: number, c: number, z: number, r: number, col: string) =>
      this.#unite(o, this.#ball(wx(a, c), wy(a, c), z, r, col))
    // Which sides face the camera.
    const front = yrOf(fx, fy) > 0
    const near = yrOf(lx, ly) > 0 ? 1 : -1
    const far = -near
    const dz = sit ? -3.6 : 0
    const hz = 19.4 + dz
    const leashSide = leashY === null ? 0 : Math.sign((leashY - y) * ly) || near
    let hand: [number, number, number] = [x, y, 11]

    const leg = (side: number, s: number): void => {
      if (sit) {
        part(4, 8.4, side * 0.3, side * 2.7, 0, 0.8, 0.6, SOLE)
        part(4.2, 8, side * 0.4, side * 2.6, 0.7, 2.3, 0.9, lk.shoes)
        part(4, 6.4, side * 0.6, side * 2.5, 1.8, 8.4, 1, lk.pants)
        part(-1, 6, side * 0.5, side * 2.6, 6.2, 8.8, 1.1, lk.pants)
        return
      }
      part(-1.6 + s, 2.8 + s, side * 0.3, side * 2.7, 0, 0.8, 0.6, SOLE)
      part(-1.4 + s, 2.5 + s, side * 0.4, side * 2.6, 0.7, 2.3, 0.9, lk.shoes)
      part(-1.25 + s, 1.25 + s, side * 0.5, side * 2.5, 2, 10.6, 1, lk.pants)
    }
    const arm = (side: number, s: number): void => {
      if (side === throwSide) {
        part(-1, 1, side * 3.1, side * 9.4, 16.4, 18.9, 1.1, lk.c)
        ball(0, side * 10.1, 17.6, 1.25, lk.skin)
        return
      }
      if (side === leashSide) {
        part(-0.6, 5.4, side * 3.2, side * 5, 13.4, 16, 1, lk.c)
        ball(6, side * 4.1, 14.6, 1.25, lk.skin)
        hand = [wx(6.6, side * 4.1), wy(6.6, side * 4.1), 14.4]
        return
      }
      if (sit) {
        part(-1, 3.4, side * 3.2, side * 5, 9.6, 15.8, 1, lk.c)
        ball(3.8, side * 4.1, 9.6, 1.25, lk.skin)
        return
      }
      part(-1.2 + s, 1.2 + s, side * 3.2, side * 5.1, 11.6, 19.4, 1, lk.c)
      ball(s * 1.2, side * 4.15, 10.9, 1.25, lk.skin)
    }
    const bag = (): void => {
      if (!lk.bag) return
      part(-4.8, -2, -2.9, 2.9, 11.6 + dz, 19.4 + dz, 1.6, lk.bag, 0.3)
      part(-5.4, -4.5, -1.9, 1.9, 12.6 + dz, 16.2 + dz, 1, tone(lk.bag, 0.86))
    }
    const hoodBack = (): void => {
      if (lk.top === 'hoodie')
        part(-3.3, -0.8, -2.8, 2.8, 17.6 + dz, 21 + dz, 1.3, tone(lk.c, 0.9))
    }
    /** Details on the chest, seen only from the front. */
    const chest = (): void => {
      if (lk.top === 'jacket')
        part(2.05, 2.5, -1.3, 1.3, 10.6 + dz, 19.3 + dz, 0.4, TEE)
      if (lk.top === 'hoodie' || lk.top === 'hood') {
        part(2.05, 2.5, -1.9, 1.9, 11.2 + dz, 14.2 + dz, 0.6, tone(lk.c, 0.86))
        for (const c of [-0.7, 0.7])
          part(2.2, 2.55, c - 0.18, c + 0.18, 15.6 + dz, 18.9 + dz, 0.1, TEE)
      }
      if (lk.bag)
        for (const c of [-2.15, 2.15])
          part(
            2.05,
            2.45,
            c - 0.45,
            c + 0.45,
            13.6 + dz,
            19.5 + dz,
            0.2,
            tone(lk.bag, 0.8),
          )
    }
    /** Hair behind the head: drawn before the head when we see the face. */
    /** Head parts: sizes are scaled by HEAD, z is measured from hz. */
    const hpart = (
      a0: number,
      a1: number,
      c0: number,
      c1: number,
      z0: number,
      z1: number,
      r: number,
      col: string,
    ): void =>
      part(
        a0 * HEAD,
        a1 * HEAD,
        c0 * HEAD,
        c1 * HEAD,
        hz + z0 * HEAD,
        hz + z1 * HEAD,
        r * HEAD,
        col,
      )
    const hball = (a: number, c: number, z: number, r: number, col: string) =>
      ball(a * HEAD, c * HEAD, hz + z * HEAD, r * HEAD, col)
    const hairBack = (): void => {
      if (!lk.hair) return
      if (lk.hair === 'curly') {
        for (const c of [-2.6, 0, 2.6])
          for (const z of [3.8, 6.2]) hball(-3.4, c, z, 1.7, lk.hc)
        return
      }
      hpart(-4.05, -1.6, -3.95, 3.95, 2.2, 8, 2.2, lk.hc)
      if (lk.hair === 'pony') {
        hpart(-6.1, -3.7, -1.2, 1.2, 2.2, 6.6, 1.1, lk.hc)
        hball(-4.1, 0, 6.6, 0.95, '#e2403a')
      }
    }
    /** Hair on top of the head: always drawn after the head. */
    const hairTop = (): void => {
      if (!lk.hair) return
      if (lk.hair === 'curly') {
        for (const a of [-2.6, -0.6, 1.4])
          for (const c of [-2.5, -0.8, 0.8, 2.5]) hball(a, c, 7.5, 1.6, lk.hc)
        return
      }
      hpart(-4.05, 2.7, -4, 4, 5.6, 8.5, 2.9, lk.hc)
      if (lk.hair === 'bun') hball(-2.3, 0, 9.4, 2.1, lk.hc)
    }
    const head = (): void => {
      if (lk.top === 'hood') {
        hpart(-4, 4, -4, 4, -0.3, 8.6, 3.1, lk.c)
        if (front) hpart(3.3, 4.15, -2.6, 2.6, 0.9, 6, 1.6, lk.skin)
        return
      }
      part(-0.9, 0.9, -0.9, 0.9, hz - 1, hz + 0.6, 0.5, lk.skin)
      hpart(-3.75, 3.75, -3.75, 3.75, 0, 7.8, 2.9, lk.skin)
    }
    /** Dot eyes, short brows and a small mouth, like the sheet. */
    const face = (): void => {
      if (!front) return
      const g = this.#g
      const fa = (lk.top === 'hood' ? 4.2 : 3.78) * HEAD
      const fp = (c: number, z: number): Pt =>
        this.#P(wx(fa, c * HEAD), wy(fa, c * HEAD), hz + z * HEAD)
      const k = this.#scaleAt(x, y, hz + 4) * HEAD
      for (const c of [-1.35, 1.35]) {
        const e = fp(c, 3.9)
        g.fillStyle = '#2a2320'
        g.beginPath()
        g.ellipse(e[0], e[1], 0.55 * k, 0.72 * k, 0, 0, 7)
        g.fill()
        if (lk.hair) {
          const b0 = fp(c - 0.6, 5.3)
          const b1 = fp(c + 0.6, 5.3)
          g.strokeStyle = tone(lk.hc, 0.8)
          g.lineWidth = Math.max(1, 0.35 * k)
          g.lineCap = 'round'
          g.beginPath()
          g.moveTo(b0[0], b0[1])
          g.lineTo(b1[0], b1[1])
          g.stroke()
        }
      }
      const m0 = fp(-0.6, 2)
      const m1 = fp(0.6, 2)
      g.strokeStyle = '#7a3a2a'
      g.lineWidth = Math.max(1, 0.3 * k)
      g.beginPath()
      g.moveTo(m0[0], m0[1])
      g.quadraticCurveTo(
        (m0[0] + m1[0]) / 2,
        (m0[1] + m1[1]) / 2 + 0.4 * k,
        m1[0],
        m1[1],
      )
      g.stroke()
    }

    // Far limbs first. A sitter's legs are in front of the body.
    arm(far, far * sw)
    if (!sit || !front) {
      leg(far, far * -sw)
      leg(near, near * -sw)
    }
    if (front) {
      bag()
      hoodBack()
    }
    part(-2.3, 2.3, -3.4, 3.4, 10 + dz, 19.6 + dz, 2, lk.c, 0.4)
    if (front) chest()
    else {
      bag()
      hoodBack()
    }
    if (lk.bag)
      for (const c of [-2.15, 2.15])
        part(
          -2.4,
          2.4,
          c - 0.45,
          c + 0.45,
          19.2 + dz,
          19.9 + dz,
          0.3,
          tone(lk.bag, 0.8),
        )
    if (sit && front) {
      leg(far, 0)
      leg(near, 0)
    }
    arm(near, near * sw)
    if (front) {
      hairBack()
      head()
    } else {
      head()
      hairBack()
    }
    hairTop()
    face()
    return hand
  }

  /** A small tan dog, walking the way fx points. */
  #dog(x: number, y: number, fx: number): void {
    const bob = Math.abs(Math.sin(this.clk * 10)) * 0.5
    const box = (
      a0: number,
      a1: number,
      c0: number,
      c1: number,
      z0: number,
      z1: number,
      r: number,
      col: string,
    ): void => {
      const xa = x + fx * a0
      const xb = x + fx * a1
      this.#rbox(
        Math.min(xa, xb),
        y + c0,
        Math.max(xa, xb),
        y + c1,
        z0,
        z1,
        r,
        col,
      )
    }
    const fur = '#d9a66a'
    const dark = '#b5824a'
    const leg = Math.sin(this.clk * 10) * 0.8
    for (const [a, c] of [
      [-2.4, -1.4],
      [2.2, -1.4],
    ] as const)
      box(a - 0.6 + leg, a + 0.6 + leg, c - 0.5, c + 0.5, 0, 3.2, 0.4, dark)
    box(-3.6, 3.2, -1.9, 1.9, 2.6 + bob, 6.2 + bob, 1.6, fur)
    for (const [a, c] of [
      [-2.4, 1.4],
      [2.2, 1.4],
    ] as const)
      box(a - 0.6 - leg, a + 0.6 - leg, c - 0.5, c + 0.5, 0, 3.2, 0.4, dark)
    box(-4.4, -3.2, -0.5, 0.5, 5.4 + bob, 8.2 + bob, 0.4, fur)
    box(2.2, 2.9, -1.6, 1.6, 4.8 + bob, 6.8 + bob, 0.4, '#3f6ad8')
    box(2.4, 5.8, -2, 2, 4.8 + bob, 8.8 + bob, 1.4, fur)
    box(5.4, 7, -1, 1, 5 + bob, 6.8 + bob, 0.6, '#ecc792')
    this.#ball(x + fx * 7, y, 6.4 + bob, 0.55, '#2a2320')
    for (const c of [-1.5, 1.5])
      box(2.8, 4.2, c - 0.6, c + 0.6, 8.4 + bob, 10 + bob, 0.4, dark)
  }

  /** A leash with a soft sag, from the hand to the dog's collar. */
  #leash(
    h: readonly [number, number, number],
    d: readonly [number, number, number],
  ): void {
    const g = this.#g
    const a = this.#P(h[0], h[1], h[2])
    const b = this.#P(d[0], d[1], d[2])
    const m = this.#P(
      (h[0] + d[0]) / 2,
      (h[1] + d[1]) / 2,
      (h[2] + d[2]) / 2 - 3,
    )
    g.strokeStyle = '#2b2f3a'
    g.lineWidth = Math.max(1, 0.5 * this.#scaleAt(d[0], d[1], d[2]))
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(a[0], a[1])
    g.quadraticCurveTo(m[0], m[1], b[0], b[1])
    g.stroke()
  }

  #drawLitter(l: Litter): void {
    const a = l.landed && l.t > 7.5 ? Math.max(0, 1 - (l.t - 7.5) / 1.5) : 1
    this.#g.globalAlpha = a
    const r = 3
    this.#box(l.x - r, l.y - r, l.x + r, l.y + r, l.z, l.z + 4, l.c)
    this.#g.globalAlpha = 1
  }

  /** White dots behind litter in the air, so the throw is easy to see. */
  #drawTrails(): void {
    const g = this.#main
    for (const l of this.#litter) {
      const n = l.trail.length
      l.trail.forEach(([x, y, z], i) => {
        const p = this.#P(x, y, z + 1.6)
        const k = this.#scaleAt(x, y, z)
        g.globalAlpha = ((i + 1) / n) * 0.85
        g.fillStyle = '#ffffff'
        g.beginPath()
        g.arc(p[0], p[1], (0.8 + (i / n) * 1.4) * k, 0, 7)
        g.fill()
      })
    }
    g.globalAlpha = 1
  }

  #rings(): void {
    const g = this.#main
    for (const v of this.#V) {
      if (v.kind !== 'amb') continue
      const cx = v.s - v.len / 2
      const cy = laneY(v.lane)
      for (let k = 0; k < 2; k++) {
        const ph = (this.clk * 1.4 + k * 0.5) % 1
        const r = 30 + ph * 70
        g.beginPath()
        for (let i = 0; i <= 28; i++) {
          const a = (i / 28) * Math.PI * 2
          const p = this.#P(
            cx + Math.cos(a) * r,
            cy + Math.sin(a) * r * 0.6,
            0.4,
          )
          if (i) g.lineTo(p[0], p[1])
          else g.moveTo(p[0], p[1])
        }
        g.strokeStyle = `rgba(${k ? '77,150,255' : '230,57,70'},${((1 - ph) * 0.6).toFixed(3)})`
        g.lineWidth = 2.5
        g.stroke()
      }
    }
  }

  #streaks(): void {
    const g = this.#main
    g.lineCap = 'round'
    g.lineWidth = 2
    for (const v of this.#V) {
      if (v.vio !== 'speed' && v.vio !== 'school') continue
      g.strokeStyle =
        v.vio === 'speed' ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.5)'
      const L = laneY(v.lane)
      for (const c of [-7, 0, 7]) {
        const a = this.#P(v.s - v.len - 4, L + c, 3)
        const b = this.#P(v.s - v.len - (c ? 24 : 42), L + c, 3)
        g.beginPath()
        g.moveTo(a[0], a[1])
        g.lineTo(b[0], b[1])
        g.stroke()
      }
    }
  }

  #drawGlows(g: CanvasRenderingContext2D = this.#main): void {
    for (const [p, c, r] of this.#glows) {
      const grad = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r)
      grad.addColorStop(0, c)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      g.globalAlpha = 0.65
      g.fillStyle = grad
      g.beginPath()
      g.arc(p[0], p[1], r, 0, 7)
      g.fill()
    }
    g.globalAlpha = 1
  }

  #drawStamps(dt: number): void {
    const g = this.#main
    for (const s of this.#stamps) s.t += dt
    this.#stamps = this.#stamps.filter(s => s.t < 1.3)
    for (const s of this.#stamps) {
      const b = s.o.bb
      if (!b) continue
      const k = Math.min(1, s.t / 0.14)
      const sc = 1 + (1 - k) * 1.2
      const a = s.t > 1 ? 1 - (s.t - 1) / 0.3 : 1
      g.save()
      g.globalAlpha = Math.max(0, a)
      g.translate((b[0] + b[2]) / 2, b[1] - 16)
      g.rotate(-0.18)
      g.scale(sc, sc)
      g.font = '800 16px Helvetica, Arial, sans-serif'
      const hw = Math.max(38, g.measureText(s.txt).width / 2 + 12)
      g.fillStyle = '#fff'
      g.strokeStyle = s.c
      g.lineWidth = 3
      g.beginPath()
      g.rect(-hw, -13, hw * 2, 26)
      g.fill()
      g.stroke()
      g.fillStyle = s.c
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(s.txt, 0, 1)
      g.restore()
    }
  }

  #drawFloats(dt: number): void {
    const g = this.#main
    for (const f of this.#floats) f.t += dt
    this.#floats = this.#floats.filter(f => f.t < 1.2)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    for (const f of this.#floats) {
      const y = f.y - f.t * 46
      g.globalAlpha = Math.max(0, 1 - f.t / 1.2)
      g.font = `800 ${f.big ? 24 : 19}px Helvetica, Arial, sans-serif`
      g.lineWidth = 4
      g.strokeStyle = 'rgba(15,20,28,.85)'
      g.strokeText(f.txt, f.x, y)
      g.fillStyle = f.c
      g.fillText(f.txt, f.x, y)
      if (f.sub) {
        g.font = '700 13px Helvetica, Arial, sans-serif'
        g.strokeText(f.sub, f.x, y + 19)
        g.fillStyle = '#fff'
        g.fillText(f.sub, f.x, y + 19)
      }
    }
    g.globalAlpha = 1
  }

  /** Level 2: the cached city, then the traffic, stamps and floats. */
  #renderL2(rdt: number): void {
    const dpr = this.#DPR
    const fv = this.#fv ?? new FrontView(this.#bgCtx, this.#W, this.#H)
    this.#fv = fv
    if (this.#bgDirty) {
      const b = this.#bgCtx
      b.setTransform(1, 0, 0, 1, 0, 0)
      b.clearRect(0, 0, this.#bg.width, this.#bg.height)
      b.setTransform(dpr, 0, 0, dpr, 0, 0)
      fv.g = b
      fv.resize(this.#W, this.#H)
      fv.drawStatic()
      this.#bgDirty = false
    }
    const g = this.#main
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
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = BACK
    g.fillRect(0, 0, this.#canvas.width, this.#canvas.height)
    g.drawImage(this.#bg, ox * dpr, oy * dpr)
    g.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr)
    fv.g = g
    this.#street.draw(fv, this.clk)
    this.#drawStamps(rdt)
    this.#drawFloats(rdt)
  }

  /** Level 3: the cached highway, then the traffic and the roundels. */
  #renderL3(rdt: number): void {
    const dpr = this.#DPR
    const hv = this.#hv ?? new HighwayView(this.#bgCtx, this.#W, this.#H)
    this.#hv = hv
    if (this.#bgDirty) {
      const b = this.#bgCtx
      b.setTransform(1, 0, 0, 1, 0, 0)
      b.clearRect(0, 0, this.#bg.width, this.#bg.height)
      b.setTransform(dpr, 0, 0, dpr, 0, 0)
      hv.g = b
      hv.resize(this.#W, this.#H)
      hv.drawStatic()
      this.#bgDirty = false
    }
    const g = this.#main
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
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = BACK
    g.fillRect(0, 0, this.#canvas.width, this.#canvas.height)
    g.drawImage(this.#bg, ox * dpr, oy * dpr)
    g.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr)
    hv.g = g
    this.#hw.draw(hv, this.clk)
    this.#drawStamps(rdt)
    this.#drawFloats(rdt)
  }

  #render(rdt: number): void {
    if (this.#bgDirty) this.#drawStatic()
    const g = this.#main
    this.#g = g
    const dpr = this.#DPR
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
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = BACK
    g.fillRect(0, 0, this.#canvas.width, this.#canvas.height)
    g.drawImage(this.#bg, ox * dpr, oy * dpr)
    g.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr)

    // The stop line shows the light colour.
    const st = this.#light.st
    this.#gq(
      -66,
      -60,
      -60,
      60,
      st === 'g' ? '#f4f4ef' : shade(LIGHT_COL[st], 0.95),
    )
    for (const v of this.#V) {
      const L = laneY(v.lane)
      this.#softShadow(v.s - v.len, L - v.w / 2, v.s, L + v.w / 2)
    }
    for (const p of this.#peds) {
      this.#softShadow(p.x - 4, p.y - 4, p.x + 4, p.y + 4)
      if (p.dog) {
        const [dx, dy] = this.#dogAt(p)
        this.#softShadow(dx - 4, dy - 2, dx + 4, dy + 2)
      }
    }
    if (pedsReady())
      for (const s of SITTERS)
        this.#softShadow(s.x - 4, SITTER.y - 6, s.x + 4, SITTER.y + 2)
    else
      this.#softShadow(SITTER.x - 4, SITTER.y - 6, SITTER.x + 4, SITTER.y + 2)
    this.#rings()
    this.#streaks()

    this.#glows = []
    this.#drawSignal()
    const objs: [number, () => void][] = []
    for (const v of this.#V) {
      const L = laneY(v.lane) + v.w / 2
      objs.push([
        Math.max(yrOf(v.s - v.len, L), yrOf(v.s, L)),
        () => this.#drawV(v),
      ])
    }
    for (const p of this.#peds)
      objs.push([yrOf(p.x, p.y + 4), () => this.#drawPed(p)])
    for (const l of this.#litter)
      objs.push([yrOf(l.x, l.y + 3), () => this.#drawLitter(l)])
    for (const p of NEAR_LAMPS)
      objs.push([yrOf(p[0], p[1] + 2), () => this.#drawLamp(p)])
    for (const p of BENCHES)
      objs.push([yrOf(p[0], p[1] + 4), () => this.#drawBench(p)])
    // The drawn person on the bench sits after the bench is drawn (sprite
    // sitters are drawn by #drawBench). Not a target.
    if (!pedsReady())
      objs.push([
        yrOf(SITTER.x, SITTER.y + 4) + 0.01,
        () =>
          this.#person(
            {bb: null},
            SITTER.x,
            SITTER.y,
            0,
            -1,
            SITTER.lk,
            0,
            true,
            0,
            null,
          ),
      ])
    objs.sort((a, b) => a[0] - b[0])
    for (const [, draw] of objs) draw()
    this.#drawTrails()
    this.#drawGlows()
    this.#drawGuides()
    this.#drawStamps(rdt)
    this.#drawFloats(rdt)
  }

  /**
   * Level 1 guide: a bouncing arrow over the first offender of each rule
   * (no helmet, red light jump, littering), until the player has fined
   * that rule once in this run. If the offender gets away, the next one
   * of the same rule gets the arrow.
   */
  #drawGuides(): void {
    if (
      this.#level.num !== 1 ||
      this.state !== 'play' ||
      this.#brief ||
      this.#endAt >= 0 ||
      this.#switchAt >= 0
    )
      return
    const live = (o: Veh | Ped): boolean =>
      !!o.hit &&
      !o.fined &&
      !!o.bb &&
      ('kind' in o ? this.#V.includes(o) : this.#peds.includes(o))
    const cands: (Veh | Ped)[] = [
      ...this.#V,
      ...this.#peds.filter(p => !p.cross),
    ]
    for (const o of cands) {
      const rule = o.hit
      if (!rule || this.#guided.has(rule) || !live(o)) continue
      const cur = this.#guideOn.get(rule)
      if (!cur || !live(cur)) this.#guideOn.set(rule, o)
    }
    for (const [rule, o] of this.#guideOn) {
      if (this.#guided.has(rule) || !live(o) || !o.bb) {
        this.#guideOn.delete(rule)
        continue
      }
      const [x0, y0, x1] = o.bb
      if (x1 < 0 || x0 > this.#W || y0 < 0 || y0 > this.#H) continue
      this.#arrow((x0 + x1) / 2, y0 - 4)
    }
  }

  /**
   * A 3D arrow that points down at (x, y), bobbing up and down: orange
   * face, darker red side (the depth), dark outline.
   */
  #arrow(x: number, y: number): void {
    const g = this.#g
    const bob = this.#reduced ? 0 : (Math.sin(this.clk * 6.5) + 1) * 4
    const s = Math.max(0.8, Math.min(1.3, this.#K / 1.6))
    const tipY = y - bob
    // Arrow shape, tip at (0, 0), pointing down.
    const hw = 13 * s
    const hh = 14 * s
    const sw = 5.5 * s
    const sh = 16 * s
    const shape: Pt[] = [
      [0, 0],
      [-hw, -hh],
      [-sw, -hh],
      [-sw, -hh - sh],
      [sw, -hh - sh],
      [sw, -hh],
      [hw, -hh],
    ]
    const at = (dx: number, dy: number): Pt[] =>
      shape.map(([px, py]) => [x + px + dx, tipY + py + dy] as Pt)
    const path = (pts: Pt[]): void => {
      g.beginPath()
      for (const [i, [px, py]] of pts.entries())
        i ? g.lineTo(px, py) : g.moveTo(px, py)
      g.closePath()
    }
    // Soft shadow on the target, under the tip.
    g.fillStyle = `rgba(20,20,40,${(0.18 - bob * 0.012).toFixed(3)})`
    g.beginPath()
    g.ellipse(x, y + 3, 8 * s - bob * 0.4, 2.6 * s, 0, 0, Math.PI * 2)
    g.fill()
    // Depth: the arrow pushed back up and right, dark red.
    const d = 4 * s
    g.fillStyle = '#9e2a0c'
    for (let i = d; i > 0; i -= 1) {
      path(at(i * 0.8, -i * 0.6))
      g.fill()
    }
    // Face: orange to red.
    const gr = g.createLinearGradient(x, tipY - hh - sh, x, tipY)
    gr.addColorStop(0, '#ffb238')
    gr.addColorStop(0.55, '#ff7a1a')
    gr.addColorStop(1, '#f2421b')
    path(at(0, 0))
    g.fillStyle = gr
    g.fill()
    g.lineJoin = 'round'
    g.lineWidth = Math.max(1.2, 1.4 * s)
    g.strokeStyle = '#6e1d08'
    g.stroke()
    // Light edge on the left side.
    g.strokeStyle = 'rgba(255,240,200,.75)'
    g.lineWidth = Math.max(1, 1.1 * s)
    g.beginPath()
    g.moveTo(x - sw + 1.2 * s, tipY - hh - sh + 1.4 * s)
    g.lineTo(x - sw + 1.2 * s, tipY - hh - 0.8 * s)
    g.moveTo(x - hw + 2.6 * s, tipY - hh + 1.1 * s)
    g.lineTo(x - 1 * s, tipY - 2.6 * s)
    g.stroke()
  }
}
