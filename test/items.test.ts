import {expect, expectTypeOf, test} from 'bun:test'

import {acrossIndexes, make, shareOf} from './helpers.ts'

const alphabetical = (a: string, b: string) => a.localeCompare(b)
test('single entries match the corresponding integer bins, with and without easing', () => {
  const items = ['ghost', 'halloween', 'painting'] as const
  const random = make()
  expectTypeOf(random.rollItem(['ghost', 'halloween', 'painting'])).toEqualTypeOf<typeof items[number]>()
  for (const options of [{}, {easing: 'cubicIn'}] as const) {
    for (let i = 0; i < 32; i++) {
      const item = random.rollItem(items, options)
      expect(item).toBe(items[random.rollInteger(items.length - 1, options)])
      for (const method of ['sample', 'shuffle', 'pick', 'slice'] as const) {
        expect(random[method](items, 1, options)).toEqual([item])
      }
      random.next()
    }
  }
  expect(() => random.rollItem([])).toThrow(RangeError)
})
test('weights partition the eased or uniform roll in input order and skip zero-width entries', () => {
  const random = make()
  const items = ['common', 'never', 'rare']
  const weights = [3, 0, 1]
  for (let i = 0; i < 64; i++) {
    for (const easing of [undefined, 'cubicOut'] as const) {
      const expected = random.roll({easing}) < 0.75 ? 'common' : 'rare'
      expect(random.rollItem(items, {
        weights,
        easing,
      })).toBe(expected)
    }
    random.next()
  }
  expect(random.rollItem(items, {
    weights,
    easing: () => 0.75,
  })).toBe('rare')
  expect(() => random.rollItem(items, {easing: () => Number.NaN})).toThrow(RangeError)
})
test('a weight function runs once per entry, not once per draw', () => {
  const random = make()
  const items = ['common', 'rare', 'never']
  const calls: Array<[string, number]> = []
  const result = random.sample(items, 32, {
    weights(item, index) {
      calls.push([item, index])
      return item === 'never' ? 0 : 3 - index * 2
    },
  })
  expect(calls).toEqual(items.map((item, index) => [item, index]))
  expect(result).toEqual(random.sample(items, result.length, {weights: [3, 1, 0]}))
})
test('weights must be finite, nonnegative and sufficient for one pass', () => {
  const random = make()
  const items = ['a', 'b', 'c']
  for (const weights of [[1, 1], [0, 0, 0], [1, -1, 1], [1, Infinity, 1], [1, Number.NaN, 1]]) {
    expect(() => random.rollItem(items, {weights})).toThrow(RangeError)
  }
  const options = {weights: [1, 0, 1]}
  expect(random.pick(items, 2, options)).toEqual(['a', 'c'])
  expect(() => random.shuffle(items, 3, options)).toThrow(RangeError)
  expect(() => random.pick(items, 4, options)).toThrow(RangeError)
})
test('finite weights retain their proportions even when their sum overflows or is subnormal', () => {
  const items = ['a', 'b', 'c']
  const random = make()
  for (const unit of [Number.MAX_VALUE, Number.MIN_VALUE]) {
    const options = {weights: [unit, 0, unit]}
    const ratios = {weights: [1, 0, 1]}
    expect(random.sample(items, 64, options)).toEqual(random.sample(items, 64, ratios))
    expect(random.shuffle(items, 2, options)).toEqual(random.shuffle(items, 2, ratios))
  }
  const mixed = random.shuffle(items, 3, {weights: [Number.MAX_VALUE, Number.MIN_VALUE, Number.MAX_VALUE]})
  expect(mixed[2]).toBe('b')
})
test('easing endpoints select the first and last positive weights even when rescaling loses them', () => {
  const random = make()
  const items = ['skip', 'first', 'middle', 'middle', 'last', 'skip']
  const weights = [0, Number.MIN_VALUE, Number.MAX_VALUE, Number.MAX_VALUE, Number.MIN_VALUE, 0]
  expect(random.rollItem(items, {
    weights,
    easing: () => 0,
  })).toBe('first')
  const end = {
    weights,
    easing: () => 1,
  }
  expect(random.rollItem(items, end)).toBe('last')
  expect(random.shuffle(items, 4, end)).toEqual(['last', 'middle', 'middle', 'first'])
})
test('each permutation of three entries is equally likely', () => {
  const orders = acrossIndexes(6000, random => random.shuffle(['a', 'b', 'c']).join(''))
  const permutations = ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']
  expect(new Set(orders)).toEqual(new Set(permutations))
  for (const order of permutations) {
    expect(shareOf(orders, order) * permutations.length).toBeWithin(0.85, 1.15)
  }
})
test('a partial shuffle keeps the full draw’s prefix and pick restores its input order', () => {
  const random = make()
  const items = Object.freeze(['c', 'e', 'b', 'a', 'd'])
  for (const weights of [undefined, [1, 2, 1, 0, 2]]) {
    const available = items.filter((_, index) => weights?.[index] !== 0).toSorted(alphabetical)
    for (const easing of [undefined, 'quartIn'] as const) {
      const options = {
        weights,
        easing,
      }
      for (let i = 0; i < 16; i++) {
        const all = random.shuffle(items, available.length, options)
        expect(all.toSorted(alphabetical)).toEqual(available)
        for (let amount = 1; amount < all.length; amount++) {
          const prefix = all.slice(0, amount)
          expect(random.shuffle(items, amount, options)).toEqual(prefix)
          expect(random.pick(items, amount, options)).toEqual(items.filter(item => prefix.includes(item)))
        }
        random.next()
      }
    }
  }
})
test('an eased shuffle chooses among the remaining entries in input order', () => {
  const items = ['a', 'b', 'c', 'd', 'e']
  const random = make()
  expect(random.shuffle(items, items.length, {easing: () => 0.5})).toEqual(['c', 'd', 'b', 'e', 'a'])
})
test('weighted shuffles redistribute the remaining probability after each draw', () => {
  const items = ['heavy', 'light', 'never', 'other']
  const weights = [8, 1, 0, 1]
  const pairs = acrossIndexes(4000, random => random.shuffle(items, 2, {weights}))
  expect(shareOf(pairs.map(pair => pair[0]), 'heavy')).toBeCloseTo(0.8, 1)
  const afterHeavy = pairs.filter(pair => pair[0] === 'heavy').map(pair => pair[1])
  expect(new Set(afterHeavy)).toEqual(new Set(['light', 'other']))
  expect(shareOf(afterHeavy, 'light')).toBeCloseTo(0.5, 1)
})
test('sample draws with replacement, even when every draw hits the same entry', () => {
  const random = make()
  const items = ['a', 'b'] as const
  const sampled = random.sample(items)
  expect(sampled).toHaveLength(items.length)
  expect(sampled[0]).toBe(random.rollItem(items))
  const samples = acrossIndexes(100, rng => rng.sample(items, 3))
  expect(samples).toContainEqual(['a', 'a', 'a'])
  expect(samples).toContainEqual(['b', 'b', 'b'])
  expect(random.sample(items, 5, {weights: [1, 0]})).toEqual(['a', 'a', 'a', 'a', 'a'])
})
test('oversized shuffles draw a fresh permutation for each pass, including the partial last one', () => {
  const random = make()
  const items = Object.freeze(['b', 'a', 'c', 'a'])
  const amount = items.length * 4 + 2
  const shuffled = random.shuffle(items, amount)
  expect(shuffled).toHaveLength(amount)
  const orders = new Set<string>
  for (let i = 0; i + items.length <= amount; i += items.length) {
    const pass = shuffled.slice(i, i + items.length)
    expect(pass.toSorted(alphabetical)).toEqual(items.toSorted(alphabetical))
    orders.add(pass.join(''))
  }
  expect(orders.size).toBeGreaterThan(1)
  expect(shuffled).toEqual(random.shuffle(items, amount + items.length).slice(0, amount))
})
test('ordered draws prepend full copies and only randomize the remainder', () => {
  const items = Object.freeze(['c', 'a', 'd', 'b'])
  const random = make()
  const full = [...items, ...items]
  for (const method of ['pick', 'slice'] as const) {
    expect(random[method](items)).toEqual([random.rollItem(items)])
    expect(random[method](items, full.length)).toEqual(full)
    expect(random[method](items, full.length + 2)).toEqual([...full, ...random[method](items, 2)])
  }
})
test('slices draw a start among contiguous, non-wrapping runs', () => {
  const items = ['a', 'b', 'c', 'd', 'e']
  const random = make()
  for (const options of [{}, {easing: 'circIn'}] as const) {
    for (let i = 0; i < 32; i++) {
      const start = random.rollInteger(items.length - 2, options)
      expect(random.slice(items, 2, options)).toEqual(items.slice(start, start + 2))
      random.next()
    }
  }
})
test('collection amounts and empty inputs have the same rules for all four methods', () => {
  const random = make()
  const items = ['a', 'b', 'c'] as const
  expect(random.sample([])).toEqual([])
  expect(random.shuffle([])).toEqual([])
  for (const method of ['sample', 'shuffle', 'pick', 'slice'] as const) {
    expect(random[method]([], 0)).toEqual([])
    expect(random[method](items, 0)).toEqual([])
    expect(() => random[method]([], 1)).toThrow(RangeError)
    for (const amount of [-1, 0.5, Number.NaN, Infinity, 2 ** 32]) {
      expect(() => random[method](items, amount)).toThrow(RangeError)
    }
    expectTypeOf(random[method](items, 5)).toEqualTypeOf<Array<typeof items[number]>>()
  }
})
