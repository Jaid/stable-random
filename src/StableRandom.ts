import type {Easing, EasingName} from './lib/easings.ts'

import {resolveEasing} from './lib/easings.ts'
import IngredientHash from './lib/IngredientHash.ts'
import {checkAmount, makeIndexDraw, makeItemDraw, withFullCopies} from './lib/itemDraws.ts'
import RollStream from './lib/RollStream.ts'

export type Arrayable<Value> = ReadonlyArray<Value> | Value
export type BytesOptions = {
  /** the number of bytes to draw */
  size: number
}
/** names what is rolled for; a number counts as its decimal text, so `7` and `'7'` name the same */
export type StableId = number | string
/** what all rolls of a game, a world or a session share; a number counts as its decimal text, bytes never equal any text */
export type StableSeed = Uint8Array | number | string
export type StableRandomOptions = {
  /** the first IDs of the chain, one or several */
  id?: Arrayable<StableId> | undefined
  seed?: StableSeed | undefined
  /** how many outputs every roll discards before its first draw, by default 10, the fewest after which a single changed bit of the hashed ingredients affects every output bit; children inherit it */
  warmup?: number | undefined
}
export type RollBooleanOptions = {
  /** how likely `true` is, from 0 for never to 1 for always, by default 0.5 */
  chance?: number | undefined
}
export type RollOptions = {
  /** reshapes the uniform roll in [0, 1), as a function or the name of one of the built-in curves; for radiuses and variations, it shapes the distance from the center instead, and for items, where along them a draw lands */
  easing?: Easing | EasingName | undefined
}
export type RollItemOptions<Item> = RollOptions & {
  /** how likely each item is compared with the others, by default all the same: a number per item in the order of the items, or a function that tells it; an item of weight 0 is never rolled */
  weights?: ((item: Item, index: number) => number) | ReadonlyArray<number> | undefined
}

const defaultWarmup = 10
const toArray = <Value>(value: Arrayable<Value>) => (Array.isArray(value) ? [...value as ReadonlyArray<Value>] : [value as Value])
const isId = (value: unknown): value is StableId => typeof value === 'number' || typeof value === 'string'
const integerSpan = (from: number, to: number) => {
  const span = Math.abs(to - from)
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || !Number.isSafeInteger(span)) {
    throw new RangeError(`Cannot roll an integer between ${from} and ${to}: both have to be safe integers at most 2 ** 53 − 1 apart.`)
  }
  return span
}

/**
 * Random rolls that are decided in advance: every roll only depends on the seed, the chain of IDs and the index, never on when, how often or in which order something rolls.
 * The same roll returns the same result forever, until {@link next} moves on. What belongs to one thing gets a child of its own through {@link makeChild}, which rolls independently of every other chain.
 */
export default class StableRandom {
  private readonly chain: ReadonlyArray<StableId>
  /** a frozen copy of the chain, made when `ids` is first read, as freezing an array is slow */
  private frozenChain: ReadonlyArray<StableId> | undefined
  private readonly hash: IngredientHash
  private position = 0
  private readonly seedValue: StableSeed | undefined
  private readonly warmupRounds: number

  constructor({id = [], seed, warmup = defaultWarmup}: StableRandomOptions = {}) {
    const ids = toArray(id)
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
    this.hash = new IngredientHash
    this.hash.absorb(this.seedValue)
    for (const part of ids) {
      this.hash.absorb(part)
    }
  }

  /** the frozen chain of IDs, including those of every parent */
  get ids() {
    this.frozenChain ??= Object.freeze([...this.chain])
    return this.frozenChain
  }

  /** how often {@link next} moved on, 0 at first */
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
   * Another chain of the same seed and warm-up with `id` after the IDs of this one, which rolls independently of this one and of every other chain. Several IDs at once make the same child as one child after the other.
   * It starts at index 0, whatever the index of this one, so a child only depends on its IDs, never on when it was made.
   */
  makeChild(id: Arrayable<StableId>) {
    return new StableRandom({
      id: [...this.chain, ...toArray(id)],
      seed: this.seedValue,
      warmup: this.warmupRounds,
    })
  }

  /** Moves on to the next index, which rolls everything anew. Returns itself. */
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
    const lowest = Math.min(from, to)
    const span = integerSpan(from, to)
    const size = span + 1
    const easing = resolveEasing(options?.easing)
    if (!easing) {
      return lowest + this.makeStream().below(size)
    }
    const eased = this.makeStream().boundedFloat(easing)
    return lowest + Math.min(span, Math.floor(eased * size))
  }

  /** an integer from −`radius` to `radius`, both included */
  rollIntegerRadius(radius: number) {
    return this.rollInteger(-radius, radius)
  }

  /** one of the items, each as likely as the others unless `weights` say otherwise */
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

  /** independent draws with replacement, in draw order */
  sample<const Item>(items: ReadonlyArray<Item>, amount = items.length, options?: RollItemOptions<Item>) {
    checkAmount(items.length, amount)
    const draw = makeItemDraw(items, options?.weights, Math.min(amount, 1), resolveEasing(options?.easing))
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

  /** a contiguous slice from a uniformly drawn start, or one that `easing` shapes from the first to the last possible start; whole copies of the input precede any remaining slice */
  slice<const Item>(items: ReadonlyArray<Item>, amount = 1, options?: RollOptions) {
    checkAmount(items.length, amount)
    return withFullCopies(items, amount, take => {
      const start = this.rollInteger(items.length - take, options)
      return items.slice(start, start + take)
    })
  }

  /** Adds a float rolled within `delta` of zero to `base`. */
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
    if (!options?.easing) {
      return this.rollInteger(from, to)
    }
    const radius = integerSpan(from, to) / 2
    // Rounding the distance gives the base half a unit on each side, so the radius grows by half a unit to give the outermost bins a full unit too.
    const offset = this.rollRadius(radius + 0.5, options)
    const distance = Math.min(radius, Math.round(Math.abs(offset)))
    return base + Math.sign(offset) * distance
  }

  /** Every roll starts its own stream at the current index. */
  private makeStream() {
    return new RollStream(this.hash.clone().absorb(this.position).finish(), this.warmupRounds)
  }
}
