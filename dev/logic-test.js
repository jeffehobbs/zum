/*
 * ZUM - headless engine tests. Run: node dev/logic-test.js
 */
'use strict';
const ZumaEngine = require('../engine.js');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL:', msg); }
}

// --- level configs ---
for (let lv = 1; lv <= 12; lv++) {
  const cfg = ZumaEngine.levelConfig(lv);
  ok(cfg.colors >= 4 && cfg.colors <= 6, `level ${lv} colors in range`);
  ok(cfg.marbles >= 38 && cfg.marbles <= 70, `level ${lv} marble count in range`);
  ok(cfg.speed > 0, `level ${lv} speed positive`);
  ok(ZumaEngine.LAYOUT_NAMES.includes(cfg.layout), `level ${lv} layout known`);
}

// --- construction / chain generation ---
const e = new ZumaEngine({ seed: 12345 });
ok(e.state === 'playing', 'starts playing');
ok(e.marbles.length === e.cfg.marbles, 'chain has configured marble count');
ok(e.marbles.every(m => m.color >= 0 && m.color < e.cfg.colors), 'colors within palette');
ok(e.path.length > 1500, 'path is long enough');
const head = e.marbles[e.marbles.length - 1];
ok(head.dist > 0, 'head marble is on the path');
// marbles ordered tail->head by dist, spaced by at least MARBLE_D
let ordered = true;
for (let i = 1; i < e.marbles.length; i++) {
  if (e.marbles[i].dist < e.marbles[i - 1].dist) ordered = false;
}
ok(ordered, 'marbles ordered along path');

// --- pickColor never returns a dead color ---
let pickOk = true;
for (let i = 0; i < 50; i++) {
  const c = e.pickColor();
  if (!e.marbles.some(m => m.color === c)) pickOk = false;
}
ok(pickOk, 'pickColor returns colors present on the board');

// --- firing creates a projectile that flies ---
const e2 = new ZumaEngine({ seed: 7 });
e2.aimAt(e2.shooter.x, e2.shooter.y - 200); // aim up
ok(e2.fire(), 'fire succeeds');
ok(e2.projectiles.length === 1, 'projectile created');
ok(!e2.fire(), 'cooldown blocks immediate second shot');
const py0 = e2.projectiles[0].y;
e2.update(0.05);
ok(e2.projectiles[0].y < py0, 'projectile moves toward aim');

// --- shot sticks into the chain ---
const e3 = new ZumaEngine({ seed: 99 });
// aim straight at the head marble and fire repeatedly until something sticks
let stuck = false;
for (let attempt = 0; attempt < 40 && !stuck; attempt++) {
  const headM = e3.marbles[e3.marbles.length - 1];
  const hp = e3.path.pointAt(headM.dist);
  e3.aimAt(hp.x, hp.y);
  e3.cooldown = 0;
  e3.projectiles.length = 0;
  e3.fire();
  for (let f = 0; f < 60 && e3.projectiles.length; f++) e3.update(1 / 60);
  if (e3.stats.hits > 0) stuck = true;
}
ok(stuck, 'a shot aimed at the chain sticks');

// --- regression: a stuck marble lands next to the marble it hit ---
// On the spiral, adjacent laps are ~49px apart, so projecting a hit point
// onto the whole path can land on a *different* lap — the marble would look
// like it stopped on empty track without touching anything. Insertion must
// stay local to the hit marble.
const eStick = new ZumaEngine({ seed: 4242 });
const hitDist = eStick.path.length * 0.5;
eStick.marbles = [{ color: 0, dist: hitDist }];
const hp8 = eStick.path.pointAt(hitDist);
// a point 26px toward the spiral center: still a legal hit (hit radius
// 27.6px) but closer to the next lap inward than to the marble's own lap
const in8x = 240 - hp8.x, in8y = 396 - hp8.y;
const in8l = Math.hypot(in8x, in8y);
const q8x = hp8.x + (in8x / in8l) * 26, q8y = hp8.y + (in8y / in8l) * 26;
const globalProj = eStick.path.project(q8x, q8y);
ok(Math.abs(globalProj - hitDist) > 200,
  'precondition: global projection would land ' +
  Math.abs(globalProj - hitDist).toFixed(0) + 'px away on another lap');
