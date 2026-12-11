/*
 * ZUM - renderer, input and game loop (browser)
 * Requires engine.js (ZumaEngine) and audio.js (ZumaAudio) as globals.
 */
(function () {
  'use strict';

  var W = 480, H = 800;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var stage = document.getElementById('stage');

  var engine = new ZumaEngine({ seed: (Date.now() % 100000) + 1 });
  var audio = new ZumaAudio();

  // ------------------------------------------------------------- sizing ---
  var viewScale = 1;
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var rect = stage.getBoundingClientRect();
    var s = Math.min(rect.width / W, rect.height / H);
    if (!(s > 0)) s = 1;
    viewScale = s;
    canvas.style.width = Math.round(W * s) + 'px';
    canvas.style.height = Math.round(H * s) + 'px';
    canvas.width = Math.round(W * s * dpr);
    canvas.height = Math.round(H * s * dpr);
    ctx.setTransform(s * dpr, 0, 0, s * dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () {
    setTimeout(resize, 120);
  });

  // ------------------------------------------------------------- themes ---
  var THEMES = [
    { name: 'jungle', bg0: '#0d4a39', bg1: '#03211b', accent: '#ffd60a', deco: 'spores' },
    { name: 'sunset', bg0: '#611d4e', bg1: '#1c0733', accent: '#ff9500', deco: 'rays' },
    { name: 'ocean',  bg0: '#0b3f70', bg1: '#04182e', accent: '#32d7ff', deco: 'bubbles' },
    { name: 'ember',  bg0: '#6b1c31', bg1: '#26060f', accent: '#ff375f', deco: 'embers' }
  ];
  var theme = THEMES[0];

  // -------------------------------------------------------- color utils ---
  function hexRgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  function mix(a, b, t) {
    var ca = hexRgb(a), cb = hexRgb(b);
    return 'rgb(' + Math.round(ca[0] + (cb[0] - ca[0]) * t) + ',' +
      Math.round(ca[1] + (cb[1] - ca[1]) * t) + ',' +
      Math.round(ca[2] + (cb[2] - ca[2]) * t) + ')';
  }
  function lighten(hex, t) { return mix(hex, '#ffffff', t); }
  function darken(hex, t) { return mix(hex, '#000000', t); }
  function hexA(hex, a) {
    var c = hexRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  // ------------------------------------------------------ marble sprites ---
  // Pre-rendered glossy marbles with an engraved glyph per color
  // (glyphs double as a color-blind cue, like the carved reference balls).
  function drawGlyph(c, idx, r) {
    var i, a, rr;
    c.beginPath();
    switch (idx) {
      case 0: // five-point star
        for (i = 0; i < 10; i++) {
          rr = (i % 2 === 0) ? r : r * 0.45;
          a = -Math.PI / 2 + i * Math.PI / 5;
          if (i === 0) c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
          else c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        c.closePath();
        break;
      case 1: // triangle
        c.moveTo(0, -r);
        c.lineTo(r * 0.9, r * 0.72);
        c.lineTo(-r * 0.9, r * 0.72);
        c.closePath();
        break;
      case 2: // diamond
        c.moveTo(0, -r);
        c.lineTo(r * 0.72, 0);
        c.lineTo(0, r);
        c.lineTo(-r * 0.72, 0);
        c.closePath();
        break;
      case 3: // ring (stroked)
        c.arc(0, 0, r * 0.68, 0, Math.PI * 2);
        break;
      case 4: // cross
        var w = r * 0.4;
        c.moveTo(-w, -r); c.lineTo(w, -r); c.lineTo(w, -w); c.lineTo(r, -w);
        c.lineTo(r, w); c.lineTo(w, w); c.lineTo(w, r); c.lineTo(-w, r);
        c.lineTo(-w, w); c.lineTo(-r, w); c.lineTo(-r, -w); c.lineTo(-w, -w);
        c.closePath();
        break;
      default: // hexagon
        for (i = 0; i < 6; i++) {
          a = -Math.PI / 2 + i * Math.PI / 3;
          if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath();
    }
    if (idx === 3) {
      c.lineWidth = r * 0.42;
      c.stroke();
    } else {
      c.fill();
    }
  }

  var SPRITE_BOX = 46; // logical px box around a 30px marble (glow margin)
  var marbleSprites = [];
  function buildMarbleSprite(colorIdx) {
    var S = 2;
    var D = SPRITE_BOX * S;
    var cv = document.createElement('canvas');
    cv.width = D; cv.height = D;
    var c = cv.getContext('2d');
    var cx = D / 2, cy = D / 2, R = 15 * S;
    var col = ZumaEngine.COLORS[colorIdx].hex;

    var glow = c.createRadialGradient(cx, cy, R * 0.7, cx, cy, R * 1.5);
    glow.addColorStop(0, hexA(col, 0.32));
    glow.addColorStop(1, hexA(col, 0));
    c.fillStyle = glow;
    c.fillRect(0, 0, D, D);

    var g = c.createRadialGradient(cx - R * 0.4, cy - R * 0.45, R * 0.12, cx, cy, R * 1.05);
    g.addColorStop(0, lighten(col, 0.8));
    g.addColorStop(0.32, lighten(col, 0.28));
    g.addColorStop(0.72, col);
    g.addColorStop(1, darken(col, 0.5));
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();

    c.strokeStyle = darken(col, 0.6);
    c.lineWidth = S;
    c.beginPath(); c.arc(cx, cy, R - S * 0.5, 0, Math.PI * 2); c.stroke();

    c.save();
    c.translate(cx, cy + S * 0.5);
    c.fillStyle = 'rgba(0,0,0,0.30)';
    c.strokeStyle = 'rgba(0,0,0,0.30)';
    drawGlyph(c, colorIdx, R * 0.44);
    c.restore();

    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.beginPath();
    c.ellipse(cx - R * 0.36, cy - R * 0.46, R * 0.3, R * 0.17, -0.65, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.28)';
    c.beginPath();
    c.ellipse(cx + R * 0.22, cy + R * 0.5, R * 0.34, R * 0.14, 0.5, 0, Math.PI * 2);
    c.fill();
    return cv;
  }
  function buildSprites() {
    marbleSprites = [];
    for (var i = 0; i < ZumaEngine.COLORS.length; i++) {
      marbleSprites.push(buildMarbleSprite(i));
    }
  }
  function drawMarble(colorIdx, x, y, scale) {
    var s = SPRITE_BOX * (scale || 1);
    ctx.drawImage(marbleSprites[colorIdx], x - s / 2, y - s / 2, s, s);
  }

  // ------------------------------------------------------ decorations ---
  var deco = [];
  function buildDeco() {
    deco = [];
    for (var i = 0; i < 42; i++) {
      deco.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.6,
        ph: Math.random() * Math.PI * 2,
        sp: 6 + Math.random() * 16
      });
    }
  }

  function drawBackground(t) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, theme.bg0);
    g.addColorStop(1, theme.bg1);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // ambient specks drifting per theme
    var i, d, a;
    ctx.save();
    for (i = 0; i < deco.length; i++) {
      d = deco[i];
      a = 0.10 + 0.08 * Math.sin(t * 0.8 + d.ph);
      if (theme.deco === 'bubbles' || theme.deco === 'embers') {
        var yy = (d.y - t * d.sp) % (H + 20);
        if (yy < -10) yy += H + 20;
        ctx.fillStyle = theme.deco === 'embers'
          ? hexA('#ff9500', a + 0.06)
          : hexA('#9fd8ff', a);
        ctx.beginPath();
        ctx.arc(d.x + Math.sin(t + d.ph) * 6, yy, d.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = hexA(theme.accent, a * 0.5);
        ctx.beginPath();
        ctx.arc(d.x, d.y + Math.sin(t * 0.5 + d.ph) * 8, d.r * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // carved border frame
    ctx.strokeStyle = hexA(theme.accent, 0.20);
    ctx.lineWidth = 2;
    ctx.strokeRect(7.5, 7.5, W - 15, H - 15);
    ctx.strokeStyle = hexA(theme.accent, 0.10);
    ctx.strokeRect(13.5, 13.5, W - 27, H - 27);
  }

  function drawVignette() {
    var g = ctx.createRadialGradient(W / 2, H / 2, H * 0.34, W / 2, H / 2, H * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawPath() {
    var pts = engine.path.points;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i += 2) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = 'rgba(0,0,0,0.46)';
    ctx.lineWidth = 38;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 31;
    ctx.stroke();
  }

  function drawHole(t) {
    var h = engine.hole;
    var danger = 0;
    var head = engine.marbles[engine.marbles.length - 1];
    if (head) {
      var frac = head.dist / engine.path.length;
      if (frac > 0.82) danger = (frac - 0.82) / 0.18;
    }
    var g = ctx.createRadialGradient(h.x, h.y, 2, h.x, h.y, 34);
    g.addColorStop(0, '#000000');
    g.addColorStop(0.62, 'rgba(0,0,0,0.88)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(h.x, h.y, 34, 0, Math.PI * 2); ctx.fill();

    // swirling rings, redder + faster as the chain closes in
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(t * (0.7 + danger * 2.4));
    var ringCol = danger > 0
      ? 'rgba(' + Math.round(120 + 135 * danger) + ',' + Math.round(60 - 40 * danger) + ',60,' + (0.5 + danger * 0.4) + ')'
      : hexA(theme.accent, 0.4);
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 2.4;
    for (var i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, 12 + i * 7, i * 2.1, i * 2.1 + Math.PI * 1.25);
      ctx.stroke();
    }
    ctx.restore();
  }
  // ----------------------------------------------------------- shooter ---
  var recoil = 0;
  var TRAY = { x: 56, y: 742, r: 34 }; // next-ball tray (tap to swap)

  function drawShooter(t) {
    var s = engine.shooter;
    var a = s.angle;

    // aim guide: dotted line from the muzzle
    if (engine.state === 'playing') {
      ctx.save();
      for (var i = 1; i <= 8; i++) {
        var d = 46 + i * 20;
        var ax = s.x + Math.cos(a) * d;
        var ay = s.y + Math.sin(a) * d;
        if (ax < 6 || ax > W - 6 || ay < 6 || ay > H - 6) break;
        ctx.fillStyle = 'rgba(255,255,255,' + (0.34 - i * 0.035) + ')';
        ctx.beginPath();
        ctx.arc(ax, ay, 2.6 - i * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // barrel
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(a);
    var len = 46 - recoil * 9;
    var bg = ctx.createLinearGradient(0, -9, 0, 9);
    bg.addColorStop(0, '#ffe9a3');
    bg.addColorStop(0.5, '#d4a017');
    bg.addColorStop(1, '#7a5a06');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(8, -9);
    ctx.lineTo(len - 6, -7);
    ctx.quadraticCurveTo(len, -7, len, 0);
    ctx.quadraticCurveTo(len, 7, len - 6, 7);
    ctx.lineTo(8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,0,0.6)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // base ring with gems
    var rg = ctx.createRadialGradient(s.x - 6, s.y - 8, 4, s.x, s.y, 26);
    rg.addColorStop(0, '#ffedb0');
    rg.addColorStop(0.55, '#d4a017');
    rg.addColorStop(1, '#6e5104');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(s.x, s.y, 25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(20,10,0,0.85)';
    ctx.beginPath(); ctx.arc(s.x, s.y, 16, 0, Math.PI * 2); ctx.fill();
    for (var g2 = 0; g2 < 6; g2++) {
      var ga = g2 * Math.PI / 3 + t * 0.4;
      ctx.fillStyle = hexA(ZumaEngine.COLORS[g2 % ZumaEngine.COLORS.length].hex, 0.9);
      ctx.beginPath();
      ctx.arc(s.x + Math.cos(ga) * 20.5, s.y + Math.sin(ga) * 20.5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // loaded ball at the muzzle
    if (engine.state === 'playing') {
      var pulse = 1 + 0.05 * Math.sin(t * 5);
      drawMarble(engine.queue.current,
        s.x + Math.cos(a) * (len + 4), s.y + Math.sin(a) * (len + 4), 0.92 * pulse);
    }
  }

  function drawTray(t) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.arc(TRAY.x, TRAY.y, TRAY.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hexA(theme.accent, 0.5);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(TRAY.x, TRAY.y, TRAY.r, 0, Math.PI * 2); ctx.stroke();
    drawMarble(engine.queue.next, TRAY.x, TRAY.y - 3, 0.8);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '7px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SWAP', TRAY.x, TRAY.y + TRAY.r - 6);
    ctx.restore();
  }

  function drawMarbles(t) {
    for (var i = 0; i < engine.marbles.length; i++) {
      var m = engine.marbles[i];
      // `pl` is leftover visual pushback from an insertion: draw the marble
      // where the eye last saw it and let the engine slide it into place.
      var p = engine.path.pointAt(m.dist + (m.pl || 0));
      var s = 1 + 0.035 * Math.sin(t * 3 + i * 1.7);
      drawMarble(m.color, p.x, p.y, s);
    }
    for (var j = 0; j < engine.projectiles.length; j++) {
      var pr = engine.projectiles[j];
      // motion trail
      ctx.strokeStyle = hexA(ZumaEngine.COLORS[pr.color].hex, 0.35);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(pr.x - pr.vx * 0.03, pr.y - pr.vy * 0.03);
      ctx.lineTo(pr.x, pr.y);
      ctx.stroke();
      drawMarble(pr.color, pr.x, pr.y, 0.96);
    }
  }

  // ------------------------------------------------------- particles etc ---
  var particles = [];
  var floaters = [];
  var shake = 0;
  var banner = null; // { text, sub, life }

  function spawnShards(x, y, colorIdx, n) {
    var col = ZumaEngine.COLORS[colorIdx].hex;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 60 + Math.random() * 190;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: 0.55 + Math.random() * 0.4, age: 0,
        r: 1.6 + Math.random() * 3, col: col, grav: 320, spin: Math.random() * 6
      });
    }
  }
  function spawnSparkles(x, y, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 20 + Math.random() * 90;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.5, age: 0,
        r: 0.8 + Math.random() * 1.6, col: '#ffffff', grav: -30, spin: 0
      });
    }
  }
  function addFloater(x, y, text, col, big) {
    floaters.push({ x: x, y: y, text: text, col: col, age: 0, life: 1.0, big: !!big });
  }

  function updateFx(dt) {
    var i;
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.age += dt;
      if (p.age >= p.life) { particles.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (i = floaters.length - 1; i >= 0; i--) {
      var f = floaters[i];
      f.age += dt;
      if (f.age >= f.life) floaters.splice(i, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 26);
    if (recoil > 0) recoil = Math.max(0, recoil - dt * 6);
    if (banner) {
      banner.life -= dt;
      if (banner.life <= 0) banner = null;
    }
  }

  function drawFx() {
    var i, p, k;
    for (i = 0; i < particles.length; i++) {
      p = particles[i];
      k = 1 - p.age / p.life;
      ctx.globalAlpha = k;
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.5 + k * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    for (i = 0; i < floaters.length; i++) {
      var f = floaters[i];
      k = 1 - f.age / f.life;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = (f.big ? '15px' : '10px') + ' "Press Start 2P", monospace';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText(f.text, f.x + 1.5, f.y - f.age * 46 + 1.5);
      ctx.fillStyle = f.col;
      ctx.fillText(f.text, f.x, f.y - f.age * 46);
    }
    ctx.globalAlpha = 1;
    if (banner) {
      var bk = Math.min(1, banner.life * 2);
      ctx.globalAlpha = bk;
      ctx.font = '17px "Press Start 2P", monospace';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(banner.text, W / 2 + 2, 300 + 2);
      ctx.fillStyle = theme.accent;
      ctx.fillText(banner.text, W / 2, 300);
      if (banner.sub) {
        ctx.font = '9px "Press Start 2P", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(banner.sub, W / 2, 324);
      }
      ctx.globalAlpha = 1;
    }
  }

  // -------------------------------------------------------------- input ---
  var aiming = false;
  var keys = {};

  function toLogical(e) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width * W,
      y: (e.clientY - rect.top) / rect.height * H
    };
  }

  function vibrate(ms) {
    if (demoActive) return; // attract mode stays inert (also avoids pre-gesture vibrate blocks)
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (err) { /* no-op */ }
  }

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    audio.unlock();
    if (screen !== 'playing' || paused) return;
    var p = toLogical(e);
    var dx = p.x - TRAY.x, dy = p.y - TRAY.y;
    if (dx * dx + dy * dy < TRAY.r * TRAY.r) {
      engine.swap();
      return;
    }
    aiming = true;
    engine.aimAt(p.x, p.y);
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* no-op */ }
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!aiming || screen !== 'playing' || paused) return;
    var p = toLogical(e);
    engine.aimAt(p.x, p.y);
  });
  function endAim(e) {
    if (!aiming) return;
    aiming = false;
    if (screen === 'playing' && !paused) engine.fire();
  }
  canvas.addEventListener('pointerup', endAim);
  canvas.addEventListener('pointercancel', function () { aiming = false; });

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    keys[e.code] = true;
    audio.unlock();
    if (e.code === 'Space') {
      e.preventDefault();
      if (screen === 'playing' && !paused) engine.fire();
    } else if (e.code === 'KeyS') {
      if (screen === 'playing' && !paused) engine.swap();
    } else if (e.code === 'Enter') {
      if (screen === 'title' && !revealed) revealTitle();
      else if (screen === 'title') startGame();
      else if (screen === 'clear') nextLevel();
      else if (screen === 'over') retry();
    }
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });

  function applyHeldKeys(dt) {
    if (screen !== 'playing' || paused) return;
    var rot = 2.6 * dt;
    if (keys.ArrowLeft) engine.shooter.angle -= rot;
    if (keys.ArrowRight) engine.shooter.angle += rot;
    if (keys.ArrowUp) engine.shooter.angle -= rot;
    if (keys.ArrowDown) engine.shooter.angle += rot;
  }

  // -------------------------------------------------------------- screens ---
  var screen = 'title'; // 'title' | 'playing' | 'clear' | 'over'
  var paused = false;
  var revealed = false;
  var best = 0;
  try { best = parseInt(localStorage.getItem('zum-best') || '0', 10) || 0; } catch (e) { /* no-op */ }
  var shownScore = 0;
  var overlayToken = 0;

  var $ = function (id) { return document.getElementById(id); };
  var hudScore = $('hud-score'), hudBest = $('hud-best'),
      hudLevel = $('hud-level'), hudChain = $('hud-chain');
  var overlayTitle = $('overlay-title'), overlayClear = $('overlay-clear'),
      overlayOver = $('overlay-over'), overlayPause = $('overlay-pause');
  var reveal = $('splash-reveal'), revealHint = $('reveal-hint');

  function saveBest() {
    if (engine.score > best) {
      best = engine.score;
      try { localStorage.setItem('zum-best', String(best)); } catch (e) { /* no-op */ }
    }
  }

  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }

  function revealTitle() {
    if (revealed) return;
    revealed = true;
    reveal.classList.add('show');
    revealHint.classList.add('hidden');
    audio.unlock();
    audio.click();
  }

  function startGame() {
    audio.unlock();
    audio.click();
    hide(overlayTitle);
    screen = 'playing';
    audio.startMusic();
  }

  function nextLevel() {
    audio.click();
    hide(overlayClear);
    engine.nextLevel();
    screen = 'playing';
  }

  function retry() {
    audio.click();
    hide(overlayOver);
    engine = new ZumaEngine({ seed: (Date.now() % 100000) + 1 });
    shownScore = 0;
    particles.length = 0;
    floaters.length = 0;
    screen = 'playing';
    audio.startMusic();
  }

  $('btn-start').addEventListener('click', function () {
    if (!revealed) { revealTitle(); return; }
    startGame();
  });
  $('btn-next').addEventListener('click', nextLevel);
  $('btn-retry').addEventListener('click', retry);
  $('btn-restart').addEventListener('click', function () {
    audio.unlock();
    audio.click();
    if (screen === 'title') { if (!revealed) revealTitle(); return; }
    hide(overlayClear); hide(overlayOver);
    engine = new ZumaEngine({ seed: (Date.now() % 100000) + 1 });
    shownScore = 0;
    particles.length = 0;
    floaters.length = 0;
    screen = 'playing';
    audio.startMusic();
  });

  var musicOn = true, sfxOn = true;
  $('btn-music').addEventListener('click', function () {
    audio.unlock();
    musicOn = !musicOn;
    audio.setMusicOn(musicOn);
    if (musicOn && screen === 'playing' && !paused) audio.startMusic();
    this.textContent = 'MUSIC: ' + (musicOn ? 'ON' : 'OFF');
  });
  $('btn-sfx').addEventListener('click', function () {
    audio.unlock();
    sfxOn = !sfxOn;
    audio.setSfxOn(sfxOn);
    this.textContent = 'SFX: ' + (sfxOn ? 'ON' : 'OFF');
    audio.click();
  });

  overlayTitle.addEventListener('pointerdown', function () {
    audio.unlock();
    if (!revealed) revealTitle();
  });

  // -------------------------------------------------------------- events ---
  function handleEvents() {
    var evs = engine.drainEvents();
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      if (ev.type === 'level') {
        theme = THEMES[ev.theme % THEMES.length];
        buildDeco();
        document.body.setAttribute('data-theme', String(ev.theme % THEMES.length));
      } else if (ev.type === 'fire') {
        audio.shoot();
        recoil = 1;
        vibrate(8);
      } else if (ev.type === 'stick') {
        audio.stick();
        spawnSparkles(ev.x, ev.y, 4);
      } else if (ev.type === 'match') {
        audio.match(ev.combo, ev.count);
        for (var j = 0; j < ev.positions.length; j++) {
          var pos = ev.positions[j];
          spawnShards(pos.x, pos.y, ev.color, 7);
          spawnSparkles(pos.x, pos.y, 3);
        }
        addFloater(ev.x, ev.y - 18, '+' + ev.points, '#ffffff', ev.combo >= 2);
        if (ev.combo >= 2) {
          banner = { text: 'COMBO x' + ev.combo, sub: '+' + ev.points + ' POINTS', life: 1.1 };
          shake = Math.min(shake + 3 + ev.combo * 2, 13);
          vibrate(20 + ev.combo * 15);
        } else {
          shake = Math.min(shake + 2, 8);
        }
      } else if (ev.type === 'swap') {
        audio.swap();
      } else if (ev.type === 'clear') {
        if (demoActive) {
          // attract demo: roll on to the next level (restart from 1 once the
          // chain gets fast); no overlay, sfx, fireworks or best-score writes
          if (engine.level < 4) engine.nextLevel();
          else demoRestart();
          continue;
        }
        saveBest();
        audio.clear();
        // Capture now: `ev` is loop-scoped and the overlay closes over it.
        var clearBonus = ev.bonus;
        var distBonus = ev.distBonus || 0;
        banner = {
          text: 'LEVEL CLEAR!',
          sub: '+' + (clearBonus + distBonus) + ' BONUS',
          life: 1.6
        };
        shake = 8;
        vibrate([30, 40, 30, 40, 60]);
        var token = ++overlayToken;
        // fireworks, then the overlay
        var fw = setInterval(function () {
          if (token !== overlayToken) { clearInterval(fw); return; }
          spawnShards(60 + Math.random() * 360, 120 + Math.random() * 380,
            Math.floor(Math.random() * ZumaEngine.COLORS.length), 14);
          spawnSparkles(60 + Math.random() * 360, 120 + Math.random() * 380, 8);
        }, 160);
        setTimeout(function () {
          if (token !== overlayToken) return;
          clearInterval(fw);
          $('clear-stats').innerHTML =
            'SCORE ' + engine.score + ' &nbsp;·&nbsp; BEST COMBO x' +
            engine.stats.bestCombo + '<br>SHOTS ' + engine.stats.shots +
            ' &nbsp;·&nbsp; ACCURACY ' +
            (engine.stats.shots ? Math.round(100 * engine.stats.hits / engine.stats.shots) : 0) +
            '%' + '<br>LEVEL BONUS +' + clearBonus +
            ' &nbsp;·&nbsp; DISTANCE BONUS +' + distBonus;
          show(overlayClear);
          screen = 'clear';
        }, 1500);
      } else if (ev.type === 'over') {
        if (demoActive) {
          // attract demo: silent restart — no game-over flow at all
          demoRestart();
          continue;
        }
        saveBest();
        audio.over();
        audio.stopMusic();
        shake = 12;
        vibrate([60, 60, 120]);
        var token2 = ++overlayToken;
        banner = { text: 'THE CHAIN REACHED THE HOLE', sub: '', life: 1.4 };
        setTimeout(function () {
          if (token2 !== overlayToken) return;
          $('over-stats').innerHTML =
            'SCORE ' + engine.score + ' &nbsp;·&nbsp; BEST ' + best +
            '<br>LEVEL ' + engine.level + ' &nbsp;·&nbsp; BEST COMBO x' +
            engine.stats.bestCombo;
          show(overlayOver);
          screen = 'over';
          if (window.HighScores) HighScores.check('zum', engine.score);
        }, 1200);
      }
    }
  }

  // ------------------------------------------------------------- attract ---
  // Sequential screens: title (own overlay) → scores → rules → demo, looping.
  // During the 'demo' screen a fresh engine plays as a normal 'playing'
  // session; every game-over/clear side effect is suppressed while
  // demoActive is set.
  var demoActive = false;
  var offAttract = null;
  var attractLive = false;
  var demoFireT = 0;

  function demoRestart() {
    overlayToken++; // cancel any scheduled overlay timers
    engine = new ZumaEngine({ seed: (Date.now() % 100000) + 1 });
    shownScore = 0;
    particles.length = 0;
    floaters.length = 0;
    screen = 'playing';
  }

  function demoThink(dt) {
    try {
      if (!demoActive || screen !== 'playing') return;
      if (engine.state !== 'playing') return;
      demoFireT -= dt;
      if (demoFireT > 0) return;
      if (engine.cooldown > 0 || engine.projectiles.length >= 2) return;

      var ms = engine.marbles;
      if (!ms.length) return;

      // Same-colored marble closest to the hole: most urgent, and near-head
      // matches pop fastest through cascades.
      function nearestOf(color) {
        var bestM = null;
        for (var i = 0; i < ms.length; i++) {
          if (ms[i].color !== color) continue;
          if (!bestM || ms[i].dist > bestM.dist) bestM = ms[i];
        }
        return bestM;
      }

      var target = nearestOf(engine.queue.current);
      if (!target) {
        // Current color is not on the board: swap to the next orb if that
        // one is, otherwise slow the chain with a head shot.
        if (nearestOf(engine.queue.next)) {
          engine.swap();
          demoFireT = 0.4 + Math.random() * 0.3;
          return;
        }
        target = ms[ms.length - 1]; // head
      }

      var p = engine.path.pointAt(target.dist);
      engine.aimAt(p.x, p.y);
      engine.fire();
      demoFireT = 0.28 + Math.random() * 0.4; // human-ish rhythm
    } catch (e) {
      /* the demo must never break the page */
    }
  }

  function demoStart() {
    if (demoActive) return;
    demoActive = true;
    demoRestart(); // fresh engine, screen = 'playing'
    hide(overlayTitle);
  }

  // `reveal` is only true for the first input that ends attract — that gesture
  // lands the player on the INSERT COIN state, like a tap would.
  function demoStop(reveal) {
    demoActive = false;
    overlayToken++; // cancel any scheduled overlay timers
    engine = new ZumaEngine({ seed: (Date.now() % 100000) + 1 });
    shownScore = 0;
    particles.length = 0;
    floaters.length = 0;
    screen = 'title';
    hide(overlayClear); hide(overlayOver); hide(overlayPause);
    show(overlayTitle);
    if (reveal) revealTitle();
    lastTime = performance.now();
  }

  function onAttractScreen(name) {
    if (name === 'demo') demoStart();
    else if (name === 'title') demoStop(false);
    else hide(overlayTitle); // scores/rules: hosted screen covers the stage
  }

  function startAttract() {
    if (attractLive || !window.HighScores) return;
    attractLive = true;
    HighScores.attract('zum', {
      rules: [
        'DRAG to aim · RELEASE to fire',
        'Match 3 or more same-colored orbs to pop them',
        'Cascades score COMBO multipliers',
        'Never let the chain reach the hole!',
        'Tap the NEXT orb (or press S) to swap colors',
      ],
      tagline: 'ARCADE MARBLE BLASTER',
      prompt: 'INSERT COIN',
      ownTitle: true,
      host: '#stage', // attract screens draw inside the game stage, not the viewport
      onScreen: onAttractScreen,
    });
    offAttract = HighScores.onFirstInput(endAttract);
  }

  function endAttract() {
    if (!attractLive) return;
    attractLive = false;
    HighScores.attractStop();
    if (offAttract) { offAttract(); offAttract = null; }
    demoStop(true);
  }

  // --------------------------------------------------------------- pause ---
  function setPaused(p) {
    if (demoActive) return; // attract demo never pauses (and never shows the pause screen)
    if (p === paused) return;
    paused = p;
    if (paused) {
      show(overlayPause);
      aiming = false;
      if (audio.ctx && audio.ctx.state === 'running') audio.ctx.suspend();
    } else {
      hide(overlayPause);
      if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
      lastTime = performance.now();
    }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) setPaused(true);
  });
  window.addEventListener('blur', function () { setPaused(true); });
  window.addEventListener('focus', function () {
    if (!document.hidden) setPaused(false);
  });

  // ----------------------------------------------------------------- HUD ---
  function updateHud(dt) {
    shownScore += (engine.score - shownScore) * Math.min(1, dt * 10);
    if (Math.abs(engine.score - shownScore) < 1) shownScore = engine.score;
    hudScore.textContent = Math.round(shownScore);
    hudBest.textContent = demoActive ? best : Math.max(best, engine.score);
    hudLevel.textContent = engine.level;
    hudChain.textContent = engine.remaining();
  }

  // ---------------------------------------------------------------- loop ---
  var lastTime = performance.now();
  var elapsed = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    if (paused) return;
    elapsed += dt;

    applyHeldKeys(dt);
    if (screen === 'playing') {
      if (demoActive) demoThink(dt);
      engine.update(dt);
      handleEvents();
      audio.setDanger(engine.danger); // music quickens near the hole
    } else {
      audio.setDanger(0);
    }
    updateFx(dt);
    updateHud(dt);

    ctx.save();
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    drawBackground(elapsed);
    drawPath();
    drawHole(elapsed);
    drawMarbles(elapsed);
    drawShooter(elapsed);
    drawTray(elapsed);
    drawFx();
    drawVignette();
    ctx.restore();
  }

  // ---------------------------------------------------------------- init ---
  buildSprites();
  buildDeco();
  resize();
  requestAnimationFrame(frame);
  startAttract();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
