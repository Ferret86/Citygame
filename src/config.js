// World dimensions (1 unit = 1 metre)
export let NB = 8;                // city blocks per axis (8, 10 or 12: see setCitySize)
export const SPACING = 64;        // distance between road centre lines
export const ROAD_W = 12;
export const HALF_ROAD = ROAD_W / 2;
export const SIDEWALK = 3.5;
export const BLOCK_Y = 0.15;      // height of kerb / block surface
export const CELL = 3;            // building cell footprint
export const FLOOR_H = 3.2;       // building storey height
export const LANE_OFF = 3;        // lane offset from road centre
export const STOP_DIST = 10.5;    // stop line distance from intersection centre
export let CITY_HALF = (NB * SPACING) / 2;
/** a bigger city: more blocks each way, before anything is built (the countryside stays where it is) */
export function setCitySize(nb) { NB = [8, 10, 12].includes(nb) ? nb : 8; CITY_HALF = (NB * SPACING) / 2; }
export const WORLD_HALF = 860;      // suburbs, villages and farms reach this far
export const LOT_CELLS = 15;      // lot is 15x15 cells (45 m)
export const GRAVITY = 18;

export const L = (k) => (k - NB / 2) * SPACING;
