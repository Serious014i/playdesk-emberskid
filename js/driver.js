/*
 * Autopilot for the title screen and the victory roll. It drives through the
 * same inputs a player has: digital steering, throttle, brake and turbo.
 */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;
  var P = ES.physics;

  var DEFAULTS = {
    look: 0.81,
    lookBase: 5,
    corner: 1.6,
    braking: 14,
    deadzone: 0.045,
    turboStraight: 28,
    every: 2,
    lineScale: 0.7
  };

  function Driver(track, options) {
    this.track = track;
    this.o = {};
    for (var k in DEFAULTS) this.o[k] = options && options[k] !== undefined ? options[k] : DEFAULTS[k];
    this.tick = 0;
    this.out = { steer: 0, throttle: 1, brake: 0, turbo: false };
    var n = track.n;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      this.x[i] = track.x[i] + track.nx[i] * track.line[i] * this.o.lineScale;
      this.y[i] = track.y[i] + track.ny[i] * track.line[i] * this.o.lineScale;
    }
    this.limit = this.speedLimits();
  }

  /* Corner speed from curvature, then a backwards pass for braking distance. */
  Driver.prototype.speedLimits = function () {
    var n = this.track.n;
    var curv = ES.tracks.curvatureOf(this.x, this.y, 4);
    var grip = P.TUNE.grip * this.track.grip * this.o.corner;
    var v = new Float64Array(n);
    var i;
    for (i = 0; i < n; i++) v[i] = Math.min(80, Math.sqrt(grip / Math.max(0.0005, Math.abs(curv[i]))));
    for (var k = 2 * n - 1; k >= 0; k--) {
      i = k % n;
      var j = (i + 1) % n;
      v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * this.o.braking * this.track.step));
    }
    this.curv = curv;
    return v;
  };

  Driver.prototype.drive = function (race) {
    if (this.tick++ % this.o.every !== 0) return this.out;
    var track = this.track;
    var car = race.car;
    var n = track.n;
    var ahead = this.o.lookBase + car.speed * this.o.look;
    var t = (race.index + Math.round(ahead / track.step)) % n;
    var want = Math.atan2(this.y[t] - car.y, this.x[t] - car.x);
    /* Aim the direction of travel, not the nose, and damp with yaw rate. */
    var travel = car.speed > 6 ? Math.atan2(car.vy, car.vx) : car.h;
    var error = U.wrapAngle(want - travel) - U.wrapAngle(car.h - travel) * 0.35 - car.w * 0.07;

    this.out.steer = Math.abs(error) < this.o.deadzone ? 0 : error > 0 ? 1 : -1;

    var here = this.limit[(race.index + 1) % n];
    var over = car.speed - here;
    this.out.brake = over > 1.6 ? 1 : 0;
    this.out.throttle = over > 0.4 ? 0 : 1;

    var straight = 0;
    while (straight < 40 && this.limit[(race.index + straight) % n] > car.speed + 3) straight++;
    var run = straight * track.step;
    if (this.out.turbo) this.out.turbo = car.turbo > 0 && run > 8 && !race.surface.off;
    else this.out.turbo = car.turbo > 0.25 && run > this.o.turboStraight && Math.abs(car.slip) < 0.3;
    return this.out;
  };

  ES.Driver = Driver;
})(typeof window !== "undefined" ? window : globalThis);
