import type {Easing} from './easings.ts'

const mantissa = 2 ** 53

/** Each roll starts Chris Doty-Humphrey’s sfc32 with a fresh 128-bit state. */
export default class RollStream {
  private a: number
  private b: number
  private c: number
  private d: number

  constructor([a, b, c, d]: readonly [number, number, number, number], warmup: number) {
    this.a = a
    this.b = b
    this.c = c
    this.d = d
    for (let i = 0; i < warmup; i++) {
      this.word()
    }
  }

  /** an index in [0, size), with up to 2 ** 53 equal-width bins */
  below(size: number, easing?: Easing) {
    if (easing) {
      return Math.min(size - 1, Math.floor(this.boundedFloat(easing) * size))
    }
    // Whatever lies past the last whole multiple of the size would favor the lowest results.
    const limit = mantissa - mantissa % size
    let drawn = this.integer()
    while (drawn >= limit) {
      drawn = this.integer()
    }
    return drawn % size
  }

  boolean(chance = 0.5) {
    return this.float() < chance
  }

  boundedFloat(easing: Easing) {
    const eased = easing(this.float())
    if (!Number.isFinite(eased)) {
      throw new RangeError(`A bounded roll’s easing curve has to return a finite number, got ${eased}.`)
    }
    return Math.min(1, Math.max(0, eased))
  }

  /** Draws four bytes per word, least significant byte first on every platform. */
  bytes(size: number) {
    const bytes = new Uint8Array(size)
    let word = 0
    for (let i = 0; i < size; i++) {
      if (i % 4 === 0) {
        word = this.word()
      }
      bytes[i] = word & 0xFF
      word >>>= 8
    }
    return bytes
  }

  /** a 53-bit draw in [0, 1) */
  float() {
    return this.integer() / mantissa
  }

  // Use 27 and 26 high bits to fill the significand without rounding.
  private integer() {
    const high = this.word() >>> 5
    const low = this.word() >>> 6
    return high * 2 ** 26 + low
  }

  private word() {
    const sum = this.a + this.b + this.d >>> 0
    this.d = this.d + 1 >>> 0
    this.a = (this.b ^ this.b >>> 9) >>> 0
    this.b = this.c + (this.c << 3) >>> 0
    this.c = (this.c << 21 | this.c >>> 11) + sum >>> 0
    return sum
  }
}
