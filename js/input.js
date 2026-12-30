/* Keyboard, touch buttons and press-to-drive mouse control. */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});
  var U = ES.util;

  var KEYS = {
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    ArrowUp: "gas",
    KeyW: "gas",
    ArrowDown: "brake",
    KeyS: "brake",
    Space: "turbo",
    ShiftLeft: "turbo",
    ShiftRight: "turbo"
  };

  var held = {};
  var touches = {};
  var pads = {};
  var mouse = { drive: false, brake: false, x: 0, y: 0, turboUntil: 0 };
  var out = { steer: 0, throttle: 0, brake: 0, turbo: false };
  var actions = {};
  var active = false;
  var touchMode = false;

  function setTouchMode(on) {
    if (touchMode === on) return;
    touchMode = on;
    document.documentElement.classList.toggle("touch", on);
    if (actions.mode) actions.mode(on);
  }

  function release() {
    held = {};
    touches = {};
    mouse.drive = false;
    mouse.brake = false;
    mouse.turboUntil = 0;
    paintPads();
  }

  function onKey(event, down) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var name = KEYS[event.code];
    if (name) {
      held[name + event.code] = down;
      if (active) {
        event.preventDefault();
        if (down) setTouchMode(false);
      }
    }
    if (down && !event.repeat && actions.key) actions.key(event);
  }

  function isHeld(name) {
    for (var k in held) {
      if (held[k] && k.indexOf(name) === 0) return true;
    }
    return false;
  }

  function isTouched(name) {
    for (var id in touches) if (touches[id] === name) return true;
    return false;
  }

  function paintPads() {
    for (var name in pads) pads[name].classList.toggle("down", isTouched(name));
  }

  /* A thumb may slide from one button to its neighbour without lifting. */
  function padAt(x, y, fallback) {
    var best = null;
    var bestD = Infinity;
    for (var name in pads) {
      var r = pads[name].getBoundingClientRect();
      if (!r.width) continue;
      var dx = Math.max(r.left - x, 0, x - r.right);
      var dy = Math.max(r.top - y, 0, y - r.bottom);
      var d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = name;
      }
    }
    return bestD < 44 ? best : fallback;
  }

  function bindTouch(layer) {
    layer.addEventListener("pointerdown", function (event) {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      var name = padAt(event.clientX, event.clientY, null);
      if (!name) return;
      event.preventDefault();
      if (event.pointerType !== "mouse") setTouchMode(true);
      try {
        layer.setPointerCapture(event.pointerId);
      } catch (err) {
        /* The pointer may already be gone. */
      }
      touches[event.pointerId] = name;
      paintPads();
    });
    layer.addEventListener("pointermove", function (event) {
      if (!touches[event.pointerId]) return;
      touches[event.pointerId] = padAt(event.clientX, event.clientY, touches[event.pointerId]);
      paintPads();
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (type) {
      layer.addEventListener(type, function (event) {
        delete touches[event.pointerId];
        paintPads();
      });
    });
  }

  function bindMouse(canvas) {
    canvas.addEventListener("pointerdown", function (event) {
      if (event.pointerType !== "mouse") {
        if (active) setTouchMode(true);
        return;
      }
      if (!active) return;
      setTouchMode(false);
      mouse.x = event.clientX;
      mouse.y = event.clientY;
    });
    canvas.addEventListener("mousedown", function (event) {
      if (!active) return;
      event.preventDefault();
      root.focus();
      if (event.button === 0) mouse.drive = true;
      if (event.button === 2) mouse.brake = true;
    });
    root.addEventListener("mouseup", function (event) {
      if (event.button === 0) mouse.drive = false;
      if (event.button === 2) mouse.brake = false;
    });
    root.addEventListener("mousemove", function (event) {
      mouse.x = event.clientX;
      mouse.y = event.clientY;
    });
    canvas.addEventListener(
      "wheel",
      function (event) {
        if (!active) return;
        event.preventDefault();
        mouse.turboUntil = performance.now() + 600;
      },
      { passive: false }
    );
    root.addEventListener("contextmenu", function (event) {
      event.preventDefault();
    });
  }

  function init(options) {
    actions = options.actions;
    pads = options.pads;
    root.addEventListener("keydown", function (event) {
      onKey(event, true);
    });
    root.addEventListener("keyup", function (event) {
      onKey(event, false);
    });
    root.addEventListener("blur", release);
    bindTouch(options.layer);
    bindMouse(options.canvas);
    var coarse = false;
    try {
      coarse = root.matchMedia("(pointer: coarse)").matches;
    } catch (err) {
      coarse = false;
    }
    setTouchMode(coarse);
  }

  /* carOnScreen: { x, y, angle } in CSS pixels, for mouse steering. */
  function read(carOnScreen) {
    var left = isHeld("left") || isTouched("left");
    var right = isHeld("right") || isTouched("right");
    var brake = isHeld("brake") || isTouched("brake") || mouse.brake;
    out.steer = (right ? 1 : 0) - (left ? 1 : 0);
    out.throttle = isHeld("gas") ? 1 : 0;
    out.brake = brake ? 1 : 0;
    out.turbo = isHeld("turbo") || isTouched("turbo") || performance.now() < mouse.turboUntil;
    if (mouse.drive && carOnScreen) {
      out.throttle = 1;
      var dx = mouse.x - carOnScreen.x;
      var dy = mouse.y - carOnScreen.y;
      if (!left && !right && Math.hypot(dx, dy) > 14) {
        var error = U.wrapAngle(Math.atan2(dy, dx) - carOnScreen.angle);
        out.steer = Math.abs(error) < 0.04 ? 0 : U.clamp(error * 1.6, -1, 1);
      }
    }
    if (touchMode) out.throttle = 1;
    if (brake) out.throttle = 0;
    return out;
  }

  ES.input = {
    init: init,
    read: read,
    release: release,
    setActive: function (value) {
      active = value;
      release();
    },
    isTouch: function () {
      return touchMode;
    }
  };
})(window);
