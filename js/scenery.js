/*
 * Look of each track: palette, ground texture, barrier outline and the
 * extruded props that stand around the road. All of it is generated from the
 * track seed, so a layout always looks the same.
 */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var THEMES = {
    saltpan: {
      ground: "#e2bfa6",
      speck: ["#d3aa8f", "#f0d6c1"],
      patch: ["#ecd0ba", "#d9b197"],
      runoff: "#cda087",
      road: "#524c58",
      groove: "rgba(24,20,30,0.2)",
      edge: "#fff4e6",
      kerb: ["#d9482f", "#fff4e6"],
      wall: ["#7c4a45", "#f7e2cf"],
      smoke: [250, 244, 238],
      dust: [226, 190, 162],
      skid: "24,18,26",
      paint: "rgba(255,244,230,0.55)",
      shade: "rgba(74,34,40,0.28)",
      dark: 0,
      prop: "salt"
    },
    fern: {
      ground: "#3c6f4c",
      speck: ["#2f5c3f", "#51885a"],
      patch: ["#467c53", "#346345"],
      runoff: "#5d8a56",
      road: "#454a50",
      groove: "rgba(12,16,18,0.24)",
      edge: "#f3f1df",
      kerb: ["#f0b83a", "#26352e"],
      wall: ["#22382b", "#e9e4c8"],
      smoke: [240, 244, 238],
      dust: [142, 160, 104],
      skid: "14,16,18",
      paint: "rgba(243,241,223,0.5)",
      shade: "rgba(8,26,18,0.36)",
      dark: 0,
      prop: "tree"
    },
    gorge: {
      ground: "#b7592f",
      speck: ["#a04a26", "#cb7143"],
      patch: ["#c3673a", "#a64e29"],
      runoff: "#cf8049",
      road: "#4c4145",
      groove: "rgba(18,10,12,0.24)",
      edge: "#f8e6c8",
      kerb: ["#1f7a7a", "#f8e6c8"],
      wall: ["#5a2618", "#f0c48c"],
      smoke: [246, 236, 224],
      dust: [214, 132, 78],
      skid: "20,10,12",
      paint: "rgba(248,230,200,0.52)",
      shade: "rgba(60,16,10,0.4)",
      dark: 0,
      prop: "mesa"
    },
    quay: {
      ground: "#1d2c36",
      speck: ["#18252e", "#263843"],
      patch: ["#213340", "#192730"],
      runoff: "#273a45",
      road: "#343d45",
      groove: "rgba(6,10,14,0.3)",
      edge: "#cfe0e2",
      kerb: ["#f2a93b", "#131c22"],
      wall: ["#0f181e", "#f2a93b"],
      smoke: [198, 214, 220],
      dust: [112, 134, 142],
      skid: "6,9,12",
      paint: "rgba(242,214,150,0.45)",
      shade: "rgba(2,6,10,0.5)",
      dark: 1,
      prop: "crate"
    },
    cinder: {
      ground: "#2c2326",
      speck: ["#241c1f", "#3a2e31"],
      patch: ["#33282b", "#251d20"],
      runoff: "#40312f",
      road: "#514a4d",
      groove: "rgba(12,8,9,0.3)",
      edge: "#f6e7d6",
      kerb: ["#ff5f2e", "#f6e7d6"],
      wall: ["#170f11", "#ff7a3c"],
      smoke: [226, 216, 212],
      dust: [122, 98, 92],
      skid: "10,6,8",
      paint: "rgba(246,231,214,0.5)",
      shade: "rgba(6,2,3,0.5)",
      dark: 0.75,
      prop: "basalt"
    }
  };

  function hexToRgb(hex) {
    var v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  function tint(hex, amount) {
    var c = hexToRgb(hex);
    var target = amount < 0 ? 0 : 255;
    var k = Math.abs(amount);
    return (
      "rgb(" +
      c
        .map(function (v) {
          return Math.round(v + (target - v) * k);
        })
        .join(",") +
      ")"
    );
  }

  function makeCanvas(w, h) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  /* A seamless speckle tile. */
  function groundTile(theme, seed) {
    var size = 256;
    var c = makeCanvas(size, size);
    var g = c.getContext("2d");
    var random = U.rng(seed);
    g.fillStyle = theme.ground;
    g.fillRect(0, 0, size, size);
    for (var i = 0; i < 150; i++) {
      var x = random() * size;
      var y = random() * size;
      var r = 1 + random() * 3.2;
      g.fillStyle = theme.speck[i % 2];
      g.globalAlpha = 0.25 + random() * 0.4;
      for (var ox = -size; ox <= size; ox += size) {
        for (var oy = -size; oy <= size; oy += size) {
          if (x + ox < -8 || x + ox > size + 8 || y + oy < -8 || y + oy > size + 8) continue;
          g.beginPath();
          g.ellipse(x + ox, y + oy, r * 1.6, r, i, 0, U.TAU);
          g.fill();
        }
      }
    }
    return c;
  }

  function polygon(random, sides, rx, ry, wobble, turn) {
    var pts = [];
    for (var i = 0; i < sides; i++) {
      var a = turn + (i / sides) * U.TAU;
      var k = 1 - random() * wobble;
      pts.push([Math.cos(a) * rx * k, Math.sin(a) * ry * k]);
    }
    return pts;
  }

  function box(w, h, turn) {
    var c = Math.cos(turn);
    var s = Math.sin(turn);
    return [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h]
    ].map(function (p) {
      return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
    });
  }

  function makeProp(kind, random, x, y) {
    var turn = random() * U.TAU;
    var pick = random();
    var size;
    if (kind === "salt") {
      size = 1.6 + random() * 3.4;
      if (pick < 0.72) {
        return { x: x, y: y, r: size, h: size * 0.5, shape: polygon(random, 6, size, size * 0.9, 0.2, turn), color: pick < 0.4 ? "#fbeadb" : "#f0cdb6", taper: 0.55 };
      }
      return { x: x, y: y, r: size * 0.7, h: 5, shape: polygon(random, 5, size * 0.55, size * 0.5, 0.25, turn), color: "#b06a5b", taper: 0.35 };
    }
    if (kind === "tree") {
      size = 2.4 + random() * 2.6;
      var greens = ["#2b5a3a", "#326845", "#3f7a48", "#5b8a3f"];
      return { x: x, y: y, r: size, h: 4 + size * 1.1, round: true, color: greens[Math.floor(random() * 4)] };
    }
    if (kind === "mesa") {
      size = 3 + random() * 6;
      var reds = ["#c8683c", "#a9482a", "#d98a52"];
      return { x: x, y: y, r: size, h: 3 + size * 1.1, shape: polygon(random, 7, size, size * (0.65 + random() * 0.35), 0.24, turn), color: reds[Math.floor(random() * 3)], taper: 0.8 };
    }
    if (kind === "crate") {
      if (pick < 0.16) return { x: x, y: y, r: 0.7, h: 11, lamp: true, shape: polygon(random, 6, 0.5, 0.5, 0, 0), color: "#5a6a72", taper: 0.8 };
      var colors = ["#b8472f", "#2f6f80", "#c98a2c", "#4d6473", "#7d3a46", "#d8cdb4"];
      var stack = random() < 0.4 ? 9.5 : 5;
      return { x: x, y: y, r: 6.8, h: stack, shape: box(6, 2.5, Math.floor(random() * 2) * (Math.PI / 2)), color: colors[Math.floor(random() * 6)], taper: 1, ribs: true };
    }
    size = 1.8 + random() * 3.6;
    if (pick < 0.2) return { x: x, y: y, r: size * 1.7, h: 0, lava: true, shape: polygon(random, 9, size * 1.7, size, 0.45, turn), color: "#ff6426", taper: 1 };
    return { x: x, y: y, r: size, h: 2 + random() * 7, shape: polygon(random, 6, size, size, 0.04, Math.PI / 6), color: pick < 0.6 ? "#4a3b3f" : "#3b3034", taper: 1 };
  }

  function scatter(track, theme) {
    var random = U.rng(track.seed * 7919);
    var b = track.bounds;
    var margin = 78;
    var w = b.maxX - b.minX + margin * 2;
    var h = b.maxY - b.minY + margin * 2;
    var props = [];
    var cells = {};
    var tries = Math.round((w * h) / 85);
    for (var i = 0; i < tries; i++) {
      var x = b.minX - margin + random() * w;
      var y = b.minY - margin + random() * h;
      var p = makeProp(theme.prop, random, x, y);
      var near = ES.tracks.locate(track, x, y, -1, 0).dist;
      if (near < track.wall + p.r + 1.6) continue;
      /* Thin out far from the road so the eye stays on the circuit. */
      if (random() < U.clamp((near - 45) / 70, 0, 0.7)) continue;
      var cx = Math.floor(x / 14);
      var cy = Math.floor(y / 14);
      var clash = false;
      for (var gx = cx - 1; gx <= cx + 1 && !clash; gx++) {
        for (var gy = cy - 1; gy <= cy + 1 && !clash; gy++) {
          (cells[gx + ":" + gy] || []).forEach(function (o) {
            if (Math.hypot(o.x - x, o.y - y) < (o.r + p.r) * 0.92 + 0.6) clash = true;
          });
        }
      }
      if (clash) continue;
      var key = cx + ":" + cy;
      (cells[key] = cells[key] || []).push(p);
      props.push(p);
    }
    props.sort(function (p, q) {
      return p.h - q.h;
    });
    props.forEach(function (p) {
      p.side = tint(p.color, -0.38);
      p.sideLit = tint(p.color, -0.2);
      p.top = p.color;
      p.light = tint(p.color, 0.16);
    });

    var patches = [];
    var count = Math.round((w * h) / 1500);
    for (i = 0; i < count; i++) {
      patches.push({
        x: b.minX - margin + random() * w,
        y: b.minY - margin + random() * h,
        rx: 8 + random() * 20,
        ry: 6 + random() * 12,
        a: random() * Math.PI,
        color: theme.patch[i % 2]
      });
    }
    return { props: props, patches: patches };
  }

  /* Barrier pieces: each side of the corridor, minus stretches that would
     fall inside another part of the track. */
  function barriers(track) {
    var pieces = [];
    [-1, 1].forEach(function (side) {
      var run = null;
      for (var k = 0; k <= track.n; k++) {
        var i = k % track.n;
        var x = track.x[i] + track.nx[i] * track.wall * side;
        var y = track.y[i] + track.ny[i] * track.wall * side;
        var open = ES.tracks.locate(track, x, y, -1, 0).dist < track.wall - 0.5;
        if (!open) {
          if (!run) run = [];
          run.push([x, y]);
        }
        if (run && (open || run.length >= 14 || k === track.n)) {
          if (run.length > 1) pieces.push(pieceFrom(run));
          run = open || k === track.n ? null : [[x, y]];
        }
      }
    });
    return pieces;
  }

  function pieceFrom(points, extra) {
    var path = new Path2D();
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    points.forEach(function (p, i) {
      if (i) path.lineTo(p[0], p[1]);
      else path.moveTo(p[0], p[1]);
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    });
    var piece = {
      path: path,
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      r: Math.hypot(maxX - minX, maxY - minY) / 2 + 2
    };
    for (var k in extra) piece[k] = extra[k];
    return piece;
  }

  function edgePath(track, from, count, offset) {
    var pts = [];
    for (var k = 0; k <= count; k++) {
      var i = U.mod(from + k, track.n);
      pts.push([track.x[i] + track.nx[i] * offset, track.y[i] + track.ny[i] * offset]);
    }
    return pts;
  }

  function kerbs(track) {
    var pieces = [];
    track.corners.forEach(function (c) {
      var off = track.half + 0.45;
      pieces.push(pieceFrom(edgePath(track, c.from - 2, c.length + 4, off * c.side)));
      pieces.push(pieceFrom(edgePath(track, c.from + Math.round(c.length * 0.6), Math.round(c.length * 0.4) + 8, -off * c.side)));
    });
    return pieces;
  }

  /* Painted arrows warn of tight bends and guide cars over a crossing. */
  function arrows(track) {
    var out = [];
    function add(index, bend) {
      var i = U.mod(index, track.n);
      out.push({ x: track.x[i], y: track.y[i], a: Math.atan2(track.ty[i], track.tx[i]), bend: bend });
    }
    track.corners.forEach(function (c) {
      if (c.peak < 0.032) return;
      add(c.from - 14, c.side);
      add(c.from - 9, c.side);
    });
    for (var i = 0; i < track.n; i++) {
      for (var j = 0; j < track.n; j++) {
        var gap = Math.abs(i - j);
        gap = Math.min(gap, track.n - gap);
        if (gap > 40 && Math.hypot(track.x[i] - track.x[j], track.y[i] - track.y[j]) < track.step * 0.75) {
          add(i - 12, 0);
          add(i - 17, 0);
          j = track.n;
        }
      }
    }
    return out;
  }

  /* Chevron boards on the outside of tight bends. */
  function boards(track) {
    var out = [];
    track.corners.forEach(function (c) {
      if (c.peak < 0.032) return;
      var count = Math.min(5, Math.max(2, Math.floor(c.length / 4)));
      for (var k = 0; k < count; k++) {
        var i = U.mod(c.from + Math.round(((k + 0.5) / count) * c.length * 0.8), track.n);
        var off = -(track.wall + 1.4) * c.side;
        var x = track.x[i] + track.nx[i] * off;
        var y = track.y[i] + track.ny[i] * off;
        if (ES.tracks.locate(track, x, y, -1, 0).dist < track.wall + 1) continue;
        out.push({ x: x, y: y, a: Math.atan2(track.ty[i], track.tx[i]), r: 3 });
      }
    });
    return out;
  }

  var cache = {};
  ES.scenery = {
    themes: THEMES,
    makeCanvas: makeCanvas,
    tint: tint,
    get: function (track) {
      if (cache[track.id]) return cache[track.id];
      var theme = THEMES[track.id];
      var spread = scatter(track, theme);
      cache[track.id] = {
        theme: theme,
        tile: groundTile(theme, track.seed),
        props: spread.props,
        patches: spread.patches,
        walls: barriers(track),
        kerbs: kerbs(track),
        arrows: arrows(track),
        boards: boards(track)
      };
      return cache[track.id];
    }
  };
})(window);
