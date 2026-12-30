/* Saved progress: best laps, ghosts and settings. */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});

  var KEY = "emberskid.v1";
  var GHOST = "emberskid.ghost.v1.";

  function read(key) {
    try {
      var text = root.localStorage.getItem(key);
      return text ? JSON.parse(text) : null;
    } catch (err) {
      return null;
    }
  }

  function write(key, value) {
    try {
      root.localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      /* Storage can be full or blocked; the session still works. */
    }
  }

  function isTime(v) {
    return typeof v === "number" && isFinite(v) && v > 3 && v < 3600;
  }

  var state = {
    best: {},
    drift: {},
    muted: false,
    music: true,
    camera: "auto",
    last: 0,
    hints: 0,
    seen: 1
  };

  function load() {
    var saved = read(KEY);
    if (!saved || typeof saved !== "object") return;
    ES.tracks.defs.forEach(function (def) {
      var t = saved.best && saved.best[def.id];
      if (isTime(t)) state.best[def.id] = t;
      var d = saved.drift && saved.drift[def.id];
      if (typeof d === "number" && isFinite(d)) state.drift[def.id] = d;
    });
    state.muted = saved.muted === true;
    state.music = saved.music !== false;
    if (saved.camera === "fixed" || saved.camera === "chase") state.camera = saved.camera;
    if (saved.last >= 0 && saved.last < ES.tracks.count) state.last = Math.floor(saved.last);
    if (saved.hints > 0) state.hints = saved.hints;
    if (saved.seen >= 1 && saved.seen <= ES.tracks.count) state.seen = Math.floor(saved.seen);
  }

  function save() {
    write(KEY, state);
  }

  function medal(index) {
    var def = ES.tracks.defs[index];
    var best = state.best[def.id];
    return ES.race.medalFor(def.medals, best === undefined ? null : best);
  }

  /* Bronze, silver and gold are worth one, two and three points. */
  function points() {
    var sum = 0;
    for (var i = 0; i < ES.tracks.count; i++) sum += medal(i);
    return sum;
  }

  function unlocked(index) {
    return points() >= ES.tracks.defs[index].need;
  }

  function saveGhost(id, lap) {
    var path = lap.path;
    var packed = new Array(path.length);
    for (var i = 0; i < path.length; i += 3) {
      packed[i] = Math.round(path[i] * 20);
      packed[i + 1] = Math.round(path[i + 1] * 20);
      packed[i + 2] = Math.round(path[i + 2] * 100);
    }
    var gates = lap.gates.map(function (g) {
      return Math.round(g * 1000);
    });
    write(GHOST + id, { t: Math.round(lap.time * 1000), g: gates, p: packed });
  }

  function loadGhost(id, gateCount) {
    var saved = read(GHOST + id);
    if (!saved || !Array.isArray(saved.p) || !Array.isArray(saved.g)) return null;
    if (saved.g.length !== gateCount || saved.p.length < 30 || saved.p.length % 3 !== 0) return null;
    if (!saved.p.every(Number.isFinite) || !saved.g.every(Number.isFinite)) return null;
    var path = new Array(saved.p.length);
    for (var i = 0; i < saved.p.length; i += 3) {
      path[i] = saved.p[i] / 20;
      path[i + 1] = saved.p[i + 1] / 20;
      path[i + 2] = saved.p[i + 2] / 100;
    }
    return {
      path: path,
      gates: saved.g.map(function (g) {
        return g / 1000;
      })
    };
  }

  ES.store = {
    state: state,
    load: load,
    save: save,
    medal: medal,
    points: points,
    unlocked: unlocked,
    saveGhost: saveGhost,
    loadGhost: loadGhost
  };
})(typeof window !== "undefined" ? window : globalThis);
