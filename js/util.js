/* Shared maths and formatting helpers. */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});

  var TAU = Math.PI * 2;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /* Frame-rate independent smoothing factor. */
  function damp(rate, dt) {
    return 1 - Math.exp(-rate * dt);
  }

  function wrapAngle(a) {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
  }

  function lerpAngle(a, b, t) {
    return a + wrapAngle(b - a) * t;
  }

  function mod(n, m) {
    return ((n % m) + m) % m;
  }

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function formatTime(seconds) {
    if (seconds === null || seconds === undefined || !isFinite(seconds)) return "–:––.–––";
    var ms = Math.max(0, Math.round(seconds * 1000));
    var m = Math.floor(ms / 60000);
    var s = Math.floor((ms % 60000) / 1000);
    var r = ms % 1000;
    return m + ":" + (s < 10 ? "0" : "") + s + "." + (r < 100 ? "0" : "") + (r < 10 ? "0" : "") + r;
  }

  function formatDelta(seconds) {
    var sign = seconds < 0 ? "−" : "+";
    return sign + Math.abs(seconds).toFixed(2);
  }

  ES.util = {
    TAU: TAU,
    clamp: clamp,
    lerp: lerp,
    damp: damp,
    wrapAngle: wrapAngle,
    lerpAngle: lerpAngle,
    mod: mod,
    rng: rng,
    formatTime: formatTime,
    formatDelta: formatDelta
  };
})(typeof window !== "undefined" ? window : globalThis);
