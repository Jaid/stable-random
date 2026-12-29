import type {Easing, EasingName} from './lib/easings.ts'

import {resolveEasing} from './lib/easings.ts'
import IngredientHash from './lib/IngredientHash.ts'
import {checkAmount, makeIndexDraw, makeItemDraw, withFullCopies} from './lib/itemDraws.ts'
import RollStream from './lib/RollStream.ts'

export type Arrayable<Value> = ReadonlyArray<Value> | Value
export type BytesOptions = {
  /** a nonnegative safe integer; 0 gives an empty array */
  size: number
}
/** an ID in the chain; `7` and `'7'` name the same thing */
export type StableId = number | string
/** shared by every child; numbers count as decimal text and bytes are distinct from text */
export type StableSeed = Uint8Array | number | string
export type StableRandomOptions = {
  /** the first IDs of the chain, one or several */
  id?: Arrayable<StableId> | undefined
  seed?: StableSeed | undefined
  /** how many outputs to discard at the start of each roll, 10 by default; children inherit this setting */
  warmup?: number | undefined
}
export type RollBooleanOptions = {
  /** how likely `true` is, from 0 for never to 1 for always, by default 0.5 */
  chance?: number | undefined
}
export type RollOptions = {
  /** a function or built-in curve name that reshapes a uniform roll in [0, 1); for radii, triangular rolls and variations it shapes the distance from the center */
  easing?: Easing | EasingName | undefined
}
export type RollItemOptions<Item> = RollOptions & {
  /** relative weight per entry, in input order or computed once per entry; 0 excludes an entry */
  weights?: ((item: Item, index: number) => number) | ReadonlyArray<number> | undefined
}

const defaultTriangularOptions: RollOptions = {
  // With linearly decreasing density, the probability of going farther than a fraction d of the way is (1 − d)².
  easing: t => 1 - Math.sqrt(1 - t),
}
const defaultWarmup = 10
const isId = (value: unknown): value is StableId => typeof value === 'number' || typeof value === 'string'
const isIdList = (id: Arrayable<StableId>): id is ReadonlyArray<StableId> => Array.isArray(id)
const integerSpan = (from: number, to: number) => {
  const span = Math.abs(to - from)
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || !Number.isSafeInteger(span)) {
    throw new RangeError(`Cannot roll an integer between ${from} and ${to}: both have to be safe integers at most 2 ** 53 − 1 apart.`)
  }
  return span
}

/**
 * Rolls depend on the seed, ID chain and index, not on call order.
 * Use {@link next} to advance the index or {@link makeChild} for an independent chain.
 */
export default class StableRandom {
  private readonly chain: ReadonlyArray<StableId>
  // Defer freezing until the first read so instances that only roll never pay for it.
  private frozenChain: ReadonlyArray<StableId> | undefined
  private readonly hash: IngredientHash
  private position = 0
  private readonly seedValue: StableSeed | undefined
  private readonly warmupRounds: number

  constructor({id = [], seed, warmup = defaultWarmup}: StableRandomOptions = {}) {
    const ids = isIdList(id) ? [...id] : [id]
    if (!ids.every(isId)) {
      throw new TypeError('An ID has to be a number or a string.')
    }
    if (seed !== undefined && !isId(seed) && !(seed instanceof Uint8Array)) {
      throw new TypeError('A seed has to be a number, a string or a Uint8Array.')
    }
    if (!Number.isSafeInteger(warmup) || warmup < 0) {
      throw new RangeError(`A warm-up has to be a nonnegative safe integer, got ${warmup}.`)
    }
    this.warmupRounds = warmup
    this.chain = ids
    this.seedValue = seed instanceof Uint8Array ? new Uint8Array(seed) : seed
    this.hash = (new IngredientHash).absorb(this.seedValue)
    for (const part of ids) {
      this.hash.absorb(part)
    }
  }

  /** the frozen chain of IDs, including those of every parent */
  get ids() {
    this.frozenChain ??= Object.freeze(this.chain)
    return this.frozenChain
  }

