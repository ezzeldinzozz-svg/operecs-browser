'use strict';

// Ceramic blocks, ray traced in one WebGL 2 shader: what the welcome's 27 (welcome-blocks.js) and the ones
// on a new tab (newtab-blocks.js) have in common. No models, no pictures: every block is a place, half its
// size, a turn and a color.

// eslint-disable-next-line no-unused-vars
const blocksCore = (() => {
  // For a fragment shader with uniform vec4 P[count] (place + the radius around it), Q[count] (turn),
  // vec3 E[count] (half its size), float uRound (edges) and uDay (0 a dark studio, 1 a light one).
  // moving: the lamp comes as uniforms L (where it is) and LAMP (its light), instead of standing still;
  // steps: how patiently it looks for a rounded edge.
  const glsl = (count, { moving = false, steps = 9 } = {}) => `
const float FAR = 60.;
${moving ? 'uniform vec3 L, LAMP;' : 'const vec3 L = vec3(-.3862, .7725, .5041), LAMP = vec3(1.32, 1.27, 1.28); // where the big lamp is, and its light'}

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
  for (int i = 0; i < ${count}; i++) {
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
    for (int s = 0; s < ${steps} && c > .0006 && t < tf; s++) {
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
  for (int i = 0; i < ${count}; i++) {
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
  for (int i = 0; i < ${count}; i++) {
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
  return a * (around * o * .9 + LAMP * wrap * mix(1., .64, uDay) + vec3(.35, .32, .5) * rim * (1. - uDay));
}
// Bright colors stay colors: only what's really bright goes white.
vec3 develop(vec3 c) {
  float l = dot(c, vec3(.2126, .7152, .0722)) + 1e-4;
  vec3 k = c * (1. - exp(-1.3 * l)) / l;
  return mix(k, vec3(1.), smoothstep(.9, 2.6, max(k.x, max(k.y, k.z))) * .55);
}
`;

  // ---- small maths: [x, y, z] and turns as [x, y, z, w]

  const { sin, cos, hypot } = Math;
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

  // The program that paints a whole canvas; the places of its uniforms by name, or null.
  // program() waits for the graphics chip (up to half a second the first time), prepare() doesn't.
  const VERTEX = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
  function build(gl, fragment) {
    const made = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      gl.attachShader(made, s);
    }
    gl.linkProgram(made);
    return made;
  }
  function ready(gl, made, names) {
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(made), ...gl.getAttachedShaders(made).map((s) => gl.getShaderInfoLog(s)));
      return null;
    }
    gl.useProgram(made);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(gl.getAttribLocation(made, 'p'), 2, gl.FLOAT, false, 0, 0);
    return Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(made, n)]));
  }

  const program = (gl, fragment, names) => ready(gl, build(gl, fragment), names);
  async function prepare(gl, fragment, names) {
    const later = gl.getExtension('KHR_parallel_shader_compile');
    const made = build(gl, fragment);
    while (later && !gl.isContextLost() && !gl.getProgramParameter(made, later.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 6));
    return ready(gl, made, names);
  }

  return { about, glsl, linear, prepare, program, random, times, turn };
})();
