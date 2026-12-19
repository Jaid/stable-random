import type {RollItemOptions} from '../StableRandom.ts'
import type {Easing} from './easings.ts'
import type RollStream from './RollStream.ts'

type Weights<Item> = RollItemOptions<Item>['weights']

/** the weights of an eased draw without weights of its own, as every item counts the same */
const evenWeights = (length: number) => Array.from({length}, () => 1)

export function checkAmount(size: number, amount: number) {
  if (!Number.isInteger(amount) || amount < 0 || amount > 2 ** 32 - 1) {
    throw new RangeError(`Not a valid array length: ${amount}.`)
  }
  if (amount > 0 && !size) {
    throw new RangeError('Cannot draw items from an empty array.')
  }
}

/** a draw of a single item with replacement */
export function makeItemDraw<Item>(items: ReadonlyArray<Item>, weights: Weights<Item>, needed: number, easing?: Easing) {
  const resolved = resolveWeights(items, weights, needed) ?? (easing && evenWeights(items.length))
  if (!resolved) {
    return (stream: RollStream) => items[stream.below(items.length)]
  }
  const draw = makeWeightedDraw(resolved, easing)
  return (stream: RollStream) => items[draw(stream)]
}

/** a fresh draw without replacement on each call; returns indexes so a pick can restore the input order */
export function makeIndexDraw<Item>(items: ReadonlyArray<Item>, weights: Weights<Item>, amount: number, easing?: Easing) {
  // Eased draws keep the remaining items in input order, which a weighted draw does.
  const resolved = resolveWeights(items, weights, Math.min(amount, items.length)) ?? (easing && evenWeights(items.length))
  return (stream: RollStream, take: number) => {
    const picked: Array<number> = []
    if (resolved) {
      const left = [...resolved]
      for (let i = 0; i < take; i++) {
        // The total is summed up again instead of subtracted, so rounding errors cannot accumulate.
        const index = makeWeightedDraw(left, easing)(stream)
        picked.push(index)
        left[index] = 0
      }
    } else if (take === 1) {
      picked.push(stream.below(items.length))
    } else {
      // a partial Fisher–Yates shuffle
      const indexes = items.keys().toArray()
      for (let i = 0; i < take; i++) {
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
  if (resolved.some(weight => !(weight >= 0) || !Number.isFinite(weight))) {
    throw new RangeError('Weights have to be finite and not negative.')
  }
  if (resolved.filter(weight => weight > 0).length < needed) {
    throw new RangeError(`At least ${needed} items need a positive weight.`)
  }
  return resolved
}
const sumWeights = (weights: ReadonlyArray<number>) => weights.reduce((sum, weight) => sum + weight, 0)
/** Keeps the weights as they are unless their sum overflows or is too small for a full-precision draw, in which case they are divided by the largest one. */
function makeWeightedDraw(weights: ReadonlyArray<number>, easing?: Easing) {
  let total = sumWeights(weights)
  if (total === Infinity || total > 0 && total < 2 ** -1022) {
    const largest = weights.reduce((max, weight) => Math.max(max, weight), 0)
    weights = weights.map(weight => weight / largest)
    total = sumWeights(weights)
  }
  return (stream: RollStream) => drawWeighted(stream, weights, total, easing)
}
/**
 * The index of one of the weights, each as likely as its share of their `total`: the roll lands somewhere along the weights laid out one after another.
 * Easing reshapes where it lands, as `rollInteger` does with its bins, so `cubicIn` favors the first items; outputs at or below 0 land on the first item of positive weight and outputs at or above 1 on the last one.
 */
function drawWeighted(stream: RollStream, weights: ReadonlyArray<number>, total: number, easing?: Easing) {
  let remaining = (easing ? stream.boundedFloat(easing) : stream.float()) * total
  for (const [index, weight] of weights.entries()) {
    remaining -= weight
    if (remaining < 0) {
      return index
    }
  }
  // Rounding can leave a sliver past the last weight.
  return weights.findLastIndex(weight => weight > 0)
}
