/**
 * Level 3 traffic: the highway. The front view and the rules of Level 2,
 * without the traffic light. New: every vehicle shows its speed, and
 * each kind has its own speed limit (car 80, bike 60, truck 40 km/h).
 * Emergency vehicles: the ambulance (siren) and the fire engine (bell).
 */

import type {Avatar} from './avatar.ts'
import type {BB} from './level2.ts'
import {type HighwayView, L3_LANES, LIMITS} from './level3.ts'

type Lane = 0 | 1 | 2
type Pt = readonly [number, number]
export type V3Kind = 'car' | 'bike' | 'truck' | 'amb' | 'fire'
export type V3Vio = 'speed' | 'phone' | 'belt' | 'helmet' | 'block'

/** Rule text on the fine. */
const VT3: Record<Exclude<V3Vio, 'block'>, string> = {
  speed: 'Over the speed limit',
  phone: 'Phone while driving',
  belt: 'No seatbelt',
  helmet: 'No helmet',
}

/** Short rule name for the stamp next to the plate. */
const SHORT: Record<Exclude<V3Vio, 'speed'>, string> = {
  phone: 'Phone',
  belt: 'Seatbelt',
  helmet: 'Helmet',
  block: 'Blocking',
}

export type V3 = {
  id: number
  kind: V3Kind
  lane: Lane
  /** Centre x now, and the x it moves to (lane change). */
  x: number
  tx: number
  /** Front bumper distance from the camera. Traffic moves toward -y. */
  y: number
  v: number
  sp: number
  len: number
  /** Speed on the roundel (km/h). It does not change. */
  kmh: number
  vio: V3Vio | null
  hit: string | null
  fined: boolean
  plate: string
  col: string
  /** True after one lane change to pass a slower vehicle. */
  passed: boolean
  /** Undefined: not picked yet. Null: no Snoovatar, our own driver. */
  av?: Avatar | null
  bb: BB | null
  t0: number
  ideal: number
}

/** Hooks into the engine. */
export type Highway3Hooks = {
  onMiss: (v: V3) => void
  onAmbExit: (onTime: boolean) => void
  onAmbSpawn: (kind: 'amb' | 'fire') => void
  pickAvatar: (id: number) => Avatar | null
}

const Y0 = 1100
const EXIT = 26
/** Vehicles slow down here, near the player, so the drivers are clear. */
const SLOW = 150
/** Phone, belt and helmet count when the vehicle is this near. */
const SEE = 520
/** The roundel fades in over this distance after the vehicle comes. */
const FADE = 120
/**
 * Far vehicles are drawn bigger, so they do not look tiny when they come.
 * The extra size goes from BOOST at Y0 down to none at BOOST_END.
 */
const BOOST = 1
/**
 * Road speed per km/h on the roundel. Road speed is proportional to the
 * roundel, so a vehicle at 60 is clearly faster than one at 47.
 * 2.2: 37 % faster on screen than the first design (1.6). The km/h on
 * the roundels and the limits do not change.
 */
const PACE = 2.2
/** The gaps between new vehicles are 45 % shorter than at first. */
const L3_GAP = 0.55
const BOOST_END = 250
/**
 * Far away, vehicles drive this much faster, so the next one comes soon.
 * Near the player (y < SEE + FAR_END) they drive at their own speed again,
 * so drivers and speeds read the same as before.
 */
const FAR = 1.7
const FAR_END = 80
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
const PERSON = {shirt: '#f2c230', hair: '#4a2c1a', skin: '#e5a882'}
const LEN: Record<V3Kind, number> = {
  car: 46,
  bike: 36,
  truck: 80,
  amb: 56,
  fire: 92,
}
/** Half width of the soft shadow. */
const HALF: Record<V3Kind, number> = {
  car: 17,
  bike: 5,
  truck: 19,
  amb: 16,
  fire: 19,
}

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

const isEmergency = (k: V3Kind): k is 'amb' | 'fire' =>
  k === 'amb' || k === 'fire'

export class Highway3 {
  V: V3[] = []
  #R: () => number = rng(1)
  #nextT = 0.5
  /** True until the first vehicle of the level comes. */
  #first = true
  #ambNext = 14
  #id = 0
  /** True after the player pressed the Clear button. */
  #cleared = false
  #hooks: Highway3Hooks

