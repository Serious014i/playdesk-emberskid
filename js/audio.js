/* Every sound is synthesised here; the bundle ships no audio files. */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var ctx = null;
  var master = null;
  var sfx = null;
  var musicBus = null;
  var engine = null;
  var skid = null;
  var turbo = null;
  var noise = null;
  var muted = false;
  var ducked = false;
  var musicOn = true;
  var nextBeat = 0;
  var beat = 0;

  function noiseBuffer() {
    var length = ctx.sampleRate * 2;
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    var random = U.rng(7);
    for (var i = 0; i < length; i++) data[i] = random() * 2 - 1;
    return buffer;
  }

  function loopNoise(type, frequency, q) {
    var source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    var filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    var gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(sfx);
    source.start();
    return { filter: filter, gain: gain };
  }

  function buildEngine() {
    var low = ctx.createOscillator();
    low.type = "sawtooth";
    var mid = ctx.createOscillator();
    mid.type = "square";
    var midGain = ctx.createGain();
    midGain.gain.value = 0.35;
    var filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 400;
    filter.Q.value = 2;
    var gain = ctx.createGain();
    gain.gain.value = 0;
    low.connect(filter);
    mid.connect(midGain);
    midGain.connect(filter);
    filter.connect(gain);
    gain.connect(sfx);
    low.start();
    mid.start();
    return { low: low, mid: mid, filter: filter, gain: gain };
  }

  /* Must first run inside a user gesture. */
  function unlock() {
    if (!ctx) {
      var Context = root.AudioContext || root.webkitAudioContext;
      if (!Context) return;
      try {
        ctx = new Context();
      } catch (err) {
        ctx = null;
        return;
      }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      var limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.ratio.value = 6;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      sfx = ctx.createGain();
      sfx.connect(master);
      musicBus = ctx.createGain();
      musicBus.gain.value = musicOn ? 0.5 : 0;
      musicBus.connect(master);
      noise = noiseBuffer();
      engine = buildEngine();
      skid = loopNoise("bandpass", 900, 1.6);
      turbo = loopNoise("bandpass", 1600, 0.7);
      nextBeat = ctx.currentTime + 0.1;
    }
    if (ctx.state === "suspended" && !ducked) ctx.resume().catch(function () {});
  }

  function level() {
    if (!ctx) return;
    master.gain.setTargetAtTime(muted || ducked ? 0 : 0.8, ctx.currentTime, 0.03);
  }

  function setMuted(value) {
    muted = value;
    level();
  }

  /* Silences and stops the clock while hidden or during an ad. */
  function setDucked(value) {
    ducked = value;
    if (!ctx) return;
    level();
    if (value) ctx.suspend().catch(function () {});
    else {
      ctx.resume().catch(function () {});
      nextBeat = Math.max(nextBeat, ctx.currentTime + 0.05);
    }
  }

  function setMusic(value) {
    musicOn = value;
    if (ctx) musicBus.gain.setTargetAtTime(value ? 0.5 : 0, ctx.currentTime, 0.1);
  }

  function tone(freq, at, length, volume, type, bus, slideTo) {
    var osc = ctx.createOscillator();
    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain);
    gain.connect(bus || sfx);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  function burst(at, length, volume, frequency, type, bus) {
    var source = ctx.createBufferSource();
    source.buffer = noise;
    var filter = ctx.createBiquadFilter();
    filter.type = type || "lowpass";
    filter.frequency.value = frequency;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(bus || sfx);
    source.start(at, Math.random());
    source.stop(at + length + 0.02);
  }

  var SOUNDS = {
    click: function (t) {
      tone(520, t, 0.07, 0.16, "triangle");
    },
    count: function (t) {
      tone(392, t, 0.16, 0.28, "square");
    },
    go: function (t) {
      tone(784, t, 0.42, 0.3, "square");
      tone(1176, t, 0.42, 0.14, "triangle");
    },
    gate: function (t) {
      tone(880, t, 0.09, 0.07, "sine");
    },
    good: function (t) {
      tone(740, t, 0.1, 0.16, "triangle");
      tone(1110, t + 0.08, 0.16, 0.16, "triangle");
    },
    bad: function (t) {
      tone(330, t, 0.18, 0.15, "triangle", null, 247);
    },
    chain: function (t, n) {
      tone(440 * Math.pow(1.1225, n * 2), t, 0.16, 0.18, "triangle");
    },
    bank: function (t) {
      tone(660, t, 0.09, 0.14, "triangle");
      tone(990, t + 0.06, 0.14, 0.12, "triangle");
    },
    crash: function (t, force) {
      var v = U.clamp(force / 16, 0.2, 1);
      burst(t, 0.28, 0.7 * v, 420);
      tone(110, t, 0.2, 0.5 * v, "sine", null, 45);
    },
    alert: function (t) {
      tone(233, t, 0.16, 0.24, "square");
      tone(233, t + 0.22, 0.16, 0.24, "square");
    },
    ignite: function (t) {
      burst(t, 0.35, 0.4, 900, "bandpass");
      tone(90, t, 0.3, 0.4, "sine", null, 180);
    },
    lap: function (t) {
      [523, 659, 784].forEach(function (f, i) {
        tone(f, t + i * 0.07, 0.24, 0.17, "triangle");
      });
    },
    record: function (t) {
      [523, 659, 784, 1047, 1319].forEach(function (f, i) {
        tone(f, t + i * 0.07, 0.34, 0.18, "triangle");
      });
    },
    medal: function (t, rank) {
      var root = 392;
      [1, 1.25, 1.5, 2].slice(0, rank + 1).forEach(function (m, i) {
        tone(root * m, t + i * 0.12, 0.6, 0.2, "triangle");
        tone(root * m * 2, t + i * 0.12, 0.5, 0.07, "sine");
      });
    },
    none: function (t) {
      tone(330, t, 0.26, 0.17, "triangle", null, 294);
      tone(262, t + 0.22, 0.4, 0.17, "triangle", null, 220);
    }
  };

  function play(name, value) {
    if (!ctx || muted || ducked || ctx.state !== "running") return;
    SOUNDS[name](ctx.currentTime + 0.005, value);
  }

  /* A slow minor-key bass and hat pattern, scheduled a little ahead. */
  var BASS = [55, 55, 65.41, 55, 49, 49, 41.2, 49];
  var LEAD = [220, 0, 261.63, 0, 329.63, 293.66, 0, 246.94];

  function runMusic(intensity) {
    var step = 60 / 104 / 2;
    if (nextBeat < ctx.currentTime - 0.5) nextBeat = ctx.currentTime + 0.05;
    while (nextBeat < ctx.currentTime + 0.18) {
      var bar = Math.floor(beat / 8);
      var note = BASS[bar % 8];
      if (beat % 8 === 0 || beat % 8 === 3 || beat % 8 === 6) tone(note, nextBeat, 0.3, 0.42, "triangle", musicBus);
      if (beat % 4 === 0 && intensity > 0.2) burst(nextBeat, 0.07, 0.3, 160, "lowpass", musicBus);
      if (beat % 2 === 1) burst(nextBeat, 0.035, 0.07 + intensity * 0.05, 7000, "highpass", musicBus);
      var lead = LEAD[(beat + bar * 3) % 8];
      if (lead && bar % 4 > 1) tone(lead, nextBeat, 0.42, 0.055, "sine", musicBus);
      nextBeat += step;
      beat++;
    }
  }

  /* Called once per frame with the current car, or null in menus. */
  function update(car, throttle, volume) {
    if (!ctx || ctx.state !== "running") return;
    var t = ctx.currentTime;
    if (musicOn && !muted) runMusic(car ? U.clamp(car.speed / 40, 0, 1) : 0);
    if (!car) {
      engine.gain.gain.setTargetAtTime(0, t, 0.08);
      skid.gain.gain.setTargetAtTime(0, t, 0.05);
      turbo.gain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }
    var gears = [0, 11, 19, 28, 38, 60];
    var g = 1;
    while (g < 5 && car.speed > gears[g]) g++;
    var rev = (car.speed - gears[g - 1]) / (gears[g] - gears[g - 1]);
    var base = 46 + rev * 48 + g * 7 + (car.boosting ? 14 : 0) + (car.sliding ? 9 : 0);
    engine.low.frequency.setTargetAtTime(base, t, 0.04);
    engine.mid.frequency.setTargetAtTime(base * 1.505, t, 0.04);
    engine.filter.frequency.setTargetAtTime(260 + rev * 420 + throttle * 380, t, 0.05);
    engine.gain.gain.setTargetAtTime((0.085 + throttle * 0.075) * volume, t, 0.05);

    var slide = car.sliding ? U.clamp((Math.abs(car.slip) - 0.15) * 1.5, 0, 1) * U.clamp(car.speed / 24, 0, 1) : 0;
    if (car.offTrack) slide = U.clamp(car.speed / 30, 0, 0.7);
    skid.filter.frequency.setTargetAtTime(car.offTrack ? 260 : 760 + car.speed * 12, t, 0.05);
    skid.gain.gain.setTargetAtTime(slide * 0.26 * volume, t, 0.04);
    turbo.filter.frequency.setTargetAtTime(1100 + car.speed * 26, t, 0.05);
    turbo.gain.gain.setTargetAtTime(car.boosting ? 0.2 * volume : 0, t, 0.06);
  }

  ES.audio = {
    unlock: unlock,
    play: play,
    update: update,
    setMuted: setMuted,
    setDucked: setDucked,
    setMusic: setMusic
  };
})(window);
