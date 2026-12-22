/**
 * Cricket ground layout (metres). World axes: Y up, the pitch runs along Z, centre of the pitch at the origin.
 * Bowler's end = +Z (where the umpire's camera stands), batter's end = -Z.
 */
export const FIELD = {
  stumpsZ: 10.06, // half of 22 yards: stumps at z = +-10.06
  poppingZ: 8.84, // popping crease 1.22 m in front of the stumps
  returnX: 1.32, // return creases 1.32 m either side of the middle stump
  returnBack: 2.44, // return creases run 2.44 m behind the popping crease
  bowlingHalf: 1.32, // bowling crease half length (2.64 m total)
  poppingHalf: 1.83, // popping crease painted 1.83 m either side
  wideX: 0.89, // limited-overs wide guidelines from the middle stump, both sides: a ball wholly outside one is a wide
  wideLen: 0.9, // painted this far in front of the popping crease
  lineHalfW: 0.025, // 5 cm white lines
  pitchHalfW: 1.525, // 10 ft wide pitch
  stripHalfL: 11.9, // prepared strip extends beyond the bowling creases
  texW: 3.66, // pitch texture covers 3.66 x 24.4 m
  texL: 24.4,
  squareHalf: [13.5, 14.5] as [number, number], // the square (x, z)
  circle: 27.43, // 30-yard fielding circle around each middle stump
  boundary: [66, 72] as [number, number], // rope oval semi-axes (x, z)
  boardsGap: 4.5, // LED boards this far outside the rope
  standsR: 86, // stands' front wall (circular bowl)
  grassTile: 1.5,
  stripeW: 6.1,
};

/** Point on the rope oval at parameter t (radians), and its outward normal in the ground plane. */
export function ovalPoint(t: number, ax: number, az: number): [number, number, number, number] {
  const x = ax * Math.cos(t);
  const z = az * Math.sin(t);
  const nx = Math.cos(t) / ax;
  const nz = Math.sin(t) / az;
  const l = Math.hypot(nx, nz);
  return [x, z, nx / l, nz / l];
}
