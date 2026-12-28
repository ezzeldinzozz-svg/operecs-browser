'use strict';

// The fire a burner tab goes in (lib/burner.js). Its picture is laid over the page, the tab closes
// underneath, and the picture burns from its tab outwards in blocks: they glow, char, shrink and
// rise as sparks, and what is left of the page is whatever is open now.

const burning = (() => {
  const $ = (id) => document.getElementById(id);
  const TIME = 1250;
  const PIXELS = ['..T.', '.T#.', '.##T', '##h#', '#hh#', '.hh.'];
  function flame() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'flame');
    svg.setAttribute('viewBox', '0 0 12 18');
    svg.setAttribute('aria-hidden', 'true');
    PIXELS.forEach((row, y) => [...row].forEach((c, x) => {
      if (c === '.') return;
      const r = document.createElementNS(NS, 'rect');
      for (const [k, v] of Object.entries({ x: x * 3, y: y * 3, width: 2.8, height: 2.8, rx: 0.5 })) r.setAttribute(k, v);
      if (c !== '#') r.setAttribute('class', c === 'T' ? 'tip' : 'hot');
      svg.append(r);
    }));
    return svg;
  }

  // ---- the fire itself: when a block burns depends on how far it is from the tab, and on chance

  const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }';
  const FRAG = `
    precision highp float;
    uniform sampler2D page;
    uniform vec2 size, from;
    uniform vec4 box;
    uniform float t, k, reach;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
    }
    float when(vec2 p) { return distance(p, from) / reach * .62 + noise(p / (120. * k)) * .3 + noise(p / (34. * k) + 7.) * .13; }
    bool within(vec2 p) { return p.x > box.x && p.y > box.y && p.x < box.x + box.z && p.y < box.y + box.w; }
    vec3 heat(float h) { return mix(mix(vec3(.55, .07, .02), vec3(1., .36, .08), smoothstep(0., .5, h)), vec3(1., .9, .66), smoothstep(.5, 1., h)); }
    void main() {
      vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
      float now = t * 1.32;
      vec4 col = vec4(0.);
      float B = 11. * k;
      if (within(p)) {
        vec2 q = p - box.xy, r = vec2(10. * k), h = box.zw * .5;
        float corner = length(max(abs(q - h) - h + r, 0.)) - r.x;
        vec2 cell = floor(p / B), mid = (cell + .5) * B;
        float past = now - mix(when(mid), when(p), .35) - hash(cell) * .05; // how long this block has been burning
        vec2 shake = past > -.12 ? vec2(noise(p / (14. * k) + t * 9.) - .5, noise(p / (14. * k) - t * 9. + 3.) - .5) * 7. * k * smoothstep(-.12, 0., past) : vec2(0.);
        vec3 c = texture2D(page, (q + shake) / box.zw).rgb;
        float near = smoothstep(-.17, 0., past);
        c = mix(c, c * vec3(.42, .26, .2), near * .85); // it browns first
        c += heat(near) * pow(near, 3.) * .75;
        float glow = smoothstep(.0, .035, past) * (1. - smoothstep(.05, .17, past));
        c = mix(c, heat(1. - smoothstep(.02, .16, past)), smoothstep(0., .03, past));
        float left = 1. - smoothstep(.05, .2, past); // of the block
        vec2 d = abs(p - mid) / (B * .5);
        float block = 1. - smoothstep(left - .06, left + .02, max(d.x, d.y) * step(.0001, past));
        float a = (1. - smoothstep(-.7, .7, corner)) * (past < 0. ? 1. : block * step(.001, left));
        col = vec4(c * a, a * (1. - glow * .15));
      }
      // sparks: blocks that let go and rise
      float G = 30. * k;
      for (int y = 0; y < 8; y++) for (int x = -1; x < 2; x++) {
        vec2 g = floor(p / G) + vec2(float(x), float(y));
        float s = hash(g + 3.7);
        if (s < .45) continue;
        vec2 o = (g + vec2(hash(g), hash(g + 9.1))) * G;
        if (!within(o)) continue;
        float age = now - when(o) - .03, life = .28 + s * .3;
        if (age < 0. || age > life) continue;
        float u = age / life;
        vec2 at = o + vec2(sin(age * 13. + s * 40.) * 13. * k * u + (s - .7) * 60. * k * u, -(230. + 190. * s) * k * u * (1. - .35 * u));
        float w = (1.3 + 2.5 * hash(g + 5.)) * k * (1. - u * .75);
        vec2 e = abs(p - at);
        float on = 1. - smoothstep(w - .6, w + .6, max(e.x, e.y));
        float halo = exp(-dot(p - at, p - at) / (w * w * 9.)) * .33 * (1. - u);
        vec3 hc = heat(1. - u);
        col.rgb = col.rgb * (1. - on) + hc * on * (1. - u * u) + hc * halo;
        col.a = max(col.a, max(on * (1. - u * u), halo * .6));
      }
      gl_FragColor = col;
    }`;
  let gl = null;
  let at = {};
  function ready() {
    if (gl && !gl.isContextLost()) return gl;
    gl = $('burn').getContext('webgl', { premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [kind, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return (gl = null);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    at = Object.fromEntries(['size', 'from', 'box', 't', 'k', 'reach'].map((n) => [n, gl.getUniformLocation(program, n)]));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return gl;
  }

  let up = null; // { box }
  let sayTimer = null;
  function draw(t) {
    gl.uniform1f(at.t, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function away() {
    if (!up) return;
    up = null;
    $('burn').hidden = true;
    if (gl) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); // the picture is forgotten too
    setOverlay(true);
  }

  api.onBurnerLight(async ({ id, png, box }) => {
    const canvas = $('burn');
    const picture = await createImageBitmap(new Blob([png], { type: 'image/jpeg' })).catch(() => null);
    if (!picture || !ready()) return api.burnerDrawn();
    const k = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * k);
    canvas.height = Math.round(innerHeight * k);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    picture.close();
    const tab = tablist.querySelector(`.tab[data-id="${id}"]`);
    const r = tab ? tab.getBoundingClientRect() : { left: box.x + box.width / 2, width: 0, top: box.y, height: 0 };
    const from = [Math.max(box.x, Math.min(box.x + box.width, r.left + r.width / 2)), Math.max(box.y, Math.min(box.y + box.height, r.top + r.height / 2))];
    const far = Math.max(...[[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]].map(([x, y]) => Math.hypot(x - from[0], y - from[1])));
    gl.uniform2f(at.size, canvas.width, canvas.height);
    gl.uniform2f(at.from, from[0] * k, from[1] * k);
    gl.uniform4f(at.box, box.x * k, box.y * k, box.width * k, box.height * k);
    gl.uniform1f(at.k, k);
    gl.uniform1f(at.reach, far * k);
    up = { box };
    canvas.hidden = false;
    draw(-0.2);
    setOverlay(true);
    requestAnimationFrame(() => requestAnimationFrame(() => api.burnerDrawn()));
    const mine = up;
    setTimeout(() => up === mine && !mine.lit && away(), 15000); // (nothing came of it)
  });
  api.onBurnerStay(away);
  api.onBurnerBurn((ashes) => {
    if (!up) return;
    const mine = up;
    mine.lit = true;
    if (ashes) say(ashes, mine.box);
    let start = 0;
    const step = (now) => {
      if (up !== mine) return;
      start ||= now;
      const t = (now - start) / TIME;
      draw(Math.min(1, t) ** 0.9 * 1.18 - 0.06);
      if (t < 1.12) requestAnimationFrame(step);
      else away();
    };
    requestAnimationFrame(step);
  });

  // What was forgotten, for a moment, in the middle of where the page was
  function say({ sites, cookies }, box) {
    const pill = $('ashes');
    const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
    const words = document.createElement('small');
    words.textContent = sites ? `${count(sites, 'site')} · ${count(cookies, 'cookie')}` : 'nothing was kept';
    pill.replaceChildren(flame(), document.createTextNode('Forgotten'), words);
    Object.assign(pill.style, { left: `${box.x + box.width / 2}px`, top: `${box.y + box.height / 2 - 19}px` });
    pill.hidden = false;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      pill.classList.add('on');
      sayTimer = setTimeout(() => {
        pill.classList.remove('on');
        sayTimer = setTimeout(() => { pill.hidden = true; setOverlay(); }, 260);
      }, 1250);
    }, 300);
  }

  addEventListener('pointerdown', () => { // whoever is in a hurry doesn't wait for it
    if (!up || !up.lit) return;
    away();
    clearTimeout(sayTimer);
    $('ashes').hidden = true;
    $('ashes').classList.remove('on');
    setOverlay(true);
  }, true);

  const badge = $('burner-badge');
  badge.append(flame(), 'Burner');
  return { flame, get up() { return !!up || !$('ashes').hidden; } };
})();
