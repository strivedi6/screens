(function() {
  const { api, isLive } = window.Signage;
  const $ = (id) => document.getElementById(id);
  const store = {
    get: (k) => {
      try {
        return JSON.parse(localStorage.getItem(k));
      } catch (e) {
        return null;
      }
    },
    set: (k, v) => {
      try {
        v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {
      }
    }
  };
  const CACHE = "signage-media";
  let data = store.get("sg-data") || { screens: [], media: [], items: [] };
  let screenId = store.get("sg-screen");
  let current = null, currentKey = "", timer = null, token = null, run = 0, loaded = false, seq = 0;
  const blobs = /* @__PURE__ */ new Map();
  const screen = () => data.screens.find((s) => s.id === screenId);
  const playlist = () => data.items.filter((i) => i.screen_id === screenId && isLive(i) && data.media.some((m) => m.id === i.media_id)).sort((a, b) => a.position - b.position);
  const keyOf = (i) => i ? [i.id, i.media_id, i.duration, i.fit, i.sound].join("|") : "";
  const loading = /* @__PURE__ */ new Map();
  function source(m) {
    if (api.isDemo) return api.mediaSrc(m);
    const url = m.url;
    if (blobs.has(url)) return Promise.resolve(blobs.get(url));
    if (!loading.has(url)) loading.set(url, download(url).then((local) => {
      loading.delete(url);
      return local;
    }));
    return loading.get(url);
  }
  async function download(url) {
    try {
      let cache = null, res = null;
      try {
        cache = await caches.open(CACHE);
        res = await cache.match(url);
      } catch (e) {
      }
      const saved2 = !!res;
      if (!res) res = await fetch(url + (url.indexOf("?") < 0 ? "?dl=1" : "&dl=1"));
      if (!res.ok) return url;
      const blob = await res.blob();
      if (!saved2 && !api.isDemo && screenId) api.downloaded(screenId, blob.size).catch(() => {
      });
      if (!saved2 && cache) {
        try {
          await cache.put(url, new Response(blob, { headers: { "Content-Type": blob.type } }));
        } catch (e) {
        }
      }
      const local = URL.createObjectURL(blob);
      blobs.set(url, local);
      return local;
    } catch (e) {
      return url;
    }
  }
  async function saved(m) {
    if (blobs.has(m.url)) return true;
    try {
      return !!await (await caches.open(CACHE)).match(m.url);
    } catch (e) {
      return false;
    }
  }
  const ready = (m) => Promise.race([source(m), new Promise((ok) => setTimeout(() => ok(m.url), 18e4))]);
  let caching = false;
  async function prefetch() {
    if (api.isDemo || caching || !document.querySelector(".layer.on")) return;
    caching = true;
    try {
      const ids = new Set(data.items.filter((i) => i.screen_id === screenId).map((i) => i.media_id));
      const wanted = data.media.filter((m) => ids.has(m.id));
      const keep = wanted.map((m) => m.url);
      const onScreen = [...document.querySelectorAll(".layer")].map((e) => e.src);
      for (const [url, local] of blobs) if (!keep.includes(url) && !onScreen.includes(local)) {
        URL.revokeObjectURL(local);
        blobs.delete(url);
      }
      try {
        const cache = await caches.open(CACHE);
        for (const req of await cache.keys()) if (!keep.includes(req.url)) await cache.delete(req);
      } catch (e) {
      }
      for (const m of wanted) await source(m);
    } finally {
      caching = false;
    }
  }
  function drop(el) {
    if (el.tagName === "VIDEO") {
      el.onplaying = el.onended = el.onerror = el.onwaiting = el.onprogress = null;
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    el.remove();
  }
  function layout() {
    const s = screen();
    if (!s) return;
    const turned = s.rotation === 90 || s.rotation === 270;
    const W = turned ? innerHeight : innerWidth, H = turned ? innerWidth : innerHeight;
    const ratio = s.orientation === "portrait" ? 9 / 16 : 16 / 9;
    const w = Math.min(W, H * ratio), h = w / ratio;
    Object.assign($("stage").style, { width: w + "px", height: h + "px", transform: "translate(-50%,-50%) rotate(".concat(s.rotation || 0, "deg)") });
  }
  function clearStage() {
    run++;
    clearTimeout(timer);
    current = null;
    currentKey = "";
    document.querySelectorAll(".layer").forEach(drop);
  }
  async function show(item) {
    clearTimeout(timer);
    const mine = ++run;
    current = item;
    currentKey = keyOf(item);
    const m = data.media.find((x) => x.id === item.media_id);
    const el = document.createElement(m.type === "video" ? "video" : "img");
    el.className = "layer";
    el.style.objectFit = item.fit;
    if (!document.querySelector(".layer.on")) $("idle").textContent = "Loading " + m.name + "\u2026";
    let local = "", retried = false;
    const fail = () => {
      if (mine !== run) return;
      clearTimeout(timer);
      if (!retried && local && local !== m.url && !api.isDemo) {
        retried = true;
        el.src = local = m.url;
        if (m.type === "video") {
          timer = setTimeout(fail, 6e4);
          el.play().catch(() => {
          });
        }
        return;
      }
      drop(el);
      if (!document.querySelector(".layer.on")) $("idle").textContent = "Cannot play " + m.name + "\nThis TV may not support the file. Use MP4 H.264.\nRetrying\u2026";
      timer = setTimeout(next, 3e3);
    };
    const reveal = () => {
      if (mine !== run) return drop(el);
      el.classList.add("on");
      $("idle").textContent = "";
      const old = [...document.querySelectorAll(".layer")].filter((e) => e !== el);
      old.forEach((e) => e.tagName === "VIDEO" && (e.muted = true));
      setTimeout(() => old.forEach(drop), 700);
      prefetch();
    };
    el.onerror = fail;
    if (m.type === "video") {
      el.muted = !item.sound;
      el.playsInline = true;
      el.autoplay = true;
      el.preload = "auto";
      let started = false;
      el.onplaying = () => {
        started = true;
        clearTimeout(timer);
        reveal();
      };
      el.onended = () => mine === run && next();
      el.onprogress = () => {
        if (started || mine !== run) return;
        clearTimeout(timer);
        timer = setTimeout(fail, 6e4);
      };
      el.onwaiting = () => {
        if (!started) return;
        clearTimeout(timer);
        timer = setTimeout(next, 2e4);
      };
    } else {
      el.alt = "";
      el.onload = () => {
        reveal();
        timer = setTimeout(next, item.duration * 1e3);
      };
    }
    document.querySelectorAll("video.layer").forEach((v) => v.loop = true);
    local = api.isDemo || document.querySelector(".layer.on") || await saved(m) ? await ready(m) : m.url;
    if (mine !== run) return;
    if (mine !== run) return;
    if (m.type === "video") {
      document.querySelectorAll("video.layer").forEach(drop);
      timer = setTimeout(fail, 6e4);
    }
    el.src = local;
    $("stage").appendChild(el);
    if (m.type === "video") el.play().catch(() => {
      el.muted = true;
      el.play().catch(fail);
    });
  }
  /* A looping video that is still streaming downloads itself again every time round.
     Move it to the saved copy as soon as there is one, and count what it streams. */
  const tries = /* @__PURE__ */ new Map();
  function fromSaved(video, item) {
    const m = data.media.find((x) => x.id === item.media_id);
    if (api.isDemo || !m) return;
    const local = blobs.get(m.url);
    if (local) {
      if (video.src !== local) video.src = local;
      return;
    }
    if (video.src.indexOf("blob:") === 0) return;
    api.downloaded(screenId, m.size).catch(() => {
    });
    if ((tries.get(m.url) || 0) < 3 && !loading.has(m.url)) {
      tries.set(m.url, (tries.get(m.url) || 0) + 1);
      source(m);
    }
  }
  function next() {
    const list = playlist();
    if (!list.length) return idle();
    const at = list.findIndex((i) => current && i.id === current.id);
    const after = current ? list.find((i) => i.position > current.position) : null;
    const item = at >= 0 ? list[(at + 1) % list.length] : after || list[0];
    const only = list.length === 1 && current && item.id === current.id;
    const video = document.querySelector(".layer.on");
    if (only && keyOf(item) === currentKey && video) {
      current = item;
      if (video.tagName === "VIDEO") {
        fromSaved(video, item);
        video.currentTime = 0;
        video.play().catch(() => {
        });
      } else {
        clearTimeout(timer);
        timer = setTimeout(next, item.duration * 1e3);
      }
      return;
    }
    show(item);
  }
  function idle() {
    clearStage();
    $("idle").textContent = screen() ? screen().name + "\nNo content scheduled" : "";
    $("idle").style.whiteSpace = "pre-line";
  }
  let wiping = false;
  async function wipe() {
    $("idle").textContent = "Refreshing\u2026";
    loading.clear();
    for (const local of blobs.values()) URL.revokeObjectURL(local);
    blobs.clear();
    try {
      await caches.delete(CACHE);
    } catch (e) {
    }
  }
  function sync() {
    const s = screen();
    if (screenId && !s) {
      if (loaded) pick();
      return;
    }
    if (!s) return;
    layout();
    $("label").textContent = s.name;
    const list = playlist();
    if (wiping) return;
    if (token !== null && s.reload_token !== token) {
      clearStage();
      token = s.reload_token;
      if (token % 2) {
        wiping = true;
        wipe().then(() => {
          wiping = false;
          sync();
        });
        return;
      }
    }
    token = s.reload_token;
    if (!list.length) {
      if (current || !$("idle").textContent) idle();
      return;
    }
    if (!current) return show(list[0]);
    const same = list.find((i) => i.id === current.id);
    if (!same) next();
    else if (keyOf(same) !== currentKey) show(same);
    else current = same;
  }
  async function refresh() {
    const mine = ++seq;
    try {
      const fresh = await api.load(false);
      if (mine !== seq) return;
      data = fresh;
      loaded = true;
      store.set("sg-data", data);
      $("msg").textContent = api.isDemo ? "Demo mode: screens are shared only within this browser." : "";
    } catch (e) {
      $("msg").textContent = "Offline. Showing saved content.";
    }
    if ($("picker").hidden) {
      sync();
      prefetch();
    } else renderList();
  }
  function renderList() {
    const q = $("q").value.trim().toLowerCase();
    const secName = (s) => {
      const x = (data.sections || []).filter((c) => c.id === s.section_id)[0];
      return x ? x.name : "";
    };
    const byName = (a, b) => a.localeCompare(b, void 0, { numeric: true });
    const list = data.screens.filter((s) => (s.name + " " + secName(s)).toLowerCase().includes(q)).sort((a, b) => (!secName(a) - !secName(b)) || byName(secName(a), secName(b)) || byName(a.name, b.name));
    $("list").innerHTML = "";
    let last = "";
    list.forEach((s) => {
      const sec = secName(s) || ((data.sections || []).length ? "Other screens" : "");
      if (sec !== last) {
        const h = document.createElement("h2");
        h.textContent = last = sec;
        $("list").appendChild(h);
      }
      const b = document.createElement("button");
      const n = document.createElement("span");
      n.textContent = s.name;
      const o = document.createElement("small");
      o.textContent = s.orientation === "portrait" ? "Vertical 9:16" : "Horizontal 16:9";
      b.append(n, o);
      b.onclick = () => choose(s.id);
      $("list").appendChild(b);
    });
    if (!list.length) $("list").innerHTML = "<button disabled><small>" + (data.screens.length ? "No screen with that name" : "No screens yet. Add one in the admin.") + "</small></button>";
  }
  function pick() {
    clearStage();
    screenId = null;
    token = null;
    store.set("sg-screen", null);
    document.body.classList.remove("playing");
    $("stage").hidden = $("controls").hidden = true;
    $("picker").hidden = false;
    renderList();
  }
  function choose(id, gesture = true) {
    screenId = id;
    token = null;
    store.set("sg-screen", id);
    $("picker").hidden = true;
    $("stage").hidden = false;
    document.body.classList.add("playing");
    if (gesture) fullscreen();
    wake();
    api.heartbeat(id).catch(() => {
    });
    sync();
    prefetch();
  }
  function fullscreen() {
    const d = document.documentElement;
    if (!document.fullscreenElement && d.requestFullscreen) d.requestFullscreen().catch(() => {
    });
    else if (d.webkitRequestFullscreen && !document.webkitFullscreenElement) d.webkitRequestFullscreen();
  }
  async function wake() {
    try {
      await navigator.wakeLock.request("screen");
    } catch (e) {
    }
  }
  let hide;
  function controls() {
    if ($("stage").hidden) return;
    $("controls").hidden = false;
    document.body.classList.add("show-controls");
    clearTimeout(hide);
    hide = setTimeout(() => {
      $("controls").hidden = true;
      document.body.classList.remove("show-controls");
    }, 4e3);
  }
  ["pointerdown", "mousemove", "keydown"].forEach((e) => addEventListener(e, controls));
  // Browsers only allow full screen from a press, so any press while playing brings it back.
  ["pointerdown", "keydown"].forEach((e) => addEventListener(e, (ev) => {
    if ($("stage").hidden || ev.key === "Escape") return;
    try {
      fullscreen();
    } catch (x) {
    }
  }));
  $("fs").onclick = fullscreen;
  $("change").onclick = pick;
  $("q").oninput = renderList;
  $("q").onkeydown = (e) => {
    if (e.key !== "Enter") return;
    const q = $("q").value.trim().toLowerCase();
    const m = data.screens.find((s) => s.name.toLowerCase() === q);
    if (m) choose(m.id);
  };
  addEventListener("resize", layout);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      wake();
      refresh();
    }
  });
  addEventListener("online", refresh);
  (async () => {
    await refresh();
    $("boot").parentNode.removeChild($("boot"));
    $("picker").hidden = false;
    const wanted = new URLSearchParams(location.search).get("screen");
    const match = wanted && data.screens.find((s) => s.name.toLowerCase() === wanted.toLowerCase());
    if (match) screenId = match.id;
    if (screenId && screen()) choose(screenId, false);
    else pick();
    let t;
    api.subscribe(() => {
      clearTimeout(t);
      t = setTimeout(refresh, 250);
    });
    setInterval(() => {
      if (screenId) sync();
    }, 1e3);
    setInterval(refresh, 3e4);
    setInterval(() => screenId && api.heartbeat(screenId).catch(() => {
    }), 3e4);
  })();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {
  });
})();
