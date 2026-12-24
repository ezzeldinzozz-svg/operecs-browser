'use strict';

// The welcome's centerpiece: 27 blocks that are ray traced as they move (WebGL 2, one shader, no
// models or pictures), and rebuild themselves into something else at every step: a cube, a crate, a
// small browser window, a shield, a magnifier, three keys. Every block is on springs, so they also
// swing when the window is dragged and lean towards the pointer.
//
//   const b = createBlocks(canvas, { calm });   // null without WebGL 2
//   b.show('crate', { ... }); b.view({ x, y, unit }); b.paint({ accent, dark });

// eslint-disable-next-line no-unused-vars
const createBlocks = (() => {
  const N = 27;
  const VERTEX = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
  const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes, uAt;                    // pixels; where the middle is
uniform float uUnit, uPitch, uFloor, uDay, uFlat, uRound;
uniform vec3 uBg;
uniform vec4 P[${N}], Q[${N}];             // place + the radius around it, turn
uniform vec3 E[${N}], C[${N}];             // half its size, color
out vec4 color;
const float FAR = 60., D = 9.;
const vec3 L = vec3(-.3862, .7725, .5041); // where the big lamp is

vec3 turn(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float slab(vec3 o, vec3 d, vec3 e, out float far) {
  vec3 m = 1. / d, k = abs(m) * e, a = -m * o - k, z = -m * o + k;
  far = min(min(z.x, z.y), z.z);
  return max(max(a.x, a.y), a.z);
}
// The nearest block along a ray: its box first, then a few steps onto the rounded edges.
float trace(vec3 ro, vec3 rd, out int id, out vec3 n) {
  float best = FAR;
  id = -1;
  for (int i = 0; i < ${N}; i++) {
    float r = P[i].w;
    if (r < .01) continue;
    vec3 oc = ro - P[i].xyz;
    float b = dot(oc, rd), h = b * b - dot(oc, oc) + r * r;
    if (h < 0.) continue;
    h = sqrt(h);
    if (h - b < 0. || -b - h > best) continue;
    vec4 q = vec4(-Q[i].xyz, Q[i].w);
    vec3 o = turn(q, oc), d = turn(q, rd) + 1e-6;
    float tf, tn = slab(o, d, E[i], tf);
    if (tn > tf || tf < 0. || tn > best) continue;
    float t = max(tn, 0.), c = 1., k = min(uRound, min(E[i].x, min(E[i].y, E[i].z)));
    vec3 e = E[i] - k;
    for (int s = 0; s < 9 && c > .0006 && t < tf; s++) {
      vec3 g = abs(o + d * t) - e;
      c = length(max(g, 0.)) + min(max(g.x, max(g.y, g.z)), 0.) - k;
      t += c;
    }
    if (c > .004 || t >= best) continue;
    vec3 p = o + d * t, g = max(abs(p) - e, 1e-5);
    best = t;
    id = i;
    n = turn(Q[i], sign(p) * normalize(g));
  }
  return best;
}
// How much of the lamp gets here. The way through a box is short near its edges: a soft border.
float lit(vec3 p, float soft) {
  float s = 1.;
  for (int i = 0; i < ${N}; i++) {
    if (P[i].w < .01) continue;
    vec3 oc = p - P[i].xyz;
    float b = dot(oc, L);
    if (dot(oc, oc) - b * b > P[i].w * P[i].w) continue;
    vec4 q = vec4(-Q[i].xyz, Q[i].w);
    float tf, tn = max(slab(turn(q, oc), turn(q, L) + 1e-6, E[i], tf), 0.);
    if (tf > tn) s = min(s, 1. - smoothstep(0., .1 + soft * tn, tf - tn));
  }
  return s;
}
// The light that comes from everywhere, less where blocks stand around.
float open(vec3 p, vec3 n, int id) {
  float o = 0.;
  for (int i = 0; i < ${N}; i++) {
    if (i == id || P[i].w < .01) continue;
    vec3 v = P[i].xyz - p;
    float d = dot(v, v), r = P[i].w * .62;
    o += max(dot(n, v) / sqrt(d), 0.) * min(r * r / d, 1.);
  }
  return exp(-1.15 * o);
}
// The studio around them: a wide lamp above, a tall one on the right, a low one behind.
vec3 studio(vec3 d) {
  vec3 c = mix(vec3(.02, .018, .03), vec3(.36, .36, .42), uDay) * (.55 + .45 * d.y);
  if (d.y > .02) {
    vec2 q = abs(d.xz / d.y - vec2(-.45, .35)) - vec2(1.15, .42);
    c += vec3(1., .98, 1.) * 2.6 * smoothstep(.35, -.12, max(q.x, q.y));
  }
  if (d.x > .02) {
    vec2 q = abs(d.yz / d.x - vec2(.35, .5)) - vec2(1.1, .2);
    c += vec3(.86, .88, 1.) * 1.5 * smoothstep(.22, -.08, max(q.x, q.y));
  }
  if (d.x < -.02) {
    vec2 q = abs(d.yz / -d.x - vec2(-.1, -.2)) - vec2(.3, .8);
    c += vec3(1., .9, .96) * .5 * smoothstep(.4, -.1, max(q.x, q.y));
  }
  return c;
}
vec3 matte(vec3 a, vec3 n, float s, float o) {
  vec3 around = mix(mix(vec3(.10, .09, .13), vec3(.34, .33, .42), .5 + .5 * n.y), mix(vec3(.46, .44, .5), vec3(.78), .5 + .5 * n.y), uDay);
  float wrap = max(dot(n, L), 0.) * s, rim = pow(max(dot(n, normalize(vec3(.8, .25, -.55))), 0.), 2.);
  return a * (around * o * .9 + vec3(1.32, 1.27, 1.28) * wrap * mix(1., .64, uDay) + vec3(.35, .32, .5) * rim * (1. - uDay));
}
// Bright colors stay colors: only what's really bright goes white.
vec3 develop(vec3 c) {
  float l = dot(c, vec3(.2126, .7152, .0722)) + 1e-4;
  vec3 k = c * (1. - exp(-1.3 * l)) / l;
  return mix(k, vec3(1.), smoothstep(.9, 2.6, max(k.x, max(k.y, k.z))) * .55);
}
void main() {
  vec2 at = (gl_FragCoord.xy - uAt) / uUnit;
  float cp = cos(uPitch), sp = sin(uPitch);
  mat3 cam = mat3(1., 0., 0., 0., cp, -sp, 0., sp, cp);
  vec3 ro = cam * vec3(0., 0., D), rd = normalize(cam * vec3(at, -D));
  int id, other;
  vec3 n, m, c = uBg;
  float t = trace(ro, rd, id, n);
  if (id >= 0) {
    vec3 p = ro + rd * t, r = reflect(rd, n);
    float v = max(-dot(n, rd), 0.), f = .045 + .955 * pow(1. - v, 5.);
    float o = open(p, n, id);
    c = matte(C[id], n, lit(p + n * .004, .5), o);
    float t2 = trace(p + n * .006, r, other, m);
    vec3 seen = other >= 0 ? matte(C[other], m, .7, .75) : r.y < 0. ? mix(uBg, studio(r), .25) : studio(r);
    // a breath of color in the shine, like on glazed ceramic
    vec3 glaze = mix(vec3(1.), .5 + .6 * cos(6.2832 * (v * 1.15 + vec3(.05, .38, .7))), .5);
    c += seen * glaze * (f * 1.15 + .055) * mix(.45, 1., o);
    c = develop(c);
    c = mix(c, C[id], uFlat);
  } else if (rd.y < 0.) {
    float g = (uFloor - ro.y) / rd.y;
    vec3 p = ro + rd * g, r = vec3(rd.x, -rd.y, rd.z);
    float near = exp(-.045 * dot(p.xz, p.xz)) * (1. - uFlat);
    float s = min(lit(p, .55), 1.), o = open(p, vec3(0., 1., 0.), -1);
    c *= 1. - near * mix(.55, .30, uDay) * (1. - s * mix(.55, 1., o));
    // in the dark, the lamp still leaves its circle on the floor
    c += vec3(.030, .025, .046) * exp(-.16 * dot(p.xz, p.xz)) * s * o * (1. - uDay) * (1. - uFlat);
    float t2 = trace(p + vec3(0., .003, 0.), r, other, m);
    if (other >= 0) {
      vec3 seen = develop(matte(C[other], m, .8, .8));
      c += (seen - c * uDay) * near * mix(.42, .13, uDay) * exp(-.7 * t2) * (.4 + pow(1. - max(-rd.y, 0.), 3.));
    }
  }
  float grain = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5;
  color = vec4(pow(max(c, 0.), vec3(1. / 2.2)) + grain / 255., 1.);
}`;

  // ---- small maths: [x, y, z] and turns as [x, y, z, w]

  const { sin, cos, PI, hypot, min, max, abs, exp } = Math;
  const about = (x, y, z, a) => {
    const l = hypot(x, y, z) || 1;
    const s = sin(a / 2) / l;
    return [x * s, y * s, z * s, cos(a / 2)];
  };
  const times = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const turn = ([x, y, z, w], [a, b, c]) => {
    const u = y * c - z * b + w * a;
    const v = z * a - x * c + w * b;
    const t = x * b - y * a + w * c;
    return [a + 2 * (y * t - z * v), b + 2 * (z * u - x * t), c + 2 * (x * v - y * u)];
  };
  const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  const random = (i, n = 0) => {
    const v = sin(i * 127.1 + n * 311.7 + 7.3) * 43758.5453;
    return v - Math.floor(v);
  };
  const PLAIN = [0, 0, 0, 1];
  const B = 0.25; // half a block

  // ---- what the blocks can be. Each gives a block its { p, e, q, c }: place, half size, turn, color.
  // c: 'accent', 'plain' (the browser's own surface) or a hex.

  const LOUD = ['#ffe500', '#ff1f4b', '#ff4fd8', '#19e3ff', '#00d26a', '#1a63ff', '#ffffff', '#ff7a00', '#17131f'];
  const cell = (i) => [(i % 3) - 1, Math.floor(i / 9) - 1, (Math.floor(i / 3) % 3) - 1];
  const cube = (gap) => (i) => ({ p: cell(i).map((v) => v * (0.5 + gap)), e: [B, B, B] });
  const CENTER = 13;

  // the cube without its middle and the one above that: they wait over it, make way while things
  // fall in, and close it ('waits', 'fills', 'closed')
  const crate = ({ state = 'waits' }, t) => (i) => {
    const [x, y, z] = cell(i);
    if (x || z || y < 0 || state === 'closed') return { p: [x * 0.5, y * 0.5, z * 0.5], e: [B, B, B] };
    const bob = sin(t * 1.7 + y) * 0.05;
    const p = state === 'fills' ? [1.3 + y * 0.12, 0.62 - y * 0.75 + bob, 0.5 + y * 0.35] : [0, 1.42 + y * 0.63 + bob, 0];
    return { p, e: [B * 0.8, B * 0.8, B * 0.8], q: about(0, 1, 0, t * 0.6 * (y ? 1 : -1)) };
  };
  // 24 are the page (its first row the toolbar, a picture on it), 3 are its tabs; it breathes a little
  const browser = ({ side }, t) => (i) => {
    if (i >= 24) {
      const n = i - 24;
      return side
        ? { p: [-1.62, 0.63 - n * 0.34, 0.03], e: [0.3, 0.12, 0.1], c: n ? 'soft' : 'accent' }
        : { p: [-1.06 + n * 0.72, 0.98, 0.03], e: [0.32, 0.12, 0.1], c: n ? 'soft' : 'accent' };
    }
    const dx = side ? 0.32 : 0;
    const dy = side ? 0 : -0.16;
    const [col, row] = [i % 6, Math.floor(i / 6)];
    const picture = row > 0 && row < 3 && col < 2;
    const line = row > 0 && col > 2 && col < (row === 2 ? 5 : 6);
    const z = (picture ? 0.13 : 0) + sin(t * 1.25 + col * 0.75 - row * 0.6) * 0.035;
    return { p: [col * 0.46 - 1.15 + dx, 0.64 - row * 0.42 + dy, z], e: [0.228, 0.208, 0.09], c: picture ? 'accent' : row === 0 || line ? 'soft' : 'plain' };
  };
  // laid like bricks: rows of 6, 6, 6, 5, 3 and 1
  const SHIELD = [6, 6, 6, 5, 3, 1].flatMap((n, r) => Array.from({ length: n }, (_, k) => [k - (n - 1) / 2, 2.5 - r]));
  const shield = ({ level }, t) => (i) => {
    const [x, y] = SHIELD[i];
    if (level === 'off') {
      const a = random(i) * 2 * PI + t * (0.25 + random(i, 1) * 0.5);
      const r = 0.7 + random(i, 2) * 1.15;
      return { p: [cos(a) * r * 1.15, (random(i, 3) - 0.5) * 2.7 + sin(t * 1.3 + i) * 0.12, sin(a) * r * 0.8], e: [0.19, 0.19, 0.19], q: about(random(i, 4) - 0.5, random(i, 5) - 0.5, random(i, 6) - 0.5, t * (0.6 + random(i, 7) * 1.6)), c: LOUD[i % LOUD.length] };
    }
    const strict = level === 'strict';
    const pitch = strict ? 0.4 : 0.455;
    return { p: [x * pitch, y * pitch - 0.05, -x * x * 0.042 + (strict ? 0.05 : sin(t * 1.1 + x * 0.9 + y * 0.7) * 0.035)], e: [0.198, 0.198, strict ? 0.25 : 0.12], q: about(0, 1, 0, x * 0.09) };
  };
  // a ring of 18, a handle of 6, and three lines of an answer in the glass
  const lens = (_o, t) => (i) => {
    const mx = -0.28;
    const my = 0.34;
    if (i < 18) {
      const a = (i / 18) * 2 * PI;
      return { p: [mx + cos(a) * 0.98, my + sin(a) * 0.98, 0], e: [0.105, 0.172, 0.15], q: about(0, 0, 1, a) };
    }
    if (i < 24) {
      const r = 1.24 + (i - 18) * 0.215;
      return { p: [mx + cos(-PI / 4) * r, my + sin(-PI / 4) * r, 0], e: [0.105, 0.15, 0.13], q: about(0, 0, 1, -PI / 4), c: 'plain' };
    }
    const n = i - 24;
    const w = [0.42, 0.5, 0.3][n];
    return { p: [mx - 0.5 + w, my + 0.3 - n * 0.3, sin(t * 1.4 + n) * 0.04], e: [w, 0.075, 0.075], c: n ? 'plain' : 'accent' };
  };
  // nine blocks each: three keys, side by side
  const keys = ({ spread = 4.4, down = [], done = [], count = 3 }) => (i) => {
    const k = Math.floor(i / 9);
    const [x, z] = [(i % 3) - 1, (Math.floor(i / 3) % 3) - 1];
    const gone = k >= count;
    return { p: [(k - (count - 1) / 2) * spread + x * 0.46, down[k] ? -0.3 : 0, z * 0.46], e: gone ? [0, 0, 0] : [0.23, 0.17, 0.23], c: down[k] || done[k] ? 'accent' : 'plain' };
  };

  const SHAPES = {
    loud: { make: null, yaw: 0.6, pitch: 0.3, spin: 0.35, floor: -1.6 },
    cube: { make: () => cube(0), yaw: 0.62, pitch: 0.36, spin: 0.22, floor: -1.2 },
    face: { make: () => cube(0), yaw: 0, pitch: 0, spin: 0, floor: -1.2, square: true },
    crate: { make: crate, yaw: 0.62, pitch: 0.62, spin: 0, sway: 0.16, floor: -0.92 },
    browser: { make: browser, yaw: -0.42, pitch: 0.2, spin: 0, sway: 0.1, floor: -1.2 },
    shield: { make: shield, yaw: -0.3, pitch: 0.14, spin: 0, sway: 0.16, floor: -1.75 },
    lens: { make: lens, yaw: -0.35, pitch: 0.2, spin: 0, sway: 0.14, floor: -1.55 },
    keys: { make: keys, yaw: 0, pitch: 0.82, spin: 0, sway: 0, floor: -0.24, firm: true },
  };

  return function createBlocks(canvas, { calm = false } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      gl.attachShader(program, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
    const at = Object.fromEntries(['uRes', 'uAt', 'uUnit', 'uPitch', 'uFloor', 'uDay', 'uFlat', 'uRound', 'uBg', 'P', 'Q', 'E', 'C'].map((n) => [n, gl.getUniformLocation(program, n)]));

    const blocks = Array.from({ length: N }, (_, i) => ({ p: [0, 0, 0], v: [0, 0, 0], e: [0, 0, 0], r: [0, 0, 0], w: [0, 0, 0], q: [...PLAIN], c: [0, 0, 0], k: 90 + random(i, 8) * 70, wait: 0 }));
    const now = { shape: 'loud', options: {}, since: 0 };
    const look = { x: 0, y: 0, unit: 100, pitch: 0.3, yaw: 0.6, floor: -1.6, flat: 0, day: 1, bg: linear('#ecebf1'), tx: 0, ty: 0 }; // as drawn
    const aim = { x: 0, y: 0, unit: 100, flat: 0, day: 1, bg: '#ecebf1', tx: 0, ty: 0, quick: 6 }; // where that's going
    const colors = { accent: '#9b6cff', dark: false };
    let hush = 0; // loud → a cube, 0 to 1
    let calmed = 0; // when the ad colors began to turn into the accent
    let time = 0;
    let before = 0;
    let running = false;
    let scale = min(2, devicePixelRatio || 1);
    let slow = 0;
    let spun = 0;

    const named = (c) => linear(!c || c === 'accent' ? colors.accent : c === 'plain' ? (colors.dark ? '#5d5870' : '#fbfafd') : c === 'soft' ? (colors.dark ? '#8d87a3' : '#cfcadb') : c);
    // Pieces join the cube from the bottom up, the middle one is always there.
    const joins = (i) => (i === CENTER ? 0 : 0.06 + ((i * 11) % 27) / 27 * 0.88);
    function loud(i) {
      const inPlace = cube(0)(i);
      if (i === CENTER) return { ...inPlace, c: 'accent' };
      const c = calmed ? 'accent' : LOUD[i % LOUD.length];
      if (hush >= joins(i)) return { ...inPlace, c };
      const [a, b, d] = [random(i), random(i, 1), random(i, 2)];
      const angle = a * 2 * PI + time * (0.5 + b) * (i % 2 ? 1 : -1);
      const far = 1.05 + d * 0.95;
      const h = (random(i, 3) - 0.5) * 2.3;
      const size = 0.13 + random(i, 4) * 0.13;
      return {
        p: [cos(angle) * far + sin(time * 5 + i * 3) * 0.06, h + sin(time * (1.5 + b * 2) + i) * 0.28, sin(angle) * far],
        e: [size, size, size],
        q: about(a - 0.5, b - 0.5, d - 0.5, time * (1.5 + d * 3)),
        c,
      };
    }

    function step(dt) {
      time += dt;
      const s = SHAPES[now.shape];
      const ease = (rate) => 1 - exp(-dt * rate);
      for (const key of ['x', 'y', 'flat', 'day']) look[key] += (aim[key] - look[key]) * ease(aim.quick);
      look.unit *= (aim.unit / look.unit) ** ease(aim.quick);
      look.tx += (aim.tx - look.tx) * ease(5);
      look.ty += (aim.ty - look.ty) * ease(5);
      look.pitch += (s.pitch - look.pitch) * ease(5);
      look.floor += ((now.options.floor ?? s.floor) - look.floor) * ease(5);
      const bg = linear(aim.bg);
      look.bg = look.bg.map((v, i) => v + (bg[i] - v) * ease(7));
      spun = s.spin ? spun + dt * s.spin : spun + (Math.round(spun / (2 * PI)) * 2 * PI - spun) * ease(4);
      if (s.square) spun += (Math.round(spun / (PI / 2)) * (PI / 2) - spun) * ease(9);
      look.yaw += (s.yaw - look.yaw) * ease(s.square ? 9 : 4);
      const make = s.make ? s.make(now.options, time) : loud;
      blocks.forEach((b, i) => {
        if (b.wait > 0) return void (b.wait -= dt);
        const to = make(i);
        const k = b.k * (now.shape === 'loud' && hush < joins(i) ? 0.35 : 1);
        const damp = 2 * Math.sqrt(k) * 0.72;
        for (let n = 0; n < 3; n++) {
          b.v[n] += ((to.p[n] - b.p[n]) * k - b.v[n] * damp) * dt;
          b.p[n] += b.v[n] * dt;
          b.w[n] += (-b.r[n] * 60 - b.w[n] * 11) * dt;
          b.r[n] += b.w[n] * dt;
          b.e[n] += (to.e[n] - b.e[n]) * ease(9);
        }
        const q = to.q || PLAIN;
        const same = q[0] * b.q[0] + q[1] * b.q[1] + q[2] * b.q[2] + q[3] * b.q[3] < 0 ? -1 : 1;
        const m = ease(now.shape === 'loud' ? 16 : 9);
        b.q = b.q.map((v, n) => v + (q[n] * same - v) * m);
        const l = hypot(...b.q) || 1;
        b.q = b.q.map((v) => v / l);
        const late = calmed && time - calmed < (cell(i)[1] + 1) * 0.16 + random(i, 9) * 0.12;
        if (!late) b.c = named(to.c).map((v, n) => b.c[n] + (v - b.c[n]) * ease(8));
      });
    }
    // calm: everything is where it belongs at once
    function settle() {
      const s = SHAPES[now.shape];
      Object.assign(look, { x: aim.x, y: aim.y, unit: aim.unit, flat: aim.flat, day: aim.day, bg: linear(aim.bg), pitch: s.pitch, yaw: s.yaw, floor: now.options.floor ?? s.floor, tx: 0, ty: 0 });
      spun = 0;
      const make = s.make ? s.make(now.options, 0.4) : loud;
      blocks.forEach((b, i) => {
        const to = make(i);
        Object.assign(b, { p: [...to.p], e: [...to.e], q: to.q || PLAIN, c: named(to.c), r: [0, 0, 0], v: [0, 0, 0], w: [0, 0, 0], wait: 0 });
      });
    }

    // how all of them stand together
    function stance() {
      const s = SHAPES[now.shape];
      const lean = s.square || s.firm ? 0 : 1;
      const sway = (s.sway || 0) * sin(time * 0.7);
      return times(about(1, 0, 0, look.ty * 0.3 * lean + (s.square ? -look.pitch : 0)), about(0, 1, 0, look.yaw + spun + sway + look.tx * 0.45 * lean));
    }
    const data = { P: new Float32Array(N * 4), Q: new Float32Array(N * 4), E: new Float32Array(N * 3), C: new Float32Array(N * 3) };
    function draw() {
      const wide = canvas.clientWidth;
      const high = canvas.clientHeight;
      const [W, H] = [Math.round(wide * scale), Math.round(high * scale)];
      if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
      gl.viewport(0, 0, W, H);
      const group = stance();
      blocks.forEach((b, i) => {
        const p = turn(group, b.p);
        const spin = hypot(...b.r);
        let q = times(group, b.q);
        if (spin > 1e-4) q = times(q, about(...b.r, spin));
        data.P.set([...p, hypot(...b.e) * (b.e[0] > 0.004 ? 1 : 0)], i * 4);
        data.Q.set(q, i * 4);
        data.E.set(b.e, i * 3);
        const tone = 1 + (random(i, 13) - 0.5) * 0.22 * (1 - look.flat); // no two alike, like real tiles
        data.C.set(b.c.map((v) => v * tone), i * 3);
      });
      gl.uniform2f(at.uRes, W, H);
      gl.uniform2f(at.uAt, look.x * scale, H - look.y * scale);
      gl.uniform1f(at.uUnit, look.unit * scale);
      gl.uniform1f(at.uPitch, look.pitch);
      gl.uniform1f(at.uFloor, look.floor);
      gl.uniform1f(at.uDay, look.day);
      gl.uniform1f(at.uFlat, look.flat);
      gl.uniform1f(at.uRound, 0.042 * (1 - look.flat));
      gl.uniform3fv(at.uBg, look.bg);
      gl.uniform4fv(at.P, data.P);
      gl.uniform4fv(at.Q, data.Q);
      gl.uniform3fv(at.E, data.E);
      gl.uniform3fv(at.C, data.C);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function frame(ms) {
      if (calm) {
        running = false;
        settle();
        return draw();
      }
      const dt = min(0.05, max(0.001, (ms - before) / 1000 || 0.016));
      // a slower graphics chip gets fewer pixels rather than a stutter
      slow = before && ms - before > 24 && ms - before < 200 ? slow + 1 : max(0, slow - 0.5);
      if (slow > 30 && scale > 0.8) [scale, slow] = [scale * 0.75, 0];
      before = ms;
      for (let left = dt; left > 0; left -= 1 / 120) step(min(left, 1 / 120));
      draw();
      // nobody has touched anything for a while: stand still, and let the graphics chip rest
      if (time - woken > (now.shape === 'loud' || now.options.level === 'off' ? 240 : 40)) return void ([running, before] = [false, 0]);
      requestAnimationFrame(frame);
    }
    let woken = 0;
    const wake = () => {
      woken = time;
      if (running) return;
      running = true;
      requestAnimationFrame(frame);
    };
    const each = (fn) => blocks.forEach(fn);
    const jolt = (b, i, much) => {
      for (let n = 0; n < 3; n++) {
        b.w[n] += (random(i, n + time) - 0.5) * much * 26;
        b.v[n] += (random(i, n + 5 + time) - 0.5) * much * 9;
      }
    };

    wake();
    return {
      show(shape, options = {}) {
        const other = now.shape !== shape;
        now.shape = shape;
        now.options = options;
        if (other) each((b, i) => {
          b.wait = random(i, 11) * 0.22;
          jolt(b, i, shape === 'face' ? 0.15 : 1);
        });
        wake();
      },
      // the same shape, changed: only what moves gets a push
      change(options, push = 0) {
        now.options = { ...now.options, ...options };
        if (push) each((b, i) => jolt(b, i, push));
        wake();
      },
      view(v, quick = 6) {
        Object.assign(aim, v, { quick });
        wake();
      },
      jump(v) {
        Object.assign(aim, v);
        Object.assign(look, v);
        wake();
      },
      paint({ accent, dark, bg, day }) {
        if (accent) colors.accent = accent;
        if (dark !== undefined) colors.dark = dark;
        if (bg) aim.bg = bg;
        if (day !== undefined) aim.day = day;
        wake();
      },
      hush(v) {
        hush = v;
        wake();
      },
      hit(much = 0.25) {
        wake();
        each((b, i) => jolt(b, i, much * random(i, time)));
      },
      settleColors(on) {
        calmed = on ? time : 0;
        wake();
      },
      point(x, y) {
        [aim.tx, aim.ty] = [x, y];
        wake();
      },
      // the window moved by this many pixels: they stay behind a little, each as heavy as it is
      drag(dx, dy) {
        wake();
        const u = max(40, look.unit);
        const back = turn(times(about(1, 0, 0, 0), about(0, 1, 0, -(look.yaw + spun))), [dx / u, 0, 0]);
        each((b, i) => {
          const lag = 0.3 + random(i, 12) * 0.5;
          for (let n = 0; n < 3; n++) b.p[n] -= max(-0.5, min(0.5, back[n])) * lag;
          b.p[1] += max(-0.5, min(0.5, dy / u)) * lag;
          b.w[2] += (dx / u) * lag * 9;
          b.w[0] += (dy / u) * lag * 9;
        });
      },
      draw: () => ((calm ? settle : () => step(0.016))(), draw()),
      // where a place among the blocks is on the screen
      project(p) {
        const [x, y, z] = turn(stance(), p);
        const [c, s] = [cos(look.pitch), sin(look.pitch)];
        const near = (9 / (9 - (y * s + z * c))) * look.unit;
        return { x: look.x + x * near, y: look.y - (y * c - z * s) * near };
      },
      // the front of the cube on the screen: where and how large, in pixels
      square: () => ({ x: look.x, y: look.y, size: (1.5 * look.unit * 9) / (9 - 0.75) }),
      running: () => running,
      colors: () => ({ ...colors }),
      state: () => ({ shape: now.shape, scale, time, flat: look.flat, unit: look.unit, rest: max(...blocks.map((b) => abs(b.v[0]) + abs(b.v[1]) + abs(b.v[2]))) }),
    };
  };
})();
