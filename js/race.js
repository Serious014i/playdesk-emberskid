/*
 * Race rules on top of the car: ordered gates, laps, sectors, wrong-way and
 * shortcut detection, drift chains, ghost recording and medals.
 * Emits plain event objects that the presentation layer drains every frame.
 */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;
  var P = ES.physics;

  var LAPS = 3;
  var COUNTDOWN = 3;
  var GRID_BACK = 32;
  var REC_EVERY = 6;
  var REC_DT = REC_EVERY * P.DT;
  var CHAIN_HOLD = 0.9;
  var MISS_GRACE = 0.4;
  var MISS_RETURN = 2.6;

  function medalFor(medals, time) {
    if (time === null || time === undefined) return 0;
    if (time <= medals[2]) return 3;
    if (time <= medals[1]) return 2;
    if (time <= medals[0]) return 1;
    return 0;
  }

  function Race(track, options) {
    options = options || {};
    this.track = track;
    this.laps = options.laps || LAPS;
    this.car = P.createCar();
    this.bestGates = options.bestGates || null;
    this.bestLap = options.bestLap || null;
    this.idle = { steer: 0, throttle: 0, brake: 0, turbo: false };
    this.surface = { off: false, grip: track.grip };
    this.events = [];
    this.lapTimes = [];
    this.lapSectors = [];
    this.runBest = null;
    this.driftTotal = 0;
    this.driftBest = 0;
    this.time = 0;
    this.setGrid(options.startTurbo === undefined ? 0.3 : options.startTurbo);
  }

  Race.prototype.emit = function (type, data) {
    var e = data || {};
    e.type = type;
    this.events.push(e);
  };

  Race.prototype.drain = function () {
    if (!this.events.length) return this.events;
    var out = this.events;
    this.events = [];
    return out;
  };

  Race.prototype.setGrid = function (turbo) {
    var t = this.track;
    var i = U.mod(-Math.round(GRID_BACK / t.step), t.n);
    P.place(this.car, t.x[i], t.y[i], Math.atan2(t.ty[i], t.tx[i]), 0);
    this.car.turbo = turbo;
    this.index = i;
    this.along = 0;
    this.side = 0;
    this.nextGate = 0;
    this.lastGate = -1;
    this.phase = "countdown";
    this.count = COUNTDOWN;
    this.lap = 0;
    this.lapTime = 0;
    this.gateTimes = [];
    this.recording = [];
    this.recTick = 0;
    this.wrongFor = 0;
    this.wrongWay = false;
    this.missFor = 0;
    this.missed = false;
    this.stuckFor = 0;
    this.chain = { active: false, score: 0, time: 0, idle: 0, mult: 1 };
  };

  /* Adds flying laps after the run has finished. */
  Race.prototype.extend = function (extra) {
    this.laps += extra;
    this.setGrid(1);
    this.lap = this.lapTimes.length;
  };

  Race.prototype.step = function (input) {
    var dt = P.DT;
    this.time += dt;
    if (this.phase === "countdown") {
      var before = Math.ceil(this.count);
      this.count -= dt;
      var after = Math.ceil(this.count);
      if (after < before && after > 0) this.emit("count", { n: after });
      if (this.count <= 0) {
        this.phase = "racing";
        this.emit("go");
      }
      return;
    }

    var car = this.car;
    var track = this.track;
    var finished = this.phase === "finished";
    var ox = car.x;
    var oy = car.y;

    P.step(car, input || this.idle, this.surface, this.chain.mult - 1);
    this.follow();
    if (!finished) {
      if (this.lap > this.lapTimes.length) {
        this.lapTime += dt;
        if (++this.recTick % REC_EVERY === 0) {
          this.recording.push(car.x, car.y, car.h);
        }
      }
      this.checkGate(ox, oy);
      if (this.phase === "finished") return;
      this.checkConduct(dt);
      this.checkStuck(dt, input);
      this.updateChain(dt);
    }
  };

  /* Keeps the centreline index, off-track flag and barrier up to date. */
  Race.prototype.follow = function () {
    var track = this.track;
    var car = this.car;
    var near = ES.tracks.locate(track, car.x, car.y, this.index, 14);
    var clear = near;
    if (near.dist > track.half + 1) {
      var any = ES.tracks.locate(track, car.x, car.y, -1, 0);
      if (any.dist < near.dist - 1) {
        clear = any;
        if (near.dist > track.half + 4 && any.dist < track.half + 2) near = any;
        else if (near.dist > track.wall) near = any;
      }
    }
    this.index = near.index;
    this.along = near.along;
    this.side = near.side;

    var off = clear.dist > track.half + 0.9;
    if (off && !this.surface.off) this.emit("off");
    this.surface.off = off;

    if (clear.dist > track.wall) {
      var i = clear.index;
      var dx = car.x - track.x[i];
      var dy = car.y - track.y[i];
      var d = Math.hypot(dx, dy) || 1;
      P.hitWall(car, dx / d, dy / d, clear.dist - track.wall);
      if (car.impact > 2.5) {
        this.emit("crash", { force: car.impact, x: car.x + (dx / d) * 1.4, y: car.y + (dy / d) * 1.4 });
        this.dropChain();
      }
    }
  };

  Race.prototype.checkGate = function (ox, oy) {
    var track = this.track;
    var car = this.car;
    var g = track.gates[this.nextGate];
    var gap = Math.abs(U.mod(this.index - g + track.n / 2, track.n) - track.n / 2);
    if (gap > 12) return;
    var a = (ox - track.x[g]) * track.tx[g] + (oy - track.y[g]) * track.ty[g];
    var b = (car.x - track.x[g]) * track.tx[g] + (car.y - track.y[g]) * track.ty[g];
    if (!(a < 0 && b >= 0)) return;
    var side = (car.x - track.x[g]) * track.nx[g] + (car.y - track.y[g]) * track.ny[g];
    if (Math.abs(side) > track.wall + 1) return;

    var late = (b / (b - a)) * P.DT;
    var gate = this.nextGate;
    this.lastGate = gate;
    this.nextGate = (gate + 1) % track.gates.length;
    this.missFor = 0;
    this.missed = false;
    if (gate === 0) {
      this.crossLine(late);
      return;
    }
    var at = this.lapTime - late;
    this.gateTimes[gate] = at;
    var delta = this.bestGates && this.bestGates[gate] !== undefined ? at - this.bestGates[gate] : null;
    var sector = track.sectorGates.indexOf(gate);
    this.emit("gate", { gate: gate, time: at, delta: delta, sector: sector < 0 ? null : sector + 1 });
  };

  Race.prototype.crossLine = function (late) {
    var track = this.track;
    if (this.lap === this.lapTimes.length) {
      this.lap++;
      this.beginLap(late);
      this.emit("lapstart", { lap: this.lap });
      return;
    }
    var time = this.lapTime - late;
    var s1 = this.gateTimes[track.sectorGates[0]];
    var s2 = this.gateTimes[track.sectorGates[1]];
    var sectors = [s1, s2 - s1, time - s2];
    var previous = this.bestLap;
    var record = previous === null || time < previous;
    var lap = {
      time: time,
      sectors: sectors,
      gates: this.gateTimes.slice(),
      path: this.recording,
      delta: previous === null ? null : time - previous,
      record: record,
      medal: medalFor(track.medals, time)
    };
    lap.gates[0] = 0;
    this.lapTimes.push(time);
    this.lapSectors.push(sectors);
    if (this.runBest === null || time < this.runBest) this.runBest = time;
    if (record) {
      this.bestLap = time;
      this.bestGates = lap.gates;
    }
    this.emit("lap", { lap: this.lapTimes.length, result: lap });
    if (this.lapTimes.length >= this.laps) {
      this.bankChain();
      this.phase = "finished";
      this.emit("finish");
      return;
    }
    this.lap++;
    this.beginLap(late);
  };

  Race.prototype.beginLap = function (late) {
    this.lapTime = late;
    this.gateTimes = [];
    this.recording = [this.car.x, this.car.y, this.car.h];
    this.recTick = 0;
  };

  Race.prototype.checkConduct = function (dt) {
    var track = this.track;
    var car = this.car;
    var i = this.index;
    var along = car.vx * track.tx[i] + car.vy * track.ty[i];
    var against = along < -3.5 && car.speed > 3.5;
    this.wrongFor = against ? this.wrongFor + dt : Math.max(0, this.wrongFor - dt * 4);
    if (!this.wrongWay && this.wrongFor > 0.7) {
      this.wrongWay = true;
      this.emit("wrongway", { on: true });
    } else if (this.wrongWay && this.wrongFor === 0) {
      this.wrongWay = false;
      this.emit("wrongway", { on: false });
    }

    var ahead = U.mod(i - track.gates[this.nextGate], track.n);
    if (ahead > 3 && ahead < track.n / 2) {
      this.missFor += dt;
      if (!this.missed && this.missFor > MISS_GRACE) {
        this.missed = true;
        this.dropChain();
        this.emit("missed", { gate: this.nextGate });
      }
      if (this.missFor > MISS_RETURN) this.respawn("shortcut");
    } else {
      this.missFor = 0;
      this.missed = false;
    }
  };

  Race.prototype.checkStuck = function (dt, input) {
    var trying = input && (input.throttle > 0.5 || input.brake > 0.5);
    this.stuckFor = trying && this.car.speed < 1.2 ? this.stuckFor + dt : 0;
    if (this.stuckFor > 2.2) this.respawn("stuck");
  };

  /* Returns the car to the last gate it legitimately passed. */
  Race.prototype.respawn = function (reason) {
    var track = this.track;
    var i = this.lastGate < 0 ? U.mod(-Math.round(GRID_BACK / track.step), track.n) : (track.gates[this.lastGate] + 1) % track.n;
    var turbo = this.car.turbo;
    P.place(this.car, track.x[i], track.y[i], Math.atan2(track.ty[i], track.tx[i]), 10);
    this.car.turbo = turbo;
    this.index = i;
    this.surface.off = false;
    this.missFor = 0;
    this.missed = false;
    this.wrongFor = 0;
    if (this.wrongWay) this.emit("wrongway", { on: false });
    this.wrongWay = false;
    this.stuckFor = 0;
    this.dropChain();
    this.emit("respawn", { reason: reason });
  };

  Race.prototype.updateChain = function (dt) {
    var c = this.chain;
    var car = this.car;
    if (car.sliding && !this.surface.off) {
      if (!c.active) {
        c.active = true;
        c.score = 0;
        c.time = 0;
        c.mult = 1;
      }
      c.idle = 0;
      c.time += dt;
      var mult = Math.min(5, 1 + Math.floor(c.time / 1.4));
      if (mult > c.mult) {
        c.mult = mult;
        this.emit("chain", { mult: mult });
      }
      c.score += Math.abs(car.slip) * car.speed * 9 * c.mult * dt;
    } else if (c.active) {
      if (this.surface.off) {
        this.dropChain();
        return;
      }
      c.idle += dt;
      if (c.idle > CHAIN_HOLD) this.bankChain();
    }
  };

  Race.prototype.bankChain = function () {
    var c = this.chain;
    if (c.active && c.score >= 80) {
      var score = Math.round(c.score / 10) * 10;
      this.driftTotal += score;
      this.driftBest = Math.max(this.driftBest, score);
      this.emit("bank", { score: score, mult: c.mult });
    }
    c.active = false;
    c.score = 0;
    c.mult = 1;
  };

  Race.prototype.dropChain = function () {
    var c = this.chain;
    if (c.active && c.score >= 200) this.emit("drop", { score: Math.round(c.score / 10) * 10 });
    c.active = false;
    c.score = 0;
    c.mult = 1;
  };

  /* Ghost pose at a lap time, from a flat [x, y, heading, ...] recording. */
  function ghostAt(path, time, out) {
    var count = path.length / 3;
    var f = time / REC_DT;
    var i = Math.floor(f);
    if (i < 0 || i >= count - 1) return false;
    var t = f - i;
    var a = i * 3;
    out.x = U.lerp(path[a], path[a + 3], t);
    out.y = U.lerp(path[a + 1], path[a + 4], t);
    out.h = U.lerpAngle(path[a + 2], path[a + 5], t);
    return true;
  }

  ES.Race = Race;
  ES.race = { LAPS: LAPS, medalFor: medalFor, ghostAt: ghostAt, REC_DT: REC_DT };
})(typeof window !== "undefined" ? window : globalThis);