eStick.insertMarble({ x: q8x, y: q8y, color: 1 }, 0);
const stuck8 = eStick.marbles.find(m => m.color === 1);
ok(!!stuck8, 'shot was inserted');
ok(stuck8 && Math.abs(stuck8.dist - hitDist) <= ZumaEngine.MARBLE_D * 2.5 + 1,
  'stuck marble stays next to the hit marble (offset ' +
  (stuck8 ? Math.abs(stuck8.dist - hitDist).toFixed(1) : '?') + ')');

// --- a shot that hits nothing flies off and is removed ---
// Shots only stop when they touch a marble; a miss must never stop on the
// track.
const eMiss = new ZumaEngine({ seed: 3 });
eMiss.marbles = [];
eMiss.aimAt(eMiss.shooter.x, eMiss.shooter.y - 300);
ok(eMiss.fire(), 'fire with empty board');
let missRemoved = false;
for (let f = 0; f < 120 && eMiss.projectiles.length; f++) {
  eMiss.update(1 / 60);
  if (!eMiss.projectiles.length) missRemoved = true;
}
ok(missRemoved, 'missed shot leaves the board instead of sticking to the track');
ok(eMiss.marbles.length === 0, 'nothing inserted when nothing was hit');
ok(!eMiss.drainEvents().some(ev => ev.type === 'stick'), 'no stick event on a miss');

// --- matching: 3 in a row pops ---
const e4 = new ZumaEngine({ seed: 5 });
e4.marbles = [
  { color: 0, dist: 300 }, { color: 1, dist: 330 },
  { color: 2, dist: 360 }, { color: 2, dist: 390 },
  { color: 0, dist: 420 }
];
const mid = e4.path.pointAt(375);
e4.insertMarble({ x: mid.x, y: mid.y, color: 2 }, 2);
ok(e4.marbles.length === 3, 'run of 3 removed (5+1-3=3 left), got ' + e4.marbles.length);
ok(e4.score >= 90, 'match scored at least 90, got ' + e4.score);

// --- cascade: the gap must PHYSICALLY close before the new run pops ---
// Regression for "a different-colored set clears simultaneously": a pop
// must never detonate a same-colored run across an open gap.
const e5 = new ZumaEngine({ seed: 5 });
e5.marbles = [
  { color: 0, dist: 240 }, { color: 1, dist: 270 }, { color: 1, dist: 300 },
  { color: 2, dist: 330 }, { color: 2, dist: 360 },
  { color: 1, dist: 390 }, { color: 1, dist: 420 }, { color: 0, dist: 450 }
];
const mid5 = e5.path.pointAt(345);
e5.insertMarble({ x: mid5.x, y: mid5.y, color: 2 }, 3);
// The 2-run pops at once (combo 1 = 90)...
ok(e5.score === 90, 'insertion pop scored 90, got ' + e5.score);
ok(e5.marbles.filter(m => m.color === 1).length === 4,
  'the 1-run across the still-open gap has NOT popped yet');
// ...and it must stay popped-free while the gap is still wide open: a 90px
// gap needs ~0.65s to close, so 6 frames (0.1s) in, nothing may have fired.
// (Guards against phantom gap-close detection on contiguous seams.)
for (let t = 0; t < 6; t++) e5.update(1 / 60);
ok(e5.score === 90, 'no cascade while the gap is still open, got ' + e5.score);
// ...once the 60px gap rolls closed (~2.3s at level-1 speed) it cascades
// as combo 2: 4 marbles x 30 x 2 = 240.
for (let t = 0; t < 300; t++) e5.update(1 / 60);
ok(e5.marbles.length === 2, 'cascade leaves only the two 0s, got ' + e5.marbles.length);
ok(e5.score === 90 + 240, 'cascade scored 90 + 240, got ' + e5.score);
ok(e5.stats.bestCombo === 2, 'best combo recorded as 2');
// Roll the chain fully together (the two lone 0s are 210px apart, ~8s at
// level-1 speed): the reaction must end, and a run of only two must not pop.
for (let t = 0; t < 900; t++) e5.update(1 / 60);
ok(e5.chainReaction === 0, 'chain reaction resets once the chain rolls together');
ok(e5.marbles.length === 2 && e5.score === 330,
  'no runaway pops after the reaction ends');

