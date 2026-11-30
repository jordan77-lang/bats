// Geometry: detected tag corners (pixels) -> world-space position.
//
// The camera image from WebXR camera-access lines up exactly with the XRView, so the view's
// projection matrix doubles as the camera intrinsics and view.transform is the camera pose.

/**
 * @param corners   4 corners [{x,y}] in pixels, top row first, in a W x H image
 * @param W,H       image size the corners were measured in
 * @param proj      view.projectionMatrix (Float32Array, column-major)
 * @param camPose   view.transform.matrix (Float32Array, column-major)
 * @param tagSizeM  side length of the tag's black square, in meters
 */
export function locateTag(corners, W, H, proj, camPose, tagSizeM) {
  const invProj = DOMMatrix.fromFloat32Array(proj).inverse();

  // Pixel -> point on the z = -1 plane in camera space (normalized image coordinates).
  const toPlane = (p) => {
    const ndc = new DOMPoint((p.x / W) * 2 - 1, 1 - (p.y / H) * 2, -1, 1);
    const q = invProj.transformPoint(ndc);
    const x = q.x / q.w, y = q.y / q.w, z = q.z / q.w;
    return { x: x / -z, y: y / -z };
  };
  const n = corners.map(toPlane);
  const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Use the pair of opposite edges that is least foreshortened. For a tag on an upright stand
  // that's the vertical edges, which don't shrink when the tag is turned away from the camera.
  const pairA = (len(n[0], n[1]) + len(n[2], n[3])) / 2;
  const pairB = (len(n[1], n[2]) + len(n[3], n[0])) / 2;
  const edge = Math.max(pairA, pairB);
  const depth = tagSizeM / edge;   // meters along the camera's forward axis

  // Tag center = intersection of the diagonals (correct under perspective).
  const c = intersect(n[0], n[2], n[1], n[3]) ?? avg(n);
  const camPoint = new DOMPoint(c.x * depth, c.y * depth, -depth, 1);
  const world = DOMMatrix.fromFloat32Array(camPose).transformPoint(camPoint);

  return {
    depth,
    range: Math.hypot(camPoint.x, camPoint.y, camPoint.z),
    world: { x: world.x, y: world.y, z: world.z },
  };
}

/**
 * Where is a world point relative to the wearer, on the floor plane?
 * Returns horizontal distance (m) and bearing in degrees (+ = right, - = left, 0 = straight ahead).
 */
export function relativeToCamera(point, camPose) {
  const m = camPose;
  const cx = m[12], cz = m[14];
  // Camera forward is -Z of its pose; flatten onto the floor.
  let fx = -m[8], fz = -m[10];
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl; fz /= fl;
  const rx = -fz, rz = fx;   // right-hand vector on the floor
  const vx = point.x - cx, vz = point.z - cz;
  const ahead = vx * fx + vz * fz;
  const right = vx * rx + vz * rz;
  return {
    distance: Math.hypot(vx, vz),
    bearing: (Math.atan2(right, ahead) * 180) / Math.PI,
  };
}

function intersect(p1, p2, p3, p4) {
  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
  if (Math.abs(d) < 1e-12) return null;
  const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d;
  return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
}

const avg = (pts) => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});
