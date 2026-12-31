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
  async function source(m) {
    const url = await api.mediaSrc(m);
    if (api.isDemo || !window.caches) return url;
    if (blobs.has(url)) return blobs.get(url);
    try {
      const hit = await (await caches.open(CACHE)).match(url);
      if (hit) {
        const o = URL.createObjectURL(await hit.blob());
        blobs.set(url, o);
        return o;
      }
    } catch (e) {
    }
    return url;
  }
  let caching = false;
  async function prefetch() {
    if (api.isDemo || !window.caches || caching || !document.querySelector(".layer.on")) return;
    caching = true;
    try {
      const ids = new Set(data.items.filter((i) => i.screen_id === screenId).map((i) => i.media_id));
      const wanted = data.media.filter((m) => ids.has(m.id)).map((m) => m.url);
      const cache = await caches.open(CACHE);
      for (const req of await cache.keys()) if (!wanted.includes(req.url)) {
        await cache.delete(req);
        if (blobs.has(req.url)) {
          URL.revokeObjectURL(blobs.get(req.url));
          blobs.delete(req.url);
        }
      }
      for (const url of wanted) if (!await cache.match(url)) {
        try {
          await cache.add(url);
        } catch (e) {
        }
      }
    } finally {
      caching = false;
    }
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
    document.querySelectorAll(".layer").forEach((e) => e.remove());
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
    const fail = () => {
      if (mine !== run) return;
      el.remove();
      if (!document.querySelector(".layer.on")) $("idle").textContent = "Cannot play " + m.name + "\nThis TV may not support the file. Use MP4 H.264.\nRetrying\u2026";
      timer = setTimeout(next, 3e3);
    };
    const reveal = () => {
      if (mine !== run) return el.remove();
      el.classList.add("on");
      $("idle").textContent = "";
      const old = [...document.querySelectorAll(".layer")].filter((e) => e !== el);
      old.forEach((e) => e.tagName === "VIDEO" && (e.muted = true));
      setTimeout(() => old.forEach((e) => e.remove()), 700);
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
      // a slow first download keeps going as long as data is arriving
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
      timer = setTimeout(fail, 6e4);
    } else {
      el.alt = "";
      el.onload = () => {
        reveal();
        timer = setTimeout(next, item.duration * 1e3);
      };
    }
    el.src = await source(m);
    if (mine !== run) return;
    $("stage").appendChild(el);
    if (m.type === "video") el.play().catch(() => {
      el.muted = true;
      el.play().catch(fail);
    });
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
    if (token !== null && s.reload_token !== token) {
      clearStage();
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
    const list = data.screens.filter((s) => s.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    $("list").innerHTML = "";
    list.forEach((s) => {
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
