'use strict';

// The new tab's blocks and the dot. Your sites stand in a row as ceramic blocks (ray traced, like the
// welcome's: blocks-core.js), in the light of the hour. The full stop of the logo gets up, drops behind
// the search box and lives among them: it sits on whatever is pointed at or focused, waits at the end of
// the row, where the next site goes, and is the full stop again while you type or when nothing happens.
//
// The page stays a page: every block stands where its link (.tile in #tiles) is, and the links do the
// work. This only paints, and only while something moves. Without WebGL 2, with high contrast or with
// "Shortcuts as blocks" off, the links show their own small icons instead (page.css, newtab.css).
//
//   livingBlocks.start() / stop()   livingBlocks.home(true) keeps the dot in the logo (newtab.js, lib/welcome.js)

// eslint-disable-next-line no-unused-vars
const livingBlocks = (() => {
  const MAX = 10; // nine places (eight sites and the one after them) and the dot
  const DOT = MAX - 1;
  const D = 16; // how far away the eye is, in blocks
  const PITCH = 0.36;
  const FACE = 0.6; // how much of a block's front its icon takes
  const CELL = 128; // an icon in the picture of all of them, 4 × 4
  const PULL = 34; // gravity, in blocks per s²
  const SMALL = 0.18; // half the dot
  const { about, glsl, linear, prepare, random, times } = blocksCore;
  const { sin, cos, PI, hypot, min, max, abs, exp, sqrt } = Math;
  const clamp = (v, a = -1, b = 1) => min(b, max(a, v));

  const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uAt;                       // pixels: where the middle is
uniform float uUnit, uDay, uRound, uGlow, uLod, uShow;
uniform vec4 P[${MAX}], Q[${MAX}];      // place + the radius around it, turn
uniform vec3 E[${MAX}], C[${MAX}];      // half its size, color
uniform float F[${MAX}];                // which icon is on its front, or -1
uniform sampler2D uFaces;
out vec4 color;
const float D = ${D}.;
${glsl(MAX, { moving: true, steps: 16 })}
// The color of a block where it was hit: its icon is printed on the front, like enamel
vec3 paint(int id, vec3 p, vec3 n, out float ink) {
  ink = 0.;
  if (F[id] < 0.) return C[id];
  vec4 q = vec4(-Q[id].xyz, Q[id].w);
  if (turn(q, n).z < .7) return C[id];
  vec2 at = turn(q, p - P[id].xyz).xy / (E[id].xy * ${(2 * FACE).toFixed(3)}) + .5;
  if (min(at.x, at.y) < 0. || max(at.x, at.y) > 1.) return C[id];
  vec4 i = textureLod(uFaces, (vec2(mod(F[id], 4.), floor(F[id] / 4.)) + vec2(at.x, 1. - at.y)) / 4., uLod);
  ink = i.a;
  vec3 own = pow(i.rgb / max(i.a, .001), vec3(2.2));
  float l = dot(own, vec3(.2126, .7152, .0722)); // (what develop() will take from it)
  own *= -log(1. - min(l, .93)) / (1.3 * max(l, .001));
  return C[id] * (1. - i.a) + own * i.a;
}
// The dot shines a little, more at night
vec3 shine(vec3 p, vec3 n) {
  vec3 v = P[${DOT}].xyz - p;
  float d = dot(v, v);
  return P[${DOT}].w < .01 ? vec3(0.) : C[${DOT}] * uGlow * max(dot(n, v) / sqrt(d + .0001), 0.) / (1. + d * 5.);
}
vec4 look(vec2 at) {
  const float cp = ${cos(PITCH).toFixed(6)}, sp = ${sin(PITCH).toFixed(6)};
  const mat3 cam = mat3(1., 0., 0., 0., cp, -sp, 0., sp, cp);
  vec3 ro = cam * vec3(0., 0., D), rd = normalize(cam * vec3(at, -D));
  int id, other;
  vec3 n, m;
  float t = trace(ro, rd, id, n);
  if (id >= 0) {
    float ink;
    vec3 p = ro + rd * t, r = reflect(rd, n), own = paint(id, p, n, ink);
    float v = max(-dot(n, rd), 0.), f = .045 + .955 * pow(1. - v, 5.);
    float o = open(p, n, id);
    // the floor is close: it takes light away below
    o *= mix(1., smoothstep(-.1, .75, p.y / (E[id].y * 2.) + max(n.y, 0.)), .45);
    vec3 c = matte(own, n, lit(p + n * .004, .5), o) + own * ink * mix(.25, .08, uDay); // (it keeps its colors)
    if (id == ${DOT}) c += own * (.35 + uGlow * .9);
    else c += own * shine(p, n) * 5. + shine(p, n) * .25;
    float t2 = trace(p + n * .006, r, other, m);
    vec3 seen = other >= 0 ? matte(C[other], m, .7, .75) : r.y < 0. ? studio(r) * .2 : studio(r);
    vec3 glaze = mix(vec3(1.), .5 + .6 * cos(6.2832 * (v * 1.15 + vec3(.05, .38, .7))), .4);
    c += seen * glaze * (f * 1.05 + .035) * mix(.45, 1., o);
    return vec4(pow(develop(c), vec3(1. / 2.2)), 1.);
  }
  if (rd.y >= 0.) return vec4(0.);
  // the floor is the page itself: only the shadows, what mirrors in it and the dot's light are painted
  vec3 p = ro - rd * ro.y / rd.y, up = vec3(0., 1., 0.);
  float s = min(lit(p, .55), 1.), o = open(p, up, -1);
  float dark = mix(.62, .26, uDay) * (1. - s * mix(.5, 1., o));
  vec4 c = vec4(vec3(.055, .03, .12) * uDay * dark, dark);
  float t2 = trace(p + up * .003, vec3(rd.x, -rd.y, rd.z), other, m);
  if (other >= 0) {
    float much = mix(.34, .15, uDay) * exp(-1.5 * t2);
    vec3 seen = pow(develop(matte(C[other], m, .8, .8) + (other == ${DOT} ? C[other] * (.35 + uGlow) : vec3(0.))), vec3(1. / 2.2));
    c = c * (1. - much) + vec4(seen, 1.) * much;
  }
  vec3 light = pow(shine(p, up) * s, vec3(1. / 1.8)) * mix(.62, .22, uDay);
  return c + vec4(light, max(light.r, max(light.g, light.b)) * uDay);
}
void main() {
  vec2 at = (gl_FragCoord.xy - uAt) / uUnit;
  float k = .25 / uUnit;                // two looks a pixel: smooth edges
  color = vec4(0.);
  for (float i = -1.; i < 2.; i += 2.) color += look(at + i * vec2(k, k * .5)) * .5;
  float grain = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5; // (no bands in the soft parts)
  color = max(color + grain * vec4(1., 1., 1., .5) / 110. * step(.002, color.a + color.b), 0.) * uShow;
}`;

  // ---- the light of the hour: low and warm from the left, high at noon, warm from the right, cool at night

  function lampAt(hour) {
    const day = clamp((hour - 5.5) / 14.5, 0, 1); // half past five to eight
    const high = sin(day * PI);
    const night = 1 - clamp(high * 4, 0, 1);
    const warm = (1 - clamp(high * 1.25, 0, 1)) * (1 - night);
    const from = [(-0.78 + day * 1.56) * (1 - night) - 0.3 * night, 0.5 + 0.42 * max(high, night * 0.8), 0.5];
    const l = hypot(...from);
    const mix = (a, b, c) => a + (b - a) * warm + (c - a) * night;
    return { from: from.map((v) => v / l), light: [mix(1.32, 1.62, 0.86), mix(1.27, 1.12, 0.92), mix(1.28, 0.78, 1.32)], night };
  }

  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const plainColors = matchMedia('(forced-colors: active)');
  let canvas = null;
  let gl = null;
  let at = null; // the shader's uniforms
  let faces = null; // the icons, one picture
  let on = false;
  let scale = 1;

  // ---- where things are: the links say, in pixels from the canvas' corner

  let U = 66; // a block, in pixels
  let middle = [0, 0];
  let size = [0, 0];
  const cp = cos(PITCH);
  const sp = sin(PITCH);
  // the place on the floor that is seen at a pixel, and how large a block has to be there to look its size
  function floorAt(x, y) {
    const [ax, ay] = [(x - middle[0]) / U, (middle[1] - y) / U];
    const t = (D * sp) / (D * sp - ay * cp);
    return { x: ax * t, z: D * cp - (ay * sp + D * cp) * t };
  }
  const depth = (y, z) => (D - y * sp - z * cp) / D;
  // …and at a pixel, but as far away as z
  const airAt = (x, y, z) => {
    const ay = (middle[1] - y) / U;
    const t = (D * cp - z) / (ay * sp + D * cp);
    return [((x - middle[0]) / U) * t, D * sp + (ay * cp - D * sp) * t, z];
  };
  const seenAt = ([x, y, z]) => [middle[0] + (U * x) / depth(y, z), middle[1] - (U * (y * cp - z * sp)) / depth(y, z)];

  // ---- the blocks

  const blocks = Array.from({ length: MAX - 1 }, (_, i) => ({ i, el: null, x: 0, z: 0, k: 1, y: 0, vy: 0, yaw: 0, vyaw: 0, lean: 0, vlean: 0, roll: 0, vroll: 0, down: 0, high: 1, color: [0, 0, 0], tint: null, face: -1, late: 0 }));
  let count = 0; // blocks that stand
  let end = null; // where the dot waits: { x, z }
  let over = -1;
  let pointer = null; // { x, y } in the canvas, while it's near
  let colors = { plain: [0, 0, 0], blank: [0, 0, 0], dot: [0, 0, 0] };

  function measure() {
    if (!on) return;
    const cells = [...$('tiles').children].filter((c) => c.classList.contains('tile'));
    const spots = cells.map((c) => c.getBoundingClientRect());
    if (!spots.length || !spots[0].width) return;
    const [form, tiles] = [$('f').getBoundingClientRect(), $('tiles').getBoundingClientRect()];
    const top = form.bottom + scrollY - 8;
    size = [document.documentElement.clientWidth, Math.ceil(tiles.bottom + scrollY - top + 26)];
    canvas.style.top = `${top}px`;
    canvas.style.height = `${size[1]}px`;
    const ground = (r) => r.bottom + scrollY - top - 34; // the floor its block stands on: right above its name
    U = spots[0].width < 100 ? 56 : 74;
    middle = [size[0] / 2, (ground(spots[0]) + ground(spots.at(-1))) / 2];
    const standing = cells.filter((c) => !c.classList.contains('add')).slice(0, MAX - 1);
    count = standing.length;
    standing.forEach((el, i) => {
      const b = blocks[i];
      const p = floorAt(spots[i].left + spots[i].width / 2, ground(spots[i]));
      b.k = depth(0, p.z);
      Object.assign(b, { el, x: p.x, z: p.z - b.k / 2 });
    });
    const add = cells.findIndex((c) => c.classList.contains('add'));
    const last = spots.at(-1);
    const rtl = getComputedStyle($('tiles')).direction === 'rtl' ? -1 : 1;
    const x = add >= 0 ? spots[add].left + spots[add].width / 2 : last.left + last.width / 2 + rtl * (last.width / 2 + 4);
    const p = floorAt(clamp(x, 16, size[0] - 16), ground(add >= 0 ? spots[add] : last));
    end = { x: p.x, z: p.z - SMALL * 1.6 };
  }

  // All icons in one picture for the shader. An icon's own color is what its block takes on when pointed at.
  async function print(list) {
    const c = Object.assign(document.createElement('canvas'), { width: CELL * 4, height: CELL * 4 });
    const g = c.getContext('2d', { willReadFrequently: true });
    await Promise.all(list.map(async (t, i) => {
      const [x, y] = [(i % 4) * CELL, Math.floor(i / 4) * CELL];
      const room = CELL - 12; // (icons don't bleed into each other when they're made smaller)
      let img = null;
      if (t.icon && /^data:image\//.test(t.icon)) {
        img = Object.assign(new Image(), { src: t.icon });
        await img.decode().catch(() => { img = null; });
      }
      if (img && img.width) {
        const k = min(room / img.width, room / img.height);
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, x + (CELL - img.width * k) / 2, y + (CELL - img.height * k) / 2, img.width * k, img.height * k);
      } else {
        g.fillStyle = dark.matches ? '#f6f4fb' : '#1b1726';
        g.font = `600 ${CELL * 0.74}px Outfit, system-ui, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        const letter = (t.site || t.title || '?').charAt(0).toUpperCase();
        const m = g.measureText(letter);
        g.fillText(letter, x + CELL / 2, y + CELL / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      }
      t.tint = img ? strongest(g.getImageData(x, y, CELL, CELL).data) : null;
    }));
    return c;
  }
  // The color an icon is remembered by: the average of its colorful parts
  function strongest(data) {
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 64) {
      const [r, g, b, a] = data.subarray(i, i + 4);
      const much = (max(r, g, b) - min(r, g, b)) * (a / 255);
      if (much < 24) continue;
      sum[0] += r * much; sum[1] += g * much; sum[2] += b * much; sum[3] += much;
    }
    return sum[3] > 900 ? sum.slice(0, 3).map((v) => (v / sum[3] / 255) ** 2.2) : null;
  }

  const rgb = (css) => (css.match(/[\d.]+/g) || [138, 92, 246]).slice(0, 3).map((v) => (Number(v) / 255) ** 2.2);
  function paintColors() {
    const dot = document.querySelector('.wordmark .dot');
    const own = dot.style.fill;
    dot.style.fill = '';
    dot.classList.remove('out');
    const { fill } = getComputedStyle(dot);
    flat.style.background = fill;
    colors = { plain: linear(dark.matches ? '#443e5b' : '#fdfcff'), blank: linear(dark.matches ? '#2b2737' : '#efedf5'), dot: rgb(fill) };
    dot.style.fill = own;
    dot.classList.toggle('out', ball.at !== 'home');
  }

  // ---- the dot. at: 'home' (it is the full stop), 'falls' and 'rises' (between the logo and the search
  // box, a small square of the page), 'air' and 'sits' (among the blocks)

  const ball = { at: 'home', p: [0, 0, 0], q: [0, 0, 0, 1], sq: 0, vsq: 0, yaw: 0, spot: -1, want: -1, hop: null, px: null };
  let kept = false; // it isn't to leave the logo now
  const G = () => PULL * U; // the same gravity in pixels
  const flat = Object.assign(document.createElement('i'), { id: 'dot-fly', hidden: true });
  const stop = () => document.querySelector('.wordmark .dot');
  function slot() { // (without its outline)
    const [b, m] = [stop().getBBox(), stop().getScreenCTM()];
    return { x: m.e + m.a * (b.x + b.width / 2) + scrollX, y: m.f + m.d * (b.y + b.height / 2) + scrollY, w: m.a * b.width, h: m.d * b.height };
  }
  const canvasTop = () => parseFloat(canvas.style.top) || 0;
  // where it rests: on a block, or on the floor at the end of the row
  function place(spot) {
    const b = blocks[spot];
    if (b && spot < count) return [b.x, top(b) + SMALL, b.z];
    return end ? [end.x, SMALL, end.z] : [0, SMALL, 0];
  }
  const top = (b) => b.y + b.k * b.high - b.down;

  function comeOut() {
    if (ball.at !== 'home' || kept || !on || !end || calm.matches || document.hidden || boxOpen()) return;
    const s = slot();
    ball.at = 'falls';
    ball.px = { x: s.x, y: s.y, v: -330, w: s.w, h: s.h, wait: 0.12 };
    stop().classList.add('out');
    wake();
  }
  function goHome() {
    if (ball.at === 'home' || ball.at === 'rises') return;
    if (ball.at === 'falls') { // it turns around in the air
      const { px } = ball;
      px.wait = 0;
      px.v = -sqrt(2 * G() * max(4, px.y - slot().y + 8));
      ball.at = 'rises';
      return;
    }
    // one jump, exactly high enough to end in the logo
    const s = slot();
    const z = ball.p[2];
    const goal = airAt(s.x, 0, z);
    const rest = canvasTop() - s.y + 10; // what's left to rise behind the search box
    const v = sqrt(2 * G() * rest) / U;
    const v0 = sqrt(v * v + 2 * PULL * max(0.2, goal[1] - ball.p[1]));
    const time = (v0 - v) / PULL;
    ball.hop = { from: [...ball.p], to: () => goal, v: v0, time, t: 0, turns: 2, leaves: true };
    ball.at = 'air';
    ball.vsq = 5;
    wake();
  }
  function hopTo(spot) {
    ball.want = spot;
    if (ball.at !== 'sits' || (ball.spot === spot && !ball.hop)) return wake();
    const to = place(spot);
    const far = hypot(to[0] - ball.p[0], to[2] - ball.p[2]);
    const up = max(to[1], ball.p[1]) - ball.p[1] + 0.42 + min(0.75, far * 0.1);
    const v = sqrt(2 * PULL * up);
    const time = v / PULL + sqrt((2 * max(0.02, ball.p[1] + up - to[1])) / PULL);
    ball.hop = { from: [...ball.p], to: () => place(spot), v, time, t: 0, turns: far > 3 ? 2 : 1, spot };
    ball.at = 'air';
    ball.vsq = 6;
    wake();
  }
  function lands(much) {
    ball.at = 'sits';
    ball.hop = null;
    ball.sq = -0.12;
    ball.vsq = -much;
    ball.q = [0, 0, 0, 1];
    const b = blocks[ball.spot];
    if (b && ball.spot < count) {
      b.vy -= 1.5 + much * 0.16;
      b.vroll += (random(clock, 1) - 0.5) * 1.6;
      b.vlean += 0.5;
      for (const o of blocks.slice(0, count)) if (o !== b) o.vy += 0.9 * exp(-abs(o.x - b.x) * 0.8);
    } else for (const o of blocks.slice(0, count)) o.vy += 1.1 * exp(-hypot(o.x - ball.p[0], o.z - ball.p[2]) * 0.55);
    if (ball.want !== ball.spot) hopTo(ball.want);
  }
  function moveBall(dt) {
    const { px } = ball;
    if (ball.at === 'falls' || ball.at === 'rises') {
      if (px.wait > 0) px.wait -= dt;
      else {
        px.v += G() * dt * (ball.at === 'falls' ? 0.55 : 1);
        px.y += px.v * dt;
      }
      const home = slot();
      if (ball.at === 'falls' && px.y > canvasTop()) {
        // behind the search box it becomes a block, and lands on what's below
        const near = blocks.slice(0, count).map((b, i) => [abs(seenAt([b.x, 0, b.z])[0] - px.x), i]).sort((a, b) => a[0] - b[0])[0];
        const spot = near && near[0] < U ? near[1] : -1;
        const to = place(spot);
        const from = airAt(px.x, 0, to[2]);
        const v = -px.v / U;
        ball.p = from;
        ball.at = 'air';
        ball.hop = { from, to: () => place(spot), v, time: (v + sqrt(v * v + 2 * PULL * max(0.05, from[1] - to[1]))) / PULL, t: 0, turns: 1, spot };
        flat.hidden = true;
      } else if (ball.at === 'rises' && px.v > 0 && px.y >= home.y) {
        ball.at = 'home';
        flat.hidden = true;
        const d = stop();
        d.classList.remove('out');
        if (!calm.matches) d.animate([{ transform: 'scale(1.45, .55)' }, { transform: 'scale(.86, 1.25)' }, { transform: 'scale(1.06, .95)' }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
      } else {
        px.x += (home.x - px.x) * (1 - exp(-dt * 12));
        const long = clamp(abs(px.v) / 2600, 0, 0.35);
        flat.hidden = false;
        const squash = px.wait > 0 ? 1 - 0.4 * sin((1 - px.wait / 0.12) * PI) : 1 + long;
        Object.assign(flat.style, { left: `${px.x - px.w / 2}px`, top: `${px.y - px.h / 2}px`, width: `${px.w}px`, height: `${px.h}px`, transform: `scale(${1 / squash}, ${squash})` });
      }
      return true;
    }
    if (ball.at === 'air') {
      const h = ball.hop;
      h.t += dt;
      const u = min(1, h.t / h.time);
      const to = h.to();
      const y = h.from[1] + h.v * h.t - (PULL * h.t * h.t) / 2;
      // (what it lands on may have moved meanwhile)
      const off = to[1] - (h.from[1] + h.v * h.time - (PULL * h.time * h.time) / 2);
      ball.p = [h.from[0] + (to[0] - h.from[0]) * u, y + off * u * u, h.from[2] + (to[2] - h.from[2]) * u];
      const [dx, dz] = [to[0] - h.from[0], to[2] - h.from[2]];
      const e = u * u * (3 - 2 * u);
      ball.q = hypot(dx, dz) > 0.05 ? about(dz, 0, -dx, (e * h.turns * PI) / 2) : about(1, 0, 0, (e * h.turns * PI) / 2);
      if (u < 1) return true;
      if (h.leaves) {
        ball.at = 'rises';
        ball.hop = null;
        const s = slot();
        ball.px = { x: s.x, y: canvasTop(), v: -(h.v - PULL * h.time) * U, w: s.w, h: s.h, wait: 0 };
        return true;
      }
      ball.spot = h.spot;
      ball.p = to;
      lands(6 + min(5, (h.time * h.time) * 9));
      return true;
    }
    if (ball.at === 'sits') {
      const to = place(ball.spot);
      ball.p = [to[0], to[1] + ball.sq * SMALL, to[2]];
      const see = pointer ? clamp((pointer.x - seenAt(ball.p)[0]) / 260) * 0.7 : ball.look || 0;
      ball.yaw += (see - ball.yaw) * (1 - exp(-dt * 9));
      return abs(see - ball.yaw) > 0.004;
    }
    return false;
  }

  // ---- everything else that moves

  let clock = 0;
  let show = 0; // the whole, coming up
  let duck = 0; // …and stepping back while the search box is open
  function move(dt) {
    clock += dt;
    let busy = moveBall(dt);
    const spring = (v, vel, to, k, damp) => vel + ((to - v) * k - vel * damp) * dt;
    ball.vsq = spring(ball.sq, ball.vsq, 0, 520, 19);
    ball.sq = clamp(ball.sq + ball.vsq * dt, -0.5, 0.55);
    if (abs(ball.sq) + abs(ball.vsq) * 0.05 > 0.004) busy = true;
    for (const b of blocks.slice(0, count)) {
      if (b.late > 0) {
        b.late -= dt;
        busy = true;
        continue;
      }
      const seen = seenAt([b.x, b.k / 2, b.z]);
      const [dx, dy] = pointer ? [pointer.x - seen[0], pointer.y - seen[1]] : [0, 0];
      const near = pointer && !b.blank ? exp(-(dx * dx) / 9000 - (dy * dy) / 16000) : 0;
      const lift = (over === b.i ? 0.3 : near * 0.16) * (1 - duck);
      const yaw = pointer ? clamp(dx / 620) * 0.5 : 0;
      b.vy = b.y > 0.001 || b.vy > 0 || lift > 0 ? spring(b.y, b.vy, lift, 190, 17) : 0;
      if (b.fall) b.vy = b.vf = (b.vf || 0) - PULL * 0.8 * dt;
      b.y += b.vy * dt;
      if (b.y < 0) { // the floor
        b.y = 0;
        if (b.fall && b.vf < -3.5) [b.vf, b.vroll, b.vlean] = [-b.vf * 0.26, (random(b.i, 3) - 0.5) * 3.4, (random(b.i, 4) - 0.5) * 2.4];
        else b.fall = b.vf = 0;
        b.vy = b.vf || 0;
      }
      b.vyaw = spring(b.yaw, b.vyaw, yaw, 120, 15);
      b.yaw += b.vyaw * dt;
      b.vlean = spring(b.lean, b.vlean, over === b.i ? clamp(dy / 90) * 0.1 : 0, 170, 12);
      b.lean += b.vlean * dt;
      b.vroll = spring(b.roll, b.vroll, 0, 170, 9);
      b.roll += b.vroll * dt;
      b.down += ((b.pressed ? 0.16 : 0) - b.down) * (1 - exp(-dt * 26));
      const base = b.blank ? colors.blank : colors.plain;
      const goal = over === b.i && b.tint ? base.map((v, i) => v * 0.42 + b.tint[i] * 0.58) : base;
      const e = 1 - exp(-dt * 10);
      let far = 0;
      b.color = b.color.map((v, i) => { far = max(far, abs(goal[i] - v)); return v + (goal[i] - v) * e; });
      if (b.fall || far > 0.004 || abs(b.vy) + abs(b.vyaw) + abs(b.vlean) + abs(b.vroll) > 0.012 || abs(lift - b.y) > 0.004 || abs(yaw - b.yaw) > 0.004 || abs(b.roll) > 0.003) busy = true;
    }
    const step = (v, to, rate) => (abs(to - v) < 0.004 ? to : v + (to - v) * (1 - exp(-dt * rate)));
    const was = [show, duck];
    show = step(show, 1, 16);
    duck = step(duck, boxOpen() ? 1 : 0, 12);
    return busy || show !== was[0] || duck !== was[1];
  }
  const boxOpen = () => $('f').classList.contains('open');

  // ---- painting

  const data = { P: new Float32Array(MAX * 4), Q: new Float32Array(MAX * 4), E: new Float32Array(MAX * 3), C: new Float32Array(MAX * 3), F: new Float32Array(MAX).fill(-1) };
  function draw() {
    const [W, H] = size.map((v) => Math.round(v * scale));
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
    gl.viewport(0, 0, W, H);
    const lamp = lampAt(livingBlocks.hour ?? new Date().getHours() + new Date().getMinutes() / 60);
    data.P.fill(0);
    data.F.fill(-1);
    blocks.slice(0, count).forEach((b, i) => {
      if (b.late > 0) return;
      const e = [b.k / 2, (b.k * b.high) / 2, b.k / 2];
      data.P.set([b.x, b.y + e[1] - b.down, b.z, hypot(...e)], i * 4);
      data.Q.set(times(about(0, 1, 0, b.yaw), times(about(1, 0, 0, b.lean), about(0, 0, 1, b.roll))), i * 4);
      data.E.set(e, i * 3);
      const tone = 1 + (random(i, 13) - 0.5) * 0.12; // no two alike, like real tiles
      data.C.set(b.color.map((v) => v * tone), i * 3);
      data.F[i] = b.face;
    });
    if (ball.at === 'air' || ball.at === 'sits') {
      const e = [SMALL * (1 - ball.sq * 0.5), SMALL * (1 + ball.sq), SMALL * (1 - ball.sq * 0.5)];
      data.P.set([...ball.p, hypot(...e)], DOT * 4);
      data.Q.set(times(about(0, 1, 0, ball.at === 'sits' ? ball.yaw : 0), ball.q), DOT * 4);
      data.E.set(e, DOT * 3);
      data.C.set(colors.dot, DOT * 3);
    }
    gl.uniform2f(at.uAt, middle[0] * scale, H - middle[1] * scale);
    gl.uniform1f(at.uUnit, U * scale);
    gl.uniform1f(at.uDay, dark.matches ? 0 : 1);
    gl.uniform1f(at.uRound, 0.085);
    gl.uniform1f(at.uGlow, 0.35 + 0.65 * lamp.night);
    gl.uniform1f(at.uLod, max(0, Math.log2(CELL / (U * scale * FACE)) - 0.35));
    gl.uniform1f(at.uShow, show * (1 - duck * 0.75));
    gl.uniform3fv(at.L, lamp.from);
    gl.uniform3fv(at.LAMP, lamp.light);
    for (const [name, n] of [['P', 4], ['Q', 4], ['E', 3], ['C', 3], ['F', 1]]) gl[`uniform${n}fv`](at[name], data[name]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    $('tiles').classList.toggle('waiting', ball.at === 'sits' && ball.spot < 0); // (no + where the dot is)
    if (!window.blocksReady) window.blocksReady = performance.now();
  }

  let running = false;
  let before = 0;
  let slow = 0;
  function frame(ms) {
    if (!on || document.hidden) return void (running = false);
    const dt = clamp((ms - before) / 1000, 0.001, 0.04);
    // a slower graphics chip gets fewer pixels rather than a stutter
    slow = before && ms - before > 24 && ms - before < 200 ? slow + 1 : max(0, slow - 0.5);
    if (slow > 24 && scale > 0.8) [scale, slow] = [scale * 0.75, 0];
    before = ms;
    let busy = false;
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) busy = move(dt / steps) || busy;
    draw();
    if (busy) requestAnimationFrame(frame);
    else [running, before] = [false, 0];
  }
  function wake() {
    if (running || !on || document.hidden) return;
    if (calm.matches) return still();
    running = true;
    requestAnimationFrame(frame);
  }
  // reduced motion: everything is where it belongs, and is painted again only when something changes
  function still() {
    running = true;
    requestAnimationFrame(() => {
      running = false;
      if (!on) return;
      for (const b of blocks.slice(0, count)) Object.assign(b, { y: over === b.i ? 0.2 : 0, yaw: 0, lean: 0, roll: 0, vy: 0, late: 0, fall: 0, color: b.blank ? colors.blank : over === b.i && b.tint ? colors.plain.map((v, i) => v * 0.42 + b.tint[i] * 0.58) : colors.plain });
      show = 1;
      duck = boxOpen() ? 1 : 0;
      draw();
    });
  }

  // ---- what happens

  let seen = Date.now(); // when you last did something here
  let idle = 0;
  const REST = 25000;
  // Now and then the dot does something by itself; after a while it goes home and nothing moves
  function later() {
    clearTimeout(idle);
    if (!on || calm.matches || document.hidden) return;
    idle = setTimeout(() => {
      if (Date.now() - seen > REST || !document.hasFocus()) return goHome();
      if (ball.at === 'sits' && over < 0) {
        const what = Math.random();
        if (what < 0.45) {
          ball.look = (Math.random() - 0.5) * 1.5;
          setTimeout(() => { ball.look = 0; wake(); }, 900);
        } else if (what < 0.75) [ball.vsq] = [7];
        else if (count) {
          const spot = Math.floor(Math.random() * count);
          hopTo(spot);
          setTimeout(() => over < 0 && ball.want === spot && hopTo(-1), 1500);
        }
        wake();
      }
      later();
    }, 2800 + Math.random() * 3600);
  }
  function active() {
    seen = Date.now();
    later();
  }

  let back = 0;
  function pointAt(i) {
    clearTimeout(back);
    over = i;
    active();
    if (i >= 0) {
      if (ball.at === 'home') comeOut();
      hopTo(i);
    } else back = setTimeout(() => hopTo(-1), 700);
    wake();
  }
  const cellOf = (e) => e.target.closest && e.target.closest('#tiles > .tile:not(.blank)');
  const numberOf = (cell) => (cell ? blocks.findIndex((b, i) => i < count && b.el === cell) : -1);
  const UP = ['pointerup', 'pointercancel', 'dragend'];
  const events = {
    pointermove(e) {
      const y = e.pageY - canvasTop();
      const was = pointer;
      pointer = y > -30 && y < size[1] + 40 ? { x: e.pageX, y } : null;
      const i = numberOf(cellOf(e));
      if (i !== over) pointAt(i);
      if (pointer) {
        if (ball.at === 'home' && Date.now() - left > 1200) comeOut();
        if (Date.now() - seen > 1000) active();
      }
      if (pointer || was) wake();
    },
    pointerdown(e) {
      const b = blocks[numberOf(cellOf(e))];
      if (!b || e.button) return;
      b.pressed = true;
      wake();
      const up = () => {
        for (const name of UP) removeEventListener(name, up);
        b.pressed = false;
        b.vy += 1.6;
        wake();
      };
      for (const name of UP) addEventListener(name, up);
    },
    pointerleave() { pointer = null; pointAt(-1); },
    focusin(e) { if (e.target.matches(':focus-visible') && cellOf(e)) pointAt(numberOf(cellOf(e))); },
    focusout(e) { if (cellOf(e) && !pointer) pointAt(-1); },
    // a task done: all of them jump for joy, one after the other
    change(e) {
      if (!e.target.matches('#today-list input:checked') || calm.matches) return;
      active();
      if (ball.at === 'home') comeOut();
      blocks.slice(0, count).forEach((b, i) => setTimeout(() => { b.vy += 4.2; b.y += 0.002; b.vroll += i % 2 ? 1 : -1; wake(); }, i * 55));
      setTimeout(() => { if (ball.at === 'sits') hopTo(ball.spot === -1 && count ? count - 1 : -1); }, 120);
    },
  };
  let left = 0; // when it went home by itself
  function box(open) { // the search box opened or closed (newtab-box.js)
    if (open) goHome();
    left = Date.now();
    wake();
  }
  // Out of sight nothing moves, and after a minute nothing of it stays in memory
  let away = 0;
  function visible() {
    clearTimeout(away);
    if (document.hidden) {
      clearTimeout(idle);
      settle();
      away = setTimeout(put, 60000);
    } else if (on) {
      again();
      active();
      setTimeout(comeOut, 260);
    } else if (wanted) start();
  }

  let sites = null;
  let first = true;
  // The links are there, or changed (newtab.js)
  async function fill(list) {
    sites = list;
    if (!on) return;
    await document.fonts.load('600 40px Outfit').catch(() => {});
    const picture = await print(sites);
    if (!on || list !== sites) return;
    gl.bindTexture(gl.TEXTURE_2D, faces);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    const had = first ? 0 : count;
    measure();
    blocks.slice(0, count).forEach((b, i) => {
      b.blank = b.el.classList.contains('blank');
      b.high = b.blank ? 0.34 : 1;
      b.face = b.blank ? -1 : i;
      b.tint = b.blank ? null : (sites[i] || {}).tint;
      if (i >= had) Object.assign(b, { y: 0, vy: 0, color: b.blank ? colors.blank : colors.plain });
    });
    if (first || ball.at === 'home' && !show) begin();
    else blocks.slice(had, count).forEach((b) => Object.assign(b, { y: 2.6, fall: 1, vf: 0 })); // a new one drops in
    wake();
  }
  // The first new tab of a day gets the whole show: the blocks drop in one after the other
  function begin() {
    const today = new Date().toDateString();
    const fresh = first && !calm.matches && localStorage.getItem('blocks') !== today;
    first = false;
    if (fresh) localStorage.setItem('blocks', today);
    if (fresh) blocks.slice(0, count).forEach((b, i) => Object.assign(b, { y: 3.4 + random(i, 2), fall: 1, vf: 0, late: 0.06 + i * 0.075 }));
    setTimeout(comeOut, fresh ? 520 + count * 75 : 260);
    const under = numberOf($('tiles').querySelector('.tile:not(.blank):hover')); // the pointer is there already
    if (under >= 0) pointAt(under);
    else active();
  }

  // ---- on and off

  let wanted = false; // the page wants them (newtab.js); they're there while the tab is in sight
  let starting = null;
  const UNIFORMS = ['uAt', 'uUnit', 'uDay', 'uRound', 'uGlow', 'uLod', 'uShow', 'uFaces', 'L', 'LAMP', 'P', 'Q', 'E', 'C', 'F'];
  const can = () => wanted && !document.hidden && !plainColors.matches && !document.body.classList.contains('burner');
  // The links have their places from the start; the graphics chip gets ready meanwhile, and nothing waits for it
  async function start() {
    wanted = true;
    if (on || starting || !can()) return;
    const mine = starting = document.createElement('canvas');
    mine.id = 'blocks';
    mine.setAttribute('aria-hidden', 'true');
    document.body.classList.add('blocks');
    const ctx = mine.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    const uniforms = ctx && (await prepare(ctx, FRAGMENT, UNIFORMS));
    if (starting !== mine) return void lose(ctx);
    starting = null;
    if (!uniforms) return void document.body.classList.remove('blocks');
    [canvas, gl, at, on] = [mine, ctx, uniforms, true];
    faces = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, faces);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    canvas.addEventListener('webglcontextlost', () => { if (canvas === mine && on) { put(); setTimeout(start, 1000); } }); // (the graphics chip was reset)
    scale = min(2, devicePixelRatio || 1);
    show = 0;
    $('space').after(canvas, flat);
    paintColors();
    if (sites) fill(sites);
  }
  const lose = (ctx) => ctx && ctx.getExtension('WEBGL_lose_context')?.loseContext();
  // The dot is the full stop again, at once
  function settle() {
    Object.assign(ball, { at: 'home', hop: null, spot: -1, want: -1, sq: 0, vsq: 0 });
    stop().classList.remove('out');
    flat.hidden = true;
    [running, before] = [false, 0];
  }
  function put() {
    starting = null;
    clearTimeout(idle);
    if (!on) return;
    on = false;
    settle();
    flat.remove();
    canvas.remove();
    lose(gl);
    canvas = gl = at = faces = null;
  }
  function stopAll() {
    wanted = false;
    put();
    document.body.classList.remove('blocks');
  }
  for (const [name, fn] of Object.entries(events)) (name === 'pointerleave' ? document.querySelector('main.newtab') : document).addEventListener(name, (e) => on && fn(e), { passive: true });

  const again = () => { if (on) { measure(); wake(); } };
  addEventListener('resize', again);
  new ResizeObserver(again).observe(document.querySelector('main.newtab'));
  document.addEventListener('visibilitychange', visible);
  addEventListener('blur', () => { pointer = null; if (over >= 0) pointAt(-1); wake(); });
  const colored = () => { if (on) { paintColors(); fill(sites); } }; // (letters are printed in the theme's color)
  dark.addEventListener('change', colored);
  document.addEventListener('space', colored);
  plainColors.addEventListener('change', () => {
    if (!plainColors.matches) return wanted && start();
    put();
    document.body.classList.remove('blocks');
  });

  return {
    box,
    fill,
    home(keep) {
      kept = keep;
      if (!keep) return comeOut();
      settle();
      wake();
    },
    lampAt,
    start,
    state: () => ({ on, showing: show, running, count, over, scale, dot: ball.at, spot: ball.spot, want: ball.want, size, blocks: blocks.slice(0, count).map((b) => ({ x: seenAt([b.x, b.k / 2, b.z])[0], y: b.y, blank: !!b.blank, down: b.down })), at: ['air', 'sits'].includes(ball.at) ? seenAt(ball.p) : null }),
    stop: stopAll,
  };
})();
