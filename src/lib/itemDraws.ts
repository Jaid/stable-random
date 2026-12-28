import type {RollItemOptions} from '../StableRandom.ts'
import type {Easing} from './easings.ts'
import type RollStream from './RollStream.ts'

type Weights<Item> = RollItemOptions<Item>['weights']

export function checkAmount(size: number, amount: number) {
  if (!Number.isInteger(amount) || amount < 0 || amount > 2 ** 32 - 1) {
    throw new RangeError(`Not a valid array length: ${amount}.`)
  }
  if (amount > 0 && !size) {
    throw new RangeError('Cannot draw items from an empty array.')
  }
}

/** a draw of a single item with replacement */
export function makeItemDraw<Item>(items: ReadonlyArray<Item>, weights: Weights<Item>, amount: number, easing?: Easing) {
  const resolved = resolveWeights(items, weights, Math.min(amount, 1))
  if (!resolved) {
    return (stream: RollStream) => items[stream.below(items.length, easing)]
  }
  const draw = makeWeightedDraw(resolved, easing)
  return (stream: RollStream) => items[draw(stream)]
}

/** a fresh draw without replacement on each call; returns indexes so a pick can restore the input order */
export function makeIndexDraw<Item>(items: ReadonlyArray<Item>, weights: Weights<Item>, amount: number, easing?: Easing) {
  const resolved = resolveWeights(items, weights, Math.min(amount, items.length))
  return (stream: RollStream, take: number) => {
    if (!resolved && take === 1) {
      return [stream.below(items.length, easing)]
    }
    const picked: Array<number> = []
    if (resolved) {
      const left = [...resolved]
      for (let i = 0; i < take; i++) {
        // Recompute the total so rounding errors don’t accumulate as items drop out.
        const index = makeWeightedDraw(left, easing)(stream)
        picked.push(index)
        left[index] = 0
      }
      return picked
    }
    const indexes = Array.from({length: items.length}, (_, index) => index)
    for (let i = 0; i < take; i++) {
      if (easing) {
        // Unlike a partial Fisher–Yates shuffle, easing needs the remaining indexes in input order.
        const next = stream.below(indexes.length, easing)
        picked.push(indexes[next])
        indexes.splice(next, 1)
      } else {
        const other = i + stream.below(indexes.length - i)
        picked.push(indexes[other])
        indexes[other] = indexes[i]
      }
    }
    return picked
  }
}

/** For ordered draws, only the remainder after all whole copies needs randomness. */
export function withFullCopies<Item>(items: ReadonlyArray<Item>, amount: number, draw: (take: number) => Array<Item>) {
  if (amount === 0) {
    return []
  }
  if (amount < items.length) {
    return draw(amount)
  }
  const remainder = amount % items.length
  const result = Array.from({length: amount - remainder}, (_, index) => items[index % items.length])
  if (remainder) {
    for (const item of draw(remainder)) {
      result.push(item)
    }
  }
  return result
}

/** Resolves weights once, before drawing any items. */
function resolveWeights<Item>(items: ReadonlyArray<Item>, weights: Weights<Item>, needed: number) {
  if (weights === undefined) {
    return
  }
  const resolved = typeof weights === 'function' ? Array.from(items, weights) : [...weights]
  if (resolved.length !== items.length) {
    throw new RangeError(`Got ${resolved.length} weights for ${items.length} items.`)
  }
  let positive = 0
  for (const weight of resolved) {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new RangeError('Weights have to be finite and not negative.')
    }
    if (weight > 0) {
      positive++
    }
  }
  if (positive < needed) {
    throw new RangeError(`At least ${needed} items need a positive weight.`)
  }
  return resolved
}
const sumWeights = (weights: ReadonlyArray<number>) => weights.reduce((sum, weight) => sum + weight, 0)
function makeWeightedDraw(weights: ReadonlyArray<number>, easing?: Easing) {
  let widths = weights
  let total = sumWeights(weights)
  // Rescale only when the total overflows or is too small for a full-precision draw.
  if (total === Infinity || total > 0 && total < 2 ** -1022) {
    const largest = weights.reduce((max, weight) => Math.max(max, weight), 0)
    widths = weights.map(weight => weight / largest)
    total = sumWeights(widths)
  }
  return (stream: RollStream) => {
    const value = easing ? stream.boundedFloat(easing) : stream.float()
    // At either endpoint, even weights that rounded to zero during rescaling count.
    if (value === 0) {
      return weights.findIndex(weight => weight > 0)
    }
    if (value < 1) {
      let remaining = value * total
      for (const [index, width] of widths.entries()) {
        remaining -= width
        if (remaining < 0) {
          return index
        }
      }
    }
    // Rounding can also leave a sliver past the last weight.
    return weights.findLastIndex(weight => weight > 0)
  }
}
