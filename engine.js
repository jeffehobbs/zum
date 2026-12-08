/*
 * ZUM - DOM-free game engine (Zuma-style color-marble blaster).
 * UMD: browser global ZumaEngine / Node module.
 *
 * A chain of colored marbles rolls along a smooth path toward a hole.
 * The player aims a shooter and fires marbles that stick into the chain;
 * runs of 3+ same-colored marbles pop, and cascades score combo
 * multipliers: a pop leaves a gap, the chain slides together to close it,
 * and a run formed where the marbles physically touch pops as the next
 * combo step. Clear the whole chain to finish the level; let the head
 * marble reach the hole and it's game over.
 *
 * Coordinates are in a fixed 480x800 logical space; the renderer scales.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ZumaEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var W = 480, H = 800;
  var MARBLE_D = 30, MARBLE_R = 15;
  var SHOT_SPEED = 640;          // px/s
  var FIRE_COOLDOWN = 0.22;      // s between shots
  var MAX_SHOTS = 2;             // max projectiles in flight
  var HIT_DIST_SQ = (MARBLE_D * 0.92) * (MARBLE_D * 0.92);
  var GAP_EPS = 0.001;
  // Insertion pushback settles visually, not instantly: a pushed marble
  // carries `pl` px of visual lag that decays back to zero (ease-out), so
  // the tail of the chain slides into place instead of teleporting.
  var PUSH_BASE = 60;   // px/s minimum settle speed
  var PUSH_SLOPE = 5;   // ease-out: extra speed proportional to lag left
  // A cleared run gives the segment ahead of the gap a short backward
  // recoil, so the chain shudders back on a pop instead of rolling on
  // untouched toward the hole.
  var RECOIL_V = 130;     // px/s backward speed handed to the front segment
  var RECOIL_DECAY = 600; // ease-out: recoil speed bleeds off at this rate           // arc-length slack for "marbles touching"
  var CATCH_UP = 140;            // px/s extra speed closing a gap ahead
  // Tension field for the music: `danger` ramps 0 -> 1 over the last
  // DANGER_RANGE px of track as the head closes on the hole; audio maps it
  // to tempo so the loop quickens when the chain is nearly home.
  var DANGER_RANGE = 700;        // px of track over which danger ramps up

  // Bright arcade palette, ordered so early levels use the most distinct hues.
  var COLORS = [
    { name: 'red',    hex: '#ff3b30' },
    { name: 'gold',   hex: '#ffd60a' },
    { name: 'green',  hex: '#34c759' },
    { name: 'blue',   hex: '#0a84ff' },
    { name: 'purple', hex: '#bf5af2' },
    { name: 'orange', hex: '#ff9500' }
  ];

  // ---------------------------------------------------------------- RNG ---
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------- paths ---
  // Catmull-Rom spline through control points, densely sampled.
  function sampleSpline(pts, per) {
    var n = pts.length, out = [];
    function at(i) { return pts[Math.max(0, Math.min(n - 1, i))]; }
    for (var i = 0; i < n - 1; i++) {
      var p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      for (var j = 0; j < per; j++) {
        var t = j / per, t2 = t * t, t3 = t2 * t;
        out.push({
          x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        });
      }
    }
    out.push({ x: pts[n - 1].x, y: pts[n - 1].y });
    return out;
  }

  // Archimedean spiral, dense already (travel order: outer start -> center).
  function spiralPoints(cx, cy, rOuter, rInner, turns, startAngle, dir) {
    var pts = [];
    var steps = Math.ceil(turns * 40);
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var theta = startAngle + dir * t * turns * Math.PI * 2;
      var r = rOuter + (rInner - rOuter) * t;
      pts.push({ x: cx + Math.cos(theta) * r, y: cy + Math.sin(theta) * r });
    }
    return pts;
  }

  function buildPath(points) {
    var cum = [0], i;
    for (i = 1; i < points.length; i++) {
      var dx = points[i].x - points[i - 1].x;
      var dy = points[i].y - points[i - 1].y;
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    var length = cum[cum.length - 1];

    function pointAt(d) {
      if (d <= 0) {
        var a0 = points[0], a1 = points[1];
        return { x: a0.x, y: a0.y, angle: Math.atan2(a1.y - a0.y, a1.x - a0.x) };
      }
      if (d >= length) {
        var b0 = points[points.length - 2], b1 = points[points.length - 1];
        return { x: b1.x, y: b1.y, angle: Math.atan2(b1.y - b0.y, b1.x - b0.x) };
      }
      // binary search for segment i with cum[i] <= d <= cum[i+1]
      var lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) {
        var mid = (lo + hi) >> 1;
        if (cum[mid] <= d) lo = mid; else hi = mid;
      }
      var seg = cum[hi] - cum[lo] || 1;
      var t = (d - cum[lo]) / seg;
      var p = points[lo], q = points[hi];
      return {
        x: p.x + (q.x - p.x) * t,
        y: p.y + (q.y - p.y) * t,
        angle: Math.atan2(q.y - p.y, q.x - p.x)
      };
    }

    // Arc-length of the closest point on the path to (x, y).
    function project(x, y) {
      var best = 0, bestD2 = Infinity;
      for (var i = 0; i < points.length - 1; i++) {
        var ax = points[i].x, ay = points[i].y;
        var bx = points[i + 1].x, by = points[i + 1].y;
        var dx = bx - ax, dy = by - ay;
        var len2 = dx * dx + dy * dy || 1;
        var t = ((x - ax) * dx + (y - ay) * dy) / len2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        var px = ax + dx * t, py = ay + dy * t;
        var d2 = (x - px) * (x - px) + (y - py) * (y - py);
        if (d2 < bestD2) { bestD2 = d2; best = cum[i] + Math.sqrt(len2) * t; }
      }
      return best;
    }

    // Like project(), but only searches arc lengths within [center-range,
    // center+range]. Shots must stick next to the marble they hit: on
    // layouts where the path runs close to itself (spiral loops ~49px
    // apart) a global projection can snap the new marble onto a *different*
    // lap of the track, making it look like the shot stopped on empty track
    // without touching anything.
    function projectNear(x, y, center, range) {
      var loD = center - range; if (loD < 0) loD = 0;
      var hiD = center + range; if (hiD > length) hiD = length;
      var best = center, bestD2 = Infinity;
      for (var i = 0; i < points.length - 1; i++) {
        if (cum[i + 1] < loD || cum[i] > hiD) continue;
        var ax = points[i].x, ay = points[i].y;
        var bx = points[i + 1].x, by = points[i + 1].y;
        var dx = bx - ax, dy = by - ay;
        var len2 = dx * dx + dy * dy || 1;
        var t = ((x - ax) * dx + (y - ay) * dy) / len2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        var px = ax + dx * t, py = ay + dy * t;
        var d2 = (x - px) * (x - px) + (y - py) * (y - py);
        if (d2 < bestD2) { bestD2 = d2; best = cum[i] + Math.sqrt(len2) * t; }
      }
      return best;
    }

    return {
      points: points, length: length,
      pointAt: pointAt, project: project, projectNear: projectNear
    };
  }

  // -------------------------------------------------------------- layouts ---
  // Each layout: dense (or control) points, shooter position, theme index.
  // Every track begins with an off-screen entry leg whose length scales with
  // the level's chain (see ENTRY_LEAD below): the tail of the chain waits
  // beyond the canvas edge and slides in as the level progresses, like the
  // entrance tunnels in the real Zuma. This keeps the head a fair distance
  // from the hole at level start no matter how many marbles spawn, while a
  // fixed lead of chain stays visible on the board immediately.
  var ENTRY_LEAD = 350; // px of chain visible on-board at level start
  var ENTRY_MIN = 500;  // never shorter than a proper entrance tunnel

  var LAYOUTS = {
    spiral: function (entryLen) {
      return {
        theme: 0,
        centerHole: true,
        shooter: { x: 240, y: 396 },
        // entry: straight in from the left, tangent to the spiral top
        points: [{ x: 240 - entryLen, y: 182 }].concat(
          spiralPoints(240, 396, 214, 92, 2.5, -Math.PI / 2, 1))
      };
    },
    serpent: function (entryLen) {
      return {
        theme: 1,
        centerHole: false,
        shooter: { x: 240, y: 736 },
        points: sampleSpline([
          // entry: collinear with the first leg, back off the left edge
          { x: 46 - 0.9867 * entryLen, y: 140 + 0.1628 * entryLen },
          { x: 46, y: 140 }, { x: 240, y: 108 }, { x: 434, y: 140 },
          { x: 434, y: 292 }, { x: 240, y: 322 }, { x: 46, y: 352 },
          { x: 46, y: 502 }, { x: 240, y: 532 }, { x: 434, y: 562 },
          { x: 434, y: 688 }
        ], 24)
      };
    },
    coil: function (entryLen) {
      return {
        theme: 2,
        centerHole: true,
        shooter: { x: 240, y: 396 },
        // entry: straight in from the left, tangent to the coil bottom
        points: [{ x: 240 - entryLen, y: 604 }].concat(
          spiralPoints(240, 396, 208, 96, 1.6, Math.PI / 2, -1))
      };
    },
    zigzag: function (entryLen) {
      return {
        theme: 3,
        centerHole: false,
        shooter: { x: 240, y: 736 },
        points: sampleSpline([
          // entry: collinear with the first leg, back off the left edge
          { x: 40 - 0.985 * entryLen, y: 120 - 0.172 * entryLen },
          { x: 40, y: 120 }, { x: 440, y: 190 }, { x: 40, y: 282 },
          { x: 440, y: 362 }, { x: 40, y: 452 }, { x: 440, y: 532 },
          { x: 40, y: 620 }, { x: 440, y: 664 }
        ], 24)
      };
    }
  };
  var LAYOUT_NAMES = ['spiral', 'serpent', 'coil', 'zigzag'];

  function levelConfig(level) {
    var cycle = Math.floor((level - 1) / LAYOUT_NAMES.length);
    return {
      level: level,
      layout: LAYOUT_NAMES[(level - 1) % LAYOUT_NAMES.length],
      colors: Math.min(4 + cycle, 6),
      marbles: Math.min(38 + level * 4, 70),
      speed: 26 + (level - 1) * 3.5 + cycle * 4
    };
  }

  // Initial chain: random runs of 1-3 same-colored marbles, tail first.
  function genChain(rng, count, colorCount) {
    var chain = [], i, k;
    while (chain.length < count) {
      var runLen = 1 + Math.floor(rng() * 3);
      var color = Math.floor(rng() * colorCount);
      // Never let two runs of the same color touch at a seam: the board must
      // not start with a pre-made match hiding in plain sight.
      if (chain.length && color === chain[chain.length - 1].color) {
        color = (color + 1 + Math.floor(rng() * (colorCount - 1))) % colorCount;
      }
      for (k = 0; k < runLen && chain.length < count; k++) {
        chain.push({ color: color, dist: chain.length * MARBLE_D, pl: 0, rb: 0 });
      }
    }
    // A single run of 3 would also sit on the board as a pre-made match;
    // break it up by recoloring the middle marble of every such run. Its
    // new neighbors are all the old color, so this cannot create a new run.
    for (i = 1; i < chain.length - 1; i++) {
      if (chain[i - 1].color === chain[i].color &&
          chain[i].color === chain[i + 1].color) {
        chain[i].color = (chain[i].color + 1) % colorCount;
      }
    }
    return chain;
  }
  // -------------------------------------------------------------- engine ---
  function ZumaEngine(opts) {
    opts = opts || {};
    this.seed = opts.seed || ((Date.now() % 100000) + 1);
    this.rng = mulberry32(this.seed);
    this.events = [];
    this.level = 0;
    this.score = 0;
    this.start(1);
  }

  ZumaEngine.prototype.emit = function (ev) { this.events.push(ev); };

  ZumaEngine.prototype.drainEvents = function () {
    var ev = this.events; this.events = []; return ev;
  };

  ZumaEngine.prototype.start = function (level) {
    var cfg = levelConfig(level || 1);
    this.level = cfg.level;
    this.cfg = cfg;
    var layoutDef = LAYOUTS[cfg.layout];
    // Entrance tunnel length scales with the chain so a fixed lead of it is
    // visible on the board at level start while the tail waits off-screen.
    var entryLen = Math.max(ENTRY_MIN, (cfg.marbles - 1) * MARBLE_D - ENTRY_LEAD);
    var layout = layoutDef(entryLen);
    this.path = buildPath(layout.points);
    this.shooter = { x: layout.shooter.x, y: layout.shooter.y, angle: -Math.PI / 2 };
    this.hole = this.path.pointAt(this.path.length);
    this.centerHole = !!layout.centerHole;
    this.theme = layout.theme;
    this.marbles = genChain(this.rng, cfg.marbles, cfg.colors);
    this.projectiles = [];
    this.cooldown = 0;
    this.state = 'playing'; // 'playing' | 'clear' | 'over'
    this.combo = 0;
    this.chainReaction = 0; // combo level of the in-progress chain reaction
    this.danger = 0;        // 0..1 tension for the music (head vs hole)
    this.queue = { current: this.pickColor(), next: this.pickColor() };
    this.stats = { shots: 0, hits: 0, matches: 0, bestCombo: 0 };
    this.time = 0;
    this.emit({ type: 'level', level: this.level, layout: cfg.layout, theme: this.theme });
  };

  ZumaEngine.prototype.nextLevel = function () { this.start(this.level + 1); };

  ZumaEngine.prototype.remaining = function () { return this.marbles.length; };

  // Pick a color that is still present on the board (never a dead color).
  ZumaEngine.prototype.pickColor = function () {
    var present = {}, i;
    for (i = 0; i < this.marbles.length; i++) present[this.marbles[i].color] = true;
    var keys = Object.keys(present);
    if (!keys.length) return Math.floor(this.rng() * this.cfg.colors);
    return parseInt(keys[Math.floor(this.rng() * keys.length)], 10);
  };

  ZumaEngine.prototype.aimAt = function (x, y) {
    this.shooter.angle = Math.atan2(y - this.shooter.y, x - this.shooter.x);
  };

  ZumaEngine.prototype.fire = function () {
    if (this.state !== 'playing' || this.cooldown > 0 ||
        this.projectiles.length >= MAX_SHOTS) return false;
    var a = this.shooter.angle;
    var color = this.queue.current;
    var mx = this.shooter.x + Math.cos(a) * 36;
    var my = this.shooter.y + Math.sin(a) * 36;
    this.projectiles.push({
      x: mx, y: my,
      vx: Math.cos(a) * SHOT_SPEED, vy: Math.sin(a) * SHOT_SPEED,
      color: color
    });
    this.queue.current = this.queue.next;
    this.queue.next = this.pickColor();
    this.cooldown = FIRE_COOLDOWN;
    this.stats.shots++;
    this.emit({ type: 'fire', x: mx, y: my, angle: a, color: color });
    return true;
  };

  ZumaEngine.prototype.swap = function () {
    if (this.state !== 'playing') return false;
    var t = this.queue.current;
    this.queue.current = this.queue.next;
    this.queue.next = t;
    this.emit({ type: 'swap' });
    return true;
  };

  ZumaEngine.prototype.update = function (dt) {
    if (dt > 0.05) dt = 0.05;
    this.time += dt;
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.state !== 'playing') return;

    // Advance the chain: everyone rolls forward, clamped so marbles never
    // overlap. A pop leaves a gap; marbles with an open gap ahead roll
    // forward faster (CATCH_UP) so the gap visibly closes, like the chain
    // sliding together in the real game. While doing so, note every seam
    // that goes from open to touching — those are the only places a
    // cascade can start.
    var m = this.marbles, i;
    var step = this.cfg.speed * dt;
    var roll = CATCH_UP * dt;
    var closed = [];           // pairs of marbles [a, b] that just touched
    var contiguous = true;
    if (m.length) {
      // Snapshot the gaps BEFORE anything moves: measuring afterwards would
      // see the head's fresh step as a phantom gap on every seam.
      var gapBefore = [];
      for (i = 0; i < m.length - 1; i++) {
        gapBefore[i] = m[i + 1].dist - m[i].dist - MARBLE_D;
      }
      m[m.length - 1].dist += step - (m[m.length - 1].rb || 0) * dt; // head rolls
      for (i = m.length - 2; i >= 0; i--) {
        var gb = gapBefore[i];
        var nd = m[i].dist + step + (gb > GAP_EPS ? roll : 0) - (m[i].rb || 0) * dt;
        var maxD = m[i + 1].dist - MARBLE_D;
        m[i].dist = nd < maxD ? nd : maxD;
        var gapAfter = m[i + 1].dist - m[i].dist - MARBLE_D;
        if (gapAfter > GAP_EPS) contiguous = false;
        if (gb > GAP_EPS && gapAfter <= GAP_EPS) {
          closed.push(m[i], m[i + 1]);
        }
      }
    }

    // Tension for the music: how close the head of the chain is to the hole.
    if (m.length) {
      var remaining = this.path.length - m[m.length - 1].dist;
      this.danger = Math.max(0, Math.min(1, 1 - remaining / DANGER_RANGE));
    }

    // Visual pushback from recent insertions settles toward zero, and any
    // recoil from recent pops bleeds off so the chain rolls on again.
    for (i = 0; i < m.length; i++) {
      if (m[i].pl > 0) {
        m[i].pl -= (PUSH_BASE + m[i].pl * PUSH_SLOPE) * dt;
        if (m[i].pl < 0) m[i].pl = 0;
      }
      if (m[i].rb > 0) {
        m[i].rb -= RECOIL_DECAY * dt;
        if (m[i].rb < 0) m[i].rb = 0;
      }
    }

    // Cascades: a run of 3+ formed where marbles physically touch pops now,
    // as the next combo step of the reaction (or a fresh combo of its own).
    for (i = 0; i < closed.length; i += 2) {
      var a = closed[i], b = closed[i + 1];
      if (a.color !== b.color) continue;
      var ia = m.indexOf(a); // a previous pop may have removed or shifted it
      if (ia < 0 || m[ia + 1] !== b) continue;
      var r = this.runAt(ia);
      if (r.end - r.start + 1 < 3) continue;
      var lvl = this.chainReaction >= 1 ? this.chainReaction + 1 : 1;
      this.chainReaction = lvl;
      this.removeRun(r, lvl);
    }
    // Chain fully rolled together: any reaction is over.
    if (contiguous) this.chainReaction = 0;

    // Head reached the hole -> game over.
    if (m.length && m[m.length - 1].dist >= this.path.length - 4) {
      this.state = 'over';
      this.emit({ type: 'over', x: this.hole.x, y: this.hole.y });
      return;
    }

    // Projectiles: fly, collide with the chain, stick.
    for (i = this.projectiles.length - 1; i >= 0; i--) {
      var pr = this.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      if (pr.x < -24 || pr.x > W + 24 || pr.y < -24 || pr.y > H + 24) {
        this.projectiles.splice(i, 1);
        continue;
      }
      var hit = this.findHit(pr);
      if (hit >= 0) {
        this.insertMarble(pr, hit);
        this.projectiles.splice(i, 1);
      }
    }
  };

  ZumaEngine.prototype.findHit = function (pr) {
    var best = -1, bestD2 = HIT_DIST_SQ;
    for (var i = 0; i < this.marbles.length; i++) {
      var pt = this.path.pointAt(this.marbles[i].dist);
      var dx = pr.x - pt.x, dy = pr.y - pt.y;
      var d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    return best;
  };

  // Stick a projectile into the chain at its path position and resolve.
  ZumaEngine.prototype.insertMarble = function (pr, hitIdx) {
    var arr = this.marbles;
    // Stick next to the marble that was hit: search only a local window of
    // arc length around it, never a different lap of a self-approaching
    // path (see projectNear above).
    var proj = this.path.projectNear(pr.x, pr.y, arr[hitIdx].dist, MARBLE_D * 2.5);
    if (proj < 0) proj = 0;
    if (proj > this.path.length) proj = this.path.length;
    var idx = 0;
    while (idx < arr.length && arr[idx].dist <= proj) idx++;
    var nm = { color: pr.color, dist: proj, pl: 0, rb: 0 };
    arr.splice(idx, 0, nm);
    // Clamp the newcomer against the marble ahead of it. Any clamp distance
    // becomes visual lag so it slides from the impact point into its slot.
    if (idx < arr.length - 1) {
      var clamped = Math.min(nm.dist, arr[idx + 1].dist - MARBLE_D);
      nm.pl = nm.dist - clamped;
      nm.dist = clamped;
    }
    // ...and push the tail-side marbles back if it landed on top of them.
    // The push is recorded as visual lag (`pl`) so the renderer slides the
    // whole tail back into place instead of teleporting it in one frame.
    for (var k = idx - 1; k >= 0; k--) {
      var maxD = arr[k + 1].dist - MARBLE_D;
      if (arr[k].dist > maxD) {
        arr[k].pl = (arr[k].pl || 0) + (arr[k].dist - maxD);
        arr[k].dist = maxD;
      }
    }
    this.stats.hits++;
    var pt = this.path.pointAt(nm.dist);
    this.emit({ type: 'stick', x: pt.x, y: pt.y, color: nm.color });
    this.resolveMatches(idx);
  };

  // Run of same-colored marbles containing index i.
  ZumaEngine.prototype.runAt = function (i) {
    var arr = this.marbles, c = arr[i].color;
    var s = i, e = i;
    while (s > 0 && arr[s - 1].color === c) s--;
    while (e < arr.length - 1 && arr[e + 1].color === c) e++;
    return { start: s, end: e, color: c };
  };

  ZumaEngine.prototype.removeRun = function (run, comboLevel) {
    var arr = this.marbles, i;
    var positions = [];
    var sx = 0, sy = 0;
    for (i = run.start; i <= run.end; i++) {
      var pt = this.path.pointAt(arr[i].dist);
      positions.push({ x: pt.x, y: pt.y, color: run.color });
      sx += pt.x; sy += pt.y;
    }
    var count = run.end - run.start + 1;
    var points = count * 30 * comboLevel;
    this.score += points;
    this.combo = comboLevel;
    if (comboLevel > this.stats.bestCombo) this.stats.bestCombo = comboLevel;
    this.stats.matches++;
    // Head-most marble of the run: its distance to the hole decides the
    // level-end distance bonus when this pop empties the board.
    var lastDist = arr[run.end].dist;
    arr.splice(run.start, count);
    // The gap opens behind the front segment: give it a little backward
    // recoil so the pop lands as a physical shudder, not a non-event.
    for (i = run.start; i < arr.length; i++) {
      if ((arr[i].rb || 0) < RECOIL_V) arr[i].rb = RECOIL_V;
    }
    this.emit({
      type: 'match',
      x: sx / count, y: sy / count,
      positions: positions,
      color: run.color,
      count: count,
      combo: comboLevel,
      points: points
    });
    if (!arr.length) {
      this.state = 'clear';
      var bonus = 500 + this.level * 100;
      // Distance bonus, like the real Zuma: the farther the last ball stood
      // from the hole when it popped, the bigger the level-end payout.
      var gap = Math.max(0, this.path.length - lastDist);
      var distBonus = Math.round(gap / 2);
      this.score += bonus + distBonus;
      this.emit({
        type: 'clear', level: this.level, bonus: bonus,
        distBonus: distBonus, gap: gap,
        score: this.score, stats: this.stats
      });
    }
  };

  // A shot that completes a run of 3+ pops right away (combo 1). Cascades
  // are deliberately NOT resolved here: the pop leaves a gap, and update()
  // checks each seam as the chain physically rolls closed over the next
  // moments — so a new run only pops once its marbles have actually touched.
  ZumaEngine.prototype.resolveMatches = function (idx) {
    var arr = this.marbles;
    if (!arr.length) return;
    if (idx >= arr.length) idx = arr.length - 1;
    var run = this.runAt(idx);
    if (run.end - run.start + 1 < 3) return;
    this.chainReaction = 1;
    this.removeRun(run, 1);
  };

  ZumaEngine.MARBLE_D = MARBLE_D;
  ZumaEngine.MARBLE_R = MARBLE_R;
  ZumaEngine.COLORS = COLORS;
  ZumaEngine.W = W;
  ZumaEngine.H = H;
  ZumaEngine.levelConfig = levelConfig;
  ZumaEngine.LAYOUT_NAMES = LAYOUT_NAMES;

  return ZumaEngine;
});
