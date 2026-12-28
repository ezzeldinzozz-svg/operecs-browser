'use strict';

// How up to four pages share a window, as plain numbers: for the window itself (lib/split.js) and for the
// scene they are arranged in (ui/split.js).
//
// A split: { dir: 'cols' | 'rows', lanes: [{ size, cells: [{ id, size }] }] }. Lanes lie side by side
// ('cols') or one under the other ('rows'); the cells in a lane share it the other way. Sizes only count
// against each other. One page isn't a split: then it is null.

(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.splitShape = make();
})(globalThis, () => {
  const MOST = 4;
  const SHAPES = [
    { id: 'cols2', name: 'Side by side', dir: 'cols', lanes: [[1, 1], [1, 1]] },
    { id: 'rows2', name: 'One above the other', dir: 'rows', lanes: [[1, 1], [1, 1]] },
    { id: 'cols3', name: 'Three side by side', dir: 'cols', lanes: [[1, 1], [1, 1], [1, 1]] },
    { id: 'left3', name: 'A large one, two beside it', dir: 'cols', lanes: [[1.5, 1], [1, 2]] },
    { id: 'right3', name: 'Two, then a large one', dir: 'cols', lanes: [[1, 2], [1.5, 1]] },
    { id: 'top3', name: 'A wide one, two under it', dir: 'rows', lanes: [[1.2, 1], [1, 2]] },
    { id: 'grid', name: 'Four corners', dir: 'cols', lanes: [[1, 2], [1, 2]] },
    { id: 'left4', name: 'A large one, three beside it', dir: 'cols', lanes: [[1.8, 1], [1, 3]] },
    { id: 'cols4', name: 'Four side by side', dir: 'cols', lanes: [[1, 1], [1, 1], [1, 1], [1, 1]] },
  ];
  const countOf = (shape) => shape.lanes.reduce((n, [, c]) => n + c, 0);
  const other = (dir) => (dir === 'cols' ? 'rows' : 'cols');
  const copy = (s) => (s ? { dir: s.dir, lanes: s.lanes.map((l) => ({ size: l.size, cells: l.cells.map((c) => ({ ...c })) })) } : null);
  const cells = (s) => (s ? s.lanes.flatMap((l) => l.cells) : []);
  const ids = (s) => cells(s).map((c) => c.id);
  const has = (s, id) => ids(s).includes(id);

  // One way to write each: a single lane is as many lanes of one, and one page is no split
  function tidy(s) {
    if (!s) return null;
    s.lanes = s.lanes.filter((l) => l.cells.length);
    if (cells(s).length < 2) return null;
    if (s.lanes.length === 1) return { dir: other(s.dir), lanes: s.lanes[0].cells.map((c) => ({ size: c.size, cells: [{ id: c.id, size: 1 }] })) };
    return s;
  }
  function fill(shape, list) {
    const next = [...list];
    return tidy({ dir: shape.dir, lanes: shape.lanes.map(([size, n]) => ({ size, cells: next.splice(0, n).map((id) => ({ id, size: 1 })) })) });
  }
  const shapeOf = (s) => (s ? SHAPES.find((x) => x.dir === s.dir && x.lanes.length === s.lanes.length && x.lanes.every(([, n], i) => n === s.lanes[i].cells.length)) || null : null);

  // ---- where everything is, in whole pixels
  function spans(from, length, sizes, gap) {
    const all = sizes.reduce((a, b) => a + b, 0);
    const room = Math.max(0, length - gap * (sizes.length - 1));
    let [done, at] = [0, from];
    return sizes.map((size, i) => {
      const start = at;
      done += size;
      const end = i === sizes.length - 1 ? from + length : from + Math.round((room * done) / all) + gap * i;
      at = end + gap;
      return [start, Math.max(0, end - start)];
    });
  }
  function walk(s, area, gap, onCell, onGrip) {
    const cols = s.dir === 'cols';
    const box = (a, la, b, lb) => (cols ? { x: a, y: b, width: la, height: lb } : { x: b, y: a, width: lb, height: la });
    const lanes = spans(cols ? area.x : area.y, cols ? area.width : area.height, s.lanes.map((l) => l.size), gap);
    s.lanes.forEach((l, i) => {
      const [a, la] = lanes[i];
      const inside = spans(cols ? area.y : area.x, cols ? area.height : area.width, l.cells.map((c) => c.size), gap);
      l.cells.forEach((c, j) => {
        onCell(c, box(a, la, ...inside[j]));
        if (j) onGrip({ lane: i, cell: j - 1, upright: !cols, ...box(a, la, inside[j][0] - gap, gap) });
      });
      if (i) onGrip({ lane: i - 1, cell: -1, upright: cols, ...box(a - gap, gap, cols ? area.y : area.x, cols ? area.height : area.width) });
    });
  }
  function rects(s, area, gap) {
    const out = [];
    if (s) walk(s, area, gap, (c, r) => out.push({ id: c.id, ...r }), () => {});
    return out;
  }
  function grips(s, area, gap) {
    const out = [];
    if (s) walk(s, area, gap, () => {}, (g) => out.push(g));
    return out;
  }

  // ---- pulling the line between two. at: where the pointer is, along the way it moves
  function pull(split, area, gap, { lane, cell }, at, free = false) {
    const s = copy(split);
    const inLane = cell >= 0;
    const list = inLane ? s.lanes[lane] && s.lanes[lane].cells : s.lanes;
    const n = inLane ? cell : lane;
    if (!list || !list[n + 1]) return { split, caught: false };
    const along = (s.dir === 'cols') !== inLane; // left and right
    const [from, length] = along ? [area.x, area.width] : [area.y, area.height];
    const placed = spans(from, length, list.map((x) => x.size), gap);
    const [start, end] = [placed[n][0], placed[n + 1][0] + placed[n + 1][1]];
    const least = Math.min(along ? 220 : 130, (end - start - gap) / 2);
    let pos = at - gap / 2;
    const marks = [start + (end - start - gap) / 2, ...[1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4].map((f) => from + (length - gap) * f)];
    if (inLane) s.lanes.forEach((l, i) => { if (i !== lane) spans(from, length, l.cells.map((c) => c.size), gap).slice(1).forEach(([x]) => marks.push(x - gap)); }); // in line with the ones beside it
    const near = free ? undefined : marks.filter((m) => Math.abs(m - pos) < 9).sort((a, b) => Math.abs(a - pos) - Math.abs(b - pos))[0];
    if (near !== undefined) pos = near;
    pos = Math.max(start + least, Math.min(end - gap - least, pos));
    const both = list[n].size + list[n + 1].size;
    const share = (pos - start) / Math.max(1, end - start - gap);
    list[n].size = both * share;
    list[n + 1].size = both * (1 - share);
    return { split: s, caught: near !== undefined };
  }
  function even(split, { lane, cell }) {
    const s = copy(split);
    const list = cell >= 0 ? s.lanes[lane].cells : s.lanes;
    for (const x of list) x.size = 1;
    return s;
  }

  // ---- taking out, putting in, changing places
  function without(split, id) {
    const s = copy(split);
    if (!s) return null;
    for (const l of s.lanes) l.cells = l.cells.filter((c) => c.id !== id);
    return tidy(s);
  }
  function swap(split, a, b) {
    const s = copy(split);
    for (const c of cells(s)) c.id = c.id === a ? b : c.id === b ? a : c.id;
    return s;
  }
  // side: left | right | top | bottom of the page `target` (null: of all of them together), or 'on' it.
  // alone: the page there is when there is no split. null when that can't be.
  function put(split, id, { target, side }, alone = null) {
    if (side === 'on') {
      if (!split || target === id) return null;
      if (has(split, id)) return swap(split, id, target);
      const s = copy(split);
      cells(s).find((c) => c.id === target).id = id;
      return s;
    }
    let s = without(split, id);
    const one = s ? null : ids(split).find((x) => x !== id) ?? alone;
    if (!s) {
      if (one === null || one === id) return null;
      s = { dir: 'cols', lanes: [{ size: 1, cells: [{ id: one, size: 1 }] }] };
    }
    if (cells(s).length >= MOST) return null;
    const axis = side === 'left' || side === 'right' ? 'cols' : 'rows';
    const after = side === 'right' || side === 'bottom' ? 1 : 0;
    const flat = s.lanes.every((l) => l.cells.length === 1);
    if (target === null || (one !== null && target !== one)) {
      if (s.dir !== axis) {
        if (!flat) return null;
        s = { dir: axis, lanes: [{ size: 1, cells: s.lanes.map((l) => ({ id: l.cells[0].id, size: l.size })) }] };
      }
      const size = s.lanes.reduce((n, l) => n + l.size, 0) / s.lanes.length;
      s.lanes.splice(after ? s.lanes.length : 0, 0, { size, cells: [{ id, size: 1 }] });
      return tidy(s);
    }
    const i = s.lanes.findIndex((l) => l.cells.some((c) => c.id === target));
    if (i < 0) return null;
    const lane = s.lanes[i];
    if (s.dir === axis) {
      const single = lane.cells.length === 1;
      const size = single ? lane.size / 2 : lane.size;
      if (single) lane.size = size;
      s.lanes.splice(i + after, 0, { size, cells: [{ id, size: 1 }] });
    } else {
      const j = lane.cells.findIndex((c) => c.id === target);
      const size = lane.cells[j].size / 2;
      lane.cells[j].size = size;
      lane.cells.splice(j + after, 0, { id, size });
    }
    return tidy(s);
  }
  // Which of those a pointer over the pages means. boxes: rects(), or the one page as [{ id, …area }]
  function zone(boxes, area, x, y) {
    const edge = 34;
    if (boxes.length > 1) {
      if (x - area.x < edge) return { target: null, side: 'left' };
      if (area.x + area.width - x < edge) return { target: null, side: 'right' };
      if (y - area.y < edge) return { target: null, side: 'top' };
      if (area.y + area.height - y < edge) return { target: null, side: 'bottom' };
    }
    const b = boxes.find((r) => x >= r.x - 5 && x <= r.x + r.width + 5 && y >= r.y - 5 && y <= r.y + r.height + 5);
    if (!b) return null;
    const [u, v] = [(x - b.x) / b.width, (y - b.y) / b.height];
    if (Math.abs(u - 0.5) < 0.2 && Math.abs(v - 0.5) < 0.2) return { target: b.id, side: 'on' };
    const far = [['left', u], ['right', 1 - u], ['top', v], ['bottom', 1 - v]].sort((p, q) => p[1] - q[1])[0][0];
    return { target: b.id, side: far };
  }

  // From a saved session or a saved layout: only what really is one. of: id there → id here, or null
  function revive(s, of) {
    if (!s || !['cols', 'rows'].includes(s.dir) || !Array.isArray(s.lanes)) return null;
    const size = (v) => (Number.isFinite(v) && v > 0 && v < 1000 ? v : 1);
    const next = { dir: s.dir, lanes: s.lanes.slice(0, MOST).filter((l) => l && Array.isArray(l.cells)).map((l) => ({ size: size(l.size), cells: l.cells.slice(0, MOST).map((c) => ({ id: of(c && c.id), size: size(c && c.size) })).filter((c) => c.id !== null && c.id !== undefined) })) };
    const all = ids(next);
    return all.length <= MOST && new Set(all).size === all.length ? tidy(next) : null;
  }

  return { MOST, SHAPES, copy, countOf, even, fill, grips, has, ids, pull, put, rects, revive, shapeOf, swap, tidy, without, zone };
});
