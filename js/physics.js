/*
 * Car simulation. Pure and deterministic: a fixed-step integrator with no
 * access to the clock, the page or randomness, so ghosts, the title-screen
 * driver and players all share exactly the same car.
 */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var DT = 1 / 120;

  var TUNE = {
    engine: 16,
    topSpeed: 41,
    turboEngine: 17,
    turboTop: 54,
    rolling: 0.5,
    brake: 30,
    steerIn: 8.5,
    steerOut: 16,
    reverse: 9,
    reverseTop: 9,
    grip: 23,
    slideGrip: 0.93,
    brakeGrip: 0.72,
    gripStiffness: 8,
    /* 0 = tyre force acts on the car's axis, 1 = purely across its travel. */
    flow: 0.52,
    yawRate: 2.55,
    yawResponse: 9,
    align: 4.7,
    alignSteer: 2.35,
    turnIn: 1.3,
    maxSlip: 1.0,
    slideStart: 0.2,
    slideSpeed: 9,
    grassDrag: 30,
    grassTop: 12,
    grassGrip: 0.62,
    grassEngine: 0.62,
    turboGain: 0.0195,
    turboBurn: 0.56,
    wallBounce: 0.35,
    wallScrub: 0.82
  };

  function createCar() {
    return {
      x: 0,
      y: 0,
      h: 0,
      vx: 0,
      vy: 0,
      w: 0,
      steer: 0,
      speed: 0,
      forward: 0,
      slip: 0,
      sliding: false,
      braking: false,
      turbo: 0,
      boosting: false,
      offTrack: false,
      impact: 0
    };
  }

  function place(car, x, y, heading, speed) {
    car.x = x;
    car.y = y;
    car.h = heading;
    car.vx = Math.cos(heading) * speed;
    car.vy = Math.sin(heading) * speed;
    car.w = 0;
    car.steer = 0;
    car.speed = speed;
    car.forward = speed;
    car.slip = 0;
    car.sliding = false;
    car.braking = false;
    car.boosting = false;
    car.offTrack = false;
    car.impact = 0;
  }

  /*
   * input: { steer: -1..1, throttle: 0..1, brake: 0..1, turbo: bool }
   * surface: { off: bool, grip: number }
   */
  function step(car, input, surface, chain) {
    var dt = DT;
    var T = TUNE;
    var cos = Math.cos(car.h);
    var sin = Math.sin(car.h);
    var vf = car.vx * cos + car.vy * sin;
    var vl = -car.vx * sin + car.vy * cos;
    var speed = Math.hypot(vf, vl);

    var wheel = U.clamp(input.steer, -1, 1);
    var easing = Math.abs(wheel) > Math.abs(car.steer) ? T.steerIn : T.steerOut;
    car.steer += (wheel - car.steer) * U.damp(easing, dt);
    car.braking = input.brake > 0.05;
    car.offTrack = surface.off;

    var slip = speed > 2.5 && vf > -1 ? Math.atan2(vl, Math.max(0.5, vf)) : 0;
    car.slip = slip;
    car.sliding = Math.abs(slip) > T.slideStart && speed > T.slideSpeed;

    var brakingHard = car.braking && vf > 11;
    var yawLimit = Math.min(T.yawRate, Math.abs(vf) * 0.21);
    if (brakingHard) yawLimit *= T.turnIn;
    var target = car.steer * yawLimit * (vf < -0.5 ? -1 : 1);
    if (vf > 0) {
      var fade = U.clamp(speed / 12, 0, 1);
      target += slip * (T.align - T.alignSteer * Math.abs(car.steer)) * fade;
      /* Refuse to rotate past the maximum slide angle, so it never spins out. */
      var over = Math.abs(slip) - T.maxSlip;
      if (over > 0) target += (slip > 0 ? 1 : -1) * over * 9;
    }
    car.w += (target - car.w) * U.damp(T.yawResponse, dt);

    var grip = T.grip * surface.grip;
    if (car.sliding) grip *= T.slideGrip;
    if (brakingHard) grip *= T.brakeGrip;
    if (surface.off) grip *= T.grassGrip;
    var lateral = -U.clamp(vl * T.gripStiffness, -grip, grip);

    var wantsTurbo = input.turbo && car.turbo > 0 && !surface.off;
    car.boosting = wantsTurbo && vf > 1;
    if (car.boosting) car.turbo = Math.max(0, car.turbo - T.turboBurn * dt);

    var push = 0;
    if (input.throttle > 0 || car.boosting) {
      var throttle = car.boosting ? 1 : input.throttle;
      var top = car.boosting ? T.turboTop : T.topSpeed;
      var ratio = Math.max(0, vf) / top;
      push = throttle * (T.engine + (car.boosting ? T.turboEngine : 0)) * (1 - ratio * ratio);
      if (surface.off) push = Math.max(0, push) * T.grassEngine;
    }
    if (car.braking) {
      if (vf > 0.8) push = Math.min(push, 0) - T.brake * input.brake;
      else push = vf > -T.reverseTop ? -T.reverse * input.brake : 0;
    }
    push -= T.rolling * U.clamp(vf, -1, 1);
    if (surface.off && speed > T.grassTop) {
      var drag = T.grassDrag * U.clamp((speed - T.grassTop) / 8, 0, 1);
      car.vx -= (car.vx / speed) * drag * dt;
      car.vy -= (car.vy / speed) * drag * dt;
    }

    /* Tyre force direction, blended from "across the car" to "across travel". */
    var fx = -sin;
    var fy = cos;
    if (speed > 4 && vf > 0) {
      var px = -car.vy / speed;
      var py = car.vx / speed;
      fx = U.lerp(fx, px, T.flow);
      fy = U.lerp(fy, py, T.flow);
      var fl = Math.hypot(fx, fy) || 1;
      fx /= fl;
      fy /= fl;
    }

    car.vx += (cos * push + fx * lateral) * dt;
    car.vy += (sin * push + fy * lateral) * dt;

    if (car.sliding && !surface.off && !car.boosting) {
      var angle = Math.min(Math.abs(slip), 0.95) - T.slideStart * 0.5;
      car.turbo = Math.min(1, car.turbo + angle * speed * T.turboGain * (1 + 0.12 * Math.min(4, chain || 0)) * dt);
    }

    car.h = U.wrapAngle(car.h + car.w * dt);
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    car.speed = Math.hypot(car.vx, car.vy);
    car.forward = car.vx * Math.cos(car.h) + car.vy * Math.sin(car.h);
    car.impact = 0;
  }

  /* Push the car back inside the barrier. nx/ny points out of the track. */
  function hitWall(car, nx, ny, depth) {
    car.x -= nx * depth;
    car.y -= ny * depth;
    var out = car.vx * nx + car.vy * ny;
    if (out <= 0) return;
    var txv = car.vx - nx * out;
    var tyv = car.vy - ny * out;
    var scrub = out > 3 ? TUNE.wallScrub : 0.995;
    car.vx = txv * scrub - nx * out * TUNE.wallBounce;
    car.vy = tyv * scrub - ny * out * TUNE.wallBounce;
    car.impact = out;
    car.speed = Math.hypot(car.vx, car.vy);
    /* Nudge the nose along the wall so holding the throttle always escapes. */
    var tangent = Math.atan2(tyv, txv);
    if (Math.hypot(txv, tyv) < 1) {
      tangent = Math.atan2(nx, -ny);
      if (Math.abs(U.wrapAngle(tangent - car.h)) > Math.PI / 2) tangent += Math.PI;
    }
    car.h = U.lerpAngle(car.h, tangent, 0.12);
  }

  ES.physics = {
    DT: DT,
    TUNE: TUNE,
    createCar: createCar,
    place: place,
    step: step,
    hitWall: hitWall
  };
})(typeof window !== "undefined" ? window : globalThis);
