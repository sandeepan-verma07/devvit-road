/**
 * Level 2 view: the player stands in the middle lane and looks straight
 * ahead. Traffic comes toward the camera on 3 lanes: 1 lane on each side.
 * The picture is symmetric about the middle lane.
 *
 * World: x to the right, y away from the camera, z up. The camera is at eye
 * height and does not tilt, so buildings stay upright.
 *
 * Same style as Level 1: rounded boxes, Level 1 colours and soft shading,
 * soft shadows. Drivers and scooter riders are Snoovatars, as in Level 1.
 */

import {type Avatar, makeAvatar} from './avatar.ts'
import {carsReady, drawFrontCar, FRONT_AR, FRONT_W} from './cars.ts'

export {makeAvatar}

type Pt = readonly [number, number]
/** Screen box: min x, min y, max x, max y. */
export type BB = [number, number, number, number]
type V3 = readonly [number, number, number]

/** Lane centres. Lane 0 is on the player's left. */
export const L2_LANES = [-14, 20, 54] as const
/** Front bumpers stop here on red. The line shows the light colour. */
export const L2_STOP = 170
const ROAD_L = -31
const ROAD_R = 71
const WALK = 34
/** Lawn between the footpath and the buildings. */
const LAWN = 52
/** Buildings start this far from the road edge. */
const SETBACK = WALK + LAWN + 3
export const CAM: V3 = [20, 0, 50]

const TOWER_COLS = [
  '#45378d',
  '#28c313',
  '#f5ae53',
  '#ada3db',
  '#01a394',
  '#ea5a19',
]

function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

