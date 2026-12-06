/**
 * Level 3 view: the highway. Same front camera and drawing code as Level 2
 * (FrontView), but no buildings: grass and low hills on both sides, a
 * wider road with hard shoulders and guard rails.
 *
 * New here: the truck, the fire engine (with a brass bell) and the speed
 * roundel that every vehicle shows over its roof.
 */

import type {Avatar} from './avatar.ts'
import {carsReady} from './cars.ts'
import {CAM, FrontView, type L2Car} from './level2.ts'

type Pt = readonly [number, number]

/** Lane centres: 3 lanes of 40 (Level 2: 34). Lane 0 is on the left. */
export const L3_LANES = [-20, 20, 60] as const
const ROAD_L = -40
const ROAD_R = 80
/** Hard shoulder width. */
const SH = 16
const NEAR = 6
const FAR = 20000

/** Speed limits in km/h. */
export const LIMITS = {car: 80, bike: 60, truck: 40} as const

const FONT = 'Helvetica, Arial, sans-serif'

/** Small seeded random numbers (mulberry32): the scenery is always the same. */
function rand(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SCENE_R = rand(5)
/** Trees on the grass, in loose groups, never on the shoulders. */
const TREES: readonly [number, number, number][] = Array.from(
  {length: 260},
  (_, i) => {
    const off = 14 + SCENE_R() * SCENE_R() * 260
    const x = i % 2 ? ROAD_R + SH + off : ROAD_L - SH - off
    return [x, 40 + SCENE_R() * 2400, SCENE_R()]
  },
)
const FLOWERS: readonly [number, number, string][] = Array.from(
  {length: 40},
  (_, i) => {
    const off = 14 + SCENE_R() * 60
    const x = i % 2 ? ROAD_R + SH + off : ROAD_L - SH - off
    const c =
      ['#ff3b30', '#ff6a1a', '#ffb03a', '#ffffff'][Math.floor(SCENE_R() * 4)] ??
      '#ff3b30'
    return [x, 20 + SCENE_R() * 600, c]
  },
)

export class HighwayView extends FrontView {
  /** Draws everything this much higher (the truck and fire engine cabs). */
  lift = 0
  /** Roundel of a far vehicle drawn bigger: its scale and anchor point. */
  boost = 1
  anchor: Pt = [0, 0]
  /** The highway lanes are 40 apart: a sprite car can be a little wider. */
  carW = 30

  /** The highway lanes are already centred between their lines. */
  laneX(x: number): number {
    return x
  }

  P(x: number, y: number, z: number): Pt {
    return super.P(x, y, z + this.lift)
  }

  /** Sky, hills, grass, road, trees, lamps, rails. Cache it. */
  drawStatic(): void {
    this.#sky()
    this.#ground()
    const items: [number, () => void][] = []
    for (const [x, y, r] of TREES) items.push([y, () => this.tree(x, y, r)])
    for (const [x, y, c] of FLOWERS) items.push([y, () => this.flower(x, y, c)])
    for (let y = 160; y < 1800; y += 170) {
      items.push([y, () => this.lamp(ROAD_L - SH - 10, y, 1)])
      items.push([y + 85, () => this.lamp(ROAD_R + SH + 10, y + 85, -1)])
    }
    items.push([300, () => this.limitBoard(ROAD_L - SH - 22, 300)])
    for (const x of [ROAD_L - SH - 2, ROAD_R + SH + 2]) {
      for (let y = 12; y < 1600; y += 14)
        items.push([
          y,
          () => this.box(x - 0.8, y - 0.8, x + 0.8, y + 0.8, 0, 7, '#8a919c'),
        ])
      items.push([1e5, () => this.#rail(x)])
    }
    items.sort((a, b) => b[0] - a[0])
    for (const [, d] of items) d()
  }

  #sky(): void {
    const g = this.g
    const W = this.W
    const gr = g.createLinearGradient(0, 0, 0, this.vy)
    gr.addColorStop(0, '#7cc4ef')
    gr.addColorStop(1, '#cfeaf8')
    g.fillStyle = gr
    g.fillRect(0, 0, W, this.vy + 2)
    for (const [cx, cy, r] of [
      [0.2, 0.08, 0.07],
      [0.72, 0.14, 0.09],
      [0.45, 0.25, 0.05],
    ] as const) {
      g.fillStyle = 'rgba(255,255,255,.85)'
      for (const [dx, dy, k] of [
        [0, 0, 1],
        [-1.1, 0.25, 0.7],
        [1.1, 0.25, 0.75],
        [0.5, -0.35, 0.75],
      ] as const) {
        g.beginPath()
        g.arc(W * (cx + dx * r), W * cy + W * dy * r, W * r * k * 0.8, 0, 7)
        g.fill()
      }
    }
    // Low rolling hills on the horizon, three shades.
    const hill = (col: string, amp: number, ph: number): void => {
      g.fillStyle = col
      g.beginPath()
      g.moveTo(0, this.vy + 1)
      for (let x = 0; x <= W; x += 4) {
        const a = 0.55 + 0.45 * Math.sin(x / (W * 0.18) + ph)
        const b = 0.7 + 0.3 * Math.sin(x / (W * 0.07) + ph * 2)
        g.lineTo(x, this.vy - amp * a * b)
      }
      g.lineTo(W, this.vy + 1)
      g.closePath()
      g.fill()
    }
    hill('#9ad884', W * 0.09, 0.6)
    hill('#6cc65a', W * 0.055, 2.1)
    hill('#43b23a', W * 0.03, 4)
    g.fillStyle = '#2fae2a'
    g.fillRect(0, this.vy, W, this.H - this.vy)
  }

  #ground(): void {
    // Grass to the horizon, in mown stripes (Level 1 colours).
    for (let y = NEAR, i = 0; y < 4000; y += 30, i++) {
      const c = i % 2 ? '#0c8a10' : '#0d9c11'
      this.gq(-3000, y, ROAD_L - SH - 6, y + 30, c)
      this.gq(ROAD_R + SH + 6, y, 3000, y + 30, c)
    }
    this.gq(-3000, 4000, ROAD_L - SH - 6, FAR, '#0d9c11')
    this.gq(ROAD_R + SH + 6, 4000, 3000, FAR, '#0d9c11')
    // Gravel strip, hard shoulders, road.
    this.gq(ROAD_L - SH - 6, NEAR, ROAD_L - SH, FAR, '#b9b29f')
    this.gq(ROAD_R + SH, NEAR, ROAD_R + SH + 6, FAR, '#b9b29f')
    this.gq(ROAD_L - SH, NEAR, ROAD_R + SH, FAR, '#555a68')
    this.gq(ROAD_L, NEAR, ROAD_R, FAR, '#4a4f5d')
    // Yellow edge lines, white lane dashes, rumble strips.
    this.gq(ROAD_L - 1, NEAR, ROAD_L + 1, FAR, '#f2c230', 0.05)
    this.gq(ROAD_R - 1, NEAR, ROAD_R + 1, FAR, '#f2c230', 0.05)
    for (const x of [0, 40])
      for (let y = 14; y < FAR; y += 30)
        this.gq(x - 0.8, y, x + 0.8, y + 15, '#f1f1ec', 0.05)
    for (let y = 10; y < 1400; y += 7) {
      this.gq(ROAD_L - 6, y, ROAD_L - 2.5, y + 2.4, '#6a6f7c', 0.04)
      this.gq(ROAD_R + 2.5, y, ROAD_R + 6, y + 2.4, '#6a6f7c', 0.04)
    }
  }

  /** Metal guard rail along a shoulder (the posts are separate). */
  #rail(x: number): void {
    const xf = x + (x < CAM[0] ? 0.9 : -0.9)
    const strip = (z0: number, z1: number, c: string): void =>
      this.poly(
        [
          this.P(xf, NEAR, z1),
          this.P(xf, FAR, z1),
          this.P(xf, FAR, z0),
          this.P(xf, NEAR, z0),
        ],
        c,
      )
    strip(4.6, 7.4, '#c9ced6')
    strip(5.6, 6.4, '#9aa1ac')
  }

  /** The roadside board with the 3 speed limits. */
  limitBoard(x: number, y: number): void {
    for (const dx of [-10, 10])
      this.box(x + dx - 0.7, y - 0.7, x + dx + 0.7, y + 0.7, 0, 34, '#8a919c')
    this.box(x - 15, y - 0.6, x + 15, y + 0.6, 32, 50, '#f7f7f2')
    this.gqV(x - 15, x + 15, y - 0.65, 32, 33, '#1f5fd6')
    const g = this.g
    const k = this.k(y)
    const items: [number, number, string][] = [
      [-10, LIMITS.car, 'CAR'],
      [0, LIMITS.bike, 'BIKE'],
      [10, LIMITS.truck, 'TRUCK'],
    ]
    for (const [dx, n, t] of items) {
      const c = this.P(x + dx, y - 0.7, 43)
      this.#sign(c[0], c[1], 3.8 * k, String(n), false)
      const l = this.P(x + dx, y - 0.7, 35.6)
      g.fillStyle = '#141820'
      g.font = `800 ${1.9 * k}px ${FONT}`
      g.fillText(t, l[0], l[1])
    }
  }

  /** A round speed sign: red ring, white (or red) face, the number. */
  #sign(
    x: number,
    y: number,
    r: number,
    txt: string,
    over: boolean,
    dy = 0.04,
  ): void {
    const g = this.g
    g.fillStyle = '#e63946'
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fill()
    g.fillStyle = over ? '#e63946' : '#ffffff'
    g.beginPath()
    g.arc(x, y, r * 0.76, 0, 7)
    g.fill()
    if (over) {
      g.strokeStyle = '#ffffff'
      g.lineWidth = Math.max(1, r * 0.07)
      g.beginPath()
      g.arc(x, y, r * 0.76, 0, 7)
      g.stroke()
    }
    g.fillStyle = over ? '#ffffff' : '#141820'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `900 ${r * 0.8}px ${FONT}`
    g.fillText(txt, x, y + r * dy)
  }

  /**
   * The speed roundel over a vehicle: a round speed sign with the speed.
   * Over the limit: red face, white number, pulsing ring. a: opacity.
   * The roundel also grows the tap box (acc), so it can be tapped.
   */
  roundel(
    x: number,
    y: number,
    z: number,
    kmh: number,
    over: boolean,
    a = 1,
  ): void {
    const g = this.g
    const p0 = this.P(x, y, z)
    const s = this.boost
    const o = this.anchor
    const c: Pt =
      s === 1 ? p0 : [o[0] + (p0[0] - o[0]) * s, o[1] + (p0[1] - o[1]) * s]
    const r = Math.max(11.5, 6.2 * this.k(y) * s)
    g.globalAlpha = a
    if (over) {
      const p = 0.5 + 0.5 * Math.sin(this.t * 7)
      g.strokeStyle = `rgba(230,57,70,${(0.35 + 0.4 * p).toFixed(2)})`
      g.lineWidth = Math.max(2, r * 0.16)
      g.beginPath()
      g.arc(c[0], c[1], r * (1.22 + 0.08 * p), 0, 7)
      g.stroke()
    }
    g.save()
    g.shadowColor = 'rgba(0,0,0,.25)'
    g.shadowBlur = 4
    g.shadowOffsetY = 1.5
    g.fillStyle = '#e63946'
    g.beginPath()
    g.arc(c[0], c[1], r, 0, 7)
    g.fill()
    g.restore()
    // The number sits a little high, so km/h fits under it.
    this.#sign(c[0], c[1], r, String(kmh), over, -0.06)
    g.fillStyle = over ? '#ffffff' : '#141820'
    g.font = `800 ${r * 0.28}px ${FONT}`
    g.fillText('km/h', c[0], c[1] + r * 0.45)
    g.globalAlpha = 1
    this.grow(c[0] - r, c[1] - r)
    this.grow(c[0] + r, c[1] + r)
  }

  #headlights(cx: number, w: number, y: number, z: number): void {
    for (const sx of [-1, 1]) {
      const x0 = cx + sx * (w - 1.5)
      const x1 = cx + sx * (w - 7)
      this.rbox(
        Math.min(x0, x1),
        y - 0.6,
        Math.max(x0, x1),
        y + 2,
        z,
        z + 3.2,
        1.2,
        '#fff4c4',
      )
      this.glow((x0 + x1) / 2, y - 1, z + 1.5, 7, 'rgba(255,240,190,.5)')
    }
  }

  /** The driver behind a high cab windscreen (8 units above a car's). */
  #cabDriver(x: number, y: number, c: Partial<L2Car>): void {
    this.lift = 8
    this.driverView(
      {
        lane: 1,
        y,
        col: '#ffffff',
        plate: '',
        phone: false,
        belt: true,
        shirt: '#f2c230',
        hair: '#4a2c1a',
        skin: '#e5a882',
        ...c,
      },
      x,
      15,
      y,
    )
    this.lift = 0
  }

  /** Lorry: orange cab, white box with a blue stripe (the Level 1 truck). */
  truck(t: {
    x: number
    y: number
    plate: string
    av: Avatar | null
    phone: boolean
    belt: boolean
  }): void {
    const {x, y} = t
    const w = 17
    const col = '#ff7a21'
    for (const sx of [-1, 1]) {
      this.tyre(x + sx * (w - 3), y + 62, 5, 5)
      this.tyre(x + sx * (w - 3), y + 9, 5, 5)
    }
    this.rbox(x - w - 1, y + 24, x + w + 1, y + 80, 5, 44, 2, '#f3f4f6', 0.5)
    this.gqV(x - w - 1, x + w + 1, y + 23.9, 30, 34, '#2f6fe0')
    this.rbox(x - w, y, x + w, y + 24, 3, 20, 3, col, 0.6)
    this.rbox(x - w + 0.6, y + 9, x + w - 0.6, y + 24, 20, 36, 3, col, 0.6)
    this.#cabDriver(x, y, {av: t.av, phone: t.phone, belt: t.belt})
    this.rbox(
      x - w - 0.4,
      y - 1.2,
      x + w + 0.4,
      y + 3.5,
      2,
      6.5,
      1.6,
      '#d5d8de',
    )
    this.rbox(x - 9, y - 0.8, x + 9, y + 2, 8, 15, 1.2, '#2b303a')
    for (let i = 0; i < 6; i++) {
      const z = 9 + i
      this.gqV(x - 8, x + 8, y - 0.9, z, z + 0.35, '#4a5160')
    }
    this.#headlights(x, w, y, 8.4)
    this.plate(x, y - 1.4, 2.4, 6, 7.2, t.plate)
    for (const sx of [-1, 1])
      this.rbox(
        x + sx * (w + 0.3) - (sx < 0 ? 3.4 : 0),
        y + 12,
        x + sx * (w + 0.3) + (sx > 0 ? 3.4 : 0),
        y + 14,
        20,
        27,
        1,
        '#2b303a',
      )
    if (t.phone) {
      this.lift = 10
      this.phoneBadge(x, y)
      this.lift = 0
    }
  }

  /** Fire engine: red, white stripe, ladder, light bar and a brass bell. */
  fireEngine(f: {
    x: number
    y: number
    plate: string
    av: Avatar | null
  }): void {
    const {x, y} = f
    const w = 17
    const red = '#e0322d'
    for (const sx of [-1, 1]) {
      this.tyre(x + sx * (w - 3), y + 70, 5, 5)
      this.tyre(x + sx * (w - 3), y + 9, 5, 5)
    }
    this.rbox(x - w - 1, y + 22, x + w + 1, y + 92, 5, 38, 2, red, 0.5)
    this.gqV(x - w - 1, x + w + 1, y + 21.9, 20, 23, '#f4f4f1')
    // Ladder on the roof.
    for (const sx of [-1, 1])
      this.box(
        x + sx * 8 - 0.8,
        y + 18,
        x + sx * 8 + 0.8,
        y + 92,
        38,
        41,
        '#c9ced6',
      )
    for (let yy = y + 22; yy < y + 92; yy += 7)
      this.box(x - 8, yy, x + 8, yy + 0.8, 39, 40.2, '#aeb4be')
    this.rbox(x - w, y, x + w, y + 22, 3, 20, 3, red, 0.6)
    this.rbox(x - w + 0.6, y + 8, x + w - 0.6, y + 22, 20, 35, 3, red, 0.6)
    this.#cabDriver(x, y, {av: f.av})
    // Light bar: red and white, flashing.
    this.rbox(x - 12, y + 9, x + 12, y + 14, 35, 38, 1.2, '#e9ecf2')
    const on = Math.floor(this.t * 6) % 2 === 0
    for (const [dx, c1, c2] of [
      [-8, '#ff3b3b', '#7a2a2a'],
      [-3, '#ffffff', '#c9ced6'],
      [3, '#ffffff', '#c9ced6'],
      [8, '#ff3b3b', '#7a2a2a'],
    ] as const) {
      const lit = dx < 0 === on
      this.ball(x + dx, y + 9, 37.6, 2.2, lit ? c1 : c2)
      if (lit && Math.abs(dx) > 5)
        this.glow(x + dx, y + 9, 37.6, 18, 'rgba(255,60,60,.6)')
    }
    this.gqV(x - w + 0.4, x + w - 0.4, y - 0.1, 15.5, 17.5, '#f4f4f1')
    this.rbox(
      x - w - 0.4,
      y - 1.2,
      x + w + 0.4,
      y + 3.5,
      2,
      6.5,
      1.6,
      '#d5d8de',
    )
    this.rbox(x - 8, y - 0.8, x + 8, y + 2, 8, 14.6, 1.2, '#2b303a')
    this.#headlights(x, w, y, 8.4)
    const g = this.g
    const k = this.k(y)
    const c = this.P(x, y - 0.2, 16.5)
    g.fillStyle = red
    g.font = `900 ${2.1 * k}px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('FIRE', c[0], c[1] + 0.1 * k)
    this.plate(x, y - 1.4, 2.4, 6, 6.4, f.plate)
    this.#bell(x + 11.7, y - 2.4, 10)
  }

  /** Brass bell on the front bumper. It swings and rings. */
  #bell(x: number, y: number, z: number): void {
    this.box(x - 0.5, y + 0.2, x + 0.5, y + 1.2, z - 3.5, z + 3, '#8a6a20')
    const g = this.g
    const k = this.k(y)
    const sw = Math.sin(this.t * 14)
    const b = this.P(x + sw * 0.36, y, z)
    const r = 2.4 * k
    const gb = g.createRadialGradient(
      b[0] - r * 0.4,
      b[1] - r * 0.5,
      r * 0.1,
      b[0],
      b[1],
      r * 1.2,
    )
    gb.addColorStop(0, '#fff2a8')
    gb.addColorStop(0.5, '#f2b636')
    gb.addColorStop(1, '#9a6b12')
    g.fillStyle = gb
    g.beginPath()
    g.moveTo(b[0] - r * 0.55, b[1] - r * 0.9)
    g.quadraticCurveTo(b[0], b[1] - r * 1.4, b[0] + r * 0.55, b[1] - r * 0.9)
    g.lineTo(b[0] + r * 1.05, b[1] + r * 0.6)
    g.lineTo(b[0] - r * 1.05, b[1] + r * 0.6)
    g.closePath()
    g.fill()
    g.fillStyle = '#7a5410'
    g.beginPath()
    g.arc(b[0] + sw * r * 0.36, b[1] + r * 0.75, r * 0.28, 0, 7)
    g.fill()
    // Ring waves.
    g.strokeStyle = 'rgba(242,182,54,.8)'
    g.lineWidth = Math.max(1.2, 0.35 * k)
    for (const s of [1, 1.6]) {
      g.beginPath()
      g.arc(b[0], b[1], r * (1.5 + s * 0.6), -0.9, 0.9)
      g.stroke()
    }
  }
}

// ------------------------------------------------------ instruction pictures

/** The pictures on the Level 3 instruction page. */
export type L3Example =
  | 'speed'
  | 'slow'
  | 'truck'
  | 'bike'
  | 'phone'
  | 'nohelmet'
  | 'fire'

const PERSON = {shirt: '#f2c230', hair: '#4a2c1a', skin: '#e5a882'}

/**
 * Draws one Level 3 example into a small canvas, with the game's own
 * drawing code. av: the Snoovatar to show.
 */
export function drawExample3(
  cv: HTMLCanvasElement,
  kind: L3Example,
  av: Avatar | null,
): void {
  const r = cv.getBoundingClientRect()
  const W = Math.max(60, r.width)
  const H = Math.max(50, r.height)
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  cv.width = Math.round(W * dpr)
  cv.height = Math.round(H * dpr)
  const g = cv.getContext('2d')
  if (!g) return
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const hv = new HighwayView(g, W, H)
  hv.avs = av ? [av] : []
  hv.t = 0.05
  hv.vx = W / 2
  // Camera: vehicle width (world), distance y, bottom of the vehicle on screen.
  const cam = (vw: number, y: number, part: number, bottom = 0.95): void => {
    hv.f = (part * W * y) / vw
    hv.vy = H * bottom - (hv.f * 50) / y
  }
  const car = (y: number, c: Partial<L2Car>): void => {
    hv.softShadow(3, y - 2, 37, y + 48)
    hv.car({
      lane: 1,
      x: 20,
      y,
      av,
      col: '#e84a2e',
      plate: 'KRT-512',
      phone: false,
      belt: true,
      ...PERSON,
      ...c,
    })
  }
  if (kind === 'speed' || kind === 'slow' || kind === 'phone') {
    const y = 70
    // The car from the sheet: a little wider view for the phone, so the
    // bubble above the roof shows.
    const tall = carsReady() && kind === 'phone' ? 1.15 : 1
    cam(30 * tall, y, kind === 'phone' ? 0.5 : 0.55, 0.97)
    hv.drawStatic()
    const sp = kind === 'speed'
    car(y, {
      col: sp ? '#e84a2e' : kind === 'phone' ? '#27c26c' : '#2f6fe0',
      plate: sp ? 'KRT-512' : kind === 'phone' ? 'GJT-771' : 'BLU-777',
      phone: kind === 'phone',
    })
    const kmh = sp ? 97 : kind === 'phone' ? 71 : 72
    hv.roundel(20, y + 26, kind === 'phone' ? 52 : 44, kmh, sp)
    return
  }
  if (kind === 'truck') {
    const y = 70
    cam(36, y, 0.54, 0.97)
    hv.drawStatic()
    hv.softShadow(1, y - 2, 39, y + 82)
    hv.truck({x: 20, y, plate: 'TRK-440', av, phone: false, belt: true})
    hv.roundel(20, y + 20, 54, 47, true)
    return
  }
  if (kind === 'bike' || kind === 'nohelmet') {
    const y = 56
    cam(20, y, 0.3, 0.97)
    hv.drawStatic()
    hv.softShadow(15, y, 25, y + 36)
    hv.scooter({
      lane: 1,
      x: 20,
      y,
      av,
      plate: 'BKE-315',
      helmet: kind === 'bike',
    })
    hv.roundel(20, y + 22, 50, kind === 'bike' ? 54 : 52, false)
    return
  }
  // Fire engine in the middle lane, the cars moved to the side lanes.
  hv.f = W * 1.05
  hv.vy = H * 0.96 - (hv.f * 50) / 150
  hv.drawStatic()
  const fire = {x: 20, y: 250}
  hv.softShadow(1, fire.y - 2, 39, fire.y + 94)
  hv.fireEngine({...fire, plate: 'FIR-101', av})
  hv.roundel(20, fire.y + 20, 52, 104, false)
  const cars: [number, number, string, number][] = [
    [L3_LANES[0] - 6, 190, '#2f6fe0', 64],
    [L3_LANES[2] + 6, 170, '#27c26c', 58],
  ]
  for (const [x, y, col, kmh] of cars) {
    hv.softShadow(x - 17, y - 2, x + 17, y + 48)
    hv.car({
      lane: 1,
      x,
      y,
      av,
      col,
      plate: 'SDE-606',
      phone: false,
      belt: true,
      ...PERSON,
    })
    hv.roundel(x, y + 26, 44, kmh, false)
  }
}
