/**
 * Level 2 traffic: the checkpoint. The player stands in the middle lane.
 * Vehicles come toward the camera on 3 lanes and slow down at the
 * checkpoint, so the player can look at the drivers.
 *
 * Rules:
 * - phone: a car driver holds a phone to the ear.
 * - belt: a car driver has no seatbelt.
 * - helmet: a scooter rider has no helmet.
 * - red: a vehicle crosses the stop line on red (light in the top bar).
 * - block: a vehicle stays in the ambulance's lane after the player presses
 *   "Clear for ambulance". The other drivers move aside on that press.
 *   Without the press, nobody moves and the ambulance comes late.
 *
 * The engine (engine.ts) owns the score, the fines and the sounds. This file
 * moves the vehicles and draws them with FrontView (level2.ts).
 */

import type {Avatar} from './avatar.ts'
import {type BB, type FrontView, L2_LANES, L2_STOP} from './level2.ts'

type Lane = 0 | 1 | 2
type Pt = readonly [number, number]
type Light = 'g' | 'a' | 'r'
export type V2Kind = 'car' | 'bike' | 'amb'
export type V2Vio = 'phone' | 'belt' | 'helmet' | 'red' | 'block'

/** Rule text on the fine. */
export const VT2: Record<V2Vio, string> = {
  phone: 'Phone while driving',
  belt: 'No seatbelt',
  helmet: 'No helmet',
  red: 'Red light jump',
  block: 'Blocking the ambulance',
}

/** Short rule name for the stamp next to the plate. */
const SHORT: Record<V2Vio, string> = {
  phone: 'Phone',
  belt: 'Seatbelt',
  helmet: 'Helmet',
  red: 'Red light',
  block: 'Ambulance',
}

export type V2 = {
  id: number
  kind: V2Kind
  lane: Lane
  /** Centre x now, and the x it moves to (lane change). */
  x: number
  tx: number
  /** Front bumper distance from the camera. Traffic moves toward -y. */
  y: number
  v: number
  sp: number
  len: number
  vio: V2Vio | null
  hit: string | null
  fined: boolean
  plate: string
  col: string
  /** Undefined: not picked yet. Null: no Snoovatar, our own driver. */
  av?: Avatar | null
  bb: BB | null
  t0: number
  ideal: number
}

/** Hooks into the engine. */
export type Street2Hooks = {
  onMiss: (v: V2) => void
  onAmbExit: (onTime: boolean) => void
  onAmbSpawn: () => void
  pickAvatar: (id: number) => Avatar | null
}

const Y0 = 1100
const EXIT = 26
/** Vehicles slow down here: the checkpoint, near the player. */
const SLOW = 150
/** Phone, belt and helmet count when the vehicle is this near. */
const SEE = 520
/**
 * Far vehicles are drawn bigger, so they do not look tiny when they come
 * (as in Level 3): 1 + BOOST at Y0, normal size at BOOST_END.
 */
const BOOST = 1
const BOOST_END = 250
/**
 * Far away, vehicles drive this much faster, so the next one comes soon.
 * Near the player (y < SEE + FAR_END) they drive at their own speed again,
 * so drivers and speeds read the same as before.
 */
const FAR = 1.7
const FAR_END = 80
/**
 * Level 2 pace: all vehicles (and the ambulance) drive 40 % faster than
 * the first design, and the gaps between new vehicles are 45 % shorter.
 */
const L2_SPEED = 1.4
const L2_GAP = 0.55
/** The first vehicle of the level starts here (already on screen). */
const FIRST_Y = 760
const CAR_COLS = [
  '#2f6fe0',
  '#e84a2e',
  '#f6b93b',
  '#27c26c',
  '#8e5cf0',
  '#17b8a6',
  '#ff6f91',
  '#f2f2ee',
  '#3a3f4b',
  '#c0392b',
  '#7ed957',
]
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ'

