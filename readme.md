<center><a href="https://npmjs.com/package/stable-random"><img src="https://shieldcn.dev/npm/v/stable-random.svg?variant=secondary&amp;logo=npm&amp;label=latest+version" alt="Latest version on npm"/></a> <a href="https://github.com/Jaid/stable-random/raw/HEAD/license.txt"><img src="https://shieldcn.dev/github/license/Jaid/stable-random.svg?variant=secondary" alt="License"/></a></center>

# stable-random

Deterministic random rolls keyed by a seed, a chain of IDs and an index, independent of call order.

## installation

<a href="https://bun.sh"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Bun-fbf0df.svg?variant=outline&amp;logo=bun&amp;logoColor=fbf0df&amp;mode=dark"><img src="https://shieldcn.dev/badge/Bun-fbf0df.svg?variant=outline&amp;logo=bun&amp;logoColor=fbf0df&amp;mode=light" alt="Bun"/></picture></a>

```sh
bun add stable-random
```

<a href="https://npmjs.com/package/stable-random"><img src="https://shieldcn.dev/badge/npm-stable--random-C23039.svg?variant=secondary&amp;logo=npm" alt="stable-random on npm"/></a>

```sh
npm install stable-random
```

## usage

A seed can reproduce a whole world even if its rooms load in a different order. Give each feature its own ID: rolling or advancing one child leaves the others untouched.

```typescript
import StableRandom from 'stable-random'

const random = new StableRandom({
  id: 'slop-gallery',
  seed: 123,
})

const vesperRandom = random.makeChild(['vesper', 'orbs'])
vesperRandom.shuffle(['ghost', 'halloween', 'painting']) // ['painting', 'halloween', 'ghost']

random.roll() // a float from 0 up to, but not including, 1
random.rollBoolean() // true or false
random.rollInteger(5) // an integer from 0 to 5
random.rollInteger(1, 10) // an integer from 1 to 10
random.shuffle(['apple', 'banana', 'cherry'], 2) // 2 entries without replacement, in random order
random.rollRadius(2) // a float from −2 up to, but not including, 2
random.rollIntegerRadius(2) // −2, −1, 0, 1 or 2
random.next() // moves on to the next index, which rolls everything anew
```

No dependencies, no global state and no `Math.random()`. It is not meant for cryptography.

### Ingredients

Every roll is made from the same ingredients:

- the `seed`: a number, a string or a `Uint8Array`, or none at all. It is what all rolls of a game, a world or a session share.
- the chain of IDs: the `id` of the constructor, one or several, followed by those of every `makeChild`. An ID is a number or a string and names what is rolled for.
- the index, which is 0 until `next()` moves on.

In the example above, `vesperRandom` rolls from the seed `123`, the ID chain `['slop-gallery', 'vesper', 'orbs']` and the index `0`.

Each ingredient counts on its own, so `['ab', 'c']` and `['a', 'bc']` are different chains, an ID never stands in for a seed and bytes never equal a string. A number counts as its decimal text, so the ID `7` is the ID `'7'` and the seed `123` is the seed `'123'`, like a seed read from a URL.

### Rolling

Without `next()`, a roll returns the same result forever. The methods share their numbers, so `rollBoolean()` is `roll() < 0.5` and `rollItem(items)` is the item at `rollInteger(items.length - 1)`. Whatever needs rolls of its own gets a child or moves on with `next()`.

| Method | Returns |
| --- | --- |
| `roll(options?)` | a uniform float from 0 up to, but not including, 1, with 53 bits of precision; with `easing`, returns the curve’s output for that same float |
| `rollBoolean(options?)` | `true` or `false`; `chance` (0–1, default 0.5) says how likely `true` is |
| `chance(percentage = 50)` | `true` with the given percentage chance; `chance(12.5)` is `rollBoolean({chance: 0.125})` |
| `bytes({size})` | a fresh `Uint8Array` of `size` bytes; a size of 0 gives an empty array and increasing the size keeps the original prefix |
| `rollInteger(limit, options?)` | an integer between 0 and `limit`, both included |
| `rollInteger(from, to, options?)` | an integer between `from` and `to`, both included, in either order |
| `rollIntegerRadius(radius)` | an integer from −`radius` to `radius`, both included |
| `rollRadius(radius, options?)` | a uniform float from −`abs(radius)` up to, but not including, `abs(radius)`; with easing, a signed distance shaped by the curve |
| `rollTriangular(floor, center, ceiling, options?)` | a float rolled from `center` toward `floor` or `ceiling` with equal odds, favoring `center` by default |
| `vary(base, delta, options?)` | `base + rollRadius(delta, options)`; easing shapes the distance from `base` in both directions |
| `varyInteger(base, delta, options?)` | an integer within `delta` of `base`, both ends included; easing shapes the distance from `base`, with equal-width bins for the integers |
| `rollItem(items, options?)` | one of the items, typed as the union of a literal array’s items |
| `sample(items, amount = items.length, options?)` | independent draws with replacement; even a single entry can fill the whole result |
| `shuffle(items, amount = items.length, options?)` | entries in random order without replacement; starts a fresh shuffle each time it exhausts the input |
| `pick(items, amount = 1, options?)` | a random subset in input order; prepends whole copies of the input when `amount` exceeds its length |
| `slice(items, amount = 1, options?)` | neighboring entries from a uniformly chosen start, or one that `easing` shapes, without wrapping; prepends whole copies just like `pick` |