  constructor(hooks: Highway3Hooks) {
    this.#hooks = hooks
  }

  /** Starts Level 3 traffic. clk: engine clock. */
  reset(seed: number, clk: number): void {
    this.V = []
    this.#R = rng(seed ^ 0x3d4e5f61)
    const R = this.#R
    this.#nextT = clk + 0.3 + R() * 0.6
    this.#first = true
    // The first emergency vehicle comes soon (4-7 s), so every run sees one.
    this.#ambNext = clk + 4 + R() * 3
    this.#cleared = false
  }

  /** The emergency vehicle on the road, or null. */
  get emergency(): 'amb' | 'fire' | null {
    const e = this.V.find(v => isEmergency(v.kind))
    return e && isEmergency(e.kind) ? e.kind : null
  }

  /** True while an emergency vehicle is on the road and not cleared. */
  get corridorNeeded(): boolean {
    return (
      !this.#cleared && this.V.some(v => isEmergency(v.kind) && v.y < Y0 - 40)
    )
  }

  /** The player pressed the Clear button: drivers move aside. */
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
        if (v.lane === l && !isEmergency(v.kind)) {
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

  /** Time to the next vehicle: as in Level 2. */
  #gap(): number {
    const r = this.#R()
    if (r < 0.18) return (0.55 + this.#R() * 0.3) * L3_GAP
    if (r < 0.3) return (2.1 + this.#R() * 0.75) * L3_GAP
    return (1.05 + this.#R() * 1.05) * L3_GAP
  }

  /** One new vehicle: a car, a scooter or a truck. Some break a rule. */
  #spawn(clk: number): void {
    const R = this.#R
    const r = R()
    const kind: 'car' | 'bike' | 'truck' =
      r < 0.5 ? 'car' : r < 0.8 ? 'bike' : 'truck'
    const rr = R()
    const rs = R()
    const col = pick(CAR_COLS, R())
    const plate = this.#plate()
    const lane = this.#pickLane(LEN[kind])
    if (lane === null) return
    let vio: V3Vio | null = null
    // Cars: 25 % phone, 25 % no belt, 30 % speeding. Scooters: 40 % no
    // helmet, 35 % speeding. Trucks: 60 % speeding, 20 % phone.
    if (kind === 'car') {
      if (rr < 0.25) vio = 'phone'
      else if (rr < 0.5) vio = 'belt'
      else if (rr < 0.8) vio = 'speed'
    } else if (kind === 'bike') {
      if (rr < 0.4) vio = 'helmet'
      else if (rr < 0.75) vio = 'speed'
    } else if (rr < 0.6) vio = 'speed'
    else if (rr < 0.8) vio = 'phone'
    // Speeders: 7-30 km/h over the limit. Others: 3-30 % under it.
    const lim = LIMITS[kind]
    const kmh =
      vio === 'speed'
        ? lim + 7 + Math.floor(rs * 24)
        : lim - 3 - Math.floor(rs * lim * 0.27)
    // Road speed follows the roundel: a speeder passes the others.
    const sp = kmh * PACE
    this.#add(kind, lane, sp, kmh, vio, col, plate, clk)
  }

  #add(
    kind: V3Kind,
    lane: Lane,
    sp: number,
    kmh: number,
    vio: V3Vio | null,
    col: string,
    plate: string,
    clk: number,
  ): V3 {
    const x = L3_LANES[lane]
    const v: V3 = {
      id: this.#id++,
      kind,
      lane,
      x,
      tx: x,
      y: Y0,
      v: sp * 0.8,
      sp,
      len: LEN[kind],
      kmh,
      vio,
      hit: null,
      fined: false,
      plate,
      col,
      passed: false,
      bb: null,
      t0: clk,
      ideal: (Y0 - EXIT) / sp,
    }
    this.V.push(v)
    return v
  }

  /**
   * An ambulance or a fire engine comes in one lane. Some drivers ahead
   * of it in that lane do not move aside: they block it.
   */
  #spawnAmb(clk: number): void {
    const R = this.#R
    const lane = pick([0, 1, 2] as const, R())
    const kind = R() < 0.5 ? 'fire' : 'amb'
    if (!this.#laneFree(lane, LEN[kind])) return
    for (const v of this.V)
      if (v.lane === lane && !isEmergency(v.kind) && !v.vio && R() < 0.45)
        v.vio = 'block'
    const kmh = 95 + Math.floor(R() * 20)
    this.#add(
      kind,
      lane,
      kmh * PACE,
      kmh,
      null,
      kind === 'fire' ? '#e0322d' : '#f3f4f6',
      kind === 'fire' ? 'FIR-101' : 'AMB-108',
      clk,
    )
    this.#cleared = false
    this.#hooks.onAmbSpawn(kind)
  }

