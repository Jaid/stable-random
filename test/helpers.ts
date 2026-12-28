import type {StableSeed} from '../src/main.ts'

import StableRandom from '../src/main.ts'

export const make = (seed: StableSeed = 123) => new StableRandom({
  id: 'slop-gallery',
  seed,
})

export function acrossIndexes<Value>(length: number, draw: (random: StableRandom) => Value) {
  const random = make()
  return Array.from({length}, () => {
    const value = draw(random)
    random.next()
    return value
  })
}

export const shareOf = <Value>(rolls: ReadonlyArray<Value>, item: Value) => rolls.filter(roll => roll === item).length / rolls.length
