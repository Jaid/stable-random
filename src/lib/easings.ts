import {easing} from 'math/time'

/** a curve that reshapes a uniform roll from [0, 1), usually onto [0, 1] */
export type Easing = (t: number) => number

/** built-in curves grouped by family; In favors small results, Out favors large ones and InOut favors both ends */
export const easingNames = Object.freeze(['sineIn', 'sineOut', 'sineInOut', 'cubicIn', 'cubicOut', 'cubicInOut', 'quartIn', 'quartOut', 'quartInOut', 'quintIn', 'quintOut', 'quintInOut', 'expoIn', 'expoOut', 'expoInOut', 'circIn', 'circOut', 'circInOut'] as const)
export type EasingName = typeof easingNames[number]

// Static references let the bundler drop unrelated helpers from math/time.
export const easings: Readonly<Record<EasingName, Easing>> = Object.freeze({
  sineIn: easing.sineIn,
  sineOut: easing.sineOut,
  sineInOut: easing.sineInOut,
  cubicIn: easing.cubicIn,
  cubicOut: easing.cubicOut,
  cubicInOut: easing.cubicInOut,
  quartIn: easing.quartIn,
  quartOut: easing.quartOut,
  quartInOut: easing.quartInOut,
  quintIn: easing.quintIn,
  quintOut: easing.quintOut,
  quintInOut: easing.quintInOut,
  expoIn: easing.expoIn,
  expoOut: easing.expoOut,
  expoInOut: easing.expoInOut,
  circIn: easing.circIn,
  circOut: easing.circOut,
  circInOut: easing.circInOut,
})

export function resolveEasing(value: Easing | EasingName | undefined): Easing | undefined {
  if (value === undefined || typeof value === 'function') {
    return value
  }
  if (typeof value !== 'string') {
    throw new TypeError('An easing has to be a function or the name of a curve.')
  }
  if (!Object.hasOwn(easings, value)) {
    throw new RangeError(`Unknown easing “${value}”, expected one of ${easingNames.join(', ')}.`)
  }
  return easings[value]
}
