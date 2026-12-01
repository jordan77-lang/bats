// =====================================================================================
//  COURSE: what each tag means
// =====================================================================================
//
//  Every stand carries ONE tag, and the tag says how wide a wall that stand represents.
//  The stand is the MIDDLE of the wall. The wall runs left-right along the face of the
//  tag, so turn the tag to point the wall the way you want:
//
//        top view          ◀─── 2.5 ft ───[stand]─── 2.5 ft ───▶      (tag "5c" = 5 ft wall)
//                                         ▲ tag faces this way
//
//  Tags are named <feet><letter>: 5a, 5b, 5c… are all 5 ft walls. Print them from tags.html.
//
//  To change the set, edit WALL_GROUPS:
//    feet     wall width in feet
//    firstId  the ArUco tag ID of the "a" tag; b = firstId + 1, and so on
//    count    how many tags of that width (max 10, so groups never overlap)
//  Changing these changes what printed tags mean, so reprint after editing.
//
//  Any other tag ID (not in a group, not the finish) counts as a single post: just the stand.
//  The finish tag ID is set in js/haptics.js (HAPTIC_SETTINGS.finish.tagId).
//
//  Sources: closestPoint() is the standard projection of a point onto a line segment
//  (clamped vector projection). Everything else here is project-specific configuration.
// =====================================================================================

import { HAPTIC_SETTINGS } from './haptics.js';

export const WALL_GROUPS = [
  { feet: 2,  firstId: 10, count: 5 },   // 2a–2e  = tag IDs 10–14
  { feet: 3,  firstId: 20, count: 5 },   // 3a–3e  = tag IDs 20–24
  { feet: 5,  firstId: 30, count: 5 },   // 5a–5e  = tag IDs 30–34
  { feet: 8,  firstId: 40, count: 5 },   // 8a–8e  = tag IDs 40–44
  { feet: 10, firstId: 50, count: 5 },   // 10a–10e = tag IDs 50–54
];

// How walls are drawn in the AR camera view (for sighted helpers; it doesn't affect the haptics).
// The phone can't see the floor, so it places each wall's bottom tagHeightM below the tag.
export const AR_VIEW = {
  tagHeightM: 1.3,    // height of the tag's center above the floor, in meters (1.3 m ≈ 4 ft 3 in)
  wallHeightM: 1.8,   // how tall to draw the walls
};

export const FEET = 0.3048;   // meters per foot
const LETTERS = 'abcdefghij';

/** What a tag ID means: { kind: 'wall'|'finish'|'post', label, feet, lengthM } */
export function tagInfo(id) {
  if (id === HAPTIC_SETTINGS.finish.tagId) return { kind: 'finish', label: 'FINISH', feet: 0, lengthM: 0 };
  for (const g of WALL_GROUPS) {
    const i = id - g.firstId;
    if (i >= 0 && i < Math.min(g.count, 10)) {
      return { kind: 'wall', label: `${g.feet}${LETTERS[i]}`, feet: g.feet, lengthM: g.feet * FEET };
    }
  }
  return { kind: 'post', label: `#${id}`, feet: 0, lengthM: 0 };
}

/** Every tag ID in the course set (walls, then the finish), for printing. */
export function courseTagIds() {
  const ids = [];
  for (const g of WALL_GROUPS) for (let i = 0; i < Math.min(g.count, 10); i++) ids.push(g.firstId + i);
  ids.push(HAPTIC_SETTINGS.finish.tagId);
  return ids;
}

/**
 * Wall end points on the floor (x, z), given the stand position and the wall direction.
 * @param center {x, z}   stand position
 * @param axis   {x, z}   unit vector along the wall
 */
export function wallEnds(center, axis, lengthM) {
  const h = lengthM / 2;
  return [
    { x: center.x - axis.x * h, z: center.z - axis.z * h },
    { x: center.x + axis.x * h, z: center.z + axis.z * h },
  ];
}

/** Closest point to p on the segment a–b (all {x, z}). */
export function closestPoint(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-9) return { x: a.x, z: a.z };
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return { x: a.x + t * dx, z: a.z + t * dz };
}