`easing` takes a function `(t: number) => number` or the name of a built-in curve. For example, `cubicIn` favors smaller values: half its results fall below 0.125 because it cubes the uniform roll. `roll` returns the curve’s output directly. `rollInteger` divides the unit interval into equal bins, one per integer in ascending order. Finite outputs at or below 0 select the lowest integer; outputs at or above 1 select the highest. Nonfinite outputs throw a `RangeError`.

```typescript
random.roll({easing: 'cubicIn'}) // favors smaller values
random.roll({easing: t => 1 - (1 - t) ** 2}) // favors larger values
random.rollInteger(1, 8, {easing: 'cubicIn'}) // rolls 1 half the time
random.rollRadius(8, {easing: 'cubicIn'}) // half the offsets are within 1 of zero
random.varyInteger(10, 2, {easing: 'cubicIn'}) // rolls 8–12, favoring 10
```

The 18 built-in curves come from [pmndrs’ math](https://github.com/pmndrs/math). Choose a family (`sine`, `cubic`, `quart`, `quint`, `expo` or `circ`) and a suffix: `In` favors small results, `Out` favors large ones and `InOut` favors both ends. For example, `quintOut` favors large results more strongly than `sineOut`.

`easingNames` lists the names and `easings` maps them to their functions. Both are frozen. Unknown names throw a `RangeError`. The curves ship in the bundle, so you don’t need to install `math`.

For `rollRadius`, the curve shapes only the distance from zero: 0 means the center and 1 means the full radius. Finite overshoots are clamped to that range; nonfinite outputs throw a `RangeError`. A second draw at the same index chooses the sign with equal odds, so `cubicOut` favors both outer edges equally.

`rollTriangular` takes three finite numbers with `floor ≤ center ≤ ceiling`. Each direction has a 50% chance, even if one side is longer. If a bound equals the center, choosing that side returns the center.

By default, the distance curve is `t => 1 - Math.sqrt(1 - t)`, so the probability density falls linearly from the center to each bound. An explicit easing replaces this curve. As with `rollRadius`, 0 means the center and 1 means the chosen bound. The same fraction goes left toward the floor or right toward the ceiling:

```typescript
random.rollTriangular(2, 10, 34) // favors 10
random.rollTriangular(2, 10, 34, {easing: () => 0.25}) // 8 or 16, a quarter of the way from 10 to either bound
```

The four collection methods return a new array even when `amount` is 1. An amount of 0 gives an empty array; a positive amount requires a nonempty input. Entries are selected by index: equal values at different positions are separate entries.

Without easing, integers are rolled without modulo bias. `rollItem`, `sample`, `shuffle` and `pick` take `weights`, either a number per item or a function `(item, index) => number`. Each draw favors an entry in proportion to its weight among the entries still available. A weight of 0 excludes the entry; `shuffle` and `pick` require enough positive weights to complete a pass or the requested part of one.

`easing` changes where a draw lands among the remaining entries in input order. Each entry occupies a range proportional to its weight, or an equal range without weights. An eased result of 0 selects the first entry with positive weight and 1 selects the last. For example, `cubicIn` favors the first entries on every draw of `shuffle` and `pick`, even after earlier entries have been removed.

Without weights, `rollItem(items, {easing})` selects the item at `rollInteger(items.length - 1, {easing})`. For `slice`, the curve selects the start, from the first possible position to the last.

```typescript
const rarity = random.makeChild('rarity').rollItem(['common', 'rare', 'epic'], {weights: [16, 4, 1]})
const toppings = random.makeChild('toppings').pick(['basil', 'garlic', 'olives', 'onions'], 2)
const steps = random.makeChild('steps').shuffle(['sketch', 'ink', 'color', 'frame'], 3, {easing: 'quartIn'}) // mostly starts with 'sketch'
random.slice(['a', 'b', 'c'], 5) // ['a', 'b', 'c', 'a', 'b'] or ['a', 'b', 'c', 'b', 'c']
```

### Children

`makeChild(id)` returns another `StableRandom` of the same seed with the given IDs after its parent’s. Several IDs at once make the same child as one child after the other, so `random.makeChild(['vesper', 'orbs'])` is `random.makeChild('vesper').makeChild('orbs')`.

A child starts at index 0, whatever the index of its parent, so it only depends on its IDs and never on when it was made. To give every round, wave or item rolls of its own, make it an ID:

```typescript
const waveRandom = random.makeChild(['wave', waveNumber])
```

`ids`, `seed`, `index` and `warmup` tell what an instance rolls from. The ID list is frozen and reading a byte seed returns a fresh copy.

### Stability

The same ingredients, warm-up and options reproduce the same sequence. Tests pin representative results because changing them would break saved seeds. Custom easing and weight functions must be deterministic too. As with other JavaScript math, the last bits of transcendental functions such as `Math.sin` can vary between runtimes.

The ingredients feed a 128-bit [cyrb128](https://github.com/bryc/code/blob/master/jshash/PRNGs.md) hash. Each roll starts [sfc32](https://pracrand.sourceforge.net/RNG_engines.txt) from that hash and discards the first `warmup` outputs (10 by default). Lower values trade mixing for speed. With `warmup: 0`, rolls at neighboring indexes are measurably correlated. Children inherit their parent’s warm-up.

## license

[MIT License](https://github.com/Jaid/stable-random/raw/HEAD/license.txt)<br>
Copyright © 2026, Jaid \<jaid.jsx@gmail.com> (https://github.com/jaid)

<!--
readme generated with tldw v10.1.0 from ./docs/tldw
github.com/Jaid/tldw
-->