// --- levels never start with a pre-made run of 3+ ---
for (let s = 1; s <= 10; s++) {
  for (let lv = 1; lv <= 8; lv++) {
    const eg = new ZumaEngine({ seed: s * 97 + lv });
    let bad = -1;
    for (let i = 1; i + 1 < eg.marbles.length; i++) {
      if (eg.marbles[i - 1].color === eg.marbles[i].color &&
          eg.marbles[i].color === eg.marbles[i + 1].color) { bad = i; break; }
    }
    ok(bad < 0, `seed ${s} level ${lv}: no pre-made run of 3+ at start`);
  }
}

// --- insertion pushback animates instead of teleporting the tail ---
{
  const ei = new ZumaEngine({ seed: 7 });
  ei.start(1);
  const before = ei.marbles.slice(); // stable object references
  const oldDist = new Map(before.map(m => [m, m.dist]));
  const hit = ei.path.pointAt(ei.marbles[Math.floor(before.length / 2)].dist);
  ei.insertMarble({ x: hit.x, y: hit.y, color: 3 }, Math.floor(before.length / 2));
  const pushed = ei.marbles.filter(m => m.pl > 0 && oldDist.has(m));
  ok(pushed.length > 0, 'insertion into a contiguous chain records visual pushback');
  let teleported = false, visualStart = true;
  for (const m of pushed) {
    if (m.dist >= oldDist.get(m) - 20) teleported = true;
    if (Math.abs(m.dist + m.pl - oldDist.get(m)) > 1.5) visualStart = false;
  }
  ok(!teleported, 'pushback applies to logical dist immediately');
  ok(visualStart, 'pushed marbles visually start where they were drawn');
  const distsAfter = ei.marbles.map(m => m.dist);
  for (let f = 0; f < 30; f++) ei.update(1 / 60);
  ok(ei.marbles.every(m => m.pl === 0), 'pushback lag settles to zero');
  ok(ei.marbles.every((m, i) => m.dist >= distsAfter[i] - 0.001),
    'settling never moves marbles backward in logic');
}

// --- a pop makes the segment ahead of the gap recoil backward ---
{
  const er2 = new ZumaEngine({ seed: 5 });
  er2.marbles = [
    { color: 0, dist: 240 }, { color: 1, dist: 270 }, { color: 1, dist: 300 },
    { color: 2, dist: 330 }, { color: 2, dist: 360 },
    { color: 1, dist: 390 }, { color: 1, dist: 420 }, { color: 0, dist: 450 }
  ];
  const midr = er2.path.pointAt(345);
  er2.insertMarble({ x: midr.x, y: midr.y, color: 2 }, 3); // pops the 2-run
  const headBefore = er2.marbles[er2.marbles.length - 1].dist;
  ok(er2.marbles.some(m => m.rb > 0), 'pop hands the front segment a recoil');
  for (let t = 0; t < 9; t++) er2.update(1 / 60); // 0.15s of recoil
  const headNow = er2.marbles[er2.marbles.length - 1].dist;
  ok(headNow < headBefore - 4,
    'head rolled backward after the pop (' + headBefore + ' -> ' + headNow + ')');
  for (let t = 0; t < 60; t++) er2.update(1 / 60);
  ok(er2.marbles.every(m => !m.rb), 'recoil decays back to zero');
}

