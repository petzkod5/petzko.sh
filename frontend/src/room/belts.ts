/**
 * The belts on the rack, from left to right. Change this list and nothing else: no Blender, and no
 * build of the room.
 *
 *   rank      white, blue, purple, brown or black
 *   stripes   0 to 4
 *
 * The rack has room for five, and shows empty places for the ranks still to come. For example, a
 * blue belt with two stripes is `{ rank: 'blue', stripes: 2 }`.
 */
export const belts: Rack = [
  { rank: 'white', stripes: 0 },
  { rank: 'blue', stripes: 0 },
]

export interface Belt {
  rank: 'white' | 'blue' | 'purple' | 'brown' | 'black'
  stripes: 0 | 1 | 2 | 3 | 4
}
/** Up to five belts, with no gaps between them. */
type Rack = [] | [Belt] | [Belt, Belt] | [Belt, Belt, Belt] | [Belt, Belt, Belt, Belt] | [Belt, Belt, Belt, Belt, Belt]
