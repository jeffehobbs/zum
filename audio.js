/*
 * ZUM - synthesized sound effects + music (Web Audio, no assets).
 * UMD: browser global ZumaAudio / Node module.
 *
 * Everything is generated: marble pops, chain-reaction fanfares, the
 * shooter, plus a mellow loop for gameplay that quickens as the lead orb
 * closes on the hole (setDanger drives the tempo). The AudioContext
 * is created lazily on the first user gesture (unlock()).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ZumaAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SEMI = function (n) { return 440 * Math.pow(2, n / 12); }; // n semitones from A4

  function ZumaAudio() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.musicOn = true;
    this.sfxOn = true;
    this._timer = null;
    this._step = 0;
    this._nextTime = 0;
    this._tempo = 100;
    this._baseTempo = 100;
  }

  ZumaAudio.prototype.unlock = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    var AC = (typeof window !== 'undefined') &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    this.ctx = new AC();
    var comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    comp.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(comp);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.9;
    this.sfxGain.connect(this.master);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicOn ? 0.22 : 0;
    this.musicGain.connect(this.master);
  };

  ZumaAudio.prototype.setMusicOn = function (on) {
    this.musicOn = on;
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.05);
    }
  };

  ZumaAudio.prototype.setSfxOn = function (on) { this.sfxOn = on; };

  // --- tiny synth helpers -------------------------------------------------
  ZumaAudio.prototype._tone = function (o) {
    if (!this.ctx) return;
    var t = o.at || this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.slide) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.slide), t + o.dur);
    }
    var g = this.ctx.createGain();
    var vol = o.vol || 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g);
    g.connect(o.dest || this.sfxGain);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  };

  ZumaAudio.prototype._noise = function (o) {
    if (!this.ctx) return;
    var t = o.at || this.ctx.currentTime;
    var dur = o.dur || 0.08;
    var len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = this.ctx.createBufferSource();
    src.buffer = buf;
    var filter = this.ctx.createBiquadFilter();
    filter.type = o.filter || 'bandpass';
    filter.frequency.value = o.freq || 2000;
    filter.Q.value = o.q || 1;
    var g = this.ctx.createGain();
    g.gain.setValueAtTime(o.vol || 0.15, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter); filter.connect(g); g.connect(o.dest || this.sfxGain);
    src.start(t);
  };

  // --- sound effects -------------------------------------------------------
  ZumaAudio.prototype.shoot = function () {
    if (!this.ctx || !this.sfxOn) return;
    var t = this.ctx.currentTime;
    this._tone({ freq: 900, slide: 240, dur: 0.14, type: 'square', vol: 0.14, at: t });
    this._noise({ freq: 3200, dur: 0.06, vol: 0.08, at: t });
  };

  ZumaAudio.prototype.stick = function () {
    if (!this.ctx || !this.sfxOn) return;
    var t = this.ctx.currentTime;
    this._noise({ freq: 1800, dur: 0.05, vol: 0.16, q: 2, at: t });
    this._tone({ freq: 190, slide: 120, dur: 0.07, type: 'sine', vol: 0.22, at: t });
  };

  // Popping a run: bright arpeggio that rises with the combo level.
  ZumaAudio.prototype.match = function (combo, count) {
    if (!this.ctx || !this.sfxOn) return;
    var t = this.ctx.currentTime;
    var lift = Math.min(combo - 1, 6) * 3; // semitones per combo step
    var notes = [0, 4, 7, 12, 16, 19];
    var n = Math.min(2 + Math.min(count, 6), notes.length);
    for (var i = 0; i < n; i++) {
      this._tone({
        freq: SEMI(-19 + lift + notes[i]), // C5 base
        dur: 0.16, type: 'triangle', vol: 0.22, at: t + i * 0.055
      });
    }
    this._noise({ freq: 5200, dur: 0.12, vol: 0.06, at: t });
    if (combo >= 2) {
      this._tone({
        freq: SEMI(-7 + lift), dur: 0.3, type: 'square', vol: 0.1, at: t + n * 0.055
      });
    }
  };

  ZumaAudio.prototype.swap = function () {
    if (!this.ctx || !this.sfxOn) return;
    var t = this.ctx.currentTime;
    this._tone({ freq: 660, slide: 990, dur: 0.07, type: 'square', vol: 0.1, at: t });
  };

  ZumaAudio.prototype.click = function () {
    if (!this.ctx || !this.sfxOn) return;
    this._tone({ freq: 1250, dur: 0.035, type: 'square', vol: 0.08 });
  };

  // Level clear: rising major fanfare.
  ZumaAudio.prototype.clear = function () {
    if (!this.ctx || !this.sfxOn) return;
    var t = this.ctx.currentTime;
    var seq = [-12, -8, -5, 0, 4, 7, 12, 16, 19];
    for (var i = 0; i < seq.length; i++) {
      this._tone({
        freq: SEMI(seq[i]), dur: 0.22, type: 'square', vol: 0.14, at: t + i * 0.09
      });
      this._tone({
        freq: SEMI(seq[i] - 12), dur: 0.22, type: 'triangle', vol: 0.12, at: t + i * 0.09
      });
    }
    this._noise({ freq: 6000, dur: 0.5, vol: 0.05, at: t + seq.length * 0.09 });
  };

  // Game over: descending wail + rumble.
  ZumaAudio.prototype.over = function () {
    if (!this.ctx || !this.sfxOn) return;
    var t = this.ctx.currentTime;
    this._tone({ freq: 440, slide: 110, dur: 0.9, type: 'sawtooth', vol: 0.16, at: t });
    this._tone({ freq: 330, slide: 82, dur: 0.9, type: 'square', vol: 0.1, at: t + 0.05 });
    this._noise({ freq: 300, dur: 0.8, vol: 0.12, filter: 'lowpass', at: t });
  };

  // --- music: 100 BPM mellow loop -----------------------------------------
  // 4-bar loop: Am - F - C - G. Soft sine bass pulse on half notes, gentle
  // quarter-note lead, sparse hat. (Bass rest sentinel is -40; 0 is a note.)
  var BASS = [
    // A minor bar: root, then octave, half notes
    -33, -40, -40, -40, -40, -40, -40, -40, -21, -40, -40, -40, -40, -40, -40, -40,
    // F major bar
    -39, -40, -40, -40, -40, -40, -40, -40, -27, -40, -40, -40, -40, -40, -40, -40,
    // C major bar
    -36, -40, -40, -40, -40, -40, -40, -40, -24, -40, -40, -40, -40, -40, -40, -40,
    // G major bar
    -31, -40, -40, -40, -40, -40, -40, -40, -19, -40, -40, -40, -40, -40, -40, -40
  ];
  var LEAD = [
    // one gentle quarter-note line per chord, legato
    12, 0, 0, 0, 15, 0, 0, 0, 10, 0, 0, 0, 8, 0, 0, 0,
    8, 0, 0, 0, 12, 0, 0, 0, 15, 0, 0, 0, 17, 0, 0, 0,
    7, 0, 0, 0, 10, 0, 0, 0, 12, 0, 0, 0, 15, 0, 0, 0,
    5, 0, 0, 0, 7, 0, 0, 0, 10, 0, 0, 0, 12, 0, 0, 0
  ];

  ZumaAudio.prototype.startMusic = function () {
    if (!this.ctx || this._timer) return;
    var self = this;
    this._step = 0;
    this._nextTime = this.ctx.currentTime + 0.1;
    this._timer = setInterval(function () { self._schedule(); }, 90);
  };

  ZumaAudio.prototype.stopMusic = function () {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  };

  ZumaAudio.prototype._schedule = function () {
    if (!this.ctx) return;
    var stepDur = 60 / this._tempo / 4; // 16th note
    while (this._nextTime < this.ctx.currentTime + 0.25) {
      var s = this._step % 64;
      var t = this._nextTime;
      var b = BASS[s], l = LEAD[s];
      if (b > -40) {
        this._tone({
          freq: SEMI(b), dur: stepDur * 3.6, type: 'sine',
          vol: 0.3, at: t, dest: this.musicGain
        });
      }
      if (l > 0) {
        this._tone({
          freq: SEMI(l), dur: stepDur * 2.4, type: 'triangle',
          vol: 0.1, at: t, dest: this.musicGain
        });
      }
      if (s % 8 === 4) {
        this._noise({ freq: 7000, dur: 0.025, vol: 0.028, at: t, dest: this.musicGain });
      }
      this._nextTime += stepDur;
      this._step++;
    }
  };

  ZumaAudio.prototype.setTempo = function (bpm) { this._tempo = bpm; };

  // Danger (0..1, from the engine's head-vs-hole tension) lifts the tempo
  // from the mellow base up to a hurried pulse: 100 -> 150 BPM.
  ZumaAudio.prototype.setDanger = function (d) {
    d = Math.max(0, Math.min(1, d || 0));
    this._tempo = this._baseTempo + 50 * d;
  };

  return ZumaAudio;
});