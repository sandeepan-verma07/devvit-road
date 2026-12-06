/**
 * Car sprites (public/cars/), from Sandeepan's 360° car sheet. One car,
 * 5 body colours (blue as drawn; red, pink, green and yellow sampled from
 * his car images). The grey sheet background is keyed out; the game draws
 * its own soft shadow under the car.
 *
 * - car_<col>.webp: the back view (drives up-right, away from the camera),
 *   for Level 1.
 * - front_<col>.webp: the front view (comes toward the camera), for
 *   Levels 2 and 3. The driver is drawn into its windscreen (level2.ts).
 *
 * Until the sprites load (or if one fails), the game draws its own cars.
 */

export type BB = [number, number, number, number]
type Pt2 = readonly [number, number]
type CarCol = 'blue' | 'red' | 'pink' | 'green' | 'yellow'

const COLS: readonly CarCol[] = ['blue', 'red', 'pink', 'green', 'yellow']

// ---------------------------------------------------------------- back view
/**
 * Sprite size, and where the right-rear and right-front tyres touch the
 * road (px). These 2 points are pinned to the same points of the game car.
 */
const W = 320
const H = 246
const RR: Pt2 = [140, 245]
const FR: Pt2 = [277, 168]
const SPR_LEN = Math.hypot(FR[0] - RR[0], FR[1] - RR[1])
const SPR_ANG = Math.atan2(FR[1] - RR[1], FR[0] - RR[0])
const MX = (RR[0] + FR[0]) / 2
const MY = (RR[1] + FR[1]) / 2
/** Where the tyres touch the road, as a share of the car length from the front. */
export const CAR_FRONT_TYRE = 0.17
export const CAR_REAR_TYRE = 0.837

// --------------------------------------------------------------- front view
/** Front sprite size (px). The tyres touch the road at the bottom row. */
const FW = 182
const FH = 212
/** Windscreen corners in the front sprite (px): TL, TR, BR, BL. */
const WS: readonly Pt2[] = [
  [36, 35],
  [145, 35],
  [155, 87],
  [25, 88],
]
/** Bumper centre and plate height in the front sprite (px). */
const PLATE: Pt2 = [91, 183]
/** Width of a Level 2 sprite car in world units (Level 3: 30, wider lanes). */
export const FRONT_W = 27
/** Height / width of the front sprite. */
export const FRONT_AR = FH / FW

/**
 * Game car colours (CARC in engine.ts, CAR_COLS in level2game.ts and
 * level3game.ts) to sprite colours. Other colours get a fixed pick.
 */
const BY_HEX: Record<string, CarCol> = {
  '#2f6fe0': 'blue',
  '#e84a2e': 'red',
  '#f6b93b': 'yellow',
  '#27c26c': 'green',
  '#8e5cf0': 'pink',
  '#17b8a6': 'blue',
  '#ff6f91': 'pink',
  '#f2f2ee': 'yellow',
  '#3a3f4b': 'blue',
  '#c0392b': 'red',
  '#7ed957': 'green',
}
const colOf = (hex: string): CarCol => {
  const c = BY_HEX[hex]
  if (c) return c
  let h = 0
  for (const ch of hex) h = (h * 31 + ch.charCodeAt(0)) | 0
  return COLS[Math.abs(h) % COLS.length] ?? 'blue'
}

const IMGS = new Map<string, HTMLImageElement>()
let state: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
const waiting: (() => void)[] = []

/** Loads the car sprites once. onReady runs when all are decoded. */
export function loadCars(onReady: () => void): void {
  if (state === 'ready') {
    onReady()
    return
  }
  waiting.push(onReady)
  if (state !== 'idle') return
  state = 'loading'
  const names = COLS.flatMap(c => [`car_${c}`, `front_${c}`])
  const all = names.map(async name => {
    const img = new Image()
    img.src = `cars/${name}.webp`
    await img.decode()
    IMGS.set(name, img)
  })
  Promise.all(all).then(
    () => {
      state = 'ready'
      for (const f of waiting.splice(0)) f()
    },
    (err: unknown) => {
      state = 'failed'
      console.warn('[cars] sprites not loaded, drawn cars stay', err)
    },
  )
}

/** True when every car sprite is loaded. */
export function carsReady(): boolean {
  return state === 'ready'
}

/**
 * Draws a car with its right-rear tyre at screen point rear and its
 * right-front tyre at front (where the tyres touch the road). The picture
 * turns a little so the wheels follow the lane. Returns the tap box, or
 * null if the sprite is not loaded.
 */
export function drawCarSprite(
  g: CanvasRenderingContext2D,
  hex: string,
  rear: Pt2,
  front: Pt2,
): BB | null {
  const img = IMGS.get(`car_${colOf(hex)}`)
  if (!img) return null
  const dx = front[0] - rear[0]
  const dy = front[1] - rear[1]
  const sc = Math.hypot(dx, dy) / SPR_LEN
  const turn = Math.atan2(dy, dx) - SPR_ANG
  const cx = (rear[0] + front[0]) / 2
  const cy = (rear[1] + front[1]) / 2
  g.save()
  g.translate(cx, cy)
  g.rotate(turn)
  g.drawImage(img, -MX * sc, -MY * sc, W * sc, H * sc)
  g.restore()
  // Tap box: the turned picture's corners.
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [px, py] of [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ] as const) {
    const u = (px - MX) * sc
    const v = (py - MY) * sc
    const x = cx + u * c - v * s
    const y = cy + u * s + v * c
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return [x0, y0, x1, y1]
}

export type FrontCar = {
  /** Screen box of the picture. */
  bb: BB
  /** Windscreen corners on screen: TL, TR, BR, BL. */
  ws: [Pt2, Pt2, Pt2, Pt2]
  /** Bumper centre on screen, and the plate height (px). */
  plate: Pt2
  plateH: number
  /** Pixels per sprite pixel. */
  sc: number
}

/**
 * Draws the front view of a car, centred on screen x = cx, with the tyres
 * on screen y = base, widthPx wide. Returns its screen places, or null if
 * the sprite is not loaded.
 */
export function drawFrontCar(
  g: CanvasRenderingContext2D,
  hex: string,
  cx: number,
  base: number,
  widthPx: number,
): FrontCar | null {
  const img = IMGS.get(`front_${colOf(hex)}`)
  if (!img) return null
  const sc = widthPx / FW
  const x0 = cx - (FW / 2) * sc
  const y0 = base - FH * sc
  g.drawImage(img, x0, y0, FW * sc, FH * sc)
  const at = (p: Pt2): Pt2 => [x0 + p[0] * sc, y0 + p[1] * sc]
  const [tl, tr, br, bl] = WS as [Pt2, Pt2, Pt2, Pt2]
  return {
    bb: [x0, y0, x0 + FW * sc, base],
    ws: [at(tl), at(tr), at(br), at(bl)],
    plate: at(PLATE),
    plateH: 13 * sc,
    sc,
  }
}
