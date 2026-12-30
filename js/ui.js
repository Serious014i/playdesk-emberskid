/* Menus, HUD and minimap. Reads game state, never changes the race. */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var MEDALS = ["No medal", "Bronze", "Silver", "Gold"];
  var el = {};
  var shown = {};
  var stack = [];
  var map = null;
  var mapBase = null;
  var mapFit = null;
  var toastTimer = 0;

  function $(id) {
    return el[id] || (el[id] = document.getElementById(id));
  }

  /* Skips DOM writes when nothing changed. */
  function text(id, value) {
    if (shown[id] === value) return;
    shown[id] = value;
    $(id).textContent = value;
  }

  function flag(id, name, on) {
    var key = id + "." + name;
    if (shown[key] === on) return;
    shown[key] = on;
    $(id).classList.toggle(name, on);
  }

  function restart(node, name) {
    node.classList.remove(name);
    void node.offsetWidth;
    node.classList.add(name);
  }

  function layout() {
    var w = root.innerWidth;
    var h = root.innerHeight;
    var rem = h > w ? U.clamp(w / 27, 11, 40) : Math.max(10, Math.min(w / 80, h / 44));
    if (h <= w && ES.input.isTouch()) rem = Math.max(rem, Math.min(11.5, h / 30));
    document.documentElement.style.fontSize = rem.toFixed(2) + "px";
    sizeMap();
  }

  /* ---------- screens ---------- */

  function show(name) {
    stack = name ? [name] : [];
    paintScreens();
  }

  function push(name) {
    stack.push(name);
    paintScreens();
  }

  function pop() {
    if (stack.length > 1) stack.pop();
    paintScreens();
  }

  function paintScreens() {
    var top = stack[stack.length - 1];
    ["title", "tracks", "pause", "info", "results", "ad"].forEach(function (name) {
      $("screen-" + name).classList.toggle("on", name === top);
    });
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }

  function current() {
    return stack[stack.length - 1] || null;
  }

  /* Arrow keys walk through the visible buttons of the open screen. */
  function moveFocus(step) {
    var name = current();
    if (!name) return;
    var nodes = Array.prototype.filter.call($("screen-" + name).querySelectorAll("button"), function (b) {
      return !b.disabled && b.offsetParent !== null;
    });
    if (!nodes.length) return;
    var at = nodes.indexOf(document.activeElement);
    nodes[at < 0 ? 0 : U.mod(at + step, nodes.length)].focus();
  }

  function toast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("on");
    root.clearTimeout(toastTimer);
    toastTimer = root.setTimeout(function () {
      $("toast").classList.remove("on");
    }, 2400);
  }

  function setMuted(on) {
    ["btn-mute", "btn-title-mute"].forEach(function (id) {
      $(id).classList.toggle("muted", on);
      $(id).setAttribute("aria-label", on ? "Turn sound on" : "Mute sound");
    });
  }

  function medalNode(rank) {
    var node = document.createElement("i");
    node.className = "medal m" + rank;
    return node;
  }

  function span(value) {
    var node = document.createElement("span");
    node.textContent = value;
    return node;
  }

  /* ---------- track picker ---------- */

  function buildCards(selected, choose) {
    var cards = $("cards");
    cards.textContent = "";
    var points = ES.store.points();
    var full = ES.tracks.count * 3;
    $("points").textContent = "Medal points " + points + "/" + full;
    ES.tracks.defs.forEach(function (def, index) {
      var open = ES.store.unlocked(index);
      var card = document.createElement("button");
      card.type = "button";
      card.className = "card" + (index === selected ? " current" : "");
      card.disabled = !open;
      var picture = document.createElement("canvas");
      picture.width = 320;
      picture.height = 240;
      ES.render.outline(picture, ES.tracks.get(index), { pad: 26, line: 9, color: "#fbf1e4", under: "#120c09" });
      var name = document.createElement("b");
      name.textContent = def.name;
      card.appendChild(picture);
      card.appendChild(name);
      card.appendChild(span(open ? def.blurb : "Needs " + def.need + " medal points"));
      var best = document.createElement("span");
      best.className = "best";
      if (open) {
        best.appendChild(medalNode(ES.store.medal(index)));
        best.appendChild(span(U.formatTime(ES.store.state.best[def.id])));
      } else {
        best.textContent = "Locked";
      }
      card.appendChild(best);
      card.addEventListener("click", function () {
        choose(index);
      });
      cards.appendChild(card);
    });
  }

  /* ---------- HUD ---------- */

  function sizeMap() {
    if (!mapBase || !mapFit) return;
    var box = $("minimap").getBoundingClientRect();
    var size = Math.round(U.clamp(box.width * (root.devicePixelRatio || 1), 90, 900));
    if (map.width !== size) {
      map.width = size;
      map.height = size;
      drawMapBase(mapFit.track);
    }
  }

  function drawMapBase(track) {
    mapBase.width = map.width;
    mapBase.height = map.height;
    var line = map.width * 0.038;
    var fit = ES.render.outline(mapBase, track, { pad: map.width * 0.07, line: line, color: "#fbf1e4", under: "rgba(20,12,9,0.75)" });
    mapFit = { k: fit.k, ox: fit.ox, oy: fit.oy, track: track };
  }

  function setTrack(track) {
    map = $("minimap");
    if (!mapBase) mapBase = document.createElement("canvas");
    drawMapBase(track);
    sizeMap();
  }

  function dot(p, x, y, r, color) {
    p.fillStyle = "#1b110c";
    p.beginPath();
    p.arc(x, y, r * 1.45, 0, U.TAU);
    p.fill();
    p.fillStyle = color;
    p.beginPath();
    p.arc(x, y, r, 0, U.TAU);
    p.fill();
  }

  function drawMap(car, ghost, missedGate) {
    var p = map.getContext("2d");
    var f = mapFit;
    p.clearRect(0, 0, map.width, map.height);
    p.drawImage(mapBase, 0, 0);
    var r = map.width * 0.034;
    if (missedGate !== null) {
      var i = f.track.gates[missedGate];
      dot(p, f.track.x[i] * f.k + f.ox, f.track.y[i] * f.k + f.oy, r * 1.1, "#ff3b2a");
    }
    if (ghost) dot(p, ghost.x * f.k + f.ox, ghost.y * f.k + f.oy, r * 0.8, "#8fe8dc");
    dot(p, car.x * f.k + f.ox, car.y * f.k + f.oy, r, "#ff6a2b");
  }

  function setTarget(best, medals) {
    var rank = ES.race.medalFor(medals, best);
    var node = $("hud-target");
    node.textContent = "";
    if (rank === 3) {
      node.appendChild(medalNode(3));
      node.appendChild(span("Gold earned"));
    } else {
      node.appendChild(medalNode(rank + 1));
      node.appendChild(span(MEDALS[rank + 1] + " " + U.formatTime(medals[rank])));
    }
  }

  function setSector(index, state) {
    var bars = $("hud-sectors").children;
    if (index === 0 && state === "live") {
      for (var i = 0; i < 3; i++) bars[i].className = "";
    }
    if (bars[index]) bars[index].className = state;
  }

  function hud(race, ghost) {
    var car = race.car;
    text("hud-time", U.formatTime(race.lapTime));
    text("hud-lap", "Lap " + Math.max(1, Math.min(race.laps, race.lap)) + "/" + race.laps);
    text("hud-best", "Best " + U.formatTime(race.bestLap));
    text("hud-speed", String(Math.round(car.speed * 4.4)));
    var fill = car.turbo.toFixed(3);
    if (shown.fill !== fill) {
      shown.fill = fill;
      $("turbo-fill").style.transform = "scaleX(" + fill + ")";
      $("pad-fill").style.transform = "scaleY(" + fill + ")";
    }
    flag("turbo", "full", car.turbo > 0.97);
    var c = race.chain;
    var live = c.active && c.score > 60;
    flag("chain", "on", live);
    if (live) {
      text("chain-score", String(Math.round(c.score / 10) * 10));
      text("chain-mult", "x" + c.mult);
    }
    flag("heat", "on", car.boosting);
    drawMap(car, ghost, race.missed ? race.nextGate : null);
  }

  function callout(message, tone) {
    var node = $("callout");
    node.textContent = message;
    node.className = tone || "";
    restart(node, "pop");
  }

  function alert(message) {
    flag("alert", "on", Boolean(message));
    if (message) text("alert", message);
  }

  function count(message) {
    $("count").textContent = message;
    restart($("count"), "pop");
  }

  function hint(message) {
    flag("hint", "on", Boolean(message));
    if (message) text("hint", message);
  }

  /* ---------- results ---------- */

  function results(info) {
    var def = ES.tracks.defs[info.index];
    var rank = ES.race.medalFor(def.medals, info.runBest);
    $("res-track").textContent = def.name;
    var title = MEDALS[rank];
    if (rank && info.improved) title = MEDALS[rank] + " medal";
    else if (rank) title = MEDALS[rank] + " pace";
    $("res-title").textContent = title;
    $("res-medal").className = "medal big m" + rank;
    $("res-best").textContent = U.formatTime(info.runBest);
    var note = "";
    if (info.record) note = info.previous ? "New best, " + U.formatDelta(info.runBest - info.previous) + " s" : "First time on the board";
    else note = U.formatDelta(info.runBest - info.previous) + " s to your best";
    $("res-note").textContent = note;

    var list = $("res-laps");
    list.textContent = "";
    info.laps.forEach(function (time, i) {
      var row = document.createElement("li");
      if (time === info.runBest) row.className = "top";
      row.appendChild(span("Lap " + (i + 1)));
      row.appendChild(span(U.formatTime(time)));
      row.appendChild(
        span(
          info.sectors[i]
            .map(function (s) {
              return s.toFixed(2);
            })
            .join("  /  ")
        )
      );
      list.appendChild(row);
    });

    var targets = $("res-targets");
    targets.textContent = "";
    [1, 2, 3].forEach(function (m) {
      var item = document.createElement("span");
      item.appendChild(medalNode(m));
      item.appendChild(document.createTextNode(U.formatTime(def.medals[m - 1])));
      targets.appendChild(item);
    });
    targets.appendChild(span("Drift " + info.drift + (info.driftRecord ? ", new best" : "")));

    var next = info.index + 1;
    var hasNext = next < ES.tracks.count;
    var open = hasNext && ES.store.unlocked(next);
    var message = "";
    if (info.unlocked.length) message = info.unlocked.join(" and ") + " unlocked";
    else if (hasNext && !open) {
      var gap = ES.tracks.defs[next].need - ES.store.points();
      message = gap + (gap === 1 ? " more medal point unlocks " : " more medal points unlock ") + ES.tracks.defs[next].name;
    } else if (ES.store.points() === ES.tracks.count * 3) message = "Gold on every track. The crown is yours.";
    $("res-unlock").textContent = message;

    var lead = open && rank > 0;
    $("btn-next").hidden = !open;
    $("btn-next").className = lead ? "go small" : "alt lead";
    $("btn-again").className = (lead ? "alt lead" : "go small") + (open ? "" : " full");
    $("btn-bonus").hidden = !info.bonus;
    $("btn-res-tracks").className = "alt" + (info.bonus ? "" : " full");
  }

  ES.ui = {
    $: $,
    layout: layout,
    show: show,
    push: push,
    pop: pop,
    current: current,
    moveFocus: moveFocus,
    toast: toast,
    setMuted: setMuted,
    buildCards: buildCards,
    setTrack: setTrack,
    setTarget: setTarget,
    setSector: setSector,
    hud: hud,
    callout: callout,
    alert: alert,
    count: count,
    hint: hint,
    results: results,
    medals: MEDALS
  };
})(window);