  /** the current index, starting at 0 */
  get index() {
    return this.position
  }

  /** the original seed; a byte seed comes as a fresh copy, so changing it cannot reseed future children */
  get seed() {
    return this.seedValue instanceof Uint8Array ? new Uint8Array(this.seedValue) : this.seedValue
  }

  /** how many outputs every roll discards before its first draw */
  get warmup() {
    return this.warmupRounds
  }

  /** a fresh array of `size` bytes; a larger draw at the same index extends the same sequence */
  bytes({size}: BytesOptions) {
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new RangeError(`A byte count has to be a nonnegative safe integer, got ${size}.`)
    }
    return this.makeStream().bytes(size)
  }

  /** `true` with the given percentage chance, from 0 for never to 100 for always */
  chance(percentage = 50) {
    return this.rollBoolean({chance: percentage / 100})
  }

  /**
   * Appends one or more IDs and inherits the seed and warm-up, but always starts at index 0.
   * Passing several IDs at once is equivalent to making one child after another.
   */
  makeChild(id: Arrayable<StableId>) {
    return new StableRandom({
      id: isIdList(id) ? [...this.chain, ...id] : [...this.chain, id],
      seed: this.seedValue,
      warmup: this.warmupRounds,
    })
  }

  /** Advances this instance without affecting its children. */
  next() {
    this.position++
    return this
  }

  /** a random subset in input order; whole copies of the input precede any remaining picks */
  pick<const Item>(items: ReadonlyArray<Item>, amount = 1, options?: RollItemOptions<Item>) {
    checkAmount(items.length, amount)
    const draw = makeIndexDraw(items, options?.weights, amount, resolveEasing(options?.easing))
    return withFullCopies(items, amount, take => draw(this.makeStream(), take).toSorted((a, b) => a - b).map(index => items[index]))
  }

  /** a uniform float from 0 up to, but not including, 1, or the result of applying `easing` to that float */
  roll(options?: RollOptions) {
    const value = this.makeStream().float()
    const easing = resolveEasing(options?.easing)
    return easing ? easing(value) : value
  }

  /** `true` or `false`, both as likely unless `chance` says otherwise */
  rollBoolean(options?: RollBooleanOptions) {
    const chance = options?.chance ?? 0.5
    if (!(chance >= 0 && chance <= 1)) {
      throw new RangeError(`A chance has to lie between 0 and 1, got ${chance}.`)
    }
    return this.makeStream().boolean(chance)
  }

  /** an integer from 0 to `limit`, both included; a negative limit rolls from it up to 0 */
  rollInteger(limit: number, options?: RollOptions): number
  /** an integer between `from` and `to`, both included, in either order */
  rollInteger(from: number, to: number, options?: RollOptions): number
  rollInteger(from: number, to: RollOptions | number = 0, options?: RollOptions) {
    if (typeof to !== 'number') {
      options = to
      to = 0
    }
    const size = integerSpan(from, to) + 1
    const easing = resolveEasing(options?.easing)
    return Math.min(from, to) + this.makeStream().below(size, easing)
  }

  /** an integer from −`radius` to `radius`, both included */
  rollIntegerRadius(radius: number) {
    return this.rollInteger(-radius, radius)
  }

  /** one entry, uniform unless `weights` or `easing` changes its odds */
  rollItem<const Item>(items: ReadonlyArray<Item>, options?: RollItemOptions<Item>) {
    checkAmount(items.length, 1)
    const draw = makeItemDraw(items, options?.weights, 1, resolveEasing(options?.easing))
    return draw(this.makeStream())
  }

  /** a signed offset within `radius`; with easing, the distance from zero and the direction are rolled independently */
  rollRadius(radius: number, options?: RollOptions) {
    if (!Number.isFinite(radius)) {
      throw new RangeError(`A radius has to be finite, got ${radius}.`)
    }
    const reach = Math.abs(radius)
    const easing = resolveEasing(options?.easing)
    if (easing) {
      const stream = this.makeStream()
      const distance = stream.boundedFloat(easing) * reach
      // Adding 0 turns −0 into 0, here and below.
      return (stream.boolean() ? -distance : distance) + 0
    }
    return (this.roll() * 2 - 1) * reach + 0
  }

  /**
   * Rolls from `center` toward `floor` or `ceiling` with equal odds, regardless of each side’s length.
   * The default density falls linearly toward either end. An explicit easing replaces the distance curve on both sides.
   */
  rollTriangular(floor: number, center: number, ceiling: number, options?: RollOptions) {
    if (!Number.isFinite(floor) || !Number.isFinite(center) || !Number.isFinite(ceiling) || floor > center || center > ceiling) {
      throw new RangeError(`Expected finite values with floor ≤ center ≤ ceiling, got ${floor}, ${center} and ${ceiling}.`)
    }
    const offset = this.rollRadius(1, options?.easing === undefined ? defaultTriangularOptions : options)
    const edge = offset < 0 ? floor : ceiling
    const distance = Math.abs(offset)
    if (distance === 1) {
      return edge
    }
    // Opposite signs can make the difference overflow even when both endpoints are finite.
    const span = edge - center
    return Number.isFinite(span) ? center + span * distance : center * (1 - distance) + edge * distance
  }

  /** independent draws with replacement, in draw order */
  sample<const Item>(items: ReadonlyArray<Item>, amount = items.length, options?: RollItemOptions<Item>) {
    checkAmount(items.length, amount)
    const draw = makeItemDraw(items, options?.weights, amount, resolveEasing(options?.easing))
    const stream = this.makeStream()
    return Array.from({length: amount}, () => draw(stream))
  }

  /** draws without replacement in random order, starting a fresh shuffle whenever the input runs out */
  shuffle<const Item>(items: ReadonlyArray<Item>, amount = items.length, options?: RollItemOptions<Item>) {
    checkAmount(items.length, amount)
    const draw = makeIndexDraw(items, options?.weights, amount, resolveEasing(options?.easing))
    const stream = this.makeStream()
    const result: Array<Item> = []
    while (result.length < amount) {
      for (const index of draw(stream, Math.min(items.length, amount - result.length))) {
        result.push(items[index])
      }
    }
    return result
  }

  /** a contiguous slice without wrapping; `easing` shapes its start and whole copies precede any remainder */
  slice<const Item>(items: ReadonlyArray<Item>, amount = 1, options?: RollOptions) {
    checkAmount(items.length, amount)
    const easing = resolveEasing(options?.easing)
    return withFullCopies(items, amount, take => {
      const start = this.makeStream().below(items.length - take + 1, easing)
      return items.slice(start, start + take)
    })
  }

  /** a float within `delta` of `base`; easing shapes the distance from `base` */
  vary(base: number, delta: number, options?: RollOptions) {
    if (!Number.isFinite(base)) {
      throw new RangeError(`A base has to be finite, got ${base}.`)
    }
    return base + this.rollRadius(delta, options)
  }

  /** an integer within `delta` of `base`, both ends included; easing shapes the distance from `base` */
  varyInteger(base: number, delta: number, options?: RollOptions) {
    if (!Number.isSafeInteger(base) || !Number.isSafeInteger(delta)) {
      throw new RangeError(`An integer base and delta have to be safe integers, got ${base} and ${delta}.`)
    }
    const from = base - delta
    const to = base + delta
    if (options?.easing === undefined) {
      return this.rollInteger(from, to)
    }
    const radius = integerSpan(from, to) / 2
    // Rounding the distance gives the base half a unit on each side, so the radius grows by half a unit to give the outermost bins a full unit too.
    const offset = this.rollRadius(radius + 0.5, options)
    const distance = Math.min(radius, Math.round(Math.abs(offset)))
    return base + Math.sign(offset) * distance
  }

  // Clone the seed and ID prefix so rolls at this index always start from the same state.
  private makeStream() {
    return new RollStream(this.hash.clone().absorb(this.position).finish(), this.warmupRounds)
  }
}
