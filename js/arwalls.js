// Draws the remembered walls, posts and finish into the AR camera view, for sighted helpers
// checking the course (the runner is blindfolded). Plain WebGL, no libraries.
//
// Sources and references (code written for this project, following these patterns)
// - Per-view rendering with layer.getViewport(view), view.projectionMatrix and
//   view.transform.inverse.matrix: W3C WebXR Device API, https://www.w3.org/TR/webxr/ and the
//   Immersive Web Working Group samples, https://github.com/immersive-web/webxr-samples
// - Premultiplied-alpha blending (gl.ONE, gl.ONE_MINUS_SRC_ALPHA) over the camera view:
//   MDN WebGL best practices, https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
//
// Shapes (positions in the WebXR reference space, meters):
//   { kind: 'wall',   a: {x,z}, b: {x,z}, center: {x,z}, y0, y1, urgency }
//   { kind: 'post',   center: {x,z}, y0, y1, urgency }
//   { kind: 'finish', center: {x,z}, y0, y1, reach }

const SAFE = [0.43, 0.66, 1.0];     // blue: far away
const DANGER = [0.94, 0.42, 0.42];  // red: close
const GREEN = [0.30, 0.76, 0.54];   // finish

export function createWallRenderer(gl) {
  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER,
    'attribute vec3 pos; attribute vec4 col; uniform mat4 proj; uniform mat4 view; varying vec4 vCol;' +
    'void main(){ vCol = col; gl_Position = proj * view * vec4(pos, 1.0); }'));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER,
    'precision mediump float; varying vec4 vCol;' +
    'void main(){ gl_FragColor = vec4(vCol.rgb * vCol.a, vCol.a); }'));   // premultiplied alpha
  gl.linkProgram(prog);
  const locPos = gl.getAttribLocation(prog, 'pos');
  const locCol = gl.getAttribLocation(prog, 'col');
  const locProj = gl.getUniformLocation(prog, 'proj');
  const locView = gl.getUniformLocation(prog, 'view');
  const triBuf = gl.createBuffer(), lineBuf = gl.createBuffer();

  const v = (out, x, y, z, c, a) => out.push(x, y, z, c[0], c[1], c[2], a);
  const quad = (out, p, c, a) => {   // p = 4 corners [x,y,z]
    for (const i of [0, 1, 2, 0, 2, 3]) v(out, ...p[i], c, a);
  };
  const seg = (out, p, q, c, a) => { v(out, ...p, c, a); v(out, ...q, c, a); };
  const ring = (out, cx, cz, r, y, c, a, n = 24) => {
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      seg(out, [cx + Math.cos(t0) * r, y, cz + Math.sin(t0) * r], [cx + Math.cos(t1) * r, y, cz + Math.sin(t1) * r], c, a);
    }
  };
  // A column visible from any side: two crossed panels.
  const column = (tris, lines, cx, cz, r, y0, y1, c, fillA, lineA) => {
    for (const [dx, dz] of [[r, 0], [0, r]]) {
      quad(tris, [[cx - dx, y0, cz - dz], [cx + dx, y0, cz + dz], [cx + dx, y1, cz + dz], [cx - dx, y1, cz - dz]], c, fillA);
    }
    ring(lines, cx, cz, r, y0, c, lineA, 12);
    ring(lines, cx, cz, r, y1, c, lineA, 12);
  };

  function upload(buf, data) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(locCol);
    gl.vertexAttribPointer(locCol, 4, gl.FLOAT, false, 28, 12);
  }

  return {
    /** proj = view.projectionMatrix, viewMatrix = view.transform.inverse.matrix */
    draw(proj, viewMatrix, shapes) {
      const tris = [], lines = [];
      for (const s of shapes) {
        const c = s.kind === 'finish' ? GREEN : mix(SAFE, DANGER, s.urgency || 0);
        if (s.kind === 'wall') {
          const { a, b, y0, y1 } = s;
          quad(tris, [[a.x, y0, a.z], [b.x, y0, b.z], [b.x, y1, b.z], [a.x, y1, a.z]], c, 0.22 + 0.25 * (s.urgency || 0));
          seg(lines, [a.x, y0, a.z], [b.x, y0, b.z], c, 1);          // footprint on the floor
          seg(lines, [a.x, y1, a.z], [b.x, y1, b.z], c, 0.9);        // top edge
          seg(lines, [a.x, y0, a.z], [a.x, y1, a.z], c, 0.9);        // ends
          seg(lines, [b.x, y0, b.z], [b.x, y1, b.z], c, 0.9);
          for (const f of [1 / 3, 2 / 3]) {                          // faint stripes help judge depth
            const y = y0 + (y1 - y0) * f;
            seg(lines, [a.x, y, a.z], [b.x, y, b.z], c, 0.35);
          }
          seg(lines, [s.center.x, y0, s.center.z], [s.center.x, y1, s.center.z], [1, 1, 1], 0.8);   // the stand
        } else if (s.kind === 'post') {
          column(tris, lines, s.center.x, s.center.z, 0.08, s.y0, s.y1, c, 0.35, 0.9);
        } else if (s.kind === 'finish') {
          column(tris, lines, s.center.x, s.center.z, 0.2, s.y0, s.y1, c, 0.3, 0.9);
          ring(lines, s.center.x, s.center.z, s.reach, s.y0, c, 1, 32);   // "finished" zone on the floor
        }
      }

      gl.useProgram(prog);
      gl.uniformMatrix4fv(locProj, false, proj);
      gl.uniformMatrix4fv(locView, false, viewMatrix);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (tris.length) { upload(triBuf, tris); gl.drawArrays(gl.TRIANGLES, 0, tris.length / 7); }
      if (lines.length) { upload(lineBuf, lines); gl.drawArrays(gl.LINES, 0, lines.length / 7); }
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(locPos);
      gl.disableVertexAttribArray(locCol);
    },
  };
}

const mix = (p, q, t) => p.map((x, i) => x + (q[i] - x) * Math.min(1, Math.max(0, t)));
