// Sprout remake toy: simulation core (no rendering, runs in browser and Node).
// Rule chain: places -> footpaths (A* with road reuse) -> frontage lots -> enclosed blocks -> new flavour sources.
(function (root) {
  'use strict';
  const W = 1600, H = 1000, G = 14, R = 7;
  const COLS = Math.floor(W / G) + 1, ROWS = Math.floor(H / G) + 1;
  const RC = Math.ceil(W / R), RR = Math.ceil(H / R);
  const KINDS = ['chapel', 'market', 'forge', 'mill'];
  const CFG = {
    roadReuse: 0.28, nearRoadPenalty: 2.0, waterCost: 7, houseCost: 6,
    frontSetback: 6, houseDepth: [13, 17], fieldDepth: [30, 48],
    maxHouses: 950, wallAt: 190, wallOverflow: 0.42,
    bridgeHouseWear: 45, seedPop: [0, 0, 0, 90, 200, 360, 560, 820, 1150, 1550, 2000, 2500, 3100, 3800, 4600, 5500]
  };

  // Block identities: chosen from surrounding flavours at the moment a block closes. emit = feedback into flavours.
  const BLOCKS = {
    chapel: { name: '回廊の庭', why: '祈りの道に囲まれて静かになった', emit: { chapel: .6 }, ground: '#8fae6a', items: ['hedge', 'tree', 'statue'] },
    market: { name: '噴水広場', why: '商いの道に囲まれて人が溜まった', emit: { market: .6 }, ground: '#d8c39a', items: ['fountain', 'stall'] },
    forge: { name: '資材置き場', why: '工房の裏手が荷で埋まった', emit: { forge: .6 }, ground: '#a99a84', items: ['crate', 'kiln'] },
    mill: { name: '果樹園', why: '畑道に囲まれた土地に木が植えられた', emit: { mill: .6 }, ground: '#9cbc62', items: ['blossom', 'blossom', 'hay'] },
    'chapel+market': { name: '門前市', why: '祠へ向かう人と市へ向かう人が、同じ角で出会った', emit: { market: .5, chapel: .3 }, ground: '#d9c08e', items: ['stall', 'statue', 'stall'] },
    'chapel+forge': { name: '鐘の鋳造所', why: '鍛冶の火が、祈りの道具を作り始めた', emit: { chapel: .5, forge: .4 }, ground: '#b3a48c', items: ['kiln', 'statue', 'crate'] },
    'chapel+mill': { name: '薬草園', why: '祈る人が、畑の隅で薬を育て始めた', emit: { chapel: .3, mill: .5 }, ground: '#86ad70', items: ['hedge', 'blossom', 'hedge'] },
    'forge+market': { name: '職人横丁', why: '作る人が、売る人のすぐ裏に住みついた', emit: { market: .5, forge: .5 }, ground: '#c9ad82', items: ['stall', 'kiln', 'crate'] },
    'market+mill': { name: '青空市', why: '畑の荷車が、市まで行かずにここで売り始めた', emit: { market: .6, mill: .2 }, ground: '#cfc07e', items: ['stall', 'hay', 'stall'] },
    'forge+mill': { name: '醸造所', why: '余った麦と余った火が出会った', emit: { market: .8 }, ground: '#c2a673', items: ['kiln', 'hay', 'crate'] },
    dock: { name: '船着き場', why: '道が川に突き当たり、荷が舟へ移った', emit: { market: .9 }, ground: '#c0a77c', items: ['crate', 'stall', 'crate'] },
    pond: { name: '水辺の公園', why: '川と道に挟まれ、誰も家を建てなかった', emit: {}, ground: '#93bd76', items: ['pond', 'tree', 'tree'] },
    yard: { name: '裏庭', emit: {}, ground: '#b4bd7c', items: ['tree', 'hedge', 'hay', 'blossom'] },
    common: { name: '共有の牧草地', why: '道が大きく回り込み、真ん中が空いたまま残った', emit: { mill: .5 }, ground: '#a3c46c', items: ['hay', 'tree'] }
  };

  function mulberry(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function makeNoise(rand) {
    const T = new Float32Array(4096); for (let i = 0; i < 4096; i++) T[i] = rand();
    const at = (x, y) => T[((x & 63) + (y & 63) * 64)];
    return (x, y) => {
      const x0 = Math.floor(x), y0 = Math.floor(y); let u = x - x0, v = y - y0;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v;
    };
  }
  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(k, v) {
      const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v);
      while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; }
      K[i] = k; V[i] = v;
    }
    pop() {
      const K = this.k, V = this.v, top = V[0], k = K.pop(), v = V.pop(), n = K.length;
      if (n) {
        let i = 0;
        for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
        K[i] = k; V[i] = v;
      }
      return top;
    }
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1);
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }
  function satOverlap(A, B) {
    for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], nx = q[1] - p[1], ny = p[0] - q[0];
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const s of A) { const d = s[0] * nx + s[1] * ny; if (d < a0) a0 = d; if (d > a1) a1 = d; }
      for (const s of B) { const d = s[0] * nx + s[1] * ny; if (d < b0) b0 = d; if (d > b1) b1 = d; }
      if (a1 <= b0 || b1 <= a0) return false;
    }
    return true;
  }
  function inPoly(P, x, y) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i], b = P[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const h = []; for (const q of list) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
    return half(p).concat(half(p.reverse()));
  }

  class Town {
    constructor(seed) {
      this.seed = seed; const r = this.r = mulberry(seed);
      this.noise = makeNoise(r); this.t = 0;
      const side = r() < .5 ? -1 : 1, base = W / 2 + side * (130 + r() * 110);
      const p1 = r() * 6, p2 = r() * 6, a1 = 40 + r() * 50, a2 = 15 + r() * 25;
      this.river = [];
      for (let y = -40; y <= H + 40; y += 20) this.river.push([base + Math.sin(y / 190 + p1) * a1 + Math.sin(y / 83 + p2) * a2, y, 17 + 5 * Math.sin(y / 120 + p2)]);
      const n = COLS * ROWS;
      this.x = new Float32Array(n); this.y = new Float32Array(n); this.hgt = new Float32Array(n);
      this.wet = new Uint8Array(n); this.occ = new Uint8Array(n); this.block = new Uint8Array(n); this.near = new Uint8Array(n);
      this.adj = Array.from({ length: n }, () => []);
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        const k = j * COLS + i;
        this.x[k] = i * G + (r() - .5) * G * .6; this.y[k] = j * G + (r() - .5) * G * .6;
        this.hgt[k] = this.height(this.x[k], this.y[k]);
        this.wet[k] = this.riverDist(this.x[k], this.y[k]) < 3 ? 1 : 0;
      }
      this.edges = []; this.places = []; this.houses = []; this.fields = []; this.walkers = []; this.blocks = []; this.pending = [];
      this.sources = []; this.log = []; this.fx = []; this.bucket = new Map(); this.resv = new Uint8Array(RC * RR);
      this.wall = null; this.ringDone = false; this.pop = 0; this.used = 0; this.once = {}; this.netDirty = false; this.version = 0;
      this.acc = { grow: 0, trip: 0, cut: 0, lane: 0, lvl: 0, blk: 0 };
      this.trees = []; this.treeBucket = new Map();
      for (let i = 0; i < 5200; i++) {
        const x = r() * W, y = r() * H, f = this.noise(x / 130 + 9, y / 130 + 4);
        if (f < .56 + r() * .25 || this.riverDist(x, y) < 8 || Math.hypot(x - W / 2, y - H / 2) < 70) continue;
        const t = { x, y, s: .7 + r() * .6, k: r() * 3 | 0, alive: true }; this.trees.push(t);
        const key = (x / 28 | 0) + (y / 28 | 0) * 1000; (this.treeBucket.get(key) || this.treeBucket.set(key, []).get(key)).push(t);
      }
      const c = this.nearest(W / 2, H / 2 + 14);
      this.places.push({ kind: 'fire', x: W / 2, y: H / 2, gate: c, born: 0 });
      this.blockAround(W / 2, H / 2, c);
    }
    height(x, y) { return this.noise(x / 210, y / 210) * .7 + this.noise(x / 90 + 30, y / 90) * .3; }
    // Signed distance from the river bank (negative = in water).
    riverDist(x, y) {
      let i = clamp(Math.floor((y + 40) / 20), 0, this.river.length - 2), m = 1e9;
      for (let k = Math.max(0, i - 5); k < Math.min(this.river.length - 1, i + 6); k++) {
        const a = this.river[k], b = this.river[k + 1]; m = Math.min(m, segDist(x, y, a[0], a[1], b[0], b[1]) - a[2]);
      }
      return m;
    }
    nearest(x, y) {
      const ci = Math.round(x / G), cj = Math.round(y / G); let b = -1, bd = 1e9;
      for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
        if (i < 0 || j < 0 || i >= COLS || j >= ROWS) continue; const k = j * COLS + i;
        if (this.block[k]) continue; const d = Math.hypot(this.x[k] - x, this.y[k] - y); if (d < bd) { bd = d; b = k; }
      }
      return b;
    }
    blockAround(x, y, gate) { this.eachNode(x - 17, y - 17, x + 17, y + 17, k => { if (k !== gate && Math.hypot(this.x[k] - x, this.y[k] - y) < 16) this.block[k] = 1; }); }
    eachNode(x0, y0, x1, y1, f) {
      const i0 = Math.max(0, Math.floor(x0 / G)), i1 = Math.min(COLS - 1, Math.ceil(x1 / G)), j0 = Math.max(0, Math.floor(y0 / G)), j1 = Math.min(ROWS - 1, Math.ceil(y1 / G));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * COLS + i);
    }
    edgeBetween(a, b) { for (const e of this.adj[a]) if (e.a === b || e.b === b) return e; return null; }

    // ---- paths ----
    route(src, dst, reuse = CFG.roadReuse) {
      if (src < 0 || dst < 0) return null;
      const n = COLS * ROWS, g = new Float32Array(n).fill(1e9), from = new Int32Array(n).fill(-1), done = new Uint8Array(n), h = new Heap();
      const tx = this.x[dst], ty = this.y[dst]; g[src] = 0; h.push(0, src);
      while (h.size) {
        const u = h.pop(); if (done[u]) continue; done[u] = 1; if (u === dst) break;
        const ui = u % COLS, uj = u / COLS | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue; const i = ui + di, j = uj + dj; if (i < 2 || j < 3 || i >= COLS - 2 || j >= ROWS - 2) continue;
          const v = j * COLS + i; if (done[v] || (this.block[v] && v !== dst)) continue;
          const len = Math.hypot(this.x[v] - this.x[u], this.y[v] - this.y[u]); let c;
          if (this.adj[u].length && this.edgeBetween(u, v)) c = len * reuse;
          else {
            // A diagonal step must not cross an existing diagonal road.
            if (di && dj && this.edgeBetween(uj * COLS + i, j * COLS + ui)) continue;
            c = len * (1 + Math.abs(this.hgt[v] - this.hgt[u]) * 22 + this.noise(this.x[v] / 45, this.y[v] / 45) * .7);
            if (this.wet[v] || this.wet[u]) c *= CFG.waterCost; else if (this.occ[v]) c *= CFG.houseCost;
            if (this.near[v] && !this.adj[v].length) c *= CFG.nearRoadPenalty;
            if (this.resv[this.cell(this.x[v], this.y[v])]) c *= 5;
          }
          if (g[u] + c < g[v]) { g[v] = g[u] + c; from[v] = u; h.push(g[v] + Math.hypot(tx - this.x[v], ty - this.y[v]) * CFG.roadReuse, v); }
        }
      }
      if (from[dst] < 0) return null;
      const p = []; for (let k = dst; k >= 0; k = from[k]) p.push(k); return p.reverse();
    }
    cell(x, y) { return clamp(x / R | 0, 0, RC - 1) + clamp(y / R | 0, 0, RR - 1) * RC; }
    addRoad(path, wear = 1) {
      if (!path) return 0;
      const fresh = path.map((k, i) => i > 0 && i < path.length - 1 && !this.adj[k].length);
      for (let it = 0; it < 3; it++) for (let i = 1; i < path.length - 1; i++) if (fresh[i]) {
        const a = path[i - 1], k = path[i], b = path[i + 1];
        this.x[k] += ((this.x[a] + this.x[b]) / 2 - this.x[k]) * .55; this.y[k] += ((this.y[a] + this.y[b]) / 2 - this.y[k]) * .55;
      }
      let made = 0;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i]; let e = this.edgeBetween(a, b);
        if (e) { e.wear += wear; continue; }
        const mx = (this.x[a] + this.x[b]) / 2, my = (this.y[a] + this.y[b]) / 2;
        e = { a, b, wear, len: Math.hypot(this.x[a] - this.x[b], this.y[a] - this.y[b]), water: this.riverDist(mx, my) < 1, born: this.t + i * .035, lots: [null, null] };
        this.edges.push(e); this.adj[a].push(e); this.adj[b].push(e); made++;
        for (const o of this.query(mx, my, 40)) if (this.segHitsQuad(e, o.q, 3)) this.remove(o);
        this.clearTrees(mx, my, 13);
        this.eachNode(mx - 34, my - 34, mx + 34, my + 34, k => { this.near[k] = 1; });
      }
      if (made) { this.netDirty = true; this.version++; }
      return made;
    }
    segHitsQuad(e, q, pad) {
      const ax = this.x[e.a], ay = this.y[e.a], bx = this.x[e.b], by = this.y[e.b];
      for (const s of [0, .25, .5, .75, 1]) if (inPoly(q, ax + (bx - ax) * s, ay + (by - ay) * s)) return true;
      for (const p of q) if (segDist(p[0], p[1], ax, ay, bx, by) < pad) return true;
      for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; if (segDist((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ax, ay, bx, by) < pad) return true; }
      return false;
    }
    clearTrees(x, y, rad) {
      const a = (x - rad) / 28 | 0, b = (x + rad) / 28 | 0, c = (y - rad) / 28 | 0, d = (y + rad) / 28 | 0;
      for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) for (const t of this.treeBucket.get(i + j * 1000) || []) if (t.alive && Math.hypot(t.x - x, t.y - y) < rad) t.alive = false;
    }

    // ---- places (the only player verb) ----
    seeds() { let n = 0; for (const p of CFG.seedPop) if (this.pop >= p) n++; return n - this.used; }
    nextSeedAt() { return CFG.seedPop.find(p => p > this.pop); }
    canPlace(x, y) {
      if (x < 60 || y < 70 || x > W - 60 || y > H - 60) return '土地の端すぎる';
      if (this.riverDist(x, y) < 18) return '川に近すぎる';
      for (const p of this.places) if (Math.hypot(p.x - x, p.y - y) < 60) return '別の場所に近すぎる';
      if (this.resv[this.cell(x, y)]) return '街がもう使っている土地';
      let bad = false; this.eachNode(x - 20, y - 20, x + 20, y + 20, k => { if (this.adj[k].length && Math.hypot(this.x[k] - x, this.y[k] - y) < 18) bad = true; });
      return bad ? '道の上' : null;
    }
    planPlace(x, y) {
      const gate = this.nearest(x, y + 15), near = this.places.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, this.places.length > 4 ? 3 : 2);
      return { gate, routes: near.map((p, i) => this.route(gate, p.gate, i ? .75 : CFG.roadReuse)).filter(Boolean) };
    }
    place(kind, x, y) {
      if (this.seeds() < 1 || this.canPlace(x, y)) return false;
      const plan = this.planPlace(x, y); if (!plan.routes.length) return false;
      this.used++;
      const p = { kind, x, y, gate: plan.gate, born: this.t }; this.places.push(p);
      this.sources.push({ x, y, f: { [kind]: 1 } });
      for (const o of this.query(x, y, 60)) if (satOverlap(o.q, [[x - 14, y - 14], [x + 14, y - 14], [x + 14, y + 12], [x - 14, y + 12]])) this.remove(o);
      this.blockAround(x, y, plan.gate); this.clearTrees(x, y, 26);
      // Routes are recomputed one by one so that a later one can merge into an earlier one.
      const near = this.places.filter(q => q !== p).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, this.places.length > 5 ? 3 : 2);
      near.forEach((q, i) => this.addRoad(this.route(p.gate, q.gate, i ? .75 : CFG.roadReuse), 5));
      this.fx.push({ type: 'place', x, y }); return true;
    }
    flavour(x, y) {
      const f = { chapel: 0, market: 0, forge: 0, mill: 0 };
      for (const s of this.sources) { const w = Math.exp(-Math.hypot(s.x - x, s.y - y) / 95); for (const k in s.f) f[k] += s.f[k] * w; }
      return f;
    }
    say(text, why, x, y, big) { this.log.push({ year: this.year(), text, why, x, y, t: this.t }); this.fx.push({ type: 'event', x, y, text, why, big }); }
    sayOnce(id, ...a) { if (!this.once[id]) { this.once[id] = 1; this.say(...a); } }
    year() { return 1 + Math.floor(this.t / 1.5); }

    // ---- lots: neighbours share node normals, so rows share walls even on curves ----
    cornerNormal(e, node) {
      const o = e.a === node ? e.b : e.a; let dx = this.x[o] - this.x[node], dy = this.y[o] - this.y[node]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      let best = .55, tx = dx, ty = dy;
      for (const c of this.adj[node]) {
        if (c === e) continue; const q = c.a === node ? c.b : c.a; let ux = this.x[node] - this.x[q], uy = this.y[node] - this.y[q]; const m = Math.hypot(ux, uy) || 1; ux /= m; uy /= m;
        const d = ux * dx + uy * dy; if (d > best) { best = d; tx = dx + ux; ty = dy + uy; }
      }
      const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m; const s = 1 / Math.max(.75, tx * dx + ty * dy);
      return e.a === node ? [-ty * s, tx * s] : [ty * s, -tx * s];
    }
    lotQuad(e, side, d0, d1) {
      const s = side ? -1 : 1, na = this.cornerNormal(e, e.a), nb = this.cornerNormal(e, e.b);
      const pt = (k, n, d) => [this.x[k] + n[0] * s * d, this.y[k] + n[1] * s * d];
      return [pt(e.a, na, d0), pt(e.b, nb, d0), pt(e.b, nb, d1), pt(e.a, na, d1)];
    }
    query(x, y, rad) {
      const out = new Set(), a = Math.floor((x - rad) / 40), b = Math.floor((x + rad) / 40), c = Math.floor((y - rad) / 40), d = Math.floor((y + rad) / 40);
      for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) for (const o of this.bucket.get(i + j * 1000) || []) out.add(o);
      return out;
    }
    bucketKeys(o) {
      const xs = o.q.map(p => p[0]), ys = o.q.map(p => p[1]), k = [];
      for (let j = Math.floor(Math.min(...ys) / 40); j <= Math.floor(Math.max(...ys) / 40); j++) for (let i = Math.floor(Math.min(...xs) / 40); i <= Math.floor(Math.max(...xs) / 40); i++) k.push(i + j * 1000);
      return k;
    }
    insert(o) {
      for (const k of o.keys = this.bucketKeys(o)) (this.bucket.get(k) || this.bucket.set(k, new Set()).get(k)).add(o);
      (o.type === 'house' ? this.houses : this.fields).push(o); if (o.side >= 0) o.edge.lots[o.side] = o;
      const m = 4; o.nodes = [];
      if (o.type === 'house') this.eachNode(o.cx - 24, o.cy - 24, o.cx + 24, o.cy + 24, k => { if (Math.hypot(this.x[k] - o.cx, this.y[k] - o.cy) < 12) { this.occ[k]++; o.nodes.push(k); } });
      for (const p of o.q) this.clearTrees((p[0] + o.cx) / 2, (p[1] + o.cy) / 2, o.type === 'house' ? 13 : 16);
      this.version++;
    }
    remove(o) {
      if (o.dead) return; o.dead = true; for (const k of o.keys) this.bucket.get(k).delete(o);
      const L = o.type === 'house' ? this.houses : this.fields, i = L.indexOf(o); if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); }
      if (o.side >= 0 && o.edge.lots[o.side] === o) o.edge.lots[o.side] = null; for (const k of o.nodes) this.occ[k]--;
      if (o.type === 'house') this.fx.push({ type: 'dust', x: o.cx, y: o.cy }); this.version++;
    }
    tryLot(e, side, type, narrow) {
      const r = this.r, bridge = e.water, d = type === 'house' ? CFG.houseDepth : CFG.fieldDepth;
      const depth = bridge ? 9 : narrow ? narrow : d[0] + r() * (d[1] - d[0]), d0 = bridge ? 4 : type === 'house' ? CFG.frontSetback : CFG.frontSetback - 1;
      return this.tryQuad(this.lotQuad(e, side, d0, d0 + depth), e, side, type, bridge);
    }
    // A second strip that shares the back edge of an existing field.
    tryBehind(f) {
      f.behind = true; const q = f.q, k = .7 + this.r() * .5, ext = (a, b) => [b[0] + (b[0] - a[0]) * k, b[1] + (b[1] - a[1]) * k];
      const o = this.tryQuad([q[3], q[2], ext(q[1], q[2]), ext(q[0], q[3])], f.edge, -1, 'field', false); if (o) o.behind = f.row2; if (o) o.row2 = true; return o;
    }
    tryQuad(q, e, side, type, bridge) {
      const r = this.r;
      const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const s0 = Math.sign(cross(q[0], q[1], q[2])); for (let i = 1; i < 4; i++) if (Math.sign(cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4])) !== s0) return null;
      if (Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1]) < 6) return null;
      const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      const sh = q.map(p => [cx + (p[0] - cx) * .86, cy + (p[1] - cy) * .86]);
      for (const p of q) { if (p[0] < 20 || p[1] < 30 || p[0] > W - 20 || p[1] > H - 20) return null; if (!bridge && this.riverDist(p[0], p[1]) < 3) return null; if (this.resv[this.cell(p[0], p[1])]) return null; }
      if (this.resv[this.cell(cx, cy)]) return null;
      for (const p of this.places) if (Math.hypot(p.x - cx, p.y - cy) < 48 && satOverlap(sh, [[p.x - 15, p.y - 14], [p.x + 15, p.y - 14], [p.x + 15, p.y + 12], [p.x - 15, p.y + 12]])) return null;
      const seen = new Set(side < 0 ? [] : [e]); let bad = false; const pad = type === 'house' ? 22 : 40;
      this.eachNode(cx - pad, cy - pad, cx + pad, cy + pad, k => { if (bad) return; for (const o of this.adj[k]) if (!seen.has(o)) { seen.add(o); if (this.segHitsQuad(o, sh, 4)) { bad = true; return; } } });
      if (bad) return null;
      if (this.wall && this.nearWall(cx, cy) < (type === 'house' ? 15 : 22)) return null;
      const evict = [];
      for (const o of this.query(cx, cy, type === 'house' ? 26 : 50)) if (satOverlap(sh, o.sh)) { if (type === 'house' && o.type === 'field') evict.push(o); else return null; }
      for (const o of evict) this.remove(o);
      if (evict.length) this.sayOnce('eat', '畑が家並みに変わった', '人通りが増え、耕すより住むほうがよくなった', cx, cy);
      const o = { type, q, sh, cx, cy, edge: e, side, lvl: 1, born: this.t, rnd: r(), f: this.flavour(cx, cy), bridge, crop: (this.noise(cx / 60, cy / 60) * 9 | 0) % 3 };
      this.insert(o); return o;
    }
    urban(e) {
      const mx = (this.x[e.a] + this.x[e.b]) / 2, my = (this.y[e.a] + this.y[e.b]) / 2; let n = 0, p = 0;
      for (const o of this.query(mx, my, 34)) if (o.type === 'house') n++;
      for (const q of this.places) p = Math.max(p, Math.exp(-Math.hypot(q.x - mx, q.y - my) / 60));
      return Math.log1p(e.wear) * .55 + Math.min(n, 9) * .13 + p * 1.7;
    }
    growOne() {
      const r = this.r, E = this.edges; let best = null, bs = -1;
      for (let i = 0; i < 26; i++) {
        const e = E[r() * E.length | 0]; if (e.born > this.t) continue; const side = r() < .5 ? 0 : 1, cur = e.lots[side]; if (cur && cur.type === 'house') continue;
        if (e.water && e.wear < CFG.bridgeHouseWear) continue; if (e['x' + side] > this.t) continue;
        const u = this.urban(e); let adj = 0; for (const k of [e.a, e.b]) for (const o of this.adj[k]) if (o !== e && (o.lots[0]?.type === 'house' || o.lots[1]?.type === 'house')) adj = 1;
        const s = u + adj * .8 + r() * .9 - (cur ? 1.1 : 0); if (s > bs) { bs = s; best = [e, side, u, cur]; }
      }
      if (!best) return; const [e, side, u, cur] = best; const type = 'house'; if (u < 1.45 && !e.water) return;
      if (type === 'house' && this.houses.length >= CFG.maxHouses) return;
      const o = this.tryLot(e, side, type) || this.tryLot(e, side, type, 9); if (!o) { e['x' + side] = this.t + 14; return; }
      if (type === 'house') { this.fx.push({ type: 'house', x: o.cx, y: o.cy, lvl: 1 }); if (o.bridge) this.sayOnce('bridge', '橋の上に家が建った', '人が通りすぎて、川の上まで商売の場所になった', o.cx, o.cy, true); }
    }
    growField() {
      const r = this.r, back = this.fields.length && r() < .45 ? this.fields[r() * this.fields.length | 0] : null;
      if (back) { if (!back.behind) this.tryBehind(back); return; }
      let best = null, bs = 1e9;
      for (let i = 0; i < 10; i++) {
        const e = this.edges[r() * this.edges.length | 0], side = r() < .5 ? 0 : 1; if (e.born > this.t || e.water || e.lots[side] || e['f' + side] > this.t) continue;
        let adj = 0; for (const k of [e.a, e.b]) for (const o of this.adj[k]) if (o !== e && o.lots[side]?.type === 'field') adj = 1;
        const u = this.urban(e) - adj * 1.2 + r(); if (u < bs) { bs = u; best = [e, side]; }
      }
      if (best && bs < 2.3 && !this.tryLot(best[0], best[1], 'field')) best[0]['f' + best[1]] = this.t + 20;
    }
    levelUp() {
      if (!this.houses.length) return; const h = this.houses[this.r() * this.houses.length | 0]; if (h.lvl >= 4 || h.bridge && h.lvl >= 2) return;
      const want = (this.urban(h.edge) - 2.5) * .85 + h.rnd * 1.1; if (want > h.lvl) { h.lvl++; h.f = this.flavour(h.cx, h.cy); h.up = this.t; this.version++; this.fx.push({ type: 'house', x: h.cx, y: h.cy, lvl: h.lvl }); }
    }

    // ---- people ----
    rebuildTrees() {
      for (const p of this.places) {
        const from = p.from = new Map([[p.gate, -1]]), g = new Map([[p.gate, 0]]), h = new Heap(); h.push(0, p.gate);
        while (h.size) { const u = h.pop(), gu = g.get(u); for (const e of this.adj[u]) { const v = e.a === u ? e.b : e.a, c = gu + e.len; if (c < (g.get(v) ?? 1e9)) { g.set(v, c); from.set(v, u); h.push(c, v); } } }
        p.g = g;
      }
      this.netDirty = false;
    }
    trip() {
      if (this.places.length < 2) return; const r = this.r, p = this.places[r() * this.places.length | 0]; if (!p.from) return;
      const h = this.houses.length && r() < .8 ? this.houses[r() * this.houses.length | 0].edge.a : this.places[r() * this.places.length | 0].gate;
      if (!p.from.has(h) || h === p.gate) return; const path = [h]; let k = h; while ((k = p.from.get(k)) >= 0) path.push(k);
      if (path.length < 3) return;
      for (let i = 1; i < path.length; i++) this.edgeBetween(path[i - 1], path[i]).wear += .35;
      if (this.walkers.length < 170) this.walkers.push({ path, i: 0, s: 0, v: 20 + r() * 12, off: (r() - .5) * 5, c: r() * 5 | 0 });
    }
    shortcut() {
      const r = this.r; if (this.edges.length < 20 || this.edges.length > 90 + this.houses.length * 1.7) return;
      const a = this.edges[r() * this.edges.length | 0].a, g = new Map([[a, 0]]), h = new Heap(); h.push(0, a);
      while (h.size) { const u = h.pop(), gu = g.get(u); for (const e of this.adj[u]) { const v = e.a === u ? e.b : e.a, c = gu + e.len; if (c < (g.get(v) ?? 1e9)) { g.set(v, c); h.push(c, v); } } }
      let best = -1, bs = 1.75;
      for (const [v, d] of g) { const e = Math.hypot(this.x[v] - this.x[a], this.y[v] - this.y[a]); if (e < 60 || e > 190 || this.adj[v].length > 3) continue; const q = d / e * (.8 + r() * .4); if (q > bs) { bs = q; best = v; } }
      if (best < 0) return; const p = this.route(a, best, .95); if (!p) return;
      let fresh = 0, wet = 0, hit = 0; for (let i = 1; i < p.length; i++) { if (!this.edgeBetween(p[i - 1], p[i])) { fresh++; if (this.occ[p[i]]) hit++; if (this.wet[p[i]]) wet++; } }
      if (fresh < 3 || fresh > 18 || hit > 4 || (wet && r() < .5)) return;
      this.addRoad(p, 2); const m = p[p.length >> 1]; this.sayOnce('cut', '近道ができた', '回り道を嫌った人が、草地を踏み固めた', this.x[m], this.y[m]);
    }
    lane() {
      const r = this.r; if (!this.edges.length || this.edges.length > 50 + this.houses.length * 1.3) return;
      let cx = 0, cy = 0; for (const p of this.places) { cx += p.x; cy += p.y; } cx /= this.places.length; cy /= this.places.length;
      for (let i = 0; i < 12; i++) {
        const e = this.edges[r() * this.edges.length | 0], x = this.x[e.a], y = this.y[e.a], a = Math.atan2(y - cy, x - cx) + (r() - .5) * 2, d = 70 + r() * 80, nx = x + Math.cos(a) * d, ny = y + Math.sin(a) * d;
        if (nx < 60 || ny < 60 || nx > W - 60 || ny > H - 60 || this.riverDist(nx, ny) < 20) continue; const k = this.nearest(nx, ny);
        if (k < 0 || this.near[k] || this.adj[e.a].length > 2) continue; const p = this.route(e.a, k); if (!p) continue;
        if (p.some(v => this.wet[v] && !this.adj[v].length)) continue; this.addRoad(p, 1.2); return;
      }
    }

    // ---- enclosed blocks ----
    scanBlocks() {
      const N = RC * RR, bar = new Uint8Array(N);
      for (const e of this.edges) { const ax = this.x[e.a], ay = this.y[e.a], bx = this.x[e.b], by = this.y[e.b]; for (let s = 0; s <= 1; s += .2) bar[this.cell(ax + (bx - ax) * s, ay + (by - ay) * s)] = 1; }
      for (let j = 0; j < RR; j++) for (let i = 0; i < RC; i++) if (this.waterMask ? this.waterMask[j * RC + i] : false) bar[j * RC + i] = 2;
      if (!this.waterMask) { this.waterMask = new Uint8Array(N); for (let j = 0; j < RR; j++) for (let i = 0; i < RC; i++) if (this.riverDist(i * R + 3.5, j * R + 3.5) < 2) { this.waterMask[j * RC + i] = 1; bar[j * RC + i] = 2; } }
      // Distance (in cells) from any road or river cell, 8-connected.
      const dist = new Int16Array(N).fill(-1); let q = []; for (let i = 0; i < N; i++) if (bar[i]) { dist[i] = 0; q.push(i); }
      for (let h = 0; h < q.length; h++) { const u = q[h], x = u % RC, y = u / RC | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= RC || Y >= RR) continue; const v = Y * RC + X; if (dist[v] < 0) { dist[v] = dist[u] + 1; q.push(v); } } }
      for (const b of this.blocks) { const keep = b.cells.filter(c => dist[c] >= 2); if (keep.length !== b.cells.length) { for (const c of b.cells) this.resv[c] = 0; b.cells = keep; for (const c of keep) this.resv[c] = 1; b.items = b.items.filter(it => dist[this.cell(it.x, it.y)] >= 2); } }
      this.blocks = this.blocks.filter(b => { if (b.cells.length >= 6) return true; for (const c of b.cells) this.resv[c] = 0; return false; });
      const lab = new Uint8Array(N), out = [];
      for (let s = 0; s < N; s++) {
        if (lab[s] || bar[s]) continue; const cells = [s]; lab[s] = 1; let open = false;
        for (let h = 0; h < cells.length; h++) { const u = cells[h], x = u % RC, y = u / RC | 0; if (!x || !y || x === RC - 1 || y === RR - 1) { open = true; } if (x > 0 && !lab[u - 1] && !bar[u - 1]) { lab[u - 1] = 1; cells.push(u - 1); } if (x < RC - 1 && !lab[u + 1] && !bar[u + 1]) { lab[u + 1] = 1; cells.push(u + 1); } if (y > 0 && !lab[u - RC] && !bar[u - RC]) { lab[u - RC] = 1; cells.push(u - RC); } if (y < RR - 1 && !lab[u + RC] && !bar[u + RC]) { lab[u + RC] = 1; cells.push(u + RC); } }
        if (open || cells.length > 900) continue; const inner = cells.filter(c => dist[c] >= 4); if (inner.length < 9) continue;
        if (inner.filter(c => this.resv[c]).length > inner.length * .15) continue;
        let c = inner[0]; for (const k of inner) if (dist[k] > dist[c]) c = k;
        const set = new Set(cells), old = this.pending.find(p => set.has(p.c));
        let river = false; for (const k of cells) { if (bar[k + 1] === 2 || bar[k - 1] === 2) { river = true; break; } }
        out.push({ c, inner, river, size: cells.length, since: old ? old.since : this.t, split: old && old.split });
      }
      this.pending = out;
    }
    settleBlocks() {
      for (const p of this.pending) {
        if (p.done || this.t - p.since < 7) continue; const x = p.c % RC * R + 3.5, y = (p.c / RC | 0) * R + 3.5; let n = 0;
        for (const o of this.query(x, y, 60)) if (o.type === 'house') n++; if (n < 5) continue; p.done = true;
        const f = this.flavour(x, y), s = Object.entries(f).sort((a, b) => b[1] - a[1]), sum = s.reduce((a, b) => a + b[1], 0) || 1; let id;
        if (p.river) id = s[0][0] === 'market' || s[0][0] === 'forge' ? 'dock' : 'pond';
        else if (p.inner.length > 85) {
          if (!p.split) { p.split = this.t; this.split(p, x, y); p.done = false; return; }
          if (this.t - p.split < 30) { p.done = false; continue; }
          id = 'common';
        }
        else {
          // Each identity appears once per town. Later blocks fall through to weaker flavours, then to a quiet yard.
          const pair = (i, j) => s[j][1] / sum > .13 ? [s[i][0], s[j][0]].sort().join('+') : null;
          const order = s[0][1] / sum > .58 ? [s[0][0], pair(0, 1)] : [pair(0, 1), s[0][1] / sum > .4 ? s[0][0] : null, pair(0, 2)];
          id = order.find(k => k && !this.once['b:' + k]) || 'yard';
        }
        if (id !== 'yard' && this.once['b:' + id]) id = 'yard'; this.once['b:' + id] = 1;
        const d = BLOCKS[id], cells = p.inner; for (const c of cells) this.resv[c] = 1;
        for (const o of this.query(x, y, 130)) if (o.type === 'field' && cells.some(c => inPoly(o.q, c % RC * R + 3.5, (c / RC | 0) * R + 3.5))) this.remove(o);
        for (const c of cells) this.clearTrees(c % RC * R, (c / RC | 0) * R, 10);
        const items = [], want = clamp(cells.length / 5 | 0, 2, 26);
        for (let i = 0; i < want * 6 && items.length < want; i++) {
          const k = items.length ? cells[this.r() * cells.length | 0] : p.c, ix = k % RC * R + 3.5, iy = (k / RC | 0) * R + 3.5; if (items.some(t => Math.hypot(t.x - ix, t.y - iy) < 12)) continue;
          items.push({ x: ix, y: iy, k: items.length ? d.items[this.r() * d.items.length | 0] : d.items[0], r: this.r() });
        }
        if (id !== 'pond') for (let i = 1; i < items.length; i++) if (items[i].k === 'fountain' || items[i].k === 'statue') items[i].k = 'tree';
        this.blocks.push({ id, x, y, cells, items, born: this.t, ground: d.ground, name: d.name }); this.sources.push({ x, y, f: d.emit }); this.version++;
        if (id !== 'yard') this.say(d.name + 'が生まれた', d.why, x, y, true); return;
      }
    }

    // People cut an alley through a block that became too large to walk around.
    split(p, x, y) {
      const near = this.nearest(x, y); if (near < 0) return; const c = [];
      this.eachNode(x - 150, y - 150, x + 150, y + 150, k => { if (this.adj[k].length === 2) c.push([Math.hypot(this.x[k] - x, this.y[k] - y), k]); }); c.sort((a, b) => a[0] - b[0]);
      if (!c.length) return; const a = c[0][1], ux = this.x[a] - x, uy = this.y[a] - y; let best = -1, bs = 1e9;
      for (const [d, k] of c) if (((this.x[k] - x) * ux + (this.y[k] - y) * uy) / (d * Math.hypot(ux, uy) || 1) < -.6 && d < bs) { bs = d; best = k; }
      this.addRoad(this.route(near, a, .8), 2); if (best >= 0) this.addRoad(this.route(near, best, .8), 2);
    }

    // ---- city wall, later torn down and reused as a ring road ----
    nearWall(x, y) { let m = 1e9; const P = this.wall.pts; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; m = Math.min(m, segDist(x, y, a[0], a[1], b[0], b[1])); } return m; }
    wallStep() {
      if (!this.wall && !this.ringDone && this.houses.length >= CFG.wallAt) {
        // The wall protects the dense core only, so growth keeps spilling over it.
        const cx = this.houses.reduce((s, h) => s + h.cx, 0) / this.houses.length, cy = this.houses.reduce((s, h) => s + h.cy, 0) / this.houses.length;
        const core = this.houses.slice().sort((a, b) => Math.hypot(a.cx - cx, a.cy - cy) - Math.hypot(b.cx - cx, b.cy - cy)).slice(0, this.houses.length * .82 | 0);
        let P = hull(core.map(h => { const d = Math.hypot(h.cx - cx, h.cy - cy) || 1; return [h.cx + (h.cx - cx) / d * 26, h.cy + (h.cy - cy) / d * 26]; }));
        for (let it = 0; it < 3; it++) { const Q = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; Q.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]); } P = Q; }
        const S = []; let left = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); let s = left; while (s < l) { S.push([clamp(a[0] + (b[0] - a[0]) * s / l, 40, W - 40), clamp(a[1] + (b[1] - a[1]) * s / l, 50, H - 40)]); s += 18; } left = s - l; }
        this.wall = { pts: S, born: this.t };
        for (const o of [...this.houses, ...this.fields]) if (this.nearWall(o.cx, o.cy) < (o.type === 'house' ? 11 : 16)) this.remove(o);
        for (const p of S) this.clearTrees(p[0], p[1], 16);
        let top = S[0]; for (const p of S) if (p[1] < top[1]) top = p; this.version++; this.say('城壁が築かれた', '街の中と外が、初めて分かれた', top[0], top[1], true); return;
      }
      if (this.wall && this.t - this.wall.born > 35) {
        let out = 0; for (const h of this.houses) if (!inPoly(this.wall.pts, h.cx, h.cy)) out++;
        if (out < this.houses.length * CFG.wallOverflow) return;
        const P = this.wall.pts; this.wall = null; this.ringDone = true; let prev = -1, first = -1;
        for (let i = 0; i < P.length; i += 4) { if (this.riverDist(P[i][0], P[i][1]) < 12) continue; const k = this.nearest(P[i][0], P[i][1]); if (k < 0) continue; if (first < 0) first = k; if (prev >= 0 && prev !== k) this.addRoad(this.route(prev, k, .8), 14); prev = k; }
        if (prev !== first) this.addRoad(this.route(prev, first, .8), 14);
        let top = P[0]; for (const p of P) if (p[1] < top[1]) top = p; this.say('城壁が大通りに変わった', '街が壁の外へあふれ、壁の跡だけが道として残った', top[0], top[1], true);
      }
    }

    step(dt) {
      this.t += dt; const A = this.acc, n = this.houses.length;
      if (this.places.length > 1) {
        A.grow += dt * Math.min(14, 2.4 + n * .03); while (A.grow > 1) { A.grow--; this.growOne(); }
        A.field = (A.field || 0) + dt * 3; while (A.field > 1) { A.field--; if (this.fields.length < 24 + n * .45) this.growField(); }
        A.lvl += dt * Math.min(14, n * .035); while (A.lvl > 1) { A.lvl--; this.levelUp(); }
        A.trip += dt * Math.min(9, 1.5 + n * .02); while (A.trip > 1) { A.trip--; if (this.netDirty) this.rebuildTrees(); this.trip(); }
        A.cut += dt * (2.2 + n * .003); if (A.cut > 1) { A.cut = 0; this.shortcut(); }
        A.lane += dt * (.3 + n * .0022); if (A.lane > 1) { A.lane = 0; this.lane(); }
        A.blk += dt; if (A.blk > 1) { A.blk = 0; if (this.blkVer !== this.edges.length) { this.blkVer = this.edges.length; this.scanBlocks(); } this.settleBlocks(); this.wallStep(); }
      }
      let live = 0; for (const w of this.walkers) { w.s += w.v * dt; while (w.i < w.path.length - 1) { const a = w.path[w.i], b = w.path[w.i + 1], l = Math.hypot(this.x[a] - this.x[b], this.y[a] - this.y[b]); if (w.s < l) break; w.s -= l; w.i++; } if (w.i < w.path.length - 1) this.walkers[live++] = w; } this.walkers.length = live;
      let pop = 0; for (const h of this.houses) pop += h.lvl * 3; this.pop = Math.max(this.pop, pop);
    }
  }
  const api = { Town, BLOCKS, KINDS, CFG, W, H, G, R, RC, mulberry, inPoly };
  if (typeof module !== 'undefined') module.exports = api; else root.Sim = api;
})(typeof window !== 'undefined' ? window : globalThis);
