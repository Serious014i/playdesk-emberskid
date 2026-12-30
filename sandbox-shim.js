/*
 * Runs before every other script. The game is served in an opaque-origin
 * frame where touching localStorage throws, so swap in a memory-backed store.
 */
(function () {
  "use strict";

  function memoryStore() {
    var data = Object.create(null);
    return {
      getItem: function (key) {
        key = String(key);
        return key in data ? data[key] : null;
      },
      setItem: function (key, value) {
        data[String(key)] = String(value);
      },
      removeItem: function (key) {
        delete data[String(key)];
      },
      clear: function () {
        data = Object.create(null);
      },
      key: function (index) {
        return Object.keys(data)[index] || null;
      },
      get length() {
        return Object.keys(data).length;
      }
    };
  }

  var usable = false;
  try {
    var probe = "__emberskid_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    usable = true;
  } catch (err) {
    usable = false;
  }

  if (!usable) {
    try {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        value: memoryStore()
      });
    } catch (err) {
      window.__memoryStorage = memoryStore();
    }
  }

  ["pushState", "replaceState"].forEach(function (name) {
    try {
      var original = window.history[name];
      window.history[name] = function () {
        try {
          return original.apply(window.history, arguments);
        } catch (err) {
          return undefined;
        }
      };
    } catch (err) {
      /* history is read-only here; nothing in the game depends on it */
    }
  });
})();
