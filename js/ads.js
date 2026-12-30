/*
 * Host ad bridge. The host answers with "completed", "skipped" or
 * "unavailable". Outside a host frame every request is "unavailable".
 */
(function (root) {
  "use strict";
  var ES = (root.ES = root.ES || {});

  var GIVE_UP_MS = 30000;
  var STATUSES = ["completed", "skipped", "unavailable"];
  var pending = null;
  var serial = 0;

  function hosted() {
    return root.parent !== root;
  }

  function settle(status) {
    if (!pending) return;
    var done = pending;
    pending = null;
    root.clearTimeout(done.timer);
    done.resolve(status);
  }

  root.addEventListener("message", function (event) {
    if (event.source !== root.parent) return;
    var data = event.data;
    if (!pending || !data || data.type !== "playdesk:ad-result") return;
    if (data.requestId !== pending.id) return;
    settle(STATUSES.indexOf(data.status) >= 0 ? data.status : "unavailable");
  });

  function request(placement, reason) {
    if (!hosted() || pending) return Promise.resolve("unavailable");
    return new Promise(function (resolve) {
      serial += 1;
      var id = "emberskid_" + Date.now().toString(36) + "_" + serial;
      pending = {
        id: id,
        resolve: resolve,
        timer: root.setTimeout(function () {
          settle("timeout");
        }, GIVE_UP_MS)
      };
      try {
        root.parent.postMessage(
          { type: "playdesk:ad-break", requestId: id, placement: placement, reason: reason },
          "*"
        );
      } catch (err) {
        settle("unavailable");
      }
    });
  }

  ES.ads = {
    hosted: hosted,
    request: request,
    /* Lets the player move on when no host is answering. */
    dismiss: function () {
      settle("dismissed");
    }
  };
})(window);
