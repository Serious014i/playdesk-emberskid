/* World renderer: camera, road, skid marks, smoke, props and cars. */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var SKID_TILE = 32;
  var SKID_RES = 10;
  var MAX_PARTICLES = 320;

  var canvas = null;
  var g = null;
  var width = 0;
  var height = 0;
  var ratio = 1;
  var quality = 1;
  var reduced = false;

  var track = null;
  var world = null;
  var pattern = null;
  var skids = {};
  var wheels = [null, null];
  var particles = [];
  var spare = [];
  var sprites = {};

  var cam = { x: 0, y: 0, angle: 0, zoom: 1, shake: 0, ready: false };
  var scale = 10;
  var clock = 0;
  var emitCarry = 0;

  function init(element) {
    canvas = element;
    g = canvas.getContext("2d", { alpha: false });
    sprites.glow = glowSprite([255, 190, 110]);
    sprites.fire = glowSprite([255, 120, 40]);
    sprites.beam = beamSprite();
    resize();
  }

  function resize() {
    width = Math.max(1, root.innerWidth);
    height = Math.max(1, root.innerHeight);
    var dpr = Math.min(root.devicePixelRatio || 1, 3);
    /* Keep the pixel budget at or under a native 4K surface. */
    dpr = Math.min(dpr, Math.sqrt(8400000 / (width * height)));
    ratio = dpr * quality;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    pattern = null;
  }

  function setQuality(value) {
    if (value === quality) return;
    quality = value;
    resize();
  }

  function puffSprite(rgb) {
    var c = ES.scenery.makeCanvas(64, 64);
    var p = c.getContext("2d");
    var grad = p.createRadialGradient(32, 32, 2, 32, 32, 31);
    var tone = rgb.join(",");
    grad.addColorStop(0, "rgba(" + tone + ",0.85)");
    grad.addColorStop(0.55, "rgba(" + tone + ",0.42)");
    grad.addColorStop(1, "rgba(" + tone + ",0)");
    p.fillStyle = grad;
    p.fillRect(0, 0, 64, 64);
    return c;
  }

  function glowSprite(rgb) {
    var c = ES.scenery.makeCanvas(128, 128);
    var p = c.getContext("2d");
    var grad = p.createRadialGradient(64, 64, 1, 64, 64, 63);
    var tone = rgb.join(",");
    grad.addColorStop(0, "rgba(" + tone + ",0.9)");
    grad.addColorStop(0.25, "rgba(" + tone + ",0.35)");
    grad.addColorStop(1, "rgba(" + tone + ",0)");
    p.fillStyle = grad;
    p.fillRect(0, 0, 128, 128);
    return c;
  }

  function beamSprite() {
    var c = ES.scenery.makeCanvas(256, 160);
    var p = c.getContext("2d");
    var grad = p.createRadialGradient(0, 80, 4, 0, 80, 250);
    grad.addColorStop(0, "rgba(255,240,205,0.6)");
    grad.addColorStop(0.4, "rgba(255,232,190,0.22)");
    grad.addColorStop(1, "rgba(255,232,190,0)");
    p.fillStyle = grad;
    p.beginPath();
    p.moveTo(0, 66);
    p.lineTo(256, 4);
    p.lineTo(256, 156);
    p.lineTo(0, 94);
    p.fill();
    return c;
  }

  function setTrack(next) {
    track = next;
    world = ES.scenery.get(next);
    pattern = null;
    skids = {};
    wheels = [null, null];
    particles.length = 0;
    sprites.smoke = puffSprite(world.theme.smoke);
    sprites.dust = puffSprite(world.theme.dust);
    sprites.ember = puffSprite([255, 128, 52]);
    cam.ready = false;
  }

  /* ---------- skid marks ---------- */

  function skidSegment(a, b, alpha, tone) {
    var x0 = Math.floor((Math.min(a.x, b.x) - 0.5) / SKID_TILE);
    var x1 = Math.floor((Math.max(a.x, b.x) + 0.5) / SKID_TILE);
    var y0 = Math.floor((Math.min(a.y, b.y) - 0.5) / SKID_TILE);
    var y1 = Math.floor((Math.max(a.y, b.y) + 0.5) / SKID_TILE);
    for (var tx = x0; tx <= x1; tx++) {
      for (var ty = y0; ty <= y1; ty++) {
        var key = tx + ":" + ty;
        var tile = skids[key];
        if (!tile) {
          var c = ES.scenery.makeCanvas(SKID_TILE * SKID_RES, SKID_TILE * SKID_RES);
          var p = c.getContext("2d");
          p.setTransform(SKID_RES, 0, 0, SKID_RES, -tx * SKID_TILE * SKID_RES, -ty * SKID_TILE * SKID_RES);
          p.lineCap = "butt";
          p.lineWidth = 0.46;
          tile = skids[key] = { canvas: c, pen: p, x: tx * SKID_TILE, y: ty * SKID_TILE };
        }
        tile.pen.strokeStyle = "rgba(" + tone + "," + alpha + ")";
        tile.pen.beginPath();
        tile.pen.moveTo(a.x, a.y);
        tile.pen.lineTo(b.x, b.y);
        tile.pen.stroke();
      }
    }
  }

  /* Runs from the fixed simulation step, so marks never depend on frame rate. */
  function markWheels(car) {
    var cos = Math.cos(car.h);
    var sin = Math.sin(car.h);
    var amount = 0;
    if (car.speed > 5) {
      if (car.sliding) amount = U.clamp((Math.abs(car.slip) - 0.12) * 1.25, 0.18, 0.62);
      else if (car.braking && car.forward > 9) amount = 0.24;
      else if (car.boosting) amount = 0.14;
    }
    for (var w = 0; w < 2; w++) {
      var side = w ? 0.92 : -0.92;
      var at = { x: car.x - cos * 1.45 - sin * side, y: car.y - sin * 1.45 + cos * side };
      var last = wheels[w];
      if (amount > 0 && last && Math.hypot(at.x - last.x, at.y - last.y) < 4) {
        skidSegment(last, at, amount.toFixed(3), world.theme.skid);
      }
      wheels[w] = amount > 0 ? at : null;
    }
  }

  /* ---------- particles ---------- */

  function spawn(kind, x, y, vx, vy, life, size, grow, alpha) {
    if (particles.length >= MAX_PARTICLES) return;
    var p = spare.pop() || {};
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.grow = grow;
    p.alpha = alpha;
    particles.push(p);
  }

  function emitFrom(car, pose, chain, dt) {
    var cos = Math.cos(pose.h);
    var sin = Math.sin(pose.h);
    var rate = 0;
    var kind = "smoke";
    if (car.offTrack && car.speed > 4) {
      rate = 34;
      kind = "dust";
    } else if (car.sliding) {
      rate = 46 + 70 * Math.min(1, Math.abs(car.slip));
    }
    if (reduced) rate *= 0.35;
    emitCarry += rate * dt;
    while (emitCarry >= 1) {
      emitCarry -= 1;
      var side = Math.random() < 0.5 ? 0.9 : -0.9;
      var hot = kind === "smoke" && chain > 1 && Math.random() < (chain - 1) * 0.17;
      spawn(
        hot ? "ember" : kind,
        pose.x - cos * 1.6 - sin * side,
        pose.y - sin * 1.6 + cos * side,
        car.vx * 0.22 + (Math.random() - 0.5) * 4,
        car.vy * 0.22 + (Math.random() - 0.5) * 4,
        0.55 + Math.random() * 0.75,
        1.1 + Math.random() * 0.7,
        4.2 + Math.random() * 2.6,
        kind === "dust" ? 0.5 : 0.42
      );
      if (hot && !reduced) {
        spawn("spark", pose.x - cos * 1.6 - sin * side, pose.y - sin * 1.6 + cos * side, car.vx * 0.4 + (Math.random() - 0.5) * 16, car.vy * 0.4 + (Math.random() - 0.5) * 16, 0.25 + Math.random() * 0.4, 0.16, 0, 1);
      }
    }
    if (car.boosting) {
      var n = reduced ? 1 : 2;
      for (var i = 0; i < n; i++) {
        var back = (i ? 0.45 : -0.45) + (Math.random() - 0.5) * 0.2;
        spawn("flame", pose.x - cos * 2.5 - sin * back, pose.y - sin * 2.5 + cos * back, car.vx * 0.55 - cos * 6, car.vy * 0.55 - sin * 6, 0.16 + Math.random() * 0.12, 1.5, -3, 0.85);
      }
    }
  }

  function sparks(x, y, count) {
    if (reduced) count = Math.ceil(count / 3);
    for (var i = 0; i < count; i++) {
      var a = Math.random() * U.TAU;
      var v = 6 + Math.random() * 20;
      spawn("spark", x, y, Math.cos(a) * v, Math.sin(a) * v, 0.25 + Math.random() * 0.45, 0.2, 0, 1);
    }
  }

  function stepParticles(dt) {
    var keep = 0;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        spare.push(p);
        continue;
      }
      var drag = Math.exp(-(p.kind === "spark" ? 2.2 : 3) * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size = Math.max(0.05, p.size + p.grow * dt);
      particles[keep++] = p;
    }
    particles.length = keep;
  }

  function drawParticles(additive) {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var hot = p.kind === "spark" || p.kind === "flame";
      if (hot !== additive || !visible(p.x, p.y, p.size)) continue;
      var k = p.age / p.life;
      if (p.kind === "spark") {
        g.globalAlpha = 1 - k;
        g.strokeStyle = k < 0.4 ? "#ffe3b0" : "#ff8a3c";
        g.lineWidth = p.size;
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        g.stroke();
      } else {
        g.globalAlpha = p.alpha * (1 - k) * Math.min(1, p.age * 14 + 0.3);
        g.drawImage(p.kind === "flame" ? sprites.fire : sprites[p.kind], p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      }
    }
    g.globalAlpha = 1;
  }

  /* ---------- camera ---------- */

  function shake(amount) {
    if (!reduced) cam.shake = Math.min(1, cam.shake + amount);
  }

  function snapCamera() {
    cam.ready = false;
  }

  function moveCamera(car, pose, chase, aside, dt) {
    var portrait = height > width;
    var base = Math.min(height / 56, width / 40);
    var fast = U.clamp(car.speed / 52, 0, 1);
    var zoom = reduced ? 0.9 : 1.08 - fast * 0.27;
    var ahead = chase ? (portrait ? height * 0.2 : height * 0.18) / (base * zoom) : 0;
    var lead = chase ? 0 : 0.42;
    var facing = car.speed > 5 ? Math.atan2(car.vy, car.vx) : pose.h;
    var turn = chase ? -Math.PI / 2 - U.lerpAngle(pose.h, facing, 0.55) : 0;
    var max = (Math.min(height, width) / (base * zoom)) * 0.26;
    var lx = U.clamp(car.vx * lead, -max, max);
    var ly = U.clamp(car.vy * lead, -max, max);
    if (!cam.ready) {
      cam.angle = turn;
      cam.zoom = zoom;
      cam.lx = lx;
      cam.ly = ly;
      cam.ahead = ahead;
      cam.ready = true;
    }
    cam.angle = U.lerpAngle(cam.angle, turn, U.damp(chase ? 4.2 : 6, dt));
    cam.zoom += (zoom - cam.zoom) * U.damp(1.8, dt);
    cam.lx += (lx - cam.lx) * U.damp(2.6, dt);
    cam.ly += (ly - cam.ly) * U.damp(2.6, dt);
    cam.ahead += (ahead - cam.ahead) * U.damp(4, dt);
    cam.x = pose.x + cam.lx - Math.sin(cam.angle) * cam.ahead;
    cam.y = pose.y + cam.ly - Math.cos(cam.angle) * cam.ahead;
    if (aside) {
      /* Keep the car clear of the title menu. */
      var sx = portrait ? 0 : (-width * 0.22) / (base * cam.zoom);
      var sy = portrait ? (height * 0.24) / (base * cam.zoom) : 0;
      cam.x += Math.cos(cam.angle) * sx + Math.sin(cam.angle) * sy;
      cam.y += Math.cos(cam.angle) * sy - Math.sin(cam.angle) * sx;
    }
    cam.shake = Math.max(0, cam.shake - dt * 2.4);
    if (cam.shake > 0) {
      var s = cam.shake * cam.shake * 1.1;
      cam.x += Math.sin(clock * 91) * s;
      cam.y += Math.cos(clock * 77) * s;
    }
    scale = base * cam.zoom;
    cam.radius = Math.hypot(width, height) / 2 / scale;
  }

  function visible(x, y, r) {
    var dx = x - cam.x;
    var dy = y - cam.y;
    var reach = cam.radius + r;
    return dx * dx + dy * dy < reach * reach;
  }

  /* World point to CSS pixels, used to steer towards the mouse. */
  function toScreen(x, y) {
    var dx = (x - cam.x) * scale;
    var dy = (y - cam.y) * scale;
    var c = Math.cos(cam.angle);
    var s = Math.sin(cam.angle);
    return { x: width / 2 + dx * c - dy * s, y: height / 2 + dx * s + dy * c };
  }

  /* ---------- world ---------- */

  function visibleRuns() {
    var runs = [];
    var run = null;
    for (var i = 0; i < track.n; i++) {
      if (visible(track.x[i], track.y[i], track.wall + 6)) {
        if (!run) runs.push((run = { from: i, to: i }));
        run.to = i;
      } else {
        run = null;
      }
    }
    return runs;
  }

  function roadPath(runs) {
    var path = new Path2D();
    runs.forEach(function (r) {
      for (var k = r.from - 1; k <= r.to + 1; k++) {
        var i = U.mod(k, track.n);
        if (k === r.from - 1) path.moveTo(track.x[i], track.y[i]);
        else path.lineTo(track.x[i], track.y[i]);
      }
    });
    return path;
  }

  function groovePath(runs) {
    var path = new Path2D();
    runs.forEach(function (r) {
      for (var k = r.from; k <= r.to; k++) {
        var x = track.x[k] + track.nx[k] * track.line[k] * 0.8;
        var y = track.y[k] + track.ny[k] * track.line[k] * 0.8;
        if (k === r.from) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
    });
    return path;
  }

  function drawGround() {
    if (!pattern) {
      pattern = g.createPattern(world.tile, "repeat");
      if (pattern.setTransform) pattern.setTransform(new DOMMatrix().scale(0.11));
    }
    g.fillStyle = pattern;
    var r = cam.radius + 2;
    g.fillRect(cam.x - r, cam.y - r, r * 2, r * 2);
    g.globalAlpha = 0.55;
    world.patches.forEach(function (p) {
      if (!visible(p.x, p.y, p.rx)) return;
      g.fillStyle = p.color;
      g.beginPath();
      g.ellipse(p.x, p.y, p.rx, p.ry, p.a, 0, U.TAU);
      g.fill();
    });
    g.globalAlpha = 1;
  }

  function drawArrow(a) {
    g.save();
    g.translate(a.x, a.y);
    g.rotate(a.a);
    g.beginPath();
    if (a.bend === 0) {
      g.moveTo(-3, 0);
      g.lineTo(2, 0);
      g.moveTo(0.4, -1.7);
      g.lineTo(2.3, 0);
      g.lineTo(0.4, 1.7);
    } else {
      var b = a.bend;
      g.moveTo(-3, -b * 1.1);
      g.lineTo(-0.4, -b * 1.1);
      g.quadraticCurveTo(1.3, -b * 1.1, 1.3, b * 0.6);
      g.lineTo(1.3, b * 1.7);
      g.moveTo(-0.4, b * 0.5);
      g.lineTo(1.3, b * 2.2);
      g.lineTo(3, b * 0.5);
    }
    g.stroke();
    g.restore();
  }

  function drawRoad() {
    var t = world.theme;
    var runs = visibleRuns();
    var path = roadPath(runs);
    g.lineJoin = "round";
    g.lineCap = "butt";
    g.strokeStyle = t.runoff;
    g.lineWidth = track.wall * 2;
    g.stroke(path);

    world.kerbs.forEach(function (k) {
      if (!visible(k.x, k.y, k.r)) return;
      g.lineWidth = 1.7;
      g.strokeStyle = t.kerb[1];
      g.stroke(k.path);
      g.strokeStyle = t.kerb[0];
      g.setLineDash([1.7, 1.7]);
      g.stroke(k.path);
      g.setLineDash([]);
    });

    g.strokeStyle = t.edge;
    g.lineWidth = track.width;
    g.stroke(path);
    g.strokeStyle = t.road;
    g.lineWidth = track.width - 0.8;
    g.stroke(path);
    g.strokeStyle = t.groove;
    g.lineWidth = 4.6;
    g.stroke(groovePath(runs));

    g.strokeStyle = t.paint;
    g.lineWidth = 0.75;
    world.arrows.forEach(function (a) {
      if (visible(a.x, a.y, 4)) drawArrow(a);
    });
    drawLines();
  }

  function acrossRoad(index, fn) {
    if (!visible(track.x[index], track.y[index], track.half + 2)) return;
    g.save();
    g.translate(track.x[index], track.y[index]);
    g.rotate(Math.atan2(track.ty[index], track.tx[index]));
    fn();
    g.restore();
  }

  function drawLines() {
    var t = world.theme;
    track.sectorGates.forEach(function (gate) {
      acrossRoad(track.gates[gate], function () {
        g.fillStyle = t.paint;
        var y = -track.half + 0.6;
        for (; y < track.half - 1; y += 1.8) g.fillRect(-0.22, y, 0.44, 1);
      });
    });
    acrossRoad(0, function () {
      var rows = 3;
      var cells = Math.round((track.width - 0.8) / 1);
      var size = (track.width - 0.8) / cells;
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cells; c++) {
          g.fillStyle = (r + c) % 2 ? "#17141a" : "#fbf4ea";
          g.fillRect((r - rows / 2) * size, -track.half + 0.4 + c * size, size + 0.02, size + 0.02);
        }
      }
    });
  }

  function drawSkids() {
    for (var key in skids) {
      var s = skids[key];
      if (visible(s.x + SKID_TILE / 2, s.y + SKID_TILE / 2, SKID_TILE * 0.71)) {
        g.drawImage(s.canvas, s.x, s.y, SKID_TILE, SKID_TILE);
      }
    }
  }

  function drawWalls() {
    var t = world.theme;
    g.lineCap = "round";
    g.save();
    g.translate(0.35, 0.6);
    g.strokeStyle = t.shade;
    g.lineWidth = 1.5;
    world.walls.forEach(function (w) {
      if (visible(w.x, w.y, w.r)) g.stroke(w.path);
    });
    g.restore();
    g.strokeStyle = t.wall[0];
    g.lineWidth = 1.35;
    world.walls.forEach(function (w) {
      if (visible(w.x, w.y, w.r)) g.stroke(w.path);
    });
    g.lineCap = "butt";
    g.strokeStyle = t.wall[1];
    g.lineWidth = 0.62;
    g.setLineDash([2.1, 2.1]);
    world.walls.forEach(function (w) {
      if (visible(w.x, w.y, w.r)) g.stroke(w.path);
    });
    g.setLineDash([]);
  }

  function drawBoards() {
    var t = world.theme;
    world.boards.forEach(function (b) {
      if (!visible(b.x, b.y, 3)) return;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.a);
      g.fillStyle = "#1a1518";
      g.fillRect(-1.7, -1.1, 3.4, 2.2);
      g.strokeStyle = t.kerb[0] === "#26352e" ? t.kerb[1] : t.kerb[0];
      g.lineWidth = 0.55;
      g.beginPath();
      g.moveTo(-0.9, -0.75);
      g.lineTo(-0.1, 0);
      g.lineTo(-0.9, 0.75);
      g.moveTo(0.3, -0.75);
      g.lineTo(1.1, 0);
      g.lineTo(0.3, 0.75);
      g.stroke();
      g.restore();
    });
  }

  function tracePolygon(shape, x, y, k) {
    g.beginPath();
    for (var i = 0; i < shape.length; i++) {
      if (i) g.lineTo(x + shape[i][0] * k, y + shape[i][1] * k);
      else g.moveTo(x + shape[i][0] * k, y + shape[i][1] * k);
    }
    g.closePath();
  }

  function drawTree(p, lean) {
    var steps = 3;
    for (var i = 0; i < steps; i++) {
      var k = i / (steps - 1);
      var r = p.r * (1 - k * 0.42);
      var x = p.x + (p.x - cam.x) * lean * (0.35 + k * 0.65);
      var y = p.y + (p.y - cam.y) * lean * (0.35 + k * 0.65);
      g.fillStyle = i === 0 ? p.side : i === 1 ? p.top : p.light;
      g.beginPath();
      g.arc(x, y, r, 0, U.TAU);
      g.fill();
    }
  }

  function drawProps() {
    var t = world.theme;
    var props = world.props;
    var i;
    g.fillStyle = t.shade;
    for (i = 0; i < props.length; i++) {
      var s = props[i];
      if (s.h === 0 || !visible(s.x, s.y, s.r + 4)) continue;
      var d = Math.min(2.6, s.h * 0.24);
      if (s.round) {
        g.beginPath();
        g.arc(s.x + d * 0.6, s.y + d, s.r, 0, U.TAU);
        g.fill();
      } else {
        tracePolygon(s.shape, s.x + d * 0.6, s.y + d, 1);
        g.fill();
      }
    }
    for (i = 0; i < props.length; i++) {
      var p = props[i];
      if (!visible(p.x, p.y, p.r + p.h * 0.6)) continue;
      var lean = p.h * 0.0062;
      if (p.round) {
        drawTree(p, lean);
        continue;
      }
      if (p.lava) {
        var pulse = 0.75 + Math.sin(clock * 1.7 + p.x) * 0.2;
        g.fillStyle = "#6e2414";
        tracePolygon(p.shape, p.x, p.y, 1.14);
        g.fill();
        g.globalAlpha = pulse;
        g.fillStyle = p.color;
        tracePolygon(p.shape, p.x, p.y, 0.86);
        g.fill();
        g.fillStyle = "#ffc46b";
        tracePolygon(p.shape, p.x, p.y, 0.45);
        g.fill();
        g.globalAlpha = 1;
        continue;
      }
      var ox = (p.x - cam.x) * lean;
      var oy = (p.y - cam.y) * lean;
      var n = p.shape.length;
      for (var k = 0; k < n; k++) {
        var a = p.shape[k];
        var b = p.shape[(k + 1) % n];
        /* Skip faces hidden behind the prop. */
        if ((b[1] - a[1]) * ox - (b[0] - a[0]) * oy > 0) continue;
        g.fillStyle = b[0] - a[0] > 0 ? p.sideLit : p.side;
        g.beginPath();
        g.moveTo(p.x + a[0], p.y + a[1]);
        g.lineTo(p.x + b[0], p.y + b[1]);
        g.lineTo(p.x + ox + b[0] * p.taper, p.y + oy + b[1] * p.taper);
        g.lineTo(p.x + ox + a[0] * p.taper, p.y + oy + a[1] * p.taper);
        g.fill();
      }
      g.fillStyle = p.top;
      tracePolygon(p.shape, p.x + ox, p.y + oy, p.taper);
      g.fill();
      g.strokeStyle = p.light;
      g.lineWidth = 0.18;
      g.stroke();
      if (p.ribs) {
        g.strokeStyle = p.sideLit;
        g.lineWidth = 0.22;
        g.beginPath();
        for (var q = 1; q < 6; q++) {
          var f = q / 6;
          g.moveTo(p.x + ox + U.lerp(p.shape[0][0], p.shape[1][0], f), p.y + oy + U.lerp(p.shape[0][1], p.shape[1][1], f));
          g.lineTo(p.x + ox + U.lerp(p.shape[3][0], p.shape[2][0], f), p.y + oy + U.lerp(p.shape[3][1], p.shape[2][1], f));
        }
        g.stroke();
      }
    }
  }

  function drawLights(car, pose) {
    var dark = world.theme.dark;
    if (!dark) return;
    g.globalCompositeOperation = "lighter";
    world.props.forEach(function (p) {
      if (!p.lamp && !p.lava) return;
      var r = p.lamp ? 19 : p.r * 2.8;
      if (!visible(p.x, p.y, r)) return;
      g.globalAlpha = p.lamp ? 0.5 : 0.3 + Math.sin(clock * 1.7 + p.x) * 0.06;
      var lean = p.lamp ? p.h * 0.0062 : 0;
      var x = p.x + (p.x - cam.x) * lean;
      var y = p.y + (p.y - cam.y) * lean;
      g.drawImage(p.lamp ? sprites.glow : sprites.fire, x - r, y - r, r * 2, r * 2);
    });
    if (car) {
      g.globalAlpha = 0.6 * dark;
      g.translate(pose.x, pose.y);
      g.rotate(pose.h);
      g.drawImage(sprites.beam, 2, -9, 28, 18);
      g.rotate(-pose.h);
      g.translate(-pose.x, -pose.y);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }

  /* ---------- cars ---------- */

  function bodyPath() {
    g.beginPath();
    g.moveTo(2.55, -0.55);
    g.quadraticCurveTo(2.6, 0, 2.55, 0.55);
    g.lineTo(2.1, 1.0);
    g.lineTo(1.2, 1.12);
    g.lineTo(0.3, 1.0);
    g.lineTo(-1.0, 1.16);
    g.lineTo(-2.2, 1.12);
    g.lineTo(-2.45, 0.8);
    g.lineTo(-2.45, -0.8);
    g.lineTo(-2.2, -1.12);
    g.lineTo(-1.0, -1.16);
    g.lineTo(0.3, -1.0);
    g.lineTo(1.2, -1.12);
    g.lineTo(2.1, -1.0);
    g.closePath();
  }

  function drawWheel(x, y, angle) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillRect(-0.52, -0.22, 1.04, 0.44);
    g.restore();
  }

  function drawCar(car, pose) {
    g.save();
    g.translate(pose.x + 0.35, pose.y + 0.6);
    g.rotate(pose.h);
    g.fillStyle = world.theme.shade;
    bodyPath();
    g.fill();
    g.restore();

    g.save();
    g.translate(pose.x, pose.y);
    g.rotate(pose.h);
    g.fillStyle = "#141114";
    var lock = car.steer * 0.5;
    drawWheel(1.45, -1.08, lock);
    drawWheel(1.45, 1.08, lock);
    drawWheel(-1.45, -1.12, 0);
    drawWheel(-1.45, 1.12, 0);

    g.fillStyle = "#ff6a2b";
    bodyPath();
    g.fill();
    g.fillStyle = "#c9421a";
    g.beginPath();
    g.moveTo(-2.45, 0.8);
    g.lineTo(-2.2, 1.12);
    g.lineTo(-1.0, 1.16);
    g.lineTo(0.3, 1.0);
    g.lineTo(1.2, 1.12);
    g.lineTo(2.1, 1.0);
    g.lineTo(2.1, 0.72);
    g.lineTo(-2.45, 0.72);
    g.fill();
    g.fillStyle = "#fff1df";
    g.beginPath();
    g.moveTo(2.56, -0.2);
    g.lineTo(2.56, 0.2);
    g.lineTo(-2.45, 0.42);
    g.lineTo(-2.45, -0.42);
    g.fill();

    g.fillStyle = "#1c1a22";
    g.beginPath();
    g.moveTo(0.95, -0.62);
    g.quadraticCurveTo(1.15, 0, 0.95, 0.62);
    g.lineTo(0.2, 0.86);
    g.lineTo(-1.2, 0.8);
    g.lineTo(-1.45, 0.6);
    g.lineTo(-1.45, -0.6);
    g.lineTo(-1.2, -0.8);
    g.lineTo(0.2, -0.86);
    g.fill();
    g.fillStyle = "#ff7d42";
    g.fillRect(-1.0, -0.6, 1.15, 1.2);
    g.fillStyle = "#fff1df";
    g.fillRect(-1.0, -0.2, 1.15, 0.4);

    g.fillStyle = "#2a1512";
    g.fillRect(-2.62, -1.2, 0.42, 2.4);
    g.fillStyle = "#fff3cf";
    g.fillRect(2.18, -0.88, 0.26, 0.3);
    g.fillRect(2.18, 0.58, 0.26, 0.3);
    g.fillStyle = car.braking ? "#ff2f2f" : "#8c1f1a";
    g.fillRect(-2.46, -0.98, 0.18, 0.42);
    g.fillRect(-2.46, 0.56, 0.18, 0.42);
    g.restore();
    if (car.braking) {
      var r = 2.4;
      var bx = pose.x - Math.cos(pose.h) * 2.5;
      var by = pose.y - Math.sin(pose.h) * 2.5;
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 0.45;
      g.drawImage(sprites.fire, bx - r, by - r, r * 2, r * 2);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    }
  }

  function drawGhost(ghost, pose) {
    var near = Math.hypot(ghost.x - pose.x, ghost.y - pose.y);
    g.save();
    g.globalAlpha = U.clamp(near / 9, 0.22, 0.62);
    g.translate(ghost.x, ghost.y);
    g.rotate(ghost.h);
    bodyPath();
    g.fillStyle = "rgba(150,236,226,0.4)";
    g.fill();
    g.strokeStyle = "#c9fff6";
    g.lineWidth = 0.22;
    g.stroke();
    g.strokeRect(-1.3, -0.7, 2.1, 1.4);
    g.restore();
  }

  /*
   * scene: { car, pose, ghost, chase, aside, chain, dt, moving }
   * pose is the interpolated position of the car for this frame.
   */
  function draw(scene) {
    var dt = scene.dt;
    clock += dt;
    if (scene.moving) {
      emitFrom(scene.car, scene.pose, scene.chain, dt);
      if (scene.car.boosting) shake(dt * 1.5);
    }
    stepParticles(dt);
    moveCamera(scene.car, scene.pose, scene.chase, scene.aside, dt);

    g.setTransform(ratio * scale, 0, 0, ratio * scale, canvas.width / 2, canvas.height / 2);
    g.rotate(cam.angle);
    g.translate(-cam.x, -cam.y);
    drawGround();
    drawRoad();
    drawSkids();
    drawWalls();
    if (scene.ghost) drawGhost(scene.ghost, scene.pose);
    drawParticles(false);
    drawCar(scene.car, scene.pose);
    g.globalCompositeOperation = "lighter";
    drawParticles(true);
    g.globalCompositeOperation = "source-over";
    drawBoards();
    drawProps();
    drawLights(scene.car, scene.pose);
  }

  function breakTrail() {
    wheels = [null, null];
  }

  /* Track outline fitted into a box, shared by the minimap and menu cards. */
  function outline(target, shape, options) {
    var pad = options.pad;
    var b = shape.bounds;
    var w = target.width - pad * 2;
    var h = target.height - pad * 2;
    var k = Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY));
    var ox = target.width / 2 - ((b.minX + b.maxX) / 2) * k;
    var oy = target.height / 2 - ((b.minY + b.maxY) / 2) * k;
    var p = target.getContext("2d");
    p.clearRect(0, 0, target.width, target.height);
    p.lineJoin = "round";
    var path = new Path2D();
    for (var i = 0; i < shape.n; i++) {
      if (i) path.lineTo(shape.x[i] * k + ox, shape.y[i] * k + oy);
      else path.moveTo(shape.x[i] * k + ox, shape.y[i] * k + oy);
    }
    path.closePath();
    p.strokeStyle = options.under;
    p.lineWidth = options.line * 2.1;
    p.stroke(path);
    p.strokeStyle = options.color;
    p.lineWidth = options.line;
    p.stroke(path);
    p.save();
    p.translate(shape.x[0] * k + ox, shape.y[0] * k + oy);
    p.rotate(Math.atan2(shape.ty[0], shape.tx[0]));
    p.fillStyle = "#ff6a2b";
    p.fillRect(-options.line * 0.35, -options.line * 1.7, options.line * 0.7, options.line * 3.4);
    p.restore();
    return { k: k, ox: ox, oy: oy };
  }

  ES.render = {
    init: init,
    resize: resize,
    setTrack: setTrack,
    setQuality: setQuality,
    setReduced: function (value) {
      reduced = value;
    },
    draw: draw,
    shake: shake,
    sparks: sparks,
    markWheels: markWheels,
    breakTrail: breakTrail,
    snapCamera: snapCamera,
    toScreen: toScreen,
    cameraAngle: function () {
      return cam.angle;
    },
    outline: outline,
    stats: function () {
      return { skidTiles: Object.keys(skids).length, particles: particles.length, ratio: ratio, quality: quality };
    }
  };
})(window);
