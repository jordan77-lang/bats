// Geometry: detected tag corners (pixels) -> world-space position.
//
// Sources and references (code written for this project, following these methods)
// ---------------------------------------------------------------------------------
// - Camera model / unprojection with view.projectionMatrix and view.transform:
//   W3C WebXR Device API, https://www.w3.org/TR/webxr/
//   WebXR Raw Camera Access (camera image aligned with the XRView):
//   https://immersive-web.github.io/raw-camera-access/
// - Distance from a known tag size: pinhole camera / similar triangles.
// - Homography from 4 point pairs (DLT with h33 = 1): R. Hartley & A. Zisserman,
//   "Multiple View Geometry in Computer Vision", 2nd ed., Cambridge University Press, 2004, ch. 4.
// - Rotation (tag axes) from a homography with known intrinsics: Z. Zhang, "A flexible new
//   technique for camera calibration", IEEE Trans. PAMI 22(11), 2000.
// - Tag center as the intersection of the diagonals: standard line–line intersection formula.
// - Linear solve: Gaussian elimination with partial pivoting (standard numerical method).
// - Matrix math via DOMMatrix: W3C Geometry Interfaces, https://www.w3.org/TR/geometry-1/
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
  const pose = DOMMatrix.fromFloat32Array(camPose);
  const world = pose.transformPoint(camPoint);

  // Which way the tag's face runs (left → right edge of the printed tag), flattened onto the
  // floor. Walls run along this direction.
  let axis = null;
  const r1 = tagXAxis(n);
  if (r1) {
    const w = pose.transformPoint(new DOMPoint(r1.x, r1.y, r1.z, 0));   // w = 0: rotate only
    const len = Math.hypot(w.x, w.z);
    if (len > 0.2) axis = { x: w.x / len, z: w.z / len };   // skip if the tag is lying nearly flat
  }

  return {
    depth,
    range: Math.hypot(camPoint.x, camPoint.y, camPoint.z),
    world: { x: world.x, y: world.y, z: world.z },
    axis,
  };
}

/**
 * Tag's +X axis in camera space, from the homography between the tag square and its image.
 * n = corners on the z = -1 plane [tl, tr, br, bl]. Uses all four corners' perspective, which is
 * far steadier than comparing edge lengths.
 */
function tagXAxis(n) {
  // Tag-plane coordinates of the corners (unit square, y up), matching tl, tr, br, bl.
  const src = [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]];
  // Solve H (h33 = 1) so that [u, v, 1] ~ H [a, b, 1], where u = x/-z, v = y/-z.
  const A = [], rhs = [];
  for (let i = 0; i < 4; i++) {
    const [a, b] = src[i], { x: u, y: v } = n[i];
    A.push([a, b, 1, 0, 0, 0, -u * a, -u * b]); rhs.push(u);
    A.push([0, 0, 0, a, b, 1, -v * a, -v * b]); rhs.push(v);
  }
  const h = solve(A, rhs);
  if (!h) return null;
  // H = [M r1 | M r2 | M t] * scale, with M = diag(1, 1, -1) because the camera looks down -z.
  const h1 = [h[0], h[3], h[6]], h3 = [h[2], h[5], 1];
  const s = Math.sign(h3[2]) || 1;   // tag must be in front of the camera
  const len = Math.hypot(...h1);
  if (len < 1e-9) return null;
  return { x: (s * h1[0]) / len, y: (s * h1[1]) / len, z: (-s * h1[2]) / len };
}

/** Gaussian elimination with partial pivoting. Returns null if singular. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let k = r + 1; k < n; k++) sum -= M[r][k] * x[k];
    x[r] = sum / M[r][r];
  }
  return x;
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
