import type {RollOptions} from '../src/main.ts'

import {expect, test} from 'bun:test'

import {easingNames, easings} from '../src/main.ts'
import {acrossIndexes, make, shareOf} from './helpers.ts'

const cubicIn = (t: number) => t ** 3
test('booleans and percentages use the same roll and an exclusive threshold', () => {
  const random = make()
  for (let i = 0; i < 32; i++) {
    const value = random.roll()
    expect(random.rollBoolean()).toBe(value < 0.5)
    expect(random.chance()).toBe(random.rollBoolean())
    expect(random.rollBoolean({chance: value})).toBe(false)
    expect(random.rollBoolean({chance: 0.125})).toBe(value < 0.125)
    expect(random.chance(12.5)).toBe(value < 0.125)
    random.next()
  }
  expect(random.chance(0)).toBe(false)
  expect(random.chance(100)).toBe(true)
  for (const chance of [-0.01, 1.01, Number.NaN]) {
    expect(() => random.rollBoolean({chance})).toThrow(RangeError)
    expect(() => random.chance(chance * 100)).toThrow(RangeError)
  }
})
test('byte draws share a stable prefix at one index and return independent arrays', () => {
  const random = make()
  const kept = random.bytes({size: 9})
  expect(kept).toBeInstanceOf(Uint8Array)
  const expected = kept.slice()
  for (let size = 0; size <= expected.length; size++) {
    expect(random.bytes({size})).toEqual(expected.slice(0, size))
  }
  random.bytes({size: kept.length}).fill(0)
  expect(kept).toEqual(expected)
  expect(random.makeChild('other').bytes({size: kept.length})).not.toEqual(expected)
  expect(random.next().bytes({size: kept.length})).not.toEqual(expected)
  for (const size of [-1, 0.5, Infinity, Number.NaN]) {
    expect(() => random.bytes({size})).toThrow(RangeError)
  }
})
test('integer bounds are inclusive and interchangeable', () => {
  const rolls = acrossIndexes(12_000, random => random.rollInteger(5))
  const values = new Set([0, 1, 2, 3, 4, 5])
  expect(new Set(rolls)).toEqual(values)
  for (const value of values) {
    expect(shareOf(rolls, value) * values.size).toBeWithin(0.9, 1.1)
  }
  const reversed = acrossIndexes(256, random => random.rollInteger(10, 1))
  expect(reversed).toEqual(acrossIndexes(reversed.length, random => random.rollInteger(1, 10)))
  expect(new Set(reversed)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))
  expect(new Set(acrossIndexes(32, random => random.rollInteger(-2)))).toEqual(new Set([-2, -1, 0]))
  expect(make().rollInteger(7, 7)).toBe(7)
})
test('wide integer ranges use all 53 bits and reject the incomplete last bin', () => {
  const random = make()
  const full = acrossIndexes(128, rng => rng.rollInteger(Number.MAX_SAFE_INTEGER))
  expect(full.every(Number.isSafeInteger)).toBe(true)
  expect(Math.max(...full)).toBeGreaterThan(2 ** 52)
  // Three quarters of the draws fit. Modulo alone would put half the results in the first third.
  const limit = 2 ** 52 + 2 ** 51 - 1
  const lower = acrossIndexes(4096, rng => rng.rollInteger(limit) < 2 ** 51)
  expect(shareOf(lower, true)).toBeCloseTo(1 / 3, 1)
  expect(() => random.rollInteger(1.5)).toThrow(RangeError)
  expect(() => random.rollInteger(Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)).toThrow(RangeError)
  expect(() => random.rollInteger(Number.NaN)).toThrow(RangeError)
})
test('roll applies the easing function to the uniform value without clamping', () => {
  const random = make()
  expect(random.roll({easing: t => 1 + t})).toBe(1 + random.roll())
  expect(random.roll({easing: () => Infinity})).toBe(Infinity)
})
test('integer easing uses the same float in both overloads and in either bound order', () => {
  const options: RollOptions = {easing: cubicIn}
  const random = make()
  for (let i = 0; i < 32; i++) {
    const expected = Math.floor(random.roll(options) * 8) - 7
    expect(random.rollInteger(-7, options)).toBe(expected)
    expect(random.rollInteger(0, -7, options)).toBe(expected)
    expect(random.rollInteger(-7, 0, options)).toBe(expected)
    random.next()
  }
})
test('integer easing keeps endpoints and overshoots in range', () => {
  const random = make()
  for (const [value, expected] of [[-1, 10], [0, 10], [0.25, 11], [0.75, 13], [1, 13], [2, 13]] as const) {
    expect(random.rollInteger(10, 13, {easing: () => value})).toBe(expected)
  }
  expect(random.rollInteger(Number.MAX_SAFE_INTEGER, {easing: () => 1})).toBe(Number.MAX_SAFE_INTEGER)
  for (const value of [Number.NaN, Infinity, -Infinity]) {
    expect(() => random.rollInteger(3, {easing: () => value})).toThrow(RangeError)
  }
})
test('built-in curves are monotone and can be passed by name or by reference', () => {
  expect(Object.keys(easings)).toEqual([...easingNames])
  expect(Object.isFrozen(easingNames)).toBe(true)
  expect(Object.isFrozen(easings)).toBe(true)
  expect(easings.cubicIn(0.5)).toBe(0.125)
  const random = make()
  for (const name of easingNames) {
    const curve = easings[name]
    const values = Array.from({length: 101}, (_, i) => curve(i / 100))
    expect(curve(0)).toBeCloseTo(0, 15)
    expect(curve(1)).toBeCloseTo(1, 15)
    expect(values).toEqual(values.toSorted((a, b) => a - b))
    expect(random.roll({easing: name})).toBe(curve(random.roll()))
    expect(random.rollInteger(1, 8, {easing: name})).toBe(random.rollInteger(1, 8, {easing: curve}))
    expect(random.rollRadius(4, {easing: name})).toBe(random.rollRadius(4, {easing: curve}))
    expect(random.varyInteger(10, 3, {easing: name})).toBe(random.varyInteger(10, 3, {easing: curve}))
  }
})
test('unknown easing names are rejected even when a slice needs no randomness', () => {
  const random = make()
  for (const easing of ['', 'bounce', 'toString']) {
    const options = {easing} as RollOptions
    expect(() => random.roll(options)).toThrow(RangeError)
    expect(() => random.varyInteger(1, 2, options)).toThrow(RangeError)
    expect(() => random.slice(['a'], 1, options)).toThrow(RangeError)
  }
  const easing: unknown = 1
  expect(() => random.rollItem(['a'], {easing} as RollOptions)).toThrow(TypeError)
})
test('a radius scales the uniform roll symmetrically, regardless of sign', () => {
  const random = make()
  for (let i = 0; i < 32; i++) {
    const expected = (random.roll() * 2 - 1) * 2
    expect(random.rollRadius(2)).toBe(expected)
    expect(random.rollRadius(-2)).toBe(expected)
    random.next()
  }
  expect(random.rollRadius(0)).toBe(0)
  expect(new Set(acrossIndexes(64, rng => rng.rollIntegerRadius(2)))).toEqual(new Set([-2, -1, 0, 1, 2]))
  expect(random.rollIntegerRadius(0)).toBe(0)
  expect(() => random.rollRadius(Infinity)).toThrow(RangeError)
  expect(() => random.rollIntegerRadius(0.5)).toThrow(RangeError)
})
test('radius easing favors the same distances on both sides of zero', () => {
  const options = {easing: cubicIn}
  const offsets = acrossIndexes(4096, random => random.rollRadius(8, options))
  for (const side of [offsets.filter(value => value < 0), offsets.filter(value => value > 0)]) {
    expect(side.length / offsets.length).toBeCloseTo(0.5, 1)
    // Cubing the distance puts half of each side within one eighth of the radius.
    expect(side.filter(value => Math.abs(value) < 1).length / side.length).toBeCloseTo(0.5, 1)
  }
  const random = make()
  expect(Math.abs(random.rollRadius(-8, options))).toBe(random.roll(options) * 8)
  expect(random.rollRadius(0, options)).toBe(0)
})
test('radius easing stays between the center and the full radius', () => {
  const random = make()
  expect(random.rollRadius(8, {easing: () => -1})).toBe(0)
  expect(Math.abs(random.rollRadius(8, {easing: () => 2}))).toBe(8)
  for (const value of [Number.NaN, Infinity, -Infinity]) {
    expect(() => random.rollRadius(8, {easing: () => value})).toThrow(RangeError)
  }
})
test('triangular rolls mirror the distance from the center even when the sides differ in length', () => {
  const random = make()
  for (let i = 0; i < 32; i++) {
    const edge = random.rollRadius(1, {easing: () => 1}) < 0 ? 2 : 34
    const t = random.roll()
    expect(random.rollTriangular(2, 10, 34)).toBe(10 + (edge - 10) * (1 - Math.sqrt(1 - t)))
    expect(random.rollTriangular(2, 10, 34, {easing: 'cubicIn'})).toBe(10 + (edge - 10) * cubicIn(t))
    expect(random.rollTriangular(2, 10, 34, {easing: () => 0.25})).toBe(edge === 2 ? 8 : 16)
    random.next()
  }
})
test('triangular rolls clamp to the center and exact endpoints and allow a side of length zero', () => {
  const random = make()
  expect(random.rollTriangular(2, 10, 34, {easing: () => -1})).toBe(10)
  expect(random.rollTriangular(7, 7, 7)).toBe(7)
  const edges = acrossIndexes(16, rng => rng.rollTriangular(0.1, 1, 3, {easing: () => 2}))
  expect(new Set(edges)).toEqual(new Set([0.1, 3]))
  const max = Number.MAX_VALUE
  const halfway = acrossIndexes(16, rng => rng.rollTriangular(-max, max, max, {easing: () => 0.5}))
  expect(new Set(halfway)).toEqual(new Set([0, max]))
})
test('triangular rolls require ordered finite bounds and a finite easing result', () => {
  const random = make()
  for (const [floor, center, ceiling] of [[2, 1, 3], [1, 3, 2], [-Infinity, 0, 1], [0, Number.NaN, 1], [0, 1, Infinity]] as const) {
    expect(() => random.rollTriangular(floor, center, ceiling)).toThrow(RangeError)
  }
  expect(() => random.rollTriangular(1, 2, 3, {easing: () => Infinity})).toThrow(RangeError)
})
test('variation centers the same radius roll on the given base', () => {
  const random = make()
  const options: RollOptions = {easing: cubicIn}
  for (let i = 0; i < 64; i++) {
    expect(random.vary(0.5, -2)).toBe(0.5 + random.rollRadius(2))
    expect(random.vary(0.5, -2, options)).toBe(0.5 + random.rollRadius(2, options))
    expect(random.varyInteger(-3, -2)).toBe(-3 + random.rollIntegerRadius(2))
    random.next()
  }
  expect(random.vary(0.5, 0)).toBe(0.5)
  expect(random.varyInteger(-3, 0)).toBe(-3)
  expect(() => random.vary(Infinity, 1)).toThrow(RangeError)
  expect(() => random.varyInteger(1.5, 0.5)).toThrow(RangeError)
  expect(() => random.varyInteger(Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError)
  expect(() => random.varyInteger(0, 2 ** 52)).toThrow(RangeError)
})
test('integer variation eases outward from the base on both sides', () => {
  const random = make()
  const edges = new Set<number>
  for (let i = 0; i < 32; i++) {
    expect(random.varyInteger(10, 2, {easing: () => 0})).toBe(10)
    const edge = random.varyInteger(10, -2, {easing: () => 1})
    edges.add(edge)
    expect(random.varyInteger(10, 2, {easing: () => 0.5})).toBe((10 + edge) / 2)
    random.next()
  }
  expect(edges).toEqual(new Set([8, 12]))
  const options = {easing: (t: number) => t}
  const rolls = acrossIndexes(5000, rng => rng.varyInteger(10, 2, options))
  for (const value of [8, 9, 10, 11, 12]) {
    expect(shareOf(rolls, value)).toBeCloseTo(0.2, 1)
  }
  expect(random.varyInteger(10, 0, options)).toBe(10)
  expect(() => random.varyInteger(Number.MAX_SAFE_INTEGER, 1, options)).toThrow(RangeError)
  expect(() => random.varyInteger(0, 2 ** 52, options)).toThrow(RangeError)
})
