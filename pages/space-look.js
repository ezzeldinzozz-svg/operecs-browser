'use strict';

// How a space looks: its color, and a texture. One picture runs through the whole window: the frame,
// the tabs and the toolbar show a part of it (ui/spaces.js) and the new tab page the rest
// (pages/newtab-space.js), each painting its own part of the same field. Changing spaces, the next
// one's picture comes in as a wave of blocks that can follow the fingers.
// Also used by main.js and lib/spaces.js, for the colors alone.

const spaceLook = (() => {
  // ---- colors: a look keeps one color; everything else follows from its hue, light and dark

  const TEXTURES = ['clear', 'grain', 'blocks', 'lines', 'dots', 'contours'];
  const PRESETS = [
    { name: 'Violet', color: '#7d4dff', texture: 'blocks', strength: 62 },
    { name: 'Fern', color: '#1f9d63', texture: 'contours', strength: 60 },
    { name: 'Ember', color: '#e4572e', texture: 'grain', strength: 62 },
    { name: 'Tide', color: '#1c86d1', texture: 'lines', strength: 60 },
    { name: 'Rose', color: '#d8457f', texture: 'dots', strength: 58 },
    { name: 'Honey', color: '#d99a1c', texture: 'contours', strength: 58 },
    { name: 'Lagoon', color: '#12a594', texture: 'blocks', strength: 60 },
    { name: 'Slate', color: '#64748b', texture: 'grain', strength: 66 },
  ];
  const BASE = { dark: '#08070b', light: '#ecebf1' }; // as in ui/style.css

  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const gamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const hexOf = (rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
  function toLch(hex) {
    const [r, g, b] = rgbOf(hex).map(linear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B), h: Math.atan2(B, A) };
  }
  function fromLch(l, c, h) { // less chroma until it is a color screens have
    for (; ; c *= 0.94) {
      const [A, B] = [c * Math.cos(h), c * Math.sin(h)];
      const L = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
      const M = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
      const S = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
      const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
      if (c < 0.002 || rgb.every((v) => v > -0.001 && v < 1.001)) return rgb.map((v) => gamma(Math.max(0, Math.min(1, v))));
    }
  }

  // The colors a look is painted with, and the ones the toolbar and the page use on top of it
  function tones(look, dark) {
    const { c, h } = toLch(look.color);
    const s = Math.max(0, Math.min(1, look.strength / 100));
    const base = rgbOf(dark ? BASE.dark : BASE.light);
    const k = Math.min(1, c / 0.13); // greys stay grey
    const turn = (deg) => h + (deg * Math.PI) / 180;
    const from = dark
      ? [[0.155 + 0.03 * s, 0.035, 0], [0.25 + 0.16 * s, 0.12, 0], [0.21 + 0.11 * s, 0.1, 34], [0.17 + 0.06 * s, 0.08, -30]]
      : [[0.955 - 0.03 * s, 0.018, 0], [0.92 - 0.09 * s, 0.085, 0], [0.935 - 0.05 * s, 0.07, 36], [0.95 - 0.03 * s, 0.045, -30]];
    const colors = from.map(([l, chroma, deg]) => fromLch(l, chroma * k * (0.45 + 0.75 * s), turn(deg)));
    colors[0] = colors[0].map((v, i) => base[i] + (v - base[i]) * Math.min(1, s * 1.6));
    const mean = colors[0].map((v, i) => v * 0.5 + colors[1][i] * 0.3 + colors[2][i] * 0.2);
    const accent = dark ? fromLch(0.75, 0.15 * k, h) : fromLch(0.5, 0.16 * k, h);
    return { colors, frame: hexOf(mean), canvas: hexOf(colors[0]), accent: hexOf(accent), accentText: hexOf(dark ? fromLch(0.86, 0.09 * k, h) : fromLch(0.44, 0.15 * k, h)), glow: hexOf(dark ? fromLch(0.6, 0.17 * k, h) : fromLch(0.72, 0.13 * k, h)), accentRgb: accent.map((v) => Math.round(v * 255)).join(', ') };
  }

  const seedOf = (look) => [...look.color].reduce((n, x) => (n * 31 + x.charCodeAt(0)) % 997, 7) / 97;

  // ---- painting

  const VERTEX = `#version 300 es
    void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), 0., 1.); }`;
  const FRAGMENT = `#version 300 es
    precision highp float;
    uniform vec2 win, off; uniform float dpr, tall, dark, move, way;
    uniform vec3 A[4], B[4]; uniform vec4 a, b; // texture, strength, seed, plain
    out vec4 color;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    float folds(vec2 p) { return noise(p) * .56 + noise(p * 2.03 + 11.) * .28 + noise(p * 4.1 + 23.) * .16; }
    vec3 paint(vec2 px, vec3 c[4], vec4 t) {
      if (t.w > .5) return c[0];
      vec2 q = px / 760.;
      float n1 = folds(q + t.z), n2 = folds(q * 1.3 + t.z * 1.7 + n1 * 1.6);
      vec2 uv = px / win, far = (uv - vec2(.16, -.02)) * vec2(1., 1.1), other = (uv - vec2(1.02, .9)) * vec2(1.05, 1.);
      float sun = exp(-2.6 * dot(far, far)), low = exp(-2.4 * dot(other, other));
      vec3 col = mix(c[0], c[3], smoothstep(.35, .85, n1));
      col = mix(col, c[2], clamp(low * 1.05 + (n2 - .5) * .9, 0., 1.));
      col = mix(col, c[1], clamp(sun * 1.08 + (n1 - .5) * .85, 0., 1.));
      float lift = 0.;
      if (t.x == 1.) lift = (hash(floor(px * dpr) + 3.) - .5) * 1.25;
      else if (t.x == 2.) { vec2 id = floor(px / 19.), f = abs(fract(px / 19.) - .5); float r = hash(id + floor(t.z * 40.)); lift = step(max(f.x, f.y), .455) * smoothstep(.55, 1., r) * (.35 + n2 * 1.3); }
      else if (t.x == 3.) { float l = abs(fract((px.y + n1 * 90.) / 7.) - .5) * 2., w = n2 * .8; lift = smoothstep(w + .22, w - .1, l) * .55; }
      else if (t.x == 4.) { vec2 g = mat2(.7071, -.7071, .7071, .7071) * px / 8.; float d = length(fract(g) - .5); float r = clamp((n2 - .22) * .62, .05, .42); lift = smoothstep(r + .09, r - .05, d) * .8; }
      else if (t.x == 5.) { float v = (n1 * .6 + n2 * .7) * 15., e = abs(fract(v) - .5) / max(fwidth(v), 1e-4); lift = (1. - smoothstep(.35, 1.35, e)) * .95; }
      vec3 ink = dark > .5 ? mix(c[1] * 1.9 + .06, vec3(1), .2) : c[1] * .62;
      return mix(col, ink, lift * (dark > .5 ? .115 : .15) * (.45 + t.y * .75));
    }
    void main() {
      vec2 px = vec2(gl_FragCoord.x / dpr, tall - gl_FragCoord.y / dpr) + off;
      vec3 col;
      if (move <= 0.) col = paint(px, A, a);
      else if (move >= 1.) col = paint(px, B, b);
      else {
        const float S = 16.; // the wave: each block grows out of its middle, some before the others
        vec2 id = floor(px / S), f = abs(fract(px / S) - .5) * 2.;
        float x = (id.x + .5) * S / win.x; if (way < 0.) x = 1. - x; x = 1. - x;
        float late = x * .74 + hash(id + 5.) * .2, k = clamp((move * 1.0 - late) / .06 , 0., 1.);
        float in_ = 1. - step(k, max(f.x, f.y)); if (k >= 1.) in_ = 1.;
        col = mix(paint(px, A, a), paint(px, B, b), in_);
        col += in_ * (1. - smoothstep(0., .16, move - late)) * (dark > .5 ? B[1] * .75 : (B[1] - 1.) * .5);
      }
      color = vec4(col + (hash(gl_FragCoord.xy) - .5) / 200., 1.);
    }`;

  // painter(canvas) → draw({ look, next, move, way, dark, win: [w, h], at: [x, y], size: [w, h] })
  function painter(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return null;
    let at = null;
    function setup() {
      const program = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      gl.useProgram(program);
      at = Object.fromEntries(['win', 'off', 'dpr', 'tall', 'dark', 'move', 'way', 'A', 'B', 'a', 'b'].map((n) => [n, gl.getUniformLocation(program, n)]));
    }
    setup();
    let last = null;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { setup(); if (last) draw(last); });
    const plain = (dark) => ({ colors: Array(4).fill(rgbOf(dark ? BASE.dark : BASE.light)) });
    function draw(o) {
      last = o;
      if (gl.isContextLost()) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const [w, h] = o.size.map((v) => Math.max(1, Math.round(v * dpr)));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      for (const [name, look] of [['a', o.look], ['b', 'next' in o ? o.next : o.look]]) {
        const t = look ? tones(look, o.dark) : plain(o.dark);
        gl.uniform3fv(at[name.toUpperCase()], t.colors.flat());
        gl.uniform4f(at[name], look ? Math.max(0, TEXTURES.indexOf(look.texture)) : 0, look ? look.strength / 100 : 0, look ? seedOf(look) : 0, look ? 0 : 1);
      }
      gl.uniform2f(at.win, ...o.win);
      gl.uniform2f(at.off, ...(o.at || [0, 0]));
      gl.uniform1f(at.dpr, dpr);
      gl.uniform1f(at.tall, h / dpr);
      gl.uniform1f(at.dark, o.dark ? 1 : 0);
      gl.uniform1f(at.move, 'next' in o ? o.move || 0 : 0);
      gl.uniform1f(at.way, o.way || 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return draw;
  }

  return { BASE, PRESETS, TEXTURES, fromLch, painter, toLch, tones };
})();

if (typeof module !== 'undefined') module.exports = spaceLook;
