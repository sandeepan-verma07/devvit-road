/**
 * Snoovatars: load the image, cut out the head and body, find the head for
 * the helmet. Used by Level 1 (scooter riders) and Level 2 (drivers and
 * riders).
 */

/** Screen box: min x, min y, max x, max y. */
type BB = [number, number, number, number]

/** Top part of the avatar that shows (head and body, no legs). */
const AV_CROP = 0.72
/**
 * Helmet dome, as parts of the drawn width/height. Used only when the image
 * pixels cannot be read; else findHead() fits it to the head.
 */
const AV_HELM = {x: 0.5, y: 0.27, rx: 0.3, ry: 0.18}

/** A Snoovatar, ready to draw as a rider or a driver. */
export type Avatar = {
  /** Head and body of the avatar. The bottom fades out into the seat. */
  spr: HTMLCanvasElement
  /** Width / height of spr. */
  ar: number
  /**
   * Helmet dome, as parts of the sprite width (x, rx) and height (y, ry):
   * centre of the rim, half width, dome height.
   */
  helm: {x: number; y: number; rx: number; ry: number}
}

/** Loads an image. With cors, the server must allow it (for trimming). */
export function loadImage(
  url: string,
  cors: boolean,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (cors) img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => (img.naturalWidth ? resolve(img) : reject(Error(url)))
    img.onerror = () => reject(Error(url))
    img.src = url
  })
}

/**
 * The box around the visible pixels of an image: x0, y0, x1, y1. Null when
 * the pixels cannot be read (an image without CORS) or the image is empty.
 */
function trimBox(img: HTMLImageElement): BB | null {
  const H = 120
  const W = Math.max(1, Math.round((img.naturalWidth / img.naturalHeight) * H))
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d', {willReadFrequently: true})
  if (!g) return null
  g.drawImage(img, 0, 0, W, H)
  let px: Uint8ClampedArray
  try {
    px = g.getImageData(0, 0, W, H).data
  } catch {
    return null
  }
  let x0 = W
  let y0 = H
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if ((px[(y * W + x) * 4 + 3] ?? 0) > 24) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
  if (x1 < 0) return null
  const kx = img.naturalWidth / W
  const ky = img.naturalHeight / H
  return [x0 * kx, y0 * ky, (x1 + 1) * kx, (y1 + 1) * ky]
}

/**
 * Finds the head in a Snoovatar sprite: the widest row in the top part.
 * The helmet then covers the top of the head and leaves the eyes free.
 * Null when the pixels cannot be read.
 */
function findHead(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
): Avatar['helm'] | null {
  let px: Uint8ClampedArray
  try {
    px = g.getImageData(0, 0, w, h).data
  } catch {
    return null
  }
  // Longest run of solid pixels in each row: [start, length].
  const runs: [number, number][] = []
  const rows = Math.floor(h * 0.6)
  for (let y = 0; y < rows; y++) {
    let best: [number, number] = [0, 0]
    let st = -1
    for (let x = 0; x <= w; x++) {
      const solid = x < w && (px[(y * w + x) * 4 + 3] ?? 0) > 40
      if (solid && st < 0) st = x
      if (!solid && st >= 0) {
        if (x - st > best[1]) best = [st, x - st]
        st = -1
      }
    }
    runs.push(best)
  }
  let wide = 0
  for (let y = 1; y < rows; y++)
    if ((runs[y]?.[1] ?? 0) > (runs[wide]?.[1] ?? 0)) wide = y
  const [x0, hw] = runs[wide] ?? [0, 0]
  if (hw < w * 0.2) return null
  // Head top: the first row at least half as wide as the head.
  const top = runs.findIndex(r => r[1] >= hw * 0.5)
  return {
    x: (x0 + hw / 2) / w,
    y: (top + hw * 0.2) / h,
    rx: (hw * 0.52) / w,
    ry: (hw * 0.32) / h,
  }
}

/** Cuts the head and body out of a Snoovatar and fades the bottom. */
export function makeAvatar(img: HTMLImageElement): Avatar | null {
  const box = trimBox(img) ?? [0, 0, img.naturalWidth, img.naturalHeight]
  const bw = box[2] - box[0]
  const bh = (box[3] - box[1]) * AV_CROP
  if (bw <= 0 || bh <= 0) return null
  const sh = 160
  const sw = Math.max(1, Math.round((sh * bw) / bh))
  const c = document.createElement('canvas')
  c.width = sw
  c.height = sh
  const g = c.getContext('2d', {willReadFrequently: true})
  if (!g) return null
  g.drawImage(img, box[0], box[1], bw, bh, 0, 0, sw, sh)
  const helm = findHead(g, sw, sh) ?? AV_HELM
  g.globalCompositeOperation = 'destination-out'
  const fade = g.createLinearGradient(0, sh * 0.78, 0, sh)
  fade.addColorStop(0, 'rgba(0,0,0,0)')
  fade.addColorStop(1, 'rgba(0,0,0,1)')
  g.fillStyle = fade
  g.fillRect(0, sh * 0.78, sw, sh * 0.22)
  return {spr: c, ar: sw / sh, helm}
}
