import type {StableId, StableRandomOptions, StableSeed} from '../src/main.ts'

import {expect, test} from 'bun:test'

import StableRandom from '../src/main.ts'
import {acrossIndexes, make} from './helpers.ts'

const word = (random: StableRandom) => random.rollInteger(2 ** 32 - 1)
const rollOf = (options?: StableRandomOptions) => {
  const random = new StableRandom(options)
  return random.roll()
}
test('only next advances the index, regardless of call order', () => {
  const random = make()
  const first = random.roll()
  random.shuffle(['a', 'b', 'c'], 2)
  random.makeChild('other').next()
  expect(random.index).toBe(0)
  expect(random.roll()).toBe(first)
  expect(random.next()).toBe(random)
  expect(random.index).toBe(1)
  expect(random.roll()).not.toBe(first)
  expect(make().roll()).toBe(first)
})
test('the seed, every ID and the index each decide a roll', () => {
  const random = make()
  const rolls = [
    rollOf(),
    rollOf({id: 'slop-gallery'}),
    rollOf({seed: 123}),
    make().roll(),
    make(124).roll(),
    make().next().roll(),
    random.makeChild('vesper').roll(),
    random.makeChild(['vesper', 'orbs']).roll(),
    random.makeChild(['orbs', 'vesper']).roll(),
    random.makeChild('vesperorbs').roll(),
    random.makeChild(['vespero', 'rbs']).roll(),
    random.makeChild('').roll(),
    random.makeChild(['', '']).roll(),
    rollOf({id: ['slop-gallery', 123]}),
    rollOf({
      id: 123,
      seed: 'slop-gallery',
    }),
    random.makeChild(1).roll(),
  ]
  expect(new Set(rolls).size).toBe(rolls.length)
})
test('several IDs at once make the same child as one child after the other', () => {
  const random = make()
  const child = random.makeChild(['vesper', 'orbs'])
  const expected = child.roll()
  expect(random.makeChild('vesper').makeChild('orbs').roll()).toBe(expected)
  expect(rollOf({
    id: ['slop-gallery', 'vesper', 'orbs'],
    seed: 123,
  })).toBe(expected)
  expect(random.makeChild([]).roll()).toBe(random.roll())
  expect(child.ids).toEqual(['slop-gallery', 'vesper', 'orbs'])
  expect(random.ids).toEqual(['slop-gallery'])
  expect(random.seed).toBe(123)
})
test('a child starts at index 0, whatever its parent’s index', () => {
  const random = make()
  const child = random.makeChild('vesper').roll()
  random.next()
  const later = random.makeChild('vesper')
  expect(later.index).toBe(0)
  expect(later.roll()).toBe(child)
})
test('numbers count as their decimal text, bytes never as text', () => {
  expect(make('123').roll()).toBe(make().roll())
  expect(make().makeChild(7).roll()).toBe(make().makeChild('7').roll())
  const seeded = make(new Uint8Array([49, 50, 51]))
  expect(seeded.roll()).not.toBe(make('123').roll())
  expect(seeded.roll()).toBe(make(new Uint8Array([49, 50, 51])).roll())
  expect(seeded.roll()).not.toBe(make(new Uint8Array([49, 50, 52])).roll())
})
test('changing the original or exposed ingredients cannot reseed a child', () => {
  const id = ['room']
  const seed = new Uint8Array([1, 2, 3])
  const random = new StableRandom({
    id,
    seed,
  })
  const expected = random.makeChild('light').roll()
  id.push('later')
  seed.fill(0)
  const exposed = random.seed
  if (!(exposed instanceof Uint8Array)) {
    throw new TypeError('Expected a byte seed.')
  }
  exposed.fill(0)
  expect(Object.isFrozen(random.ids)).toBe(true)
  expect(random.ids).toEqual(['room'])
  expect(random.seed).toEqual(new Uint8Array([1, 2, 3]))
  expect(random.makeChild('light').roll()).toBe(expected)
})
test('IDs accept only numbers and strings; seeds also accept byte arrays', () => {
  const invalidIds: Array<unknown> = [[undefined], {}, null, new Uint8Array(2)]
  const invalidSeeds: Array<unknown> = [{}, [1, 2], null]
  for (const id of invalidIds) {
    expect(() => new StableRandom({id: id as StableId})).toThrow(TypeError)
    expect(() => make().makeChild(id as StableId)).toThrow(TypeError)
  }
  for (const seed of invalidSeeds) {
    expect(() => new StableRandom({seed: seed as StableSeed})).toThrow(TypeError)
  }
})
test('each child uses the parent’s warm-up, including zero', () => {
  const rolls = [0, 1, make().warmup].map(warmup => {
    const parent = new StableRandom({
      seed: 123,
      warmup,
    })
    const child = parent.makeChild('slop-gallery')
    expect(child.warmup).toBe(warmup)
    const roll = child.roll()
    expect(roll).toBe(rollOf({
      id: 'slop-gallery',
      seed: 123,
      warmup,
    }))
    return roll
  })
  expect(new Set(rolls).size).toBe(rolls.length)
  for (const warmup of [-1, 0.5, Number.NaN, Infinity]) {
    expect(() => new StableRandom({warmup})).toThrow(RangeError)
  }
})
test('neighboring seeds, IDs and indexes give evenly spread, uncorrelated rolls', () => {
  const length = 20_000
  const parent = make()
  for (const rolls of [
    Array.from({length}, (_, seed) => make(seed).roll()),
    Array.from({length}, (_, id) => parent.makeChild(id).roll()),
    Array.from({length}, (_, id) => parent.makeChild(`spot-${id}`).roll()),
    acrossIndexes(length, random => random.roll()),
  ]) {
    const bins = Map.groupBy(rolls, value => Math.floor(value * 10))
    expect(bins.size).toBe(10)
    for (const [bin, values] of bins) {
      expect(bin).toBeWithin(0, 10)
      expect(values.length / length).toBeWithin(0.09, 0.11)
    }
    // A uniform roll has mean 1/2 and variance 1/12.
    let products = 0
    for (let i = 1; i < rolls.length; i++) {
      products += (rolls[i - 1] - 0.5) * (rolls[i] - 0.5)
    }
    const correlation = products / (length - 1) * 12
    expect(Math.abs(correlation)).toBeLessThan(0.03)
  }
})
test('changing one ingredient flips about half the bits of a 32-bit roll', () => {
  const length = 2000
  const parent = make()
  for (const rolls of [
    Array.from({length}, (_, seed) => word(make(seed))),
    Array.from({length}, (_, id) => word(parent.makeChild(id))),
    acrossIndexes(length, word),
  ]) {
    let flipped = 0
    for (let i = 1; i < length; i++) {
      for (let bits = rolls[i - 1] ^ rolls[i]; bits; bits >>>= 1) {
        flipped += bits & 1
      }
    }
    expect(flipped / ((length - 1) * 32)).toBeCloseTo(0.5, 1)
  }
})
test('saved seeds reproduce the same rolls', () => {
  const random = make().makeChild(['vesper', 'orbs'])
  expect({
    roll: random.roll(),
    boolean: random.rollBoolean(),
    integer: random.rollInteger(1, 10),
    item: random.rollItem(['ghost', 'halloween', 'painting']),
    sampled: random.sample(['ghost', 'halloween', 'painting'], 4),
    shuffled: random.shuffle(['apple', 'banana', 'cherry'], 2),
    weighted: random.shuffle(['common', 'rare', 'epic', 'never'], 3, {weights: [16, 4, 1, 0]}),
    radius: random.rollRadius(2),
    easedRadius: random.rollRadius(2, {easing: t => t ** 3}),
    integerRadius: random.rollIntegerRadius(2),
    bytes: random.bytes({size: 6}),
    next: random.next().roll(),
    easedItem: random.rollItem(['ghost', 'halloween', 'painting'], {easing: 'cubicIn'}),
    easedShuffle: random.shuffle(['common', 'rare', 'epic', 'never'], 3, {
      weights: [16, 4, 1, 0],
      easing: 'sineInOut',
    }),
    easedSlice: random.slice(['a', 'b', 'c', 'd', 'e'], 2, {easing: 'quintOut'}),
    byteSeed: rollOf({seed: new Uint8Array([1, 2, 3])}),
    // A surrogate pair counts as one code point, and so does a lone surrogate.
    unicode: rollOf({
      id: ['🎨', 'e\u{301}'],
      seed: '漢字\u{D800}x\u{DFFF}',
    }),
    bare: rollOf(),
  }).toEqual({
    roll: 0.8621538389681802,
    boolean: false,
    integer: 9,
    item: 'painting',
    sampled: ['painting', 'halloween', 'ghost', 'ghost'],
    shuffled: ['cherry', 'banana'],
    weighted: ['rare', 'common', 'epic'],
    radius: 1.4486153558727208,
    easedRadius: -1.281693833143683,
    integerRadius: 1,
    bytes: new Uint8Array([33, 29, 182, 220, 180, 217]),
    next: 0.389427379867616,
    easedItem: 'ghost',
    easedShuffle: ['common', 'epic', 'rare'],
    easedSlice: ['d', 'e'],
    byteSeed: 0.2731447303891005,
    unicode: 0.947973667811487,
    bare: 0.7878380431259568,
  })
})