// --- level-end distance bonus: farther last ball = bigger payout ---
{
  const eFar = new ZumaEngine({ seed: 21 });
  eFar.start(1);
  const L = eFar.path.length;
  eFar.marbles = [
    { color: 0, dist: 300, pl: 0, rb: 0 },
    { color: 0, dist: 330, pl: 0, rb: 0 }
  ];
  const pf = eFar.path.pointAt(315);
  eFar.insertMarble({ x: pf.x, y: pf.y, color: 0 }, 0);
  const evF = eFar.drainEvents().find(ev => ev.type === 'clear');
  const gapF = L - 330;
  ok(!!evF, 'clearing the board emits a clear event');
  ok(evF && evF.distBonus === Math.round(gapF / 2),
    `far last ball pays the distance bonus (${evF && evF.distBonus} for ${gapF}px to the hole)`);
  ok(evF && evF.score === 90 + 600 + Math.round(gapF / 2),
    'far clear score = pop + level bonus + distance bonus');

  const eNear = new ZumaEngine({ seed: 21 });
  eNear.start(1);
  eNear.marbles = [
    { color: 0, dist: L - 120, pl: 0, rb: 0 },
    { color: 0, dist: L - 90, pl: 0, rb: 0 }
  ];
  const pn = eNear.path.pointAt(L - 105);
  eNear.insertMarble({ x: pn.x, y: pn.y, color: 0 }, 0);
  const evN = eNear.drainEvents().find(ev => ev.type === 'clear');
  ok(evN && evN.distBonus === 45,
    `ball popped at the hole pays almost nothing (${evN && evN.distBonus})`);
  ok(evF && evN && evF.distBonus > evN.distBonus * 10,
    'distance bonus scales with how far the last ball stood from the hole');
}

// --- clearing the board wins the level ---
const e6 = new ZumaEngine({ seed: 5 });
e6.marbles = [
  { color: 0, dist: 300 }, { color: 0, dist: 330 }
];
const mid6 = e6.path.pointAt(315);
e6.insertMarble({ x: mid6.x, y: mid6.y, color: 0 }, 1);
ok(e6.state === 'clear', 'board cleared -> state clear');
ok(e6.score === 90 + 600 + Math.round((e6.path.length - 330) / 2),
  'clear bonus + distance bonus applied, got ' + e6.score);
const clearEv = e6.drainEvents().find(ev => ev.type === 'clear');
ok(!!clearEv && clearEv.bonus === 500 + e6.level * 100, 'clear event carries bonus');

// --- chain reaching the hole ends the game ---
const e7 = new ZumaEngine({ seed: 5 });
e7.marbles.forEach((m, i) => { m.dist = e7.path.length - 40 - (e7.marbles.length - 1 - i) * 30; });
for (let f = 0; f < 200 && e7.state === 'playing'; f++) e7.update(1 / 30);
ok(e7.state === 'over', 'head reaching the hole -> game over');
ok(e7.drainEvents().some(ev => ev.type === 'over'), 'over event emitted');

// --- no firing / swapping after game over ---
e7.cooldown = 0;
ok(!e7.fire(), 'cannot fire after game over');
ok(!e7.swap(), 'cannot swap after game over');

// --- next level advances ---
const e8 = new ZumaEngine({ seed: 5 });
const lv1 = e8.level;
e8.score = 500;
e8.nextLevel();
ok(e8.level === lv1 + 1, 'nextLevel increments');
ok(e8.state === 'playing' && e8.marbles.length > 0, 'new level resets board');
ok(e8.score === 500, 'score carries across levels');

// --- all four layouts build valid paths ---
for (const name of ZumaEngine.LAYOUT_NAMES) {
  const lv = ZumaEngine.LAYOUT_NAMES.indexOf(name) + 1;
  const el = new ZumaEngine({ seed: 3 });
  el.start(lv);
  ok(el.cfg.layout === name, `layout ${name} selected at level ${lv}`);
  ok(el.path.length > 1000, `${name} path has length`);
  const p0 = el.path.pointAt(0), p1 = el.path.pointAt(el.path.length);
  ok(isFinite(p0.x) && isFinite(p0.y) && isFinite(p1.x) && isFinite(p1.y), `${name} path endpoints finite`);
  // every marble position finite; off-board marbles may only be the
  // contiguous entry prefix (the off-screen entrance leg at dist 0), so
  // once a marble is on the board no later marble may be off the board
  let finite = true, prefixOk = true, seenOn = false;
  const sorted = el.marbles.slice().sort((a, b) => a.dist - b.dist);
  for (const m of sorted) {
    const p = el.path.pointAt(m.dist);
    if (!isFinite(p.x) || !isFinite(p.y)) finite = false;
    const off = p.x < -40 || p.x > 520 || p.y < -40 || p.y > 840;
    if (off && seenOn) prefixOk = false;
    if (!off) seenOn = true;
  }
  ok(finite, `${name} marble positions finite`);
  ok(prefixOk, `${name} off-board marbles are only the entry prefix`);
}