  #mark(v: V3): void {
    if (!v.vio) return
    if (v.vio === 'block')
      v.hit =
        this.emergency === 'fire'
          ? 'Blocking the fire engine'
          : 'Blocking the ambulance'
    else v.hit = VT3[v.vio]
  }

  /** A free lane next to v (with room around it), or null. */
  #freeLane(v: V3): Lane | null {
    const opts: Lane[] = v.lane === 1 ? [0, 2] : v.lane === 0 ? [1, 2] : [1, 0]
    for (const l of opts) {
      const busy = this.V.some(
        o => o !== v && o.lane === l && Math.abs(o.y - v.y) < o.len + v.len + 6,
      )
      if (!busy) return l
    }
    return null
  }

  #moveTo(v: V3, l: Lane): void {
    v.lane = l
    v.tx = L3_LANES[l]
  }

  update(dt: number, clk: number, playing: boolean): void {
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
        this.#ambNext = clk + 20 + this.#R() * 12
      }
    }
    const amb = this.V.find(v => isEmergency(v.kind))
    for (const v of this.V) {
      // Lane change: slide toward the new lane.
      if (v.x !== v.tx) {
        const d = v.tx - v.x
        const step = 46 * dt
        v.x = Math.abs(d) <= step ? v.tx : v.x + Math.sign(d) * step
      }
      // After the Clear button, drivers ahead of the emergency vehicle
      // move aside. Blockers stay.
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
        } else if (gap < 320) {
          const l = this.#freeLane(v)
          if (l !== null) this.#moveTo(v, l)
        }
      }
      let lim = -1e9
      let ahead: V3 | null = null
      for (const o of this.V)
        if (
          o !== v &&
          o.lane === v.lane &&
          o.y < v.y &&
          (!ahead || o.y > ahead.y)
        )
          ahead = o
      if (ahead) {
        lim = ahead.y + ahead.len + 10
        // A faster vehicle passes a slower one once (far from the player).
        const room = v.y - lim
        if (
          !v.passed &&
          !isEmergency(v.kind) &&
          v.vio !== 'block' &&
          ahead.sp < v.sp - 4 &&
          room < 90 &&
          v.y > SLOW + 120
        ) {
          const l = this.#freeLane(v)
          if (l !== null) {
            this.#moveTo(v, l)
            v.passed = true
          }
        }
      }
      // Slow down near the player so the driver is clear.
      const want = isEmergency(v.kind)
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
      v.y = Math.max(v.y - v.v * dt, Math.min(v.y, lim))
      // Speeding counts once the roundel shows. The others when near.
      if (v.vio && !v.hit) {
        if (v.vio === 'speed' && v.y < Y0 - FADE) this.#mark(v)
        else if (
          v.y < SEE &&
          (v.vio === 'phone' || v.vio === 'belt' || v.vio === 'helmet')
        )
          this.#mark(v)
      }
    }
    // A fined blocker moves aside at once.
    if (amb)
      for (const v of this.V)
        if (v.fined && v.vio === 'block' && v.lane === amb.lane) {
          const l = this.#freeLane(v)
          if (l !== null) this.#moveTo(v, l)
        }
    this.V = this.V.filter(v => {
      if (v.y > EXIT) return true
      if (playing) {
        if (isEmergency(v.kind)) this.#hooks.onAmbExit(clk - v.t0 < v.ideal + 3)
        else if (v.hit && !v.fined) this.#hooks.onMiss(v)
      }
      return false
    })
  }

  /** Stamp text for a fine: the plate and the rule. */
  stamp(v: V3): string {
    if (!v.vio) return v.plate
    if (v.vio === 'speed') return `${v.plate} · ${v.kmh} km/h`
    return `${v.plate} · ${SHORT[v.vio]}`
  }

  /** True while an ambulance (siren) is on the road. */
  get siren(): boolean {
    return this.V.some(v => v.kind === 'amb')
  }

  /** True while a fire engine (bell) is on the road. */
  get bell(): boolean {
    return this.V.some(v => v.kind === 'fire')
  }

  /**
   * Draws the moving traffic (the highway is cached), then a speed
   * roundel over every vehicle. Each vehicle grows its own tap box.
   */
  draw(hv: HighwayView, t: number): void {
    hv.t = t
    const g = hv.g
    /** Scale of a vehicle: 1 near the player, up to 1 + BOOST far away. */
    const boost = (v: V3): number =>
      1 + BOOST * Math.max(0, Math.min(1, (v.y - BOOST_END) / (Y0 - BOOST_END)))
    /** Draws f scaled by s about the vehicle's front on the road. */
    const scaled = (v: V3, s: number, f: () => void): Pt => {
      const a = hv.P(v.x, v.y, 0)
      g.save()
      g.translate(a[0], a[1])
      g.scale(s, s)
      g.translate(-a[0], -a[1])
      f()
      g.restore()
      return a
    }
    for (const v of this.V) {
      const w = HALF[v.kind]
      scaled(v, boost(v), () =>
        hv.softShadow(v.x - w, v.y - 2, v.x + w, v.y + v.len + 2),
      )
    }
    const list = [...this.V].sort((a, b) => b.y - a.y)
    const fade = (v: V3): number => Math.max(0, Math.min(1, (v.y - EXIT) / 24))
    for (const v of list) {
      // Snoovatars can load after the vehicle comes: try again until one is.
      if (v.kind !== 'amb' && !v.av) v.av = this.#hooks.pickAvatar(v.id)
      g.globalAlpha = fade(v)
      hv.acc = [1e9, 1e9, -1e9, -1e9]
      const av = v.av ?? null
      const s = boost(v)
      const at = scaled(v, s, () => this.#drawOne(hv, v, av))
      const b = hv.acc
      // The tap box grows with the drawing.
      v.bb =
        b[0] < b[2]
          ? [
              at[0] + (b[0] - at[0]) * s,
              at[1] + (b[1] - at[1]) * s,
              at[0] + (b[2] - at[0]) * s,
              at[1] + (b[3] - at[1]) * s,
            ]
          : null
      hv.acc = null
      g.globalAlpha = 1
    }
    // Roundels on top of all vehicles, far ones first.
    for (const v of list) {
      const a = Math.min(fade(v), Math.max(0, Math.min(1, (Y0 - v.y) / FADE)))
      if (a <= 0) continue
      const [dy, z] =
        v.kind === 'car'
          ? [26, v.vio === 'phone' ? 52 : 44]
          : v.kind === 'bike'
            ? [22, 50]
            : v.kind === 'truck'
              ? [20, v.vio === 'phone' ? 62 : 54]
              : v.kind === 'fire'
                ? [20, 52]
                : [20, 46]
      hv.acc = v.bb ? [...v.bb] : [1e9, 1e9, -1e9, -1e9]
      // The roundel stays over the scaled vehicle.
      hv.boost = boost(v)
      hv.anchor = hv.P(v.x, v.y, 0)
      hv.roundel(v.x, v.y + dy, z, v.kmh, v.vio === 'speed', a)
      hv.boost = 1
      const b = hv.acc
      v.bb = b[0] < b[2] ? [b[0], b[1], b[2], b[3]] : null
      hv.acc = null
    }
  }

  /** One vehicle, by kind (no roundel). */
  #drawOne(hv: HighwayView, v: V3, av: Avatar | null): void {
    if (v.kind === 'car')
      hv.car({
        lane: v.lane,
        x: v.x,
        y: v.y,
        av,
        col: v.col,
        plate: v.plate,
        phone: v.vio === 'phone',
        belt: v.vio !== 'belt',
        ...PERSON,
      })
    else if (v.kind === 'bike')
      hv.scooter({
        lane: v.lane,
        x: v.x,
        y: v.y,
        av,
        plate: v.plate,
        helmet: v.vio !== 'helmet',
      })
    else if (v.kind === 'truck')
      hv.truck({
        x: v.x,
        y: v.y,
        plate: v.plate,
        av,
        phone: v.vio === 'phone',
        belt: true,
      })
    else if (v.kind === 'fire')
      hv.fireEngine({x: v.x, y: v.y, plate: v.plate, av})
    else hv.ambulance({lane: v.lane, x: v.x, y: v.y})
  }
}
