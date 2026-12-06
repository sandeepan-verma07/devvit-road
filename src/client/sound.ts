/**
 * Game sound (public/sounds/): background music and the recorded cheer
 * voices, played with Web Audio on the engine's AudioContext.
 *
 * - The music loops quietly behind the game (MUSIC_VOL).
 * - A cheer plays its recorded voice when the phrase is on screen. While
 *   the voice plays, the music and the game's sound effects are silent:
 *   only the voice is heard. Then they come back.
 * - Muted: no music, no voice, no effects.
 *
 * The files download in the background. If one fails, the game works
 * without it (game.ts then uses the device voice for the cheer).
 */

/** A cheer that has a recording (public/sounds/<key>.mp3). */
export type CheerKey = 'bravo' | 'letsgo' | 'welldone' | 'nailedit'

const FILES = ['music', 'bravo', 'letsgo', 'welldone', 'nailedit'] as const
type FileKey = (typeof FILES)[number]

/** Music volume (0 to 1). The file is loud, so this is low. */
const MUSIC_VOL = 0.22
/** The music loop: it restarts at this time (s). The file runs a bit past it. */
const LOOP_END = 27
/**
 * The voice starts this long after the phrase starts to pop in (s). The
 * pop-in takes 0.36 s; at 0.15 s the word is already readable. The voices
 * are cut so that the word starts at the first sample.
 */
const VOICE_DELAY = 0.15
/** How fast the music and effects go quiet before the voice (s). */
const DUCK_IN = 0.06
/** How fast the music comes back after the voice (s). */
const DUCK_OUT = 0.6

export class GameAudio {
  #ac: AudioContext | null = null
  #data = new Map<FileKey, Promise<ArrayBuffer | null>>()
  #buf = new Map<FileKey, AudioBuffer>()
  #music: GainNode | null = null
  #sfx: GainNode | null = null
  #loop: AudioBufferSourceNode | null = null
  #voice: AudioBufferSourceNode | null = null
  #wantMusic = false
  #muted = false
  /** Audio-clock time when the current voice ends (music comes back). */
  #voiceEnd = 0

  /** Starts the downloads. Needs no audio context (no tap yet). */
  prefetch(): void {
    for (const f of FILES) {
      if (this.#data.has(f)) continue
      this.#data.set(
        f,
        fetch(`sounds/${f}.mp3`)
          .then(r => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null),
      )
    }
  }

  /**
   * Connects to the engine's audio context (after a tap) and decodes the
   * files. Returns the node that the game's sound effects go into.
   */
  attach(ac: AudioContext): AudioNode {
    if (this.#ac === ac && this.#sfx) return this.#sfx
    this.#ac = ac
    this.#music = ac.createGain()
    this.#music.gain.value = this.#muted ? 0 : MUSIC_VOL
    this.#music.connect(ac.destination)
    this.#sfx = ac.createGain()
    this.#sfx.connect(ac.destination)
    this.prefetch()
    for (const f of FILES) void this.#decode(ac, f)
    return this.#sfx
  }

  async #decode(ac: AudioContext, f: FileKey): Promise<void> {
    const data = await this.#data.get(f)
    if (!data) {
      console.warn(`[sound] ${f}.mp3 did not load`)
      return
    }
    try {
      // slice: decodeAudioData takes the buffer, keep ours for a retry.
      const buf = await ac.decodeAudioData(data.slice(0))
      this.#buf.set(f, buf)
      if (f === 'music') this.#startLoop()
    } catch {
      console.warn(`[sound] ${f}.mp3 cannot be played here`)
    }
  }

  /** Starts the music (once it is loaded). Safe to call again. */
  startMusic(): void {
    this.#wantMusic = true
    this.#startLoop()
  }

  #startLoop(): void {
    const ac = this.#ac
    const buf = this.#buf.get('music')
    if (!this.#wantMusic || this.#loop || !ac || !buf || !this.#music) return
    const src = ac.createBufferSource()
    src.buffer = buf
    src.loop = true
    src.loopStart = 0
    src.loopEnd = Math.min(LOOP_END, buf.duration)
    src.connect(this.#music)
    src.start()
    this.#loop = src
  }

  /** Mute or unmute everything (music, voices, effects). */
  setMuted(muted: boolean): void {
    this.#muted = muted
    const ac = this.#ac
    if (!ac || !this.#music || !this.#sfx) return
    const t = ac.currentTime
    const speaking = t < this.#voiceEnd
    for (const [g, vol] of [
      [this.#music, MUSIC_VOL],
      [this.#sfx, 1],
    ] as const) {
      g.gain.cancelScheduledValues(t)
      g.gain.setValueAtTime(muted || speaking ? 0 : vol, t)
    }
    if (!muted && speaking) this.#restore(this.#voiceEnd)
  }

  /** Stops all sound while the game is hidden (saves battery). */
  setHidden(hidden: boolean): void {
    const ac = this.#ac
    if (!ac) return
    if (hidden) void ac.suspend().catch(() => undefined)
    else void ac.resume().catch(() => undefined)
  }

  /**
   * Plays the recorded voice of a cheer. Call it in the same frame that
   * shows the phrase. Returns false when the voice is not loaded (then the
   * caller can use another voice). When muted, it plays nothing and
   * returns true.
   */
  cheer(key: CheerKey): boolean {
    const ac = this.#ac
    const buf = this.#buf.get(key)
    if (!ac || !buf || !this.#music || !this.#sfx) return false
    if (this.#muted) return true
    const t = ac.currentTime
    const t0 = t + VOICE_DELAY
    const end = t0 + buf.duration
    this.#voiceEnd = end
    // Only the voice: the music and the effects go quiet first.
    for (const g of [this.#music, this.#sfx]) {
      g.gain.cancelScheduledValues(t)
      g.gain.setValueAtTime(g.gain.value, t)
      g.gain.linearRampToValueAtTime(0, t + DUCK_IN)
    }
    this.#restore(end)
    // A new cheer cuts the last voice (never two voices at once).
    try {
      this.#voice?.stop()
    } catch {
      // It has ended already.
    }
    const src = ac.createBufferSource()
    src.buffer = buf
    src.connect(ac.destination)
    src.start(t0)
    this.#voice = src
    return true
  }

  /** Brings the music and the effects back after the voice ends. */
  #restore(end: number): void {
    if (!this.#music || !this.#sfx || this.#muted) return
    this.#music.gain.setValueAtTime(0, end)
    this.#music.gain.linearRampToValueAtTime(MUSIC_VOL, end + DUCK_OUT)
    this.#sfx.gain.setValueAtTime(0, end)
    this.#sfx.gain.linearRampToValueAtTime(1, end + 0.02)
  }
}