// --- level-start runway: head must not spawn on top of the hole ---
for (let lv = 1; lv <= 12; lv++) {
  const er = new ZumaEngine({ seed: 11 });
  er.start(lv);
  const headDist = (er.marbles.length - 1) * 30;
  const gap = er.path.length - headDist;
  const runway = gap / er.cfg.speed;
  ok(gap > 0, `level ${lv}: chain head starts before the hole (gap ${Math.round(gap)}px)`);
  ok(runway >= 12, `level ${lv}: runway >= 12s (was ${runway.toFixed(1)}s)`);
  // the head of the chain must be visible on the board at level start
  const head = er.path.pointAt(headDist);
  ok(head.x >= 0 && head.x <= 480 && head.y >= 0 && head.y <= 800,
    `level ${lv}: chain head is on the board at start`);
}
{
  const e2 = new ZumaEngine({ seed: 11 });
  e2.start(2);
  const runway2 = (e2.path.length - (e2.marbles.length - 1) * 30) / e2.cfg.speed;
  ok(runway2 >= 40, `level 2 (serpent) has a generous opening runway (${runway2.toFixed(1)}s)`);
}

// --- simulation smoke: 60s of play with random shots never throws ---
const e9 = new ZumaEngine({ seed: 2024 });
let threw = false;
try {
  for (let f = 0; f < 3600 && e9.state === 'playing'; f++) {
    if (f % 30 === 0) {
      e9.aimAt(Math.random() * 480, Math.random() * 800);
      e9.fire();
      if (Math.random() < 0.2) e9.swap();
    }
    e9.update(1 / 60);
    e9.drainEvents();
  }
} catch (err) { threw = true; console.error(err); }
ok(!threw, '60s random-play simulation runs without throwing');

// --- danger: the music-tension field ramps as the head nears the hole ---
{
  const ed = new ZumaEngine({ seed: 31 });
  ed.start(1);
  ok(ed.danger === 0, 'danger starts at 0 on a fresh level');
  const L = ed.path.length;
  const step = ed.cfg.speed / 60;
  ed.marbles = [{ color: 0, dist: L - 400, pl: 0, rb: 0 }];
  ed.update(1 / 60);
  const expectMid = Math.max(0, Math.min(1, 1 - (L - (L - 400 + step)) / 700));
  ok(Math.abs(ed.danger - expectMid) < 0.001,
    `danger tracks head proximity (${ed.danger.toFixed(3)} expected ${expectMid.toFixed(3)})`);
  ok(ed.danger > 0.3 && ed.danger < 0.7, 'mid-track danger is partial');
  ed.marbles = [{ color: 0, dist: L - 60, pl: 0, rb: 0 }];
  ed.update(1 / 60);
  ok(ed.danger > 0.9, 'danger nears 1 right at the hole');
  ed.marbles = [{ color: 0, dist: 100, pl: 0, rb: 0 }];
  ed.update(1 / 60);
  ok(ed.danger === 0, 'danger is 0 when the head is far from the hole');
}

// --- audio: danger maps onto the tempo ---
{
  const ZumaAudio = require('../audio.js');
  const au = new ZumaAudio();
  au.setDanger(0);
  ok(au._tempo === 100, 'tempo at mellow base when calm');
  au.setDanger(0.5);
  ok(au._tempo === 125, 'tempo halfway at half danger');
  au.setDanger(1);
  ok(au._tempo === 150, 'tempo maxes out at full danger');
  au.setDanger(4);
  ok(au._tempo === 150, 'danger clamps above 1');
  au.setDanger(-3);
  ok(au._tempo === 100, 'danger clamps below 0');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);