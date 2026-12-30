/* Game flow: title, run, pause, results, ad breaks and the frame loop. */
(function (root) {
  "use strict";
  var ES = root.ES;
  var U = ES.util;
  var ui = ES.ui;
  var store = ES.store;
  var render = ES.render;
  var audio = ES.audio;
  var DT = ES.physics.DT;

  var game = {
    mode: "title",
    paused: false,
    index: 0,
    race: null,
    driver: null,
    ghost: null,
    start: null,
    endTimer: 0
  };
  var prev = { x: 0, y: 0, h: 0 };
  var pose = { x: 0, y: 0, h: 0 };
  var ghostPose = { x: 0, y: 0, h: 0 };
  var carry = 0;
  var lastFrame = 0;
  var throttle = 0;
  var marks = 0;
  var changing = false;
  var hintAge = 0;
  var slideTime = 0;
  var slow = { frames: 0, time: 0, level: 0 };
  var reducedQuery = null;

  function $(id) {
    return ui.$(id);
  }

  function def() {
    return ES.tracks.defs[game.index];
  }

  function chase() {
    var mode = store.state.camera;
    if (mode === "auto") return root.innerHeight > root.innerWidth;
    return mode === "chase";
  }

  function settle() {
    var car = game.race.car;
    prev.x = pose.x = car.x;
    prev.y = pose.y = car.y;
    prev.h = pose.h = car.h;
    render.breakTrail();
  }

  function fade(work) {
    if (changing) return;
    changing = true;
    $("fade").classList.add("on");
    root.setTimeout(function () {
      changing = false;
      work();
      $("fade").classList.remove("on");
    }, 140);
  }

  function setRacing(on) {
    document.documentElement.classList.toggle("racing", on);
    ES.input.setActive(on);
  }

  function useTrack(index) {
    game.index = index;
    var track = ES.tracks.get(index);
    render.setTrack(track);
    ui.setTrack(track);
    return track;
  }

  /* ---------- title ---------- */

  function showTitle(index) {
    game.mode = "title";
    game.paused = false;
    var track = useTrack(index);
    game.race = new ES.Race(track, { laps: 1e9 });
    game.race.count = 0.01;
    game.driver = new ES.Driver(track);
    game.ghost = null;
    settle();
    render.snapCamera();
    setRacing(false);
    $("play-track").textContent = def().name;
    ui.show("title");
  }

  /* ---------- runs ---------- */

  function startRun(index) {
    var track = index === game.index && game.mode !== "title" ? ES.tracks.get(index) : useTrack(index);
    var id = track.id;
    var best = store.state.best[id];
    var saved = store.loadGhost(id, track.gates.length);
    game.mode = "race";
    game.paused = false;
    game.endTimer = 0;
    game.ghost = saved ? saved.path : null;
    game.race = new ES.Race(track, {
      bestLap: best === undefined ? null : best,
      bestGates: saved ? saved.gates : null
    });
    game.driver = new ES.Driver(track);
    game.start = {
      best: best === undefined ? null : best,
      drift: store.state.drift[id] || 0,
      medal: store.medal(index),
      open: openTracks()
    };
    store.state.last = index;
    store.save();
    enterRun();
  }

  function enterRun() {
    settle();
    render.snapCamera();
    carry = 0;
    hintAge = 0;
    ui.show(null);
    ui.alert("");
    ui.hint("");
    ui.setTarget(game.race.bestLap, game.race.track.medals);
    ui.setSector(0, "live");
    setRacing(true);
    takeFocus();
    ui.count("3");
    audio.play("count");
  }

  function openTracks() {
    return ES.tracks.defs.map(function (d, i) {
      return store.unlocked(i);
    });
  }

  function onLap(event) {
    var result = event.result;
    var race = game.race;
    var id = race.track.id;
    if (result.record) {
      store.state.best[id] = result.time;
      store.saveGhost(id, result);
      store.save();
      game.ghost = result.path;
      ui.setTarget(result.time, race.track.medals);
    }
    var label = U.formatTime(result.time);
    if (result.delta !== null) label += "  " + U.formatDelta(result.delta);
    ui.callout(label, result.record ? "good" : "bad");
    audio.play(result.record ? "record" : "lap");
    ui.setSector(0, "live");
  }

  function finish() {
    var race = game.race;
    var id = race.track.id;
    ES.input.setActive(false);
    ui.alert("");
    ui.hint("");
    game.endTimer = 1.1;
    game.driftRecord = race.driftTotal > game.start.drift;
    if (game.driftRecord) store.state.drift[id] = race.driftTotal;
    store.save();
  }

  function showResults() {
    var race = game.race;
    var now = openTracks();
    var unlocked = ES.tracks.defs
      .filter(function (d, i) {
        return now[i] && !game.start.open[i];
      })
      .map(function (d) {
        return d.name;
      });
    var rank = ES.race.medalFor(race.track.medals, race.runBest);
    game.mode = "results";
    setRacing(false);
    ui.results({
      index: game.index,
      runBest: race.runBest,
      previous: game.start.best,
      record: game.start.best === null || race.runBest < game.start.best,
      improved: rank > game.start.medal,
      laps: race.lapTimes,
      sectors: race.lapSectors,
      drift: race.driftTotal,
      driftRecord: game.driftRecord,
      unlocked: unlocked,
      bonus: ES.ads.hosted() && race.laps === ES.race.LAPS
    });
    ui.show("results");
    if (rank) audio.play("medal", rank);
    else audio.play("none");
  }

  /* Sandboxed frames log an error when focus is taken before any player input. */
  function takeFocus() {
    var activation = root.navigator.userActivation;
    if (document.hasFocus() || (activation && activation.isActive)) root.focus();
  }

  function setPaused(on) {
    if (game.mode !== "race" || game.paused === on || game.race.phase === "finished") return;
    game.paused = on;
    ES.input.setActive(!on);
    if (on) {
      paintToggles();
      ui.show("pause");
      audio.update(null);
    } else {
      ui.show(null);
      takeFocus();
    }
  }

  /* ---------- ads ---------- */

  function adBreak(placement, reason, done) {
    if (!ES.ads.hosted()) {
      done("unavailable");
      return;
    }
    var back = game.mode;
    game.mode = "ad";
    audio.update(null);
    audio.setDucked(true);
    var skip = $("btn-ad-skip");
    skip.classList.add("wait");
    var showing = root.setTimeout(function () {
      ui.push("ad");
    }, 300);
    /* A host that is showing an ad covers this button, so it only matters
       when nobody answers. */
    var offering = root.setTimeout(function () {
      skip.classList.remove("wait");
    }, 3500);
    ES.ads.request(placement, reason).then(function (status) {
      root.clearTimeout(showing);
      root.clearTimeout(offering);
      if (ui.current() === "ad") ui.pop();
      game.mode = back;
      audio.setDucked(document.hidden);
      done(status);
    });
  }

  function raceAfterBreak(index) {
    if (changing || game.mode !== "results") return;
    adBreak("interstitial", "rematch", function (status) {
      fade(function () {
        startRun(index);
        if (status === "timeout") setPaused(true);
      });
    });
  }

  function bonusLap() {
    if (changing || game.mode !== "results") return;
    adBreak("rewarded", "bonus-lap", function (status) {
      if (status !== "completed") {
        ui.toast(status === "skipped" ? "Ad skipped, no bonus lap" : "No ad available right now");
        return;
      }
      fade(function () {
        game.mode = "race";
        game.start.best = store.state.best[def().id];
        game.start.medal = store.medal(game.index);
        game.start.open = openTracks();
        game.race.extend(1);
        enterRun();
      });
    });
  }

  /* ---------- race events ---------- */

  function handle(event) {
    var race = game.race;
    var live = game.mode === "race";
    if (event.type === "respawn") {
      settle();
      render.snapCamera();
    }
    if (event.type === "crash") {
      if (live) {
        render.sparks(event.x, event.y, Math.round(U.clamp(event.force * 1.4, 6, 26)));
        render.shake(U.clamp(event.force / 18, 0.2, 0.8));
        audio.play("crash", event.force);
      }
    }
    if (!live) return;
    switch (event.type) {
      case "count":
        ui.count(String(event.n));
        audio.play("count");
        break;
      case "go":
        ui.count("Go");
        audio.play("go");
        break;
      case "gate":
        if (event.sector) {
          var fast = event.delta === null || event.delta <= 0;
          ui.setSector(event.sector - 1, fast ? "fast" : "slow");
          ui.setSector(event.sector, "live");
          if (event.delta !== null) ui.callout(U.formatDelta(event.delta), fast ? "good" : "bad");
          audio.play(event.delta === null ? "gate" : fast ? "good" : "bad");
        }
        break;
      case "lap":
        onLap(event);
        break;
      case "chain":
        audio.play("chain", event.mult);
        break;
      case "bank":
        ui.callout("Drift +" + event.score);
        audio.play("bank");
        break;
      case "drop":
        ui.callout("Drift lost", "bad");
        break;
      case "wrongway":
        ui.alert(event.on ? "Wrong way" : "");
        if (event.on) audio.play("alert");
        break;
      case "missed":
        ui.alert("Checkpoint missed");
        audio.play("alert");
        break;
      case "respawn":
        ui.alert("");
        ui.callout(event.reason === "shortcut" ? "Back to the last checkpoint" : "Back on track");
        break;
      case "finish":
        finish();
        break;
    }
    if (event.type === "gate" && !race.wrongWay) ui.alert("");
  }

  /* Three short lessons, each shown until the player has done it once. */
  function coach(dt) {
    var race = game.race;
    var step = store.state.hints;
    if (step >= 3 || race.phase !== "racing") return;
    var car = race.car;
    hintAge += dt;
    if (car.sliding && !car.offTrack) slideTime += dt;
    var done = false;
    if (step === 0) {
      ui.hint(ES.input.isTouch() ? "Hold a turn, tap Brake to slide" : "Hold a hard turn, tap brake to slide");
      done = slideTime > 0.7;
    } else if (step === 1) {
      ui.hint("Sliding charges your turbo");
      done = car.turbo > 0.6;
    } else {
      ui.hint(ES.input.isTouch() ? "Hold Turbo on the straight" : "Hold Space on the straight for turbo");
      done = car.boosting;
    }
    if (done && hintAge > 2) {
      store.state.hints = step + 1;
      store.save();
      hintAge = 0;
      if (step === 2) ui.hint("");
    }
  }

  /* ---------- frame ---------- */

  function simulate(dt) {
    var race = game.race;
    var car = race.car;
    var input;
    if (game.mode === "race" && race.phase !== "finished") {
      var at = render.toScreen(pose.x, pose.y);
      at.angle = pose.h + render.cameraAngle();
      input = ES.input.read(at);
      throttle = input.throttle;
    }
    carry += dt;
    while (carry >= DT) {
      carry -= DT;
      prev.x = car.x;
      prev.y = car.y;
      prev.h = car.h;
      race.step(input || game.driver.drive(race));
      if (++marks % 2 === 0 && race.phase !== "countdown") render.markWheels(car);
      var events = race.drain();
      for (var i = 0; i < events.length; i++) handle(events[i]);
      if (input && race.phase === "finished") input = null;
    }
    var t = carry / DT;
    pose.x = U.lerp(prev.x, car.x, t);
    pose.y = U.lerp(prev.y, car.y, t);
    pose.h = U.lerpAngle(prev.h, car.h, t);
  }

  /* Steps the resolution down when a device cannot hold the frame rate. */
  function watchSpeed(raw) {
    if (document.hidden || raw > 0.25) return;
    slow.frames++;
    slow.time += raw;
    if (slow.frames < 90) return;
    var average = slow.time / slow.frames;
    slow.frames = 0;
    slow.time = 0;
    if (average > 0.0215 && slow.level < 3) {
      slow.level++;
      render.setQuality([1, 0.8, 0.62, 0.5][slow.level]);
    }
  }

  function frame(now) {
    root.requestAnimationFrame(frame);
    var raw = Math.max(0, (now - lastFrame) / 1000);
    lastFrame = now;
    if (document.hidden) return;
    watchSpeed(raw);
    var dt = Math.min(raw, 0.1);
    var frozen = game.paused || game.mode === "ad";
    if (!frozen) simulate(dt);

    var race = game.race;
    var ghost = null;
    if (game.mode === "race") {
      if (game.ghost && race.lap > race.lapTimes.length && ES.race.ghostAt(game.ghost, race.lapTime, ghostPose)) {
        ghost = ghostPose;
      }
      if (!frozen) {
        coach(dt);
        ui.hud(race, ghost);
        audio.update(race.car, throttle, 1);
        if (race.phase === "finished") {
          game.endTimer -= dt;
          if (game.endTimer <= 0) showResults();
        }
      }
    } else if (game.mode !== "ad") {
      audio.update(null);
    }

    render.draw({
      car: race.car,
      pose: pose,
      ghost: ghost,
      chase: chase(),
      aside: game.mode === "title",
      chain: race.chain.active ? race.chain.mult : 1,
      moving: !frozen && race.phase !== "countdown",
      dt: frozen ? 0 : dt
    });
  }

  /* ---------- controls ---------- */

  function toggleMute() {
    store.state.muted = !store.state.muted;
    store.save();
    audio.setMuted(store.state.muted);
    ui.setMuted(store.state.muted);
  }

  function toggleCamera() {
    store.state.camera = chase() ? "fixed" : "chase";
    store.save();
    paintToggles();
  }

  function paintToggles() {
    $("btn-camera").textContent = chase() ? "Camera: chase" : "Camera: fixed";
    $("btn-music").textContent = store.state.music ? "Music on" : "Music off";
  }

  function openTracksScreen() {
    ui.buildCards(game.index, function (index) {
      audio.play("click");
      if (game.mode === "results") raceAfterBreak(index);
      else
        fade(function () {
          startRun(index);
        });
    });
    ui.push("tracks");
  }

  function play() {
    if (game.mode !== "title") return;
    fade(function () {
      startRun(game.index);
    });
  }

  function restartRun() {
    if (game.mode !== "race" || game.race.phase === "finished") return;
    fade(function () {
      startRun(game.index);
    });
  }

  function closeTop() {
    var top = ui.current();
    if (top === "tracks" || top === "info") ui.pop();
    else if (top === "pause") setPaused(false);
  }

  function onKey(event) {
    var code = event.code;
    audio.unlock();
    var open = ui.current();
    if (code === "KeyM") toggleMute();
    else if (code === "Escape") {
      if (open) closeTop();
      else setPaused(true);
    } else if (code === "KeyP") {
      if (open === "pause") setPaused(false);
      else if (!open) setPaused(true);
    } else if (code === "KeyC" && !open) toggleCamera();
    else if (code === "KeyR" && (!open || open === "pause")) restartRun();
    else if (open) {
      if (code === "ArrowDown" || code === "ArrowRight") {
        event.preventDefault();
        ui.moveFocus(1);
      } else if (code === "ArrowUp" || code === "ArrowLeft") {
        event.preventDefault();
        ui.moveFocus(-1);
      } else if ((code === "Enter" || code === "Space") && document.activeElement === document.body) {
        event.preventDefault();
        if (open === "title") play();
        else if (open === "pause") setPaused(false);
        else if (open === "results") raceAfterBreak(game.index);
      }
    }
  }

  function bind(id, action) {
    $(id).addEventListener("click", function () {
      audio.unlock();
      audio.play("click");
      action();
    });
  }

  function onResize() {
    render.resize();
    ui.layout();
  }

  function boot() {
    store.load();
    if (!store.unlocked(store.state.last)) store.state.last = 0;
    render.init($("view"));
    reducedQuery = root.matchMedia("(prefers-reduced-motion: reduce)");
    render.setReduced(reducedQuery.matches);
    reducedQuery.addEventListener("change", function () {
      render.setReduced(reducedQuery.matches);
    });

    ES.input.init({
      canvas: $("view"),
      layer: $("pads"),
      pads: {
        left: $("pad-left"),
        right: $("pad-right"),
        brake: $("pad-brake"),
        turbo: $("pad-turbo")
      },
      actions: { key: onKey, mode: ui.layout }
    });

    bind("btn-play", play);
    bind("btn-tracks", openTracksScreen);
    bind("btn-info", function () {
      ui.push("info");
    });
    bind("btn-title-mute", toggleMute);
    bind("btn-mute", toggleMute);
    bind("btn-pause", function () {
      setPaused(true);
    });
    bind("btn-resume", function () {
      setPaused(false);
    });
    bind("btn-restart", restartRun);
    bind("btn-pause-tracks", openTracksScreen);
    bind("btn-pause-info", function () {
      ui.push("info");
    });
    bind("btn-music", function () {
      store.state.music = !store.state.music;
      store.save();
      audio.setMusic(store.state.music);
      paintToggles();
    });
    bind("btn-camera", toggleCamera);
    bind("btn-next", function () {
      raceAfterBreak(game.index + 1);
    });
    bind("btn-again", function () {
      raceAfterBreak(game.index);
    });
    bind("btn-bonus", bonusLap);
    bind("btn-res-tracks", openTracksScreen);
    bind("btn-ad-skip", function () {
      ES.ads.dismiss();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (node) {
      node.addEventListener("click", closeTop);
    });

    root.addEventListener("pointerdown", audio.unlock);
    root.addEventListener("pointerup", audio.unlock);
    root.addEventListener("resize", onResize);
    root.addEventListener("orientationchange", onResize);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        ES.input.release();
        setPaused(true);
        audio.setDucked(true);
      } else {
        lastFrame = performance.now();
        if (game.mode !== "ad") audio.setDucked(false);
      }
    });

    audio.setMuted(store.state.muted);
    audio.setMusic(store.state.music);
    ui.setMuted(store.state.muted);
    paintToggles();
    showTitle(store.state.last);
    ui.layout();
    root.requestAnimationFrame(function (now) {
      lastFrame = now;
      frame(now);
    });
  }

  ES.game = game;
  boot();
})(window);