function rgb(hex: string, f: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  const ch = (x: number): number =>
    Math.max(0, Math.min(255, Math.round(x * f)))
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`
}

/** Rounded rectangle footprint, counter-clockwise seen from above. */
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

/** A vehicle or a driver for the scene. */
export type L2Car = {
  lane: 0 | 1 | 2
  /** Centre x. Default: the lane centre. Moves during a lane change. */
  x?: number
  /** Snoovatar driver. Undefined: picked by lane (the still). */
  av?: Avatar | null
  /** Distance of the front bumper from the camera. */
  y: number
  col: string
  plate: string
  /** Driver holds a phone to the ear. */
  phone: boolean
  /** Driver wears a seatbelt. */
  belt: boolean
  shirt: string
  hair: string
  skin: string
}

export type L2Scene = {
  /** Snoovatars for drivers and riders. Empty: our own drawn people. */
  avatars: Avatar[]
  cars: L2Car[]
  scooter: L2Bike
  ambulance: L2Amb | null
}

export type L2Bike = {
  lane: 0 | 1 | 2
  x?: number
  av?: Avatar | null
  y: number
  plate: string
  helmet: boolean
}

export type L2Amb = {lane: 0 | 1 | 2; x?: number; y: number}

/** The still from the Level 2 brief. */
export const L2_STILL: L2Scene = {
  avatars: [],
  cars: [
    {
      lane: 0,
      y: 74,
      col: '#e84a2e',
      plate: 'RED-888',
      phone: true,
      belt: true,
      shirt: '#f2c230',
      hair: '#4a2c1a',
      skin: '#e5a882',
    },
    {
      lane: 2,
      y: 74,
      col: '#2f6fe0',
      plate: 'BLU-777',
      phone: false,
      belt: false,
      shirt: '#3cb371',
      hair: '#1f2430',
      skin: '#c68a5e',
    },
  ],
  scooter: {lane: 1, y: 92, plate: 'WHT-123', helmet: true},
  ambulance: null,
}

export class FrontView {
  /** The context to draw on. The game swaps it for the cached city. */
  g: CanvasRenderingContext2D
  W: number
  H: number
  /** Focal length, in pixels. */
  f: number
  /** Vanishing point: centre of the picture, half way down. */
  vx: number
  vy: number
  /** While set, every drawn shape grows this box (the tap area). */
  acc: BB | null = null
  /** Width of a sprite car, in world units (the lanes are 34 apart). */
  carW = FRONT_W

  /**
   * Where a car is drawn across the road. The outer lanes' centres sit
   * 1.4 units nearer the road edge than the middle of the painted lane,
   * so a sprite car moves in by that much: it stays between the lines.
   */
  laneX(x: number): number {
    return x + (20 - x) * 0.04
  }
  /** Time, for blinking lights. */
  t = 0
  /** Snoovatars of this frame. */
  avs: Avatar[] = []

  /** Soft round shadow on the road, 3 layers, as in Level 1. */
  softShadow(x0: number, y0: number, x1: number, y1: number): void {
    for (const [e, al] of [
      [3.5, 0.06],
      [1.8, 0.07],
      [0.3, 0.09],
    ] as const)
      this.poly(
        rrect(x0 - e + 1.5, y0 - e + 2, x1 + e + 1.5, y1 + e + 2, 4 + e).map(
          p => this.P(p[0], p[1], 0.06),
        ),
        `rgba(20,28,40,${al})`,
        false,
      )
  }

  constructor(g: CanvasRenderingContext2D, W: number, H: number) {
    this.g = g
    this.W = W
    this.H = H
    this.f = 1
    this.vx = 0
    this.vy = 0
    this.resize(W, H)
  }

  /**
   * Portrait: fit the width. Landscape (desktop): fit the height, a little
   * closer, so the vehicles at the checkpoint stay big enough to read.
   */
  resize(W: number, H: number): void {
    this.W = W
    this.H = H
    this.f = Math.min(W * 0.74, H * 0.58)
    this.vx = W * 0.5
    this.vy = H * 0.5
  }

  /** Grows the tap box by a screen point. */
  grow(x: number, y: number): void {
    const a = this.acc
    if (!a) return
    a[0] = Math.min(a[0], x)
    a[1] = Math.min(a[1], y)
    a[2] = Math.max(a[2], x)
    a[3] = Math.max(a[3], y)
  }

  P(x: number, y: number, z: number): Pt {
    const d = Math.max(0.5, y - CAM[1])
    return [
      this.vx + (this.f * (x - CAM[0])) / d,
      this.vy - (this.f * (z - CAM[2])) / d,
    ]
  }

  /** Pixels per world unit at distance y. */
  k(y: number): number {
    return this.f / Math.max(0.5, y - CAM[1])
  }

  poly(p: readonly Pt[], c: string | CanvasGradient, seam = true): void {
    const g = this.g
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
    if (this.acc) for (const q of p) this.grow(q[0], q[1])
    if (seam) {
      g.strokeStyle = c
      g.lineWidth = 0.7
      g.lineJoin = 'round'
      g.stroke()
    }
  }

  /** Flat quad on the ground (or at height z). */
  gq(x0: number, y0: number, x1: number, y1: number, c: string, z = 0): void {
    this.poly(
      [
        this.P(x0, y0, z),
        this.P(x1, y0, z),
        this.P(x1, y1, z),
        this.P(x0, y1, z),
      ],
      c,
    )
  }

  /**
   * A prism or frustum from a bottom and a top footprint (same count, same
   * turn order). Only faces that look at the camera are drawn.
   */
  solid(
    B: readonly Pt[],
    T: readonly Pt[],
    z0: number,
    z1: number,
    col: string,
    grad = false,
  ): void {
    const n = B.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const bi = B[i] as Pt
      const bj = B[j] as Pt
      const ti = T[i] as Pt
      const tj = T[j] as Pt
      const e: V3 = [bj[0] - bi[0], bj[1] - bi[1], 0]
      const u: V3 = [ti[0] - bi[0], ti[1] - bi[1], z1 - z0]
      const nx = e[1] * u[2] - e[2] * u[1]
      const ny = e[2] * u[0] - e[0] * u[2]
      const nz = e[0] * u[1] - e[1] * u[0]
      const toCam =
        nx * (CAM[0] - bi[0]) + ny * (CAM[1] - bi[1]) + nz * (CAM[2] - z0)
      if (toCam <= 0) continue
      // Level 1 light: soft, from the camera side.
      const nn = norm([nx, ny, nz])
      const k = 0.76 + 0.12 * Math.max(0, -nn[1]) + 0.04 * nn[2]
      const face = [
        this.P(tj[0], tj[1], z1),
        this.P(ti[0], ti[1], z1),
        this.P(bi[0], bi[1], z0),
        this.P(bj[0], bj[1], z0),
      ]
      if (grad) {
        const a = face[2] as Pt
        const b = face[1] as Pt
        const gr = this.g.createLinearGradient(a[0], a[1], b[0], b[1])
        gr.addColorStop(0, rgb(col, k * 0.8))
        gr.addColorStop(1, rgb(col, Math.min(1.2, k * 1.1)))
        this.poly(face, gr)
      } else this.poly(face, rgb(col, k))
    }
    if (CAM[2] > z1)
      this.poly(
        T.map(p => this.P(p[0], p[1], z1)),
        rgb(col, 1.1),
      )
    if (CAM[2] < z0)
      this.poly(
        B.map(p => this.P(p[0], p[1], z0)),
        rgb(col, 0.6),
      )
  }

  box(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z0: number,
    z1: number,
    col: string,
    grad = false,
  ): void {
    const q: Pt[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]
    this.solid(q, q, z0, z1, col, grad)
  }

  /** Rounded box. inset makes the top smaller, for a soft look. */
  rbox(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z0: number,
    z1: number,
    r: number,
    col: string,
    inset = 0,
  ): void {
    this.solid(
      rrect(x0, y0, x1, y1, r),
      rrect(x0 + inset, y0 + inset, x1 - inset, y1 - inset, r - inset),
      z0,
      z1,
      col,
    )
  }

  ball(x: number, y: number, z: number, r: number, col: string): void {
    const g = this.g
    const c = this.P(x, y, z)
    const R = r * this.k(y)
    const gr = g.createRadialGradient(
      c[0] - R * 0.35,
      c[1] - R * 0.4,
      R * 0.08,
      c[0],
      c[1],
      R,
    )
    gr.addColorStop(0, rgb(col, 1.28))
    gr.addColorStop(0.55, rgb(col, 1))
    gr.addColorStop(1, rgb(col, 0.66))
    g.fillStyle = gr
    g.beginPath()
    g.arc(c[0], c[1], R, 0, 7)
    g.fill()
  }

  glow(x: number, y: number, z: number, r: number, col: string): void {
    const g = this.g
    const c = this.P(x, y, z)
    const R = r * this.k(y)
    const gr = g.createRadialGradient(c[0], c[1], 0, c[0], c[1], R)
    gr.addColorStop(0, col)
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.beginPath()
    g.arc(c[0], c[1], R, 0, 7)
    g.fill()
  }

  /** Point on the front face (the face at y, looking at the camera). */
  front(x: number, y: number, z: number): Pt {
    return this.P(x, y, z)
  }

  // --------------------------------------------------------------- scene

  /** The still: city, then the vehicles. */
  draw(s: L2Scene): void {
    this.avs = s.avatars
    this.drawStatic()
    const amb = s.ambulance
    const items: [number, () => void][] = []
    for (const c of s.cars) {
      const x = this.laneX(c.x ?? L2_LANES[c.lane])
      const hw = this.carW / 2 + 1.5
      this.softShadow(x - hw, c.y - 2, x + hw, c.y + 48)
      items.push([c.y, () => this.car(c)])
    }
    {
      const x = s.scooter.x ?? L2_LANES[s.scooter.lane]
      this.softShadow(x - 5, s.scooter.y, x + 5, s.scooter.y + 36)
      items.push([s.scooter.y, () => this.scooter(s.scooter)])
    }
    if (amb) {
      const x = amb.x ?? L2_LANES[amb.lane]
      this.softShadow(x - 16, amb.y - 2, x + 16, amb.y + 58)
      items.push([amb.y, () => this.ambulance(amb)])
    }
    items.sort((a, b) => b[0] - a[0])
    for (const [, d] of items) d()
  }

  /** Everything that does not move: sky, road, lawns, city. Cache it. */
  drawStatic(): void {
    this.sky()
    this.ground()
    const items: [number, () => void][] = []
    for (const b of TOWERS) items.push([b.y0, () => this.tower(b)])
    for (let y = 150; y < 1400; y += 150) {
      items.push([y, () => this.lamp(ROAD_L - 26, y, 1)])
      items.push([y, () => this.lamp(ROAD_R + 26, y, -1)])
    }
    for (const y of [225, 525]) {
      items.push([y, () => this.bench(ROAD_L - 24, y, 1)])
      items.push([y, () => this.bench(ROAD_R + 24, y, -1)])
    }
    for (const [x, y] of BUSHES) items.push([y, () => this.bush(x, y)])
    for (const [x, y, r] of TREES) items.push([y, () => this.tree(x, y, r)])
    for (const [x, y, c] of FLOWERS) items.push([y, () => this.flower(x, y, c)])
    items.sort((a, b) => b[0] - a[0])
    for (const [, d] of items) d()
  }

  /** The stop line across the road, in the light colour (white on green). */
  stopLine(col: string): void {
    this.gq(ROAD_L + 3, L2_STOP - 2, ROAD_R - 3, L2_STOP + 2, col, 0.05)
  }

  sky(): void {
    const g = this.g
    const gr = g.createLinearGradient(0, 0, 0, this.vy)
    gr.addColorStop(0, '#7cc4ef')
    gr.addColorStop(1, '#cfeaf8')
    g.fillStyle = gr
    g.fillRect(0, 0, this.W, this.vy + 2)
    // A few soft clouds.
    const W = this.W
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
    g.fillStyle = '#d8d1bf'
    g.fillRect(0, this.vy, this.W, this.H - this.vy)
  }

  ground(): void {
    const far = 20000
    const near = 6
    // Plaza under the buildings, lawns (Level 1 stripes), footpaths with a
    // raised curb, the road and its lines.
    const LL = ROAD_L - WALK
    const RR = ROAD_R + WALK
    this.gq(LL - 900, near, LL - LAWN, far, '#d6cebe')
    this.gq(RR + LAWN, near, RR + 900, far, '#d6cebe')
    for (let y = near, i = 0; y < 3000; y += 30, i++) {
      const c = i % 2 ? '#0c8a10' : '#0d9c11'
      this.gq(LL - LAWN, y, LL, y + 30, c)
      this.gq(RR, y, RR + LAWN, y + 30, c)
    }
    this.gq(LL - LAWN, 3000, LL, far, '#0d9c11')
    this.gq(RR, 3000, RR + LAWN, far, '#0d9c11')
    this.gq(ROAD_L, near, ROAD_R, far, '#4a4f5d')
    // Curb faces (they look at the road).
    this.poly(
      [
        this.P(ROAD_L, near, 1.6),
        this.P(ROAD_L, far, 1.6),
        this.P(ROAD_L, far, 0),
        this.P(ROAD_L, near, 0),
      ],
      '#b8af9b',
    )
    this.poly(
      [
        this.P(ROAD_R, far, 1.6),
        this.P(ROAD_R, near, 1.6),
        this.P(ROAD_R, near, 0),
        this.P(ROAD_R, far, 0),
      ],
      '#c2b9a6',
    )
    // Footpath tops at curb height, with tile joints.
    this.gq(LL, near, ROAD_L, far, '#d8d1bf', 1.6)
    this.gq(ROAD_R, near, RR, far, '#d8d1bf', 1.6)
    for (let y = 18; y < 1600; y += 18) {
      this.gq(LL, y, ROAD_L - 0.6, y + 0.7, '#c9c1ad', 1.62)
      this.gq(ROAD_R + 0.6, y, RR, y + 0.7, '#c9c1ad', 1.62)
    }
    // Lawn edge stones.
    this.gq(LL - 1.2, near, LL, far, '#c2b9a6', 1.65)
    this.gq(RR, near, RR + 1.2, far, '#c2b9a6', 1.65)
    this.gq(ROAD_L - 2.2, near, ROAD_L, far, '#c2b9a6', 1.64)
    this.gq(ROAD_R, near, ROAD_R + 2.2, far, '#c2b9a6', 1.64)
    // Yellow edge lines.
    this.gq(ROAD_L + 2, near, ROAD_L + 3.4, far, '#f2c230', 0.05)
    this.gq(ROAD_R - 3.4, near, ROAD_R - 2, far, '#f2c230', 0.05)
    // White dashed lane lines.
    for (const x of [3, 37])
      for (let y = 14; y < far; y += 26)
        this.gq(x - 0.7, y, x + 0.7, y + 13, '#f1f1ec', 0.05)
  }

  tower(b: Tower): void {
    if (b.kind === 'shop') {
      this.shop(b)
      return
    }
    this.box(b.x0, b.y0, b.x1, b.y1, 0, b.h, b.c, true)
    const win = (lit: number): string =>
      lit < 3 ? '#ffd27a' : lit < 7 ? rgb(b.c, 1.35) : rgb(b.c, 0.68)
    // Windows on the face that looks at the road.
    const left = b.x1 < 0
    const fx = left ? b.x1 + 0.3 : b.x0 - 0.3
    for (let z = 14, r = 0; z < b.h - 10; z += 15, r++)
      for (let y = b.y0 + 7, j = 0; y < b.y1 - 9; y += 16, j++)
        this.poly(
          [
            this.P(fx, y, z),
            this.P(fx, y + 10, z),
            this.P(fx, y + 10, z + 9),
            this.P(fx, y, z + 9),
          ],
          win((r * 5 + j * 7 + b.i * 3) % 11),
          false,
        )
    // Windows on the face that looks at the camera.
    for (let z = 14, r = 0; z < b.h - 10; z += 15, r++)
      for (let x = b.x0 + 7, j = 0; x < b.x1 - 11; x += 16, j++)
        this.poly(
          [
            this.P(x, b.y0 - 0.3, z),
            this.P(x + 10, b.y0 - 0.3, z),
            this.P(x + 10, b.y0 - 0.3, z + 9),
            this.P(x, b.y0 - 0.3, z + 9),
          ],
          win((r * 7 + j * 3 + b.i * 5) % 11),
          false,
        )
  }

  /**
   * A low shop: big glass front, a striped awning and a sign band on the
   * side that looks at the road. A small roof unit on top.
   */
  shop(b: Tower): void {
    this.box(b.x0, b.y0, b.x1, b.y1, 0, b.h, b.c, true)
    const left = b.x1 < CAM[0]
    const fx = left ? b.x1 : b.x0
    const out = left ? 1 : -1
    const y0 = b.y0 + 4
    const y1 = b.y1 - 4
    // Glass front.
    const q = [
      this.P(fx + out * 0.3, y0, 15),
      this.P(fx + out * 0.3, y1, 15),
      this.P(fx + out * 0.3, y1, 2),
      this.P(fx + out * 0.3, y0, 2),
    ]
    const a = q[0] as Pt
    const c = q[3] as Pt
    const gr = this.g.createLinearGradient(a[0], a[1], c[0], c[1])
    gr.addColorStop(0, '#cfeefe')
    gr.addColorStop(1, '#7fbfe6')
    this.poly(q, gr)
    // Door.
    const dm = (y0 + y1) / 2
    this.poly(
      [
        this.P(fx + out * 0.4, dm - 4, 12),
        this.P(fx + out * 0.4, dm + 4, 12),
        this.P(fx + out * 0.4, dm + 4, 0.5),
        this.P(fx + out * 0.4, dm - 4, 0.5),
      ],
      rgb(b.c, 0.7),
    )
    // Sign band and a striped awning that sticks out toward the road.
    this.poly(
      [
        this.P(fx + out * 0.3, y0, b.h - 2),
        this.P(fx + out * 0.3, y1, b.h - 2),
        this.P(fx + out * 0.3, y1, b.h - 8),
        this.P(fx + out * 0.3, y0, b.h - 8),
      ],
      '#f4f1ea',
    )
    const ax = fx + out * 5
    const stripe = b.aw ?? '#e63946'
    const n = Math.max(4, Math.round((y1 - y0) / 6))
    for (let i = 0; i < n; i++) {
      const ya = y0 + ((y1 - y0) * i) / n
      const yb = y0 + ((y1 - y0) * (i + 1)) / n
      this.poly(
        [
          this.P(fx, ya, 19),
          this.P(fx, yb, 19),
          this.P(ax, yb, 15.5),
          this.P(ax, ya, 15.5),
        ],
        i % 2 ? '#fbf7ee' : stripe,
      )
    }
    if (b.h < CAM[2] - 4)
      this.box(
        (b.x0 + b.x1) / 2 - 6,
        b.y0 + 10,
        (b.x0 + b.x1) / 2 + 6,
        b.y0 + 22,
        b.h,
        b.h + 5,
        '#d9dde6',
      )
  }

  /** Low-poly cone tree, as on the Level 1 lawn: a light and a dark half. */
  tree(x: number, y: number, r: number): void {
    const g = this.g
    const b = this.P(x, y, 0)
    const k = this.k(y)
    const h = (16 + r * 14) * k
    const w = (5 + r * 3) * k
    g.fillStyle = 'rgba(0,40,5,.3)'
    g.beginPath()
    g.ellipse(b[0] + w * 0.3, b[1] + w * 0.15, w * 1.2, w * 0.35, 0, 0, 7)
    g.fill()
    g.fillStyle = '#1aa424'
    g.beginPath()
    g.moveTo(b[0] - w, b[1])
    g.lineTo(b[0], b[1] - h)
    g.lineTo(b[0], b[1] + w * 0.2)
    g.closePath()
    g.fill()
    g.fillStyle = '#0b6a10'
    g.beginPath()
    g.moveTo(b[0] + w, b[1])
    g.lineTo(b[0], b[1] - h)
    g.lineTo(b[0], b[1] + w * 0.2)
    g.closePath()
    g.fill()
  }

  /** Small flower, as on the Level 1 lawn. */
  flower(x: number, y: number, c: string): void {
    const g = this.g
    const k = this.k(y)
    const b = this.P(x, y, 0)
    const top = this.P(x, y, 5)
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

  lamp(x: number, y: number, toRoad: number): void {
    this.box(x - 1.4, y - 1.4, x + 1.4, y + 1.4, 0, 62, '#3d4350')
    this.box(
      Math.min(x, x + toRoad * 12),
      y - 1,
      Math.max(x, x + toRoad * 12),
      y + 1,
      60,
      62,
      '#3d4350',
    )
    const hx = x + toRoad * 12
    this.box(hx - 3.5, y - 2.5, hx + 3.5, y + 2.5, 57, 60, '#fff1a8')
  }

  bench(x: number, y: number, toRoad: number): void {
    const bx = x - toRoad * 2
    this.box(x - 3, y - 10, x + 3, y + 10, 4, 6, '#70563d')
    this.box(bx - 1, y - 10, bx + 1, y + 10, 6, 12, '#70563d')
    this.box(x - 2, y - 9, x + 2, y - 7, 0, 4, '#444444')
    this.box(x - 2, y + 7, x + 2, y + 9, 0, 4, '#444444')
  }

  bush(x: number, y: number): void {
    const out = x < CAM[0] ? -1 : 1
    this.ball(x, y, 5, 6, '#2fb83a')
    this.ball(x + out * 4, y + 3, 4, 4.5, '#28a332')
  }

  /** Wheel seen from the front: a rounded dark block. */
  tyre(x: number, y: number, r: number, w: number): void {
    this.rbox(x - w / 2, y - r, x + w / 2, y + r, 0, r * 2, r * 0.9, '#1f2329')
  }

  /** Thin scooter tyre seen from the front: a dark capsule with a tread. */
  thinTyre(x: number, y: number, r: number, w: number): void {
    const a = this.P(x - w / 2, y - r * 0.8, r * 2)
    const b = this.P(x + w / 2, y - r * 0.8, 0)
    const ww = b[0] - a[0]
    this.rr(a[0], a[1], ww, b[1] - a[1], ww / 2, '#1f2329')
    this.rr(
      a[0] + ww * 0.42,
      a[1] + ww * 0.3,
      ww * 0.16,
      b[1] - a[1] - ww * 0.6,
      ww * 0.08,
      '#3a404b',
    )
  }

  car(c: L2Car): void {
    // The car from Sandeepan's car sheet (as in Level 1), once loaded.
    if (carsReady() && this.spriteCar(c)) return
    const cx = c.x ?? L2_LANES[c.lane]
    const w = 15
    const y = c.y
    const n = 46
    for (const sx of [-1, 1]) {
      this.tyre(cx + sx * (w - 2.5), y + n - 9, 4.4, 4.4)
      this.tyre(cx + sx * (w - 2.5), y + 9, 4.4, 4.4)
    }
    // Body, then the white cabin with a sloped windscreen.
    this.rbox(cx - w, y, cx + w, y + n, 3, 12, 5, c.col, 0.8)
    const B: Pt[] = rrect(cx - w + 1.4, y + 11, cx + w - 1.4, y + 38, 3)
    const T: Pt[] = rrect(cx - w + 3, y + 19, cx + w - 3, y + 36, 2.5)
    this.solid(B, T, 12, 26, '#f7f7f4')
    // Bumper, grille, lights, plate.
    this.rbox(cx - w - 0.4, y - 1, cx + w + 0.4, y + 4, 1.4, 5, 1.6, '#d5d8de')
    this.rbox(cx - 7.5, y - 0.6, cx + 7.5, y + 2, 6, 9.6, 1.2, '#2b303a')
    for (let i = 0; i < 4; i++) {
      const z = 6.8 + i * 0.75
      this.gqV(cx - 6.5, cx + 6.5, y - 0.7, z, z + 0.25, '#4a5160')
    }
    for (const sx of [-1, 1]) {
      const x0 = cx + sx * (w - 1.5)
      const x1 = cx + sx * (w - 7)
      this.rbox(
        Math.min(x0, x1),
        y - 0.6,
        Math.max(x0, x1),
        y + 2,
        7,
        10,
        1.2,
        '#fff4c4',
      )
      this.glow((x0 + x1) / 2, y - 1, 8.5, 7, 'rgba(255,240,190,.5)')
    }
    this.plate(cx, y - 1.1, 2, 5.4, 7.2, c.plate)
    // Side mirrors.
    for (const sx of [-1, 1])
      this.rbox(
        cx + sx * (w + 0.2) - (sx < 0 ? 3 : 0),
        y + 12,
        cx + sx * (w + 0.2) + (sx > 0 ? 3 : 0),
        y + 14,
        13,
        16,
        1,
        c.col,
      )
    this.driverView(c, cx, w, y)
    if (c.phone) this.phoneBadge(cx, y)
  }

  /**
   * The car from the car sheet, front view (the Level 1 car). The driver
   * is drawn into its windscreen; the Snoovatar keeps the size it has in
   * the drawn car. Returns false if the sprite is not loaded.
   */
  spriteCar(c: L2Car): boolean {
    const cx = this.laneX(c.x ?? L2_LANES[c.lane])
    const y = c.y
    // The front tyres touch the road 9 units behind the bumper.
    const base = this.P(cx, y + 9, 0)
    const d = drawFrontCar(
      this.g,
      c.col,
      base[0],
      base[1],
      this.carW * this.k(y + 9),
    )
    if (!d) return false
    this.grow(d.bb[0], d.bb[1])
    this.grow(d.bb[2], d.bb[3])
    const [tl, tr, br, bl] = d.ws
    const at = (u: number, v: number): Pt => {
      const tx = tl[0] + (tr[0] - tl[0]) * u
      const ty = tl[1] + (tr[1] - tl[1]) * u
      const bx = bl[0] + (br[0] - bl[0]) * u
      const by = bl[1] + (br[1] - bl[1]) * u
      return [tx + (bx - tx) * v, ty + (by - ty) * v]
    }
    // The drawn car's windscreen height on screen: the Snoovatar size.
    const oldH = this.P(cx, y + 11, 12)[1] - this.P(cx, y + 19, 26)[1]
    const newH = (bl[1] + br[1] - tl[1] - tr[1]) / 2
    // Up to 1.15: the face, the shoulders and the seatbelt all fit.
    const size = Math.min(1.15, Math.max(1, oldH / Math.max(1, newH)))
    this.cabin(c, at, this.k(y + 16), size)
    this.flatPlate(d.plate[0], d.plate[1], d.plateH, c.plate)
    if (c.phone) this.phoneBadge(cx, y, d.bb[1])
    return true
  }

  /** A flat number plate on the sprite's bumper (screen px). */
  flatPlate(x: number, y: number, h: number, txt: string): void {
    // Too small to read (far away): no plate.
    if (h < 3) return
    const g = this.g
    const w = h * 3.6
    this.rr(x - w / 2, y - h / 2, w, h, h * 0.12, '#1d2430')
    const i = Math.max(0.6, h * 0.08)
    this.rr(
      x - w / 2 + i,
      y - h / 2 + i,
      w - 2 * i,
      h - 2 * i,
      h * 0.1,
      '#fbfbf6',
    )
    g.fillStyle = '#141820'
    g.font = `800 ${h * 0.66}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(txt, x, y + h * 0.04, w - 2.5 * i)
  }

  /**
   * A pulsing bubble with a phone above the car roof: the signal that the
   * driver is on the phone. roofY: the screen y of the roof top, when the
   * car is a sprite (the bubble stays above it).
   */
  phoneBadge(x: number, y: number, roofY?: number): void {
    const g = this.g
    const k = this.k(y + 26)
    const R = 4.6 * k
    const w = this.P(x, y + 26, 36)
    // Above the sprite's roof: the bubble's tail ends just over it.
    const c: Pt =
      roofY === undefined ? w : [w[0], Math.min(w[1], roofY - R * 1.6)]
    const p = Math.sin(this.t * 7)
    // Pulsing ring.
    g.strokeStyle = `rgba(92,200,255,${(0.55 + 0.35 * p).toFixed(2)})`
    g.lineWidth = Math.max(1.5, 0.55 * k)
    g.beginPath()
    g.arc(c[0], c[1], R * (1.3 + 0.12 * p), 0, 7)
    g.stroke()
    // White bubble with a tail toward the car.
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.moveTo(c[0] - R * 0.35, c[1] + R * 0.8)
    g.lineTo(c[0], c[1] + R * 1.45)
    g.lineTo(c[0] + R * 0.35, c[1] + R * 0.8)
    g.closePath()
    g.fill()
    g.beginPath()
    g.arc(c[0], c[1], R, 0, 7)
    g.fill()
    g.strokeStyle = '#2f6fe0'
    g.lineWidth = Math.max(1.2, 0.4 * k)
    g.stroke()
    // Phone inside: dark case, blue screen.
    this.rr(
      c[0] - R * 0.32,
      c[1] - R * 0.58,
      R * 0.64,
      R * 1.16,
      R * 0.12,
      '#14171d',
    )
    this.rr(
      c[0] - R * 0.24,
      c[1] - R * 0.46,
      R * 0.48,
      R * 0.86,
      R * 0.07,
      '#5cc8ff',
    )
    this.grow(c[0] - R * 1.4, c[1] - R * 1.4)
    this.grow(c[0] + R * 1.4, c[1] + R * 1.5)
  }

  /** Thin vertical strip on a front face (grille slats). */
  gqV(
    x0: number,
    x1: number,
    y: number,
    z0: number,
    z1: number,
    col: string,
  ): void {
    this.poly(
      [
        this.P(x0, y, z1),
        this.P(x1, y, z1),
        this.P(x1, y, z0),
        this.P(x0, y, z0),
      ],
      col,
      false,
    )
  }

  /** A big, readable number plate on a front face at y. */
  plate(
    cx: number,
    y: number,
    z0: number,
    z1: number,
    hw: number,
    txt: string,
  ): void {
    const g = this.g
    const q = [
      this.P(cx - hw, y, z1),
      this.P(cx + hw, y, z1),
      this.P(cx + hw, y, z0),
      this.P(cx - hw, y, z0),
    ]
    this.poly(q, '#1d2430')
    const k = this.k(y)
    const i = 0.35
    this.poly(
      [
        this.P(cx - hw + i, y - 0.05, z1 - i),
        this.P(cx + hw - i, y - 0.05, z1 - i),
        this.P(cx + hw - i, y - 0.05, z0 + i),
        this.P(cx - hw + i, y - 0.05, z0 + i),
      ],
      '#fbfbf6',
    )
    const c = this.P(cx, y, (z0 + z1) / 2)
    g.fillStyle = '#141820'
    g.font = `800 ${(z1 - z0) * 0.68 * k}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(txt, c[0], c[1] + 0.04 * k, (hw * 2 - 1.2) * k)
  }

  /**
   * The driver behind the windscreen. Indian cars: the driver sits on the
   * car's right, which is the left side for the player.
   */
  driverView(c: L2Car, cx: number, w: number, y: number): void {
    // Windscreen face: bottom at (y + 11, z 12), top at (y + 19, z 26).
    const at = (u: number, v: number): Pt => {
      const xb0 = cx - w + 1.4
      const xb1 = cx + w - 1.4
      const xt0 = cx - w + 3
      const xt1 = cx + w - 3
      const xb = xb0 + (xb1 - xb0) * u
      const xt = xt0 + (xt1 - xt0) * u
      return this.P(
        xb + (xt - xb) * (1 - v),
        y + 11 + 8 * (1 - v),
        12 + 14 * (1 - v),
      )
    }
    this.cabin(c, at, this.k(y + 16), 1)
  }

  /**
   * Inside the windscreen: interior, seat, the driver (Snoovatar or our own
   * person), seatbelt, phone, glass shine. at(u, v) maps the windscreen:
   * u 0 to 1 left to right, v 0 at the top to 1 at the bottom. size: the
   * Snoovatar's size against this windscreen (1 = the drawn car's size).
   */
  cabin(
    c: L2Car,
    at: (u: number, v: number) => Pt,
    k: number,
    size: number,
  ): void {
    const g = this.g
    const q = [at(0.06, 0.07), at(0.94, 0.07), at(0.97, 0.9), at(0.03, 0.9)]
    // Dark interior.
    const tl = q[0] as Pt
    const bl = q[3] as Pt
    const gr = g.createLinearGradient(tl[0], tl[1], bl[0], bl[1])
    gr.addColorStop(0, '#1f2a40')
    gr.addColorStop(1, '#33415f')
    this.poly(q, gr, false)
    g.save()
    g.beginPath()
    for (const [i, p] of q.entries())
      i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])
    g.closePath()
    g.clip()
    // The driver sits on the car's left: the player's right. U mirrors
    // the windscreen, so u = 0 is the driver's door side.
    const U = (u: number, v: number): Pt => at(1 - u, v)
    // Empty passenger seat: a headrest and a seat back.
    const ps = U(0.72, 0.42)
    this.rr(ps[0] - 4.5 * k, ps[1] - 1 * k, 9 * k, 14 * k, 2 * k, '#4a5468')
    this.rr(
      ps[0] - 2.6 * k,
      ps[1] - 4.4 * k,
      5.2 * k,
      3.6 * k,
      1.4 * k,
      '#5a6478',
    )
    const av = c.av !== undefined ? c.av : this.avatarFor(c.lane)
    if (av) {
      this.avatarDriver(av, c, U, k, size)
      g.restore()
      this.shine(q, U, k)
      return
    }
    // Driver.
    const d = U(0.3, 0.56)
    const hx = d[0]
    const hy = d[1] - 3.2 * k
    // Seat back behind the driver.
    this.rr(hx - 5 * k, hy - 2 * k, 10 * k, 16 * k, 2 * k, '#4a5468')
    // Body: shoulders and chest.
    this.rr(hx - 6.2 * k, hy + 4.2 * k, 12.4 * k, 12 * k, 3 * k, c.shirt)
    this.rr(
      hx - 1.4 * k,
      hy + 3.2 * k,
      2.8 * k,
      2 * k,
      0.8 * k,
      rgb(c.skin.slice(0, 7), 0.92),
    )
    // Door side of the driver on screen: +1 right, -1 left.
    const sd = Math.sign(U(0, 0.5)[0] - U(1, 0.5)[0]) || 1
    if (c.belt)
      this.strap(
        [hx + sd * 5 * k, hy + 4.4 * k],
        [hx - sd * 4.6 * k, hy + 11.6 * k],
        1.2 * k,
      )
    // Head: rounded cube, hair cap, eyes, mouth.
    this.rr(hx - 3.6 * k, hy - 3.8 * k, 7.2 * k, 7.4 * k, 2.6 * k, c.skin)
    this.rr(hx - 3.8 * k, hy - 4.4 * k, 7.6 * k, 3 * k, 2.4 * k, c.hair)
    this.rr(hx - 3.9 * k, hy - 3.2 * k, 1.4 * k, 3.4 * k, 0.7 * k, c.hair)
    this.rr(hx + 2.5 * k, hy - 3.2 * k, 1.4 * k, 3.4 * k, 0.7 * k, c.hair)
    g.fillStyle = '#2a2320'
    for (const s of [-1.3, 1.3]) {
      g.beginPath()
      g.ellipse(hx + s * k, hy + 0.2 * k, 0.5 * k, 0.65 * k, 0, 0, 7)
      g.fill()
    }
    g.strokeStyle = '#7a3a2a'
    g.lineWidth = Math.max(1, 0.32 * k)
    g.lineCap = 'round'
    g.beginPath()
    if (c.phone) {
      // Talking: open mouth.
      g.fillStyle = '#7a3a2a'
      g.ellipse(hx + 0.2 * k, hy + 2.2 * k, 0.8 * k, 0.55 * k, 0, 0, 7)
      g.fill()
    } else {
      g.moveTo(hx - 0.7 * k, hy + 2 * k)
      g.quadraticCurveTo(hx, hy + 2.5 * k, hx + 0.7 * k, hy + 2 * k)
      g.stroke()
    }
    // Steering wheel in front of the driver, and the hands.
    const sw = U(0.3, 1.04)
    g.strokeStyle = '#1b1f26'
    g.lineWidth = 1.5 * k
    g.beginPath()
    g.ellipse(sw[0], sw[1] + 1 * k, 6 * k, 3 * k, 0, Math.PI, Math.PI * 2)
    g.stroke()
    this.dot(sw[0] + sd * 5 * k, sw[1] - 0.4 * k, 1.35 * k, c.skin)
    if (c.phone) this.phoneArm(hx, hy, k, c, -sd)
    else this.dot(sw[0] - sd * 5 * k, sw[1] - 0.4 * k, 1.35 * k, c.skin)
    g.restore()
    this.shine(q, U, k)
  }

  /** Glass shine on the passenger side, away from the driver. */
  shine(q: readonly Pt[], U: (u: number, v: number) => Pt, k: number): void {
    const g = this.g
    g.save()
    g.beginPath()
    for (const [i, p] of q.entries())
      i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])
    g.closePath()
    g.clip()
    const a = U(0.62, 0)
    const b = U(0.98, 1)
    const sx = Math.sign(U(1, 0)[0] - U(0, 0)[0]) || 1
    g.fillStyle = 'rgba(255,255,255,.16)'
    g.beginPath()
    g.moveTo(a[0], a[1])
    g.lineTo(a[0] + 5 * k * sx, a[1])
    g.lineTo(b[0], b[1])
    g.lineTo(b[0] - 5 * k * sx, b[1])
    g.closePath()
    g.fill()
    g.restore()
  }

  /** Snoovatar for a vehicle. A different one per lane when there are more. */
  avatarFor(lane: number): Avatar | null {
    const n = this.avs.length
    return n ? (this.avs[lane % n] ?? null) : null
  }

  /**
   * A Snoovatar in the driver seat: head and body, as in Level 1. The
   * seatbelt and the phone are drawn over it, so the rules stay clear.
   */
  avatarDriver(
    av: Avatar,
    c: L2Car,
    U: (u: number, v: number) => Pt,
    k: number,
    size = 1,
  ): void {
    const g = this.g
    // The avatar sits in the driver's half of the windscreen, a little
    // below the roof, so the whole head and face show. Belt and phone use
    // windscreen places, so they fit every avatar shape.
    const bot = U(0.33, 1)
    // H: windscreen height (the phone size uses it too).
    const H = bot[1] - U(0.33, 0.04)[1]
    // 20 % bigger than before (0.8 → 0.96): the head stays below the roof,
    // the chest goes under the dashboard.
    // A bigger avatar (sprite car) sits a little higher: the shoulders and
    // the seatbelt stay above the dashboard.
    const top0 = U(0.33, size > 1.05 ? 0.05 : 0.13)
    // size > 1: the sprite car's windscreen is smaller than the drawn
    // car's, so the Snoovatar is drawn bigger against it: same size on
    // screen as before. The face fills the windscreen, the chest goes under
    // the dashboard.
    const h0 = H * 0.96 * size
    let h = h0
    let top = top0
    if (size > 1.05) {
      // Sprite car: the Snoovatar is 12 % bigger. Its head top sits just
      // under the roof (v 0.04), so the face shows above the steering
      // wheel. hw: head width, as a part of the sprite height.
      h = h0 * 1.12
      const hw = (av.helm.rx / 0.52) * av.ar
      const headTop = Math.min(0.4, Math.max(0, av.helm.y - 0.2 * hw))
      const t = U(0.33, 0.04)
      top = [t[0], t[1] - headTop * h]
    }
    const w = h * av.ar
    const hx = av.helm.x > 0.3 && av.helm.x < 0.7 ? av.helm.x : 0.5
    g.drawImage(av.spr, top[0] - hx * w, top[1], w, h)
    // Seatbelt: a plain black strap from the door pillar, across the
    // chest (below the face), to the hip.
    if (c.belt)
      if (size > 1.05) {
        // Steep slant across the chest: door-side shoulder to the far hip.
        // A white edge on both sides keeps it clear on dark clothes and on
        // the dark car interior.
        const a = U(0.06, 0.45)
        const b = U(0.62, 1.02)
        this.strap(a, b, H * 0.16, '#ffffff')
        this.strap(a, b, H * 0.1)
      } else this.strap(U(0.02, 0.57), U(0.6, 1.06), H * 0.1)
    // Steering wheel in front of the driver.
    g.strokeStyle = '#1b1f26'
    g.lineWidth = 1.5 * k
    g.beginPath()
    const sw = U(0.33, 1.04)
    // Sprite car: a smaller, rounder wheel, so it reads as a steering wheel.
    const [rx, ry] = size > 1.05 ? [4.6 * k, 3.4 * k] : [6 * k, 3 * k]
    g.ellipse(sw[0], sw[1] + 0.4 * k, rx, ry, 0, Math.PI, Math.PI * 2)
    g.stroke()
    if (c.phone) {
      // Phone at the ear on the car's middle side, screen lit, call waves.
      const p = size > 1.05 ? U(0.55, 0.4) : U(0.52, 0.37)
      const px = p[0]
      const py = p[1]
      // Big phone, so the rule is easy to see (same size as in the drawn car).
      const hw = H * 0.85 * Math.min(size, 1.3)
      const sx = Math.sign(U(1, 0)[0] - U(0, 0)[0]) || 1
      g.save()
      g.translate(px, py)
      g.rotate(0.22 * sx)
      this.rr(
        -0.13 * hw,
        -0.26 * hw,
        0.26 * hw,
        0.52 * hw,
        0.05 * hw,
        '#14171d',
      )
      this.rr(-0.1 * hw, -0.22 * hw, 0.2 * hw, 0.44 * hw, 0.035 * hw, '#5cc8ff')
      this.rr(
        sx > 0 ? 0.02 * hw : -0.08 * hw,
        -0.2 * hw,
        0.06 * hw,
        0.2 * hw,
        0.03 * hw,
        'rgba(255,255,255,.7)',
      )
      g.restore()
      this.dot(px - 0.02 * hw * sx, py + 0.26 * hw, 0.13 * hw, '#eef0f3')
      g.strokeStyle = '#ffffff'
      g.lineWidth = Math.max(1.2, 0.045 * hw)
      g.lineCap = 'round'
      for (const r of [0.36, 0.54]) {
        g.beginPath()
        if (sx > 0)
          g.arc(px, py - 0.04 * hw, r * hw, Math.PI * 1.65, Math.PI * 2.05)
        else g.arc(px, py - 0.04 * hw, r * hw, Math.PI * 0.95, Math.PI * 1.35)
        g.stroke()
      }
    }
  }

  /**
   * The seatbelt: a plain black strap. No edges, no stitches, no buckle.
   * a: shoulder (door side), b: hip, t: half width, col: colour.
   */
  strap(a: Pt, b: Pt, t: number, col = '#15181e'): void {
    const g = this.g
    g.strokeStyle = col
    g.lineWidth = t * 2
    g.lineCap = 'butt'
    g.beginPath()
    g.moveTo(a[0], a[1])
    g.lineTo(b[0], b[1])
    g.stroke()
  }

  /**
   * Hand up at the driver's left ear (the player's right), holding a phone
   * with a lit screen. This side keeps the seatbelt in view. White call
   * waves make the phone easy to see.
   */
  phoneArm(hx: number, hy: number, k: number, c: L2Car, s = 1): void {
    const g = this.g
    // s: the side of the phone on screen (+1 right, -1 left).
    const X = (a: number): number => hx + s * a * k
    // Upper arm and forearm, from the shoulder up to the ear.
    g.strokeStyle = c.shirt
    g.lineCap = 'round'
    g.lineWidth = 2.8 * k
    g.beginPath()
    g.moveTo(X(5.2), hy + 6.4 * k)
    g.lineTo(X(7.8), hy + 4.4 * k)
    g.stroke()
    g.strokeStyle = c.skin
    g.lineWidth = 2.2 * k
    g.beginPath()
    g.moveTo(X(7.8), hy + 4.4 * k)
    g.lineTo(X(6.2), hy + 1.4 * k)
    g.stroke()
    this.dot(X(6.1), hy + 1.2 * k, 1.5 * k, c.skin)
    // Phone against the ear: dark case, lit blue screen, white shine.
    const px = X(4.9)
    const py = hy - 0.6 * k
    g.save()
    g.translate(px, py)
    g.rotate(0.22 * s)
    this.rr(-1.5 * k, -3.2 * k, 3 * k, 6 * k, 0.6 * k, '#14171d')
    this.rr(-1.15 * k, -2.75 * k, 2.3 * k, 5.1 * k, 0.4 * k, '#5cc8ff')
    this.rr(
      s > 0 ? 0.2 * k : -0.9 * k,
      -2.5 * k,
      0.7 * k,
      2.4 * k,
      0.3 * k,
      'rgba(255,255,255,.7)',
    )
    g.restore()
    // Thumb over the case.
    this.dot(X(5.9), hy + 1.4 * k, 0.9 * k, c.skin)
    // Call waves, out to the side.
    g.strokeStyle = '#ffffff'
    g.lineWidth = Math.max(1.2, 0.45 * k)
    g.lineCap = 'round'
    for (const r of [2.8, 4.2]) {
      g.beginPath()
      if (s > 0)
        g.arc(px + 0.4 * k, py - 0.4 * k, r * k, Math.PI * 1.65, Math.PI * 2.05)
      else
        g.arc(px - 0.4 * k, py - 0.4 * k, r * k, Math.PI * 0.95, Math.PI * 1.35)
      g.stroke()
    }
  }

  rr(x: number, y: number, w: number, h: number, r: number, col: string): void {
    const g = this.g
    g.fillStyle = col
    g.beginPath()
    // Never a negative size or radius: roundRect throws on those.
    if (!(w > 0 && h > 0)) return
    g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)))
    g.fill()
  }

  dot(x: number, y: number, r: number, col: string): void {
    const g = this.g
    const gr = g.createRadialGradient(
      x - r * 0.3,
      y - r * 0.3,
      r * 0.1,
      x,
      y,
      r,
    )
    gr.addColorStop(0, rgb(col, 1.2))
    gr.addColorStop(1, rgb(col, 0.8))
    g.fillStyle = gr
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fill()
  }

  /**
   * The Level 1 scooter (white body, red seat), coming toward the camera.
   * a = distance from the front, c = to the side, as in Level 1.
   */
  scooter(s: L2Scene['scooter']): void {
    const L = s.x ?? L2_LANES[s.lane]
    const y = s.y
    const n = 36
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
    ): void => this.rbox(L + c0, y + a0, L + c1, y + a1, z0, z1, r, col, inset)
    const body = '#f4f4f2'
    const seat = '#e2403a'
    const dark = '#3a3f4a'
    this.thinTyre(L, y + n - 7, 4.4, 3)
    // Rear body, seat, floorboard (behind the leg shield).
    vr(19, n - 0.5, -4.6, 4.6, 7.5, 13, 4.2, body, 1.2)
    vr(19.5, n - 4, -3.9, 3.9, 12.8, 15.2, 2.6, seat, 0.8)
    vr(11, 21, -4.2, 4.2, 4.2, 6.2, 1.5, '#d5d8de')
    // Rider: a Snoovatar on the seat, or our own rider.
    const av = s.av !== undefined ? s.av : this.avatarFor(s.lane + 1)
    const jacket = '#2f80ed'
    if (av) this.avatarRider(av, L, y + 23.5, s.helmet)
    else {
      vr(14.5, 17, -3.6, -0.6, 6.6, 14.5, 1.2, '#34477a')
      vr(14.5, 17, 0.6, 3.6, 6.6, 14.5, 1.2, '#34477a')
      vr(20.5, 27, -4.8, 4.8, 15.5, 26, 3.2, jacket, 1.4)
      for (const c of [-4.2, 4.2]) this.ball(L + c, y + 22, 24.6, 2.3, jacket)
    }
    this.thinTyre(L, y + 6.5, 4.4, 3)
    vr(3, 10.5, -2.4, 2.4, 7.2, 9.6, 2, body, 0.4)
    this.solid(
      rrect(L - 5, y + 9, L + 5, y + 12.5, 2),
      rrect(L - 3.6, y + 11.5, L + 3.6, y + 15, 1.5),
      5,
      18.5,
      body,
    )
    // Centre strip on the leg shield, like a classic scooter.
    this.poly(
      [
        this.P(L - 0.7, y + 8.85, 17.6),
        this.P(L + 0.7, y + 8.85, 17.6),
        this.P(L + 1, y + 8.85, 13.8),
        this.P(L - 1, y + 8.85, 13.8),
      ],
      '#b9bec8',
      false,
    )
    if (!av) {
      vr(14, 22.5, -5.6, -3.4, 20.5, 22.6, 1, jacket)
      vr(14, 22.5, 3.4, 5.6, 20.5, 22.6, 1, jacket)
    }
    vr(11.6, 13.4, -1.2, 1.2, 18, 22.5, 0.8, dark)
    vr(11.2, 13.6, -2.4, 2.4, 21.5, 24.3, 1.2, body)
    vr(11.8, 13, -7.4, 7.4, 22.6, 23.7, 0.5, dark)
    vr(11.6, 13.2, -8.6, -6.6, 22.4, 23.9, 0.7, '#1f2329')
    vr(11.6, 13.2, 6.6, 8.6, 22.4, 23.9, 0.7, '#1f2329')
    for (const c of [-5.6, 5.6]) {
      vr(12.2, 12.8, c - 0.3, c + 0.3, 23.5, 27, 0.2, dark)
      this.ball(L + c, y + 12.5, 27.4, 1.2, '#c9ced6')
    }
    this.ball(L, y + 10.9, 22.9, 1.6, '#fff4c4')
    this.glow(L, y + 10.5, 22.9, 7, 'rgba(255,240,190,.55)')
    // Plate on the front fender.
    this.plate(L, y + 2.8, 9.8, 13.4, 4.4, s.plate)
    if (!av) this.head(L, y + 23.5, 31, 4.1, s.helmet)
  }

  /**
   * A Snoovatar on the scooter seat, as in Level 1: head and body stand up
   * from the seat. A rider who keeps the rule gets a helmet dome.
   */
  avatarRider(av: Avatar, x: number, y: number, helmet: boolean): void {
    const g = this.g
    // As in Level 1: the head and body stand up from the seat.
    const b = this.P(x, y, 13)
    const t = this.P(x, y, 13 + 25)
    const h = b[1] - t[1]
    const w = h * av.ar
    const x0 = b[0] - w / 2
    g.drawImage(av.spr, x0, t[1], w, h)
    if (!helmet) return
    const col = '#2f6fe0'
    // A head wider than 80% of the image means an arm was counted as head
    // (a waving pose). Then use a fixed place at the top of the head.
    const hm =
      av.helm.rx > 0.4 ? {x: 0.45, y: 0.22, rx: 0.25, ry: 0.13} : av.helm
    // Big helmet, so the rule is easy to see: wider and taller than the head
    // finder says, with a dark outline and a white centre stripe.
    const cx = x0 + w * hm.x
    const cy = t[1] + h * (hm.y + 0.02)
    const rx = w * hm.rx * 1.3
    const ry = h * hm.ry * 1.45
    const gr = g.createRadialGradient(
      cx - rx * 0.35,
      cy - ry * 0.7,
      rx * 0.08,
      cx,
      cy - ry * 0.3,
      rx * 1.1,
    )
    gr.addColorStop(0, rgb(col, 1.3))
    gr.addColorStop(0.55, col)
    gr.addColorStop(1, rgb(col, 0.62))
    g.fillStyle = gr
    g.beginPath()
    g.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2)
    g.closePath()
    g.fill()
    g.strokeStyle = 'rgba(15,20,30,.55)'
    g.lineWidth = Math.max(1.2, w * 0.025)
    g.stroke()
    g.save()
    g.clip()
    g.fillStyle = 'rgba(255,255,255,.85)'
    g.fillRect(cx - rx * 0.09, cy - ry * 1.1, rx * 0.18, ry * 1.1)
    g.restore()
    g.fillStyle = rgb(col, 0.55)
    g.beginPath()
    g.ellipse(cx, cy, rx * 1.04, ry * 0.14, 0, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(255,255,255,.7)'
    g.lineWidth = Math.max(1, w * 0.03)
    g.lineCap = 'round'
    g.beginPath()
    g.ellipse(cx, cy, rx * 0.68, ry * 0.68, 0, Math.PI * 1.2, Math.PI * 1.45)
    g.stroke()
  }

  /** Rider head: helmet with a dark visor, or a bare head with hair. */
  head(x: number, y: number, z: number, r: number, helmet: boolean): void {
    const R = (helmet ? r * 1.4 : r) * this.k(y)
    const c = this.P(x, y, z)
    this.ball(x, y, z, helmet ? r * 1.4 : r, helmet ? '#f2c230' : '#e5a882')
    const g = this.g
    if (helmet) {
      g.fillStyle = '#1c2333'
      g.beginPath()
      g.ellipse(c[0], c[1] + R * 0.12, R * 0.66, R * 0.44, 0, 0, 7)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,.55)'
      g.beginPath()
      g.ellipse(
        c[0] - R * 0.22,
        c[1] - R * 0.02,
        R * 0.22,
        R * 0.08,
        -0.3,
        0,
        7,
      )
      g.fill()
    }
  }

  ambulance(a: L2Amb): void {
    const cx = a.x ?? L2_LANES[a.lane]
    const y = a.y
    const w = 15
    for (const sx of [-1, 1]) this.tyre(cx + sx * (w - 3), y + 8, 4.6, 4.4)
    this.rbox(cx - w, y + 12, cx + w, y + 56, 3, 30, 3, '#f3f4f6', 0.6)
    this.rbox(cx - w, y, cx + w, y + 20, 3, 24, 4, '#f4f4f1', 0.6)
    this.gqV(cx - w + 0.5, cx + w - 0.5, y - 0.1, 11, 14, '#e63946')
    this.gqV(cx - w + 3, cx + w - 3, y - 0.12, 16, 22, '#2a3756')
    this.rbox(cx - 9, y + 14, cx + 9, y + 18, 30, 33, 1.2, '#e9ecf2')
    const on = Math.floor(this.t * 6) % 2 === 0
    this.ball(cx - 5, y + 14, 32, 2.4, on ? '#ff3b3b' : '#7a2a2a')
    this.ball(cx + 5, y + 14, 32, 2.4, on ? '#2a3f6a' : '#4d96ff')
    if (on) this.glow(cx - 5, y + 14, 32, 18, 'rgba(255,60,60,.6)')
    else this.glow(cx + 5, y + 14, 32, 18, 'rgba(77,150,255,.6)')
    for (const sx of [-1, 1])
      this.glow(cx + sx * (w - 4), y - 0.5, 8, 6, 'rgba(255,240,190,.7)')
    // Red cross on the bonnet face.
    const c = this.P(cx, y - 0.2, 7.5)
    const k = this.k(y)
    this.rr(c[0] - 3 * k, c[1] - 0.9 * k, 6 * k, 1.8 * k, 0.3 * k, '#e63946')
    this.rr(c[0] - 0.9 * k, c[1] - 3 * k, 1.8 * k, 6 * k, 0.3 * k, '#e63946')
  }
}

type Tower = {
  x0: number
  x1: number
  y0: number
  y1: number
  h: number
  c: string
  i: number
  kind: 'shop' | 'mid' | 'tall'
  /** Awning stripe colour of a shop. */
  aw?: string
}

/** Small seeded random numbers (mulberry32), so the city is always the same. */
function rand(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const AWNINGS = ['#e63946', '#2f6fe0', '#27c26c', '#f6b93b', '#8e5cf0']

/**
 * The city on both sides, set back behind the lawns. Low shops near the
 * player, then a mix of mid blocks and tall towers. Each side has its own
 * sizes, so the street does not look copied.
 */
function towers(): Tower[] {
  const out: Tower[] = []
  for (const side of [-1, 1]) {
    const R = rand(side < 0 ? 11 : 23)
    let y = 150 + R() * 30
    let i = 0
    while (y < 2600) {
      const near = y < 420
      const r = R()
      const kind: Tower['kind'] =
        near && r < 0.7 ? 'shop' : r < 0.25 ? 'shop' : r < 0.65 ? 'mid' : 'tall'
      const d =
        kind === 'shop'
          ? 40 + R() * 30
          : kind === 'mid'
            ? 55 + R() * 40
            : 60 + R() * 50
      const w = kind === 'shop' ? 40 + R() * 20 : 55 + R() * 45
      const h =
        kind === 'shop'
          ? 26 + R() * 14
          : kind === 'mid'
            ? 70 + R() * 80
            : 180 + R() * 160
      const edge = side < 0 ? ROAD_L - SETBACK : ROAD_R + SETBACK
      const j = (side < 0 ? 0 : 1000) + i
      out.push({
        x0: side < 0 ? edge - w : edge,
        x1: side < 0 ? edge : edge + w,
        y0: y,
        y1: y + d,
        h,
        c: TOWER_COLS[Math.floor(R() * TOWER_COLS.length)] ?? '#45378d',
        i: j,
        kind,
        aw: AWNINGS[Math.floor(R() * AWNINGS.length)],
      })
      y += d + 10 + R() * (near ? 50 : 30)
      i++
    }
    // Back row: taller blocks behind the first row, for the skyline.
    y = 380 + R() * 80
    while (y < 2600) {
      const d = 60 + R() * 60
      const w = 60 + R() * 60
      const gap = 40 + R() * 30
      const edge = side < 0 ? ROAD_L - SETBACK - 110 : ROAD_R + SETBACK + 110
      out.push({
        x0: side < 0 ? edge - w : edge,
        x1: side < 0 ? edge : edge + w,
        y0: y,
        y1: y + d,
        h: 220 + R() * 260,
        c: TOWER_COLS[Math.floor(R() * TOWER_COLS.length)] ?? '#45378d',
        i: (side < 0 ? 2000 : 3000) + i++,
        kind: 'tall',
      })
      y += d + gap
    }
  }
  return out
}

const TOWERS = towers()

/** Trees, bushes and flowers on both lawns. */
const LAWN_R = rand(7)
const lawnX = (side: number, u: number): number =>
  side < 0
    ? ROAD_L - WALK - 4 - u * (LAWN - 8)
    : ROAD_R + WALK + 4 + u * (LAWN - 8)
const TREES: readonly [number, number, number][] = Array.from(
  {length: 150},
  (_, i) => {
    const side = i % 2 ? 1 : -1
    return [lawnX(side, LAWN_R()), 40 + LAWN_R() * 1500, LAWN_R()]
  },
)
const BUSHES: readonly Pt[] = Array.from({length: 40}, (_, i) => {
  const side = i % 2 ? 1 : -1
  return [lawnX(side, 0.1 + LAWN_R() * 0.3), 30 + LAWN_R() * 900] as Pt
})
const FLOWERS: readonly [number, number, string][] = Array.from(
  {length: 120},
  (_, i) => {
    const side = i % 2 ? 1 : -1
    const c =
      ['#ff3b30', '#ff6a1a', '#ff3b30', '#ffb03a'][Math.floor(LAWN_R() * 4)] ??
      '#ff3b30'
    return [lawnX(side, LAWN_R() * 0.5), 20 + LAWN_R() * 500, c]
  },
)

/** The examples on the Level 2 briefing screen. */
export type L2Example =
  | 'helmet'
  | 'nohelmet'
  | 'belt'
  | 'nobelt'
  | 'phone'
  | 'red'
  | 'amb'

/**
 * Draws one example vehicle into a small canvas, with the game's own
 * drawing code: a scooter with or without a helmet, or a car with or
 * without a seatbelt, or with a phone. av: the Snoovatar to show.
 */
export function drawExample(
  cv: HTMLCanvasElement,
  kind: L2Example,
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
  if (kind === 'red' || kind === 'amb') {
    drawSceneExample(g, W, H, kind, av)
    return
  }
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#cfeaf8')
  bg.addColorStop(0.42, '#cfeaf8')
  bg.addColorStop(0.42, '#5a5f6d')
  bg.addColorStop(1, '#4a4f5d')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  const fv = new FrontView(g, W, H)
  const bike = kind === 'helmet' || kind === 'nohelmet'
  // Close camera on one vehicle in the middle lane.
  const y = bike ? 52 : 70
  // Phone car: as close as the phone bubble (top) and the bumper allow.
  // Seatbelt cars: closer still, roof at the top, so the belt is clear.
  const belt = kind === 'belt' || kind === 'nobelt'
  fv.f = bike
    ? Math.min(W * 1.25, H * 1.6)
    : belt
      ? Math.min(W * 1.6, H * 2.3)
      : Math.min(W * 1.15, H * 1.43)
  fv.vx = W / 2
  fv.vy = bike
    ? H * 0.06 - fv.f * 0.02
    : belt
      ? H * 0.03 - fv.f * 0.27
      : H * 0.04 - fv.f * 0.078
  if (!bike && carsReady()) {
    // The car from the sheet is taller than the drawn car: frame it again.
    // Seatbelt: the windscreen fills the top. Phone: room for the bubble.
    const d = y + 9
    const hs = (belt ? 1.2 : 0.66) * H
    fv.f = (hs * d) / (FRONT_AR * fv.carW)
    fv.vy = H * (belt ? 0.04 : 0.3) + hs - (fv.f * CAM[2]) / d
  }
  fv.avs = av ? [av] : []
  fv.t = 0.05
  if (bike) {
    fv.softShadow(15, y, 25, y + 36)
    fv.scooter({
      lane: 1,
      y,
      av,
      plate: 'WHT-123',
      helmet: kind === 'helmet',
    })
  } else {
    fv.softShadow(3, y - 2, 37, y + 48)
    fv.car({
      lane: 1,
      y,
      av,
      col:
        kind === 'phone' ? '#e84a2e' : kind === 'belt' ? '#27c26c' : '#2f6fe0',
      plate:
        kind === 'phone' ? 'RED-888' : kind === 'belt' ? 'GRN-204' : 'BLU-777',
      phone: kind === 'phone',
      belt: kind !== 'nobelt',
      shirt: '#f2c230',
      hair: '#4a2c1a',
      skin: '#e5a882',
    })
  }
}

/**
 * A wide picture of the road: a car past the red stop line, or the
 * ambulance in the middle lane with the cars moved to the side lanes.
 */
function drawSceneExample(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  kind: 'red' | 'amb',
  av: Avatar | null,
): void {
  const fv = new FrontView(g, W, H)
  fv.f = W * 1.05
  fv.vx = W / 2
  fv.vy = H * 0.96 - (fv.f * 50) / (kind === 'red' ? 118 : 128)
  fv.avs = av ? [av] : []
  fv.t = 0.05
  fv.drawStatic()
  fv.stopLine(kind === 'red' ? '#ff4d4d' : '#f4f4ef')
  const person = {shirt: '#f2c230', hair: '#4a2c1a', skin: '#e5a882'}
  if (kind === 'red') {
    fv.softShadow(3, 128, 37, 178)
    fv.car({
      lane: 1,
      y: 130,
      av,
      col: '#e84a2e',
      plate: 'RED-404',
      phone: false,
      belt: true,
      ...person,
    })
    return
  }
  const cars: L2Car[] = [
    {
      lane: 0,
      x: L2_LANES[0] - 6,
      y: 196,
      av,
      col: '#2f6fe0',
      plate: 'BLU-777',
      phone: false,
      belt: true,
      ...person,
    },
    {
      lane: 2,
      x: L2_LANES[2] + 6,
      y: 176,
      av,
      col: '#27c26c',
      plate: 'GRN-204',
      phone: false,
      belt: true,
      ...person,
    },
  ]
  const amb: L2Amb = {lane: 1, y: 236}
  fv.softShadow(L2_LANES[1] - 16, amb.y - 2, L2_LANES[1] + 16, amb.y + 58)
  fv.ambulance(amb)
  for (const c of cars) {
    const x = c.x ?? L2_LANES[c.lane]
    fv.softShadow(x - 17, c.y - 2, x + 17, c.y + 48)
    fv.car(c)
  }
}