function rng(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T>(arr: readonly T[], r: number): T =>
  arr[Math.min(arr.length - 1, Math.floor(r * arr.length))] as T

export class Street2 {
  V: V2[] = []
  light: {st: Light; t: number} = {st: 'g', t: 6}
  #R: () => number = rng(1)
  #nextT = 0.5
  /** True until the first vehicle of the level comes. */
  #first = true
  #ambNext = 14
  #id = 0
  /** True after the player pressed "Clear for ambulance". */
  #cleared = false
  #hooks: Street2Hooks

  constructor(hooks: Street2Hooks) {
    this.#hooks = hooks
  }

  /** Starts Level 2 traffic. Same seed, same traffic. clk: engine clock. */
  reset(seed: number, clk: number): void {
    this.V = []
    this.#R = rng(seed ^ 0x2c1b3c6d)
    const R = this.#R
    // Random start: light phase, first vehicle, first ambulance.
    this.light = {st: 'g', t: 3 + R() * 5}
    this.#nextT = clk + 0.3 + R() * 0.6
    this.#first = true
    // The first ambulance comes soon (4-7 s), so every run sees one.
    this.#ambNext = clk + 4 + R() * 3
    this.#cleared = false
  }

  /** True while an ambulance is on the road and the road is not cleared. */
  get corridorNeeded(): boolean {
    return !this.#cleared && this.V.some(v => v.kind === 'amb' && v.y < Y0 - 40)
  }

  /** The player pressed "Clear for ambulance": drivers move aside. */
  clearRoad(): boolean {
    if (!this.corridorNeeded) return false
    this.#cleared = true
    return true
  }

  #plate(): string {
    const R = this.#R
    const l = (): string => pick([...LETTERS], R())
    return `${l()}${l()}${l()}-${100 + Math.floor(R() * 900)}`
  }

  /**
   * The lane for a new vehicle, so all 3 lanes get the same traffic: the
   * lane with the fewest vehicles; on a tie, the lane with the most room
   * at the start. Null: no lane has room now.
   */
  #pickLane(len: number): Lane | null {
    let best: Lane | null = null
    let key = Infinity
    for (const l of [0, 1, 2] as const) {
      if (!this.#laneFree(l, len)) continue
      let n = 0
      let back = 0
      for (const v of this.V)
        if (v.lane === l && !(v.kind === 'amb')) {
          n++
          back = Math.max(back, v.y + v.len)
        }
      // A little randomness, so equal lanes do not fill in a fixed order.
      const k = n * 10000 + back + this.#R() * 60
      if (k < key) {
        key = k
        best = l
      }
    }
    return best
  }

  #laneFree(l: Lane, len: number): boolean {
    return !this.V.some(v => v.lane === l && v.y + v.len > Y0 - len - 16)
  }

  /**
   * Time to the next vehicle. Mostly 1.05-2.1 s; sometimes 2 come close
   * together, sometimes there is a short gap. 25 % shorter than at first.
   */
  #gap(): number {
    const r = this.#R()
    if (r < 0.18) return (0.55 + this.#R() * 0.3) * L2_GAP
    if (r < 0.3) return (2.1 + this.#R() * 0.75) * L2_GAP
    return (1.05 + this.#R() * 1.05) * L2_GAP
  }

  /** One new vehicle: a car or a scooter. Some break a rule. */
  #spawn(clk: number): void {
    const R = this.#R
    const bike = R() < 0.4
    const rr = R()
    const rs = R()
    const col = pick(CAR_COLS, R())
    const plate = this.#plate()
    const len = bike ? 36 : 46
    const lane = this.#pickLane(len)
    if (lane === null) return
    let vio: V2Vio | null = null
    // Scooters: 55 % no helmet, 20 % red light. Cars: 30 % phone, 30 % no
    // belt, 20 % red light.
    if (bike) {
      if (rr < 0.55) vio = 'helmet'
      else if (rr < 0.75) vio = 'red'
    } else if (rr < 0.3) vio = 'phone'
    else if (rr < 0.6) vio = 'belt'
    else if (rr < 0.8) vio = 'red'
    // Speed: from 15 % slower to 15 % faster than usual.
    const sp = (bike ? 86 : 80) * L2_SPEED * (0.85 + rs * 0.3)
    this.#add(bike ? 'bike' : 'car', lane, len, sp, vio, col, plate, clk)
  }

  #add(
    kind: V2Kind,
    lane: Lane,
    len: number,
    sp: number,
    vio: V2Vio | null,
    col: string,
    plate: string,
    clk: number,
  ): V2 {
    const x = L2_LANES[lane]
    const v: V2 = {
      id: this.#id++,
      kind,
      lane,
      x,
      tx: x,
      y: Y0,
      v: sp * 0.8,
      sp,
      len,
      vio,
      hit: null,
      fined: false,
      plate,
      col,
      bb: null,
      t0: clk,
      ideal: (Y0 - EXIT) / sp,
    }
    this.V.push(v)
    return v
  }

  /**
   * The ambulance comes in one lane. Some drivers ahead of it in that lane
   * do not move aside: they block it.
   */
  #spawnAmb(clk: number): void {
    const R = this.#R
    const lane = pick([0, 1, 2] as const, R())
    if (!this.#laneFree(lane, 56)) return
    for (const v of this.V)
      if (v.lane === lane && v.kind !== 'amb' && !v.vio && R() < 0.45)
        v.vio = 'block'
    this.#add('amb', lane, 56, 150 * L2_SPEED, null, '#f3f4f6', 'AMB-108', clk)
    this.#cleared = false
    this.#hooks.onAmbSpawn()
  }

  #stepLight(dt: number): void {
    const L = this.light
    L.t -= dt
    if (L.t > 0) return
    // Random green and red times, so the red light does not come on a beat.
    const R = this.#R
    if (L.st === 'g') this.light = {st: 'a', t: 1.4}
    else if (L.st === 'a') this.light = {st: 'r', t: 4 + R() * 2}
    else this.light = {st: 'g', t: 4.5 + R() * 3}
  }

  #mark(v: V2): void {
    if (v.vio) v.hit = VT2[v.vio]
  }

  /** Moves to a free side lane, away from the ambulance. */
  #moveAside(v: V2): void {
    const opts: Lane[] = v.lane === 1 ? [0, 2] : v.lane === 0 ? [1, 2] : [1, 0]
    for (const l of opts) {
      const busy = this.V.some(
        o => o !== v && o.lane === l && Math.abs(o.y - v.y) < o.len + v.len + 6,
      )
      if (!busy) {
        v.lane = l
        v.tx = L2_LANES[l]
        return
      }
    }
  }

  update(dt: number, clk: number, playing: boolean): void {
    this.#stepLight(dt)
    if (playing) {
      while (this.#nextT <= clk) {
        const n = this.V.length
        this.#spawn(clk)
        // The first vehicle starts nearer, so the level does not wait.
        if (this.#first && this.V.length > n) {
          const v = this.V[this.V.length - 1]
          if (v) v.y = FIRST_Y
          this.#first = false
        }
        this.#nextT += this.#gap()
      }
      if (clk >= this.#ambNext) {
        this.#spawnAmb(clk)
        this.#ambNext = clk + 22 + this.#R() * 16
      }
    }
    const L = this.light.st
    const amb = this.V.find(v => v.kind === 'amb')
    for (const v of this.V) {
      // Lane change: slide toward the new lane.
      if (v.x !== v.tx) {
        const d = v.tx - v.x
        const step = 46 * dt
        v.x = Math.abs(d) <= step ? v.tx : v.x + Math.sign(d) * step
      }
      // After "Clear for ambulance", drivers ahead of it move aside.
      // Blockers stay.
      if (
        amb &&
        this.#cleared &&
        v !== amb &&
        v.lane === amb.lane &&
        v.y < amb.y
      ) {
        const gap = amb.y - (v.y + v.len)
        if (v.vio === 'block' && !v.fined) {
          if (!v.hit && gap < 220) this.#mark(v)
        } else if (gap < 320) this.#moveAside(v)
      }
      let lim = -1e9
      let ahead: V2 | null = null
      for (const o of this.V)
        if (
          o !== v &&
          o.lane === v.lane &&
          o.y < v.y &&
          (!ahead || o.y > ahead.y)
        )
          ahead = o
      if (ahead) lim = ahead.y + ahead.len + 10
      // Compliant drivers stop at the line on red (and on amber when far).
      if (
        v.kind !== 'amb' &&
        v.vio !== 'red' &&
        L !== 'g' &&
        v.y >= L2_STOP - 0.01 &&
        !(L === 'a' && v.y < L2_STOP + 30)
      )
        lim = Math.max(lim, L2_STOP)
      // Slow down at the checkpoint so the player can see the driver.
      const want =
        v.kind === 'amb'
          ? v.sp
          : v.y < SLOW
            ? v.sp * 0.38
            : v.y > SEE + FAR_END
              ? v.sp * FAR
              : v.sp
      v.v =
        v.v < want
          ? Math.min(want, v.v + 150 * dt)
          : Math.max(want, v.v - 120 * dt)
      const room = v.y - lim
      if (room < 220)
        v.v = Math.min(v.v, Math.sqrt(2 * 340 * Math.max(0, room)))
      const ny = Math.max(v.y - v.v * dt, Math.min(v.y, lim))
      if (v.vio === 'red' && !v.hit && v.y >= L2_STOP && ny < L2_STOP) {
        if (L === 'r') this.#mark(v)
        else v.vio = null
      }
      v.y = ny
      if (
        v.vio &&
        !v.hit &&
        v.y < SEE &&
        (v.vio === 'phone' || v.vio === 'belt' || v.vio === 'helmet')
      )
        this.#mark(v)
    }
    // A fined blocker moves aside at once.
    if (amb)
      for (const v of this.V)
        if (v.fined && v.vio === 'block' && v.lane === amb.lane)
          this.#moveAside(v)
    this.V = this.V.filter(v => {
      if (v.y > EXIT) return true
      if (playing) {
        if (v.kind === 'amb') this.#hooks.onAmbExit(clk - v.t0 < v.ideal + 3)
        else if (v.hit && !v.fined) this.#hooks.onMiss(v)
      }
      return false
    })
  }

  /** Stamp text for a fine: the plate and the rule. */
  stamp(v: V2): string {
    return v.vio ? `${v.plate} · ${SHORT[v.vio]}` : v.plate
  }

  /**
   * Draws the moving traffic (the city is cached). Each vehicle grows its
   * own tap box.
   */
  draw(fv: FrontView, t: number): void {
    fv.t = t
    fv.stopLine(
      this.light.st === 'g'
        ? '#f4f4ef'
        : this.light.st === 'a'
          ? '#ffc53d'
          : '#ff4d4d',
    )
    const g = fv.g
    /** Scale of a vehicle: 1 near the player, up to 1 + BOOST far away. */
    const boost = (v: V2): number =>
      1 + BOOST * Math.max(0, Math.min(1, (v.y - BOOST_END) / (Y0 - BOOST_END)))
    /** Draws f scaled by s about the vehicle's front on the road. */
    const scaled = (v: V2, s: number, f: () => void): Pt => {
      const a = fv.P(v.x, v.y, 0)
      g.save()
      g.translate(a[0], a[1])
      g.scale(s, s)
      g.translate(-a[0], -a[1])
      f()
      g.restore()
      return a
    }
    for (const v of this.V) {
      const w = v.kind === 'bike' ? 5 : v.kind === 'amb' ? 16 : 17
      scaled(v, boost(v), () =>
        fv.softShadow(v.x - w, v.y - 2, v.x + w, v.y + v.len + 2),
      )
    }
    const list = [...this.V].sort((a, b) => b.y - a.y)
    for (const v of list) {
      // Snoovatars can load after the vehicle comes: try again until one is.
      if (v.kind !== 'amb' && !v.av) v.av = this.#hooks.pickAvatar(v.id)
      // Fade out just before the vehicle passes the player.
      g.globalAlpha = Math.max(0, Math.min(1, (v.y - EXIT) / 24))
      fv.acc = [1e9, 1e9, -1e9, -1e9]
      const lane = v.lane
      const s = boost(v)
      const at = scaled(v, s, () => {
        if (v.kind === 'car')
          fv.car({
            lane,
            x: v.x,
            y: v.y,
            av: v.av ?? null,
            col: v.col,
            plate: v.plate,
            phone: v.vio === 'phone',
            belt: v.vio !== 'belt',
            shirt: '#f2c230',
            hair: '#4a2c1a',
            skin: '#e5a882',
          })
        else if (v.kind === 'bike')
          fv.scooter({
            lane,
            x: v.x,
            y: v.y,
            av: v.av ?? null,
            plate: v.plate,
            helmet: v.vio !== 'helmet',
          })
        else fv.ambulance({lane, x: v.x, y: v.y})
      })
      // The tap box grows with the drawing.
      const a = fv.acc
      v.bb =
        a[0] < a[2]
          ? [
              at[0] + (a[0] - at[0]) * s,
              at[1] + (a[1] - at[1]) * s,
              at[0] + (a[2] - at[0]) * s,
              at[1] + (a[3] - at[1]) * s,
            ]
          : null
      fv.acc = null
      g.globalAlpha = 1
    }
  }

  /** True while an ambulance is on the road. */
  get siren(): boolean {
    return this.V.some(v => v.kind === 'amb')
  }
}
