/*
 * Track data and geometry. Each layout is a rounded polygon: [x, y, radius]
 * in metres, driven in the listed order. build() resamples it into an evenly
 * spaced centreline and derives gates, kerbs, the racing line and distances.
 */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var SPACING = 2;
  var RUNOFF = 9;

  var DEFS = [
    {
      id: "saltpan",
      name: "Saltpan Loop",
      blurb: "Wide, fast and forgiving",
      width: 18,
      grip: 1,
      need: 0,
      seed: 11,
      start: [-20, -70],
      medals: [31, 23.5, 20.5],
      points: [
        [-130, -70, 42],
        [120, -70, 46],
        [135, 55, 38],
        [40, 45, 42],
        [-30, 95, 40],
        [-140, 70, 40]
      ]
    },
    {
      id: "fern",
      name: "Fern Hollow",
      blurb: "Swing through the esses",
      width: 16.5,
      grip: 1,
      need: 1,
      seed: 27,
      start: [-60, 100],
      medals: [44, 32.5, 28],
      points: [
        [60, 100, 26],
        [85, 45, 26],
        [165, 50, 30],
        [175, -55, 30],
        [105, -80, 24],
        [70, -25, 24],
        [15, -75, 24],
        [-35, -20, 24],
        [-90, -80, 28],
        [-165, -50, 30],
        [-160, 100, 34]
      ]
    },
    {
      id: "gorge",
      name: "Copper Gorge",
      blurb: "Three hairpins, no mercy",
      width: 15.5,
      grip: 1,
      need: 3,
      seed: 43,
      start: [30, 125],
      medals: [62, 46, 40.5],
      points: [
        [175, 125, 30],
        [185, 40, 22],
        [130, 30, 20],
        [120, -105, 21],
        [72, -105, 21],
        [66, 60, 21],
        [18, 60, 21],
        [12, -100, 24],
        [-80, -115, 34],
        [-85, -20, 24],
        [-165, -10, 28],
        [-160, 125, 32]
      ]
    },
    {
      id: "quay",
      name: "Lantern Quay",
      blurb: "Slick docks after dark",
      width: 15.5,
      grip: 0.92,
      need: 5,
      seed: 64,
      start: [-118, 130],
      medals: [80, 59, 52],
      points: [
        [-190, 130, 20],
        [-190, 60, 18],
        [-120, 60, 18],
        [-120, -10, 18],
        [-195, -10, 18],
        [-195, -120, 24],
        [-60, -120, 20],
        [-60, -55, 18],
        [10, -55, 18],
        [10, -125, 20],
        [180, -125, 30],
        [180, -30, 18],
        [105, -30, 18],
        [105, 45, 18],
        [185, 45, 18],
        [185, 130, 22],
        [85, 130, 20],
        [60, 172, 20],
        [-40, 172, 20],
        [-65, 130, 20]
      ]
    },
    {
      id: "cinder",
      name: "Cinder Crown",
      blurb: "Cross your own path over the caldera",
      width: 15.5,
      grip: 1,
      need: 7,
      seed: 90,
      start: [-120, -130],
      medals: [73, 54, 47],
      points: [
        [-40, -130, 30],
        [60, 60, 34],
        [62, 135, 26],
        [175, 135, 28],
        [180, 35, 24],
        [112, -5, 20],
        [185, -60, 22],
        [178, -145, 28],
        [85, -145, 28],
        [-60, 60, 32],
        [-65, 135, 26],
        [-185, 135, 28],
        [-190, 35, 24],
        [-122, 0, 20],
        [-200, -50, 22],
        [-195, -130, 26]
      ]
    }
  ];

  /* Corner arcs joined by straights, sampled finely, then evenly respaced. */
  function outline(points) {
    var raw = [];
    var n = points.length;
    var warnings = [];
    var used = [];
    var i;
    for (i = 0; i < n; i++) {
      var p = points[(i + n - 1) % n];
      var v = points[i];
      var q = points[(i + 1) % n];
      var ax = v[0] - p[0];
      var ay = v[1] - p[1];
      var al = Math.hypot(ax, ay);
      var bx = q[0] - v[0];
      var by = q[1] - v[1];
      var bl = Math.hypot(bx, by);
      ax /= al;
      ay /= al;
      bx /= bl;
      by /= bl;
      var turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
      var cut = v[2] * Math.tan(Math.abs(turn) / 2);
      used.push({ cut: cut, inLen: al });
      var sx = v[0] - ax * cut;
      var sy = v[1] - ay * cut;
      var side = turn >= 0 ? 1 : -1;
      var cx = sx - ay * v[2] * side;
      var cy = sy + ax * v[2] * side;
      var a0 = Math.atan2(sy - cy, sx - cx);
      var steps = Math.max(1, Math.ceil((Math.abs(turn) * v[2]) / 0.5));
      for (var k = 0; k <= steps; k++) {
        var a = a0 + (turn * k) / steps;
        raw.push([cx + Math.cos(a) * v[2], cy + Math.sin(a) * v[2]]);
      }
    }
    for (i = 0; i < n; i++) {
      var prev = used[(i + n - 1) % n];
      if (prev.cut + used[i].cut > used[i].inLen + 0.01) {
        warnings.push("corners overlap between points " + ((i + n - 1) % n) + " and " + i);
      }
    }
    return { raw: raw, warnings: warnings };
  }

  function resample(raw, spacing) {
    var n = raw.length;
    var total = 0;
    var i;
    for (i = 0; i < n; i++) {
      total += Math.hypot(raw[(i + 1) % n][0] - raw[i][0], raw[(i + 1) % n][1] - raw[i][1]);
    }
    var count = Math.round(total / spacing);
    var step = total / count;
    var out = [];
    var target = 0;
    var walked = 0;
    for (i = 0; i < n && out.length < count; i++) {
      var a = raw[i];
      var b = raw[(i + 1) % n];
      var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (target <= walked + len + 1e-9 && out.length < count && len > 0) {
        var t = (target - walked) / len;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        target += step;
      }
      walked += len;
    }
    return out;
  }

  /* Relaxes the centreline sideways towards minimum curvature. */
  function racingLine(px, py, nx, ny, limit) {
    var n = px.length;
    var off = new Float64Array(n);
    var span = 6;
    for (var pass = 0; pass < 900; pass++) {
      var reach = pass < 600 ? span : 2;
      for (var i = 0; i < n; i++) {
        var a = (i + n - reach) % n;
        var b = (i + reach) % n;
        var mx = (px[a] + nx[a] * off[a] + px[b] + nx[b] * off[b]) / 2;
        var my = (py[a] + ny[a] * off[a] + py[b] + ny[b] * off[b]) / 2;
        var want = (mx - px[i]) * nx[i] + (my - py[i]) * ny[i];
        off[i] = U.clamp(off[i] + (want - off[i]) * 0.6, -limit, limit);
      }
    }
    return off;
  }

  function curvatureOf(x, y, reach) {
    var n = x.length;
    var out = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var a = (i + n - reach) % n;
      var b = (i + reach) % n;
      var h1 = Math.atan2(y[i] - y[a], x[i] - x[a]);
      var h2 = Math.atan2(y[b] - y[i], x[b] - x[i]);
      var len = (Math.hypot(x[i] - x[a], y[i] - y[a]) + Math.hypot(x[b] - x[i], y[b] - y[i])) / 2;
      out[i] = U.wrapAngle(h2 - h1) / Math.max(0.001, len);
    }
    return out;
  }

  /* One marker per sustained bend, used for kerbs and painted arrows. */
  function findCorners(curv) {
    var n = curv.length;
    var corners = [];
    var start = 0;
    while (start < n && Math.abs(curv[start]) > 0.012) start++;
    for (var k = 0; k < n; ) {
      var i = (start + k) % n;
      if (Math.abs(curv[i]) <= 0.012) {
        k++;
        continue;
      }
      var side = curv[i] > 0 ? 1 : -1;
      var len = 0;
      var peak = 0;
      while (k + len < n && curv[(i + len) % n] * side > 0.012) {
        peak = Math.max(peak, Math.abs(curv[(i + len) % n]));
        len++;
      }
      if (len >= 4) corners.push({ from: i, length: len, side: side, peak: peak });
      k += Math.max(1, len);
    }
    return corners;
  }

  function build(def) {
    var shape = outline(def.points);
    var pts = resample(shape.raw, SPACING);
    var n = pts.length;
    var i;

    var first = 0;
    var bestD = Infinity;
    for (i = 0; i < n; i++) {
      var d = Math.hypot(pts[i][0] - def.start[0], pts[i][1] - def.start[1]);
      if (d < bestD) {
        bestD = d;
        first = i;
      }
    }
    pts = pts.slice(first).concat(pts.slice(0, first));

    var x = new Float64Array(n);
    var y = new Float64Array(n);
    for (i = 0; i < n; i++) {
      x[i] = pts[i][0];
      y[i] = pts[i][1];
    }
    for (var pass = 0; pass < 3; pass++) {
      var sx = Float64Array.from(x);
      var sy = Float64Array.from(y);
      for (i = 0; i < n; i++) {
        var a = (i + n - 1) % n;
        var b = (i + 1) % n;
        x[i] = (sx[a] + 2 * sx[i] + sx[b]) / 4;
        y[i] = (sy[a] + 2 * sy[i] + sy[b]) / 4;
      }
    }

    var tx = new Float64Array(n);
    var ty = new Float64Array(n);
    var length = 0;
    for (i = 0; i < n; i++) {
      var p = (i + n - 1) % n;
      var q = (i + 1) % n;
      var dx = x[q] - x[p];
      var dy = y[q] - y[p];
      var l = Math.hypot(dx, dy);
      tx[i] = dx / l;
      ty[i] = dy / l;
      length += Math.hypot(x[q] - x[i], y[q] - y[i]);
    }
    /* Normal points to the driver's right (screen y grows downwards). */
    var nx = new Float64Array(n);
    var ny = new Float64Array(n);
    for (i = 0; i < n; i++) {
      nx[i] = -ty[i];
      ny[i] = tx[i];
    }

    var gateCount = Math.max(9, Math.round(length / 42 / 3) * 3);
    var gates = [];
    for (i = 0; i < gateCount; i++) {
      gates.push(Math.round((i * n) / gateCount) % n);
    }

    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    for (i = 0; i < n; i++) {
      minX = Math.min(minX, x[i]);
      maxX = Math.max(maxX, x[i]);
      minY = Math.min(minY, y[i]);
      maxY = Math.max(maxY, y[i]);
    }

    var curv = curvatureOf(x, y, 3);
    var track = {
      id: def.id,
      name: def.name,
      blurb: def.blurb,
      need: def.need,
      seed: def.seed,
      medals: def.medals,
      grip: def.grip,
      width: def.width,
      half: def.width / 2,
      runoff: RUNOFF,
      wall: def.width / 2 + RUNOFF,
      n: n,
      step: length / n,
      length: length,
      x: x,
      y: y,
      tx: tx,
      ty: ty,
      nx: nx,
      ny: ny,
      curv: curv,
      corners: findCorners(curv),
      gates: gates,
      sectorGates: [gateCount / 3, (2 * gateCount) / 3],
      bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY },
      warnings: shape.warnings
    };
    track.line = racingLine(x, y, nx, ny, track.half - 2.4);
    return track;
  }

  /*
   * Closest centreline sample to a point. Searches a window around `near`
   * (or the whole loop when near < 0) and refines to a sub-sample offset.
   */
  function locate(track, px, py, near, reach) {
    var n = track.n;
    var best = 0;
    var bestSq = Infinity;
    var from = near < 0 ? 0 : near - reach;
    var to = near < 0 ? n - 1 : near + reach;
    for (var k = from; k <= to; k++) {
      var i = U.mod(k, n);
      var dx = px - track.x[i];
      var dy = py - track.y[i];
      var sq = dx * dx + dy * dy;
      if (sq < bestSq) {
        bestSq = sq;
        best = i;
      }
    }
    var ox = px - track.x[best];
    var oy = py - track.y[best];
    var along = ox * track.tx[best] + oy * track.ty[best];
    var side = ox * track.nx[best] + oy * track.ny[best];
    return {
      index: best,
      along: U.clamp(along, -track.step, track.step),
      side: side,
      dist: Math.abs(along) <= track.step ? Math.abs(side) : Math.sqrt(bestSq)
    };
  }

  var cache = {};
  ES.tracks = {
    defs: DEFS,
    count: DEFS.length,
    get: function (index) {
      if (!cache[index]) cache[index] = build(DEFS[index]);
      return cache[index];
    },
    locate: locate,
    curvatureOf: curvatureOf
  };
})(typeof window !== "undefined" ? window : globalThis);
