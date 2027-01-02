var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
(function() {
  const cfg = window.SIGNAGE_CONFIG || {};
  const isDemo = !(cfg.supabaseUrl && cfg.supabaseKey);
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
  function demo() {
    let dbp;
    const db = () => dbp || (dbp = new Promise((ok, no) => {
      const r = indexedDB.open("signage-demo", 3);
      r.onupgradeneeded = () => ["screens", "media", "items", "blobs", "heartbeats", "folders", "sections"].forEach((s) => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s, { keyPath: s === "heartbeats" ? "screen_id" : "id" }));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    }));
    const run = async (store, mode, fn) => {
      const d = await db();
      return new Promise((ok, no) => {
        const tx = d.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => ok(req && req.result);
        tx.onerror = () => no(tx.error);
      });
    };
    const all = (s) => run(s, "readonly", (o) => o.getAll());
    const put = (s, v) => run(s, "readwrite", (o) => o.put(v));
    const del = (s, k) => run(s, "readwrite", (o) => o.delete(k));
    const bc = new BroadcastChannel("signage-demo");
    const ping = () => bc.postMessage(1);
    const urls = {};
    return {
      isDemo: true,
      async user() {
        return { email: "Demo mode" };
      },
      async signIn() {
      },
      async signOut() {
      },
      async load() {
        const [screens, media, items, heartbeats, folders] = await Promise.all([all("screens"), all("media"), all("items"), all("heartbeats"), all("folders")]);
        return { screens, media, items, heartbeats, folders, sections: await all("sections") };
      },
      async saveScreen(s) {
        const list = await all("screens");
        if (list.some((x) => x.id !== s.id && x.name.toLowerCase() === s.name.toLowerCase())) throw new Error("A screen with this name already exists.");
        const row = __spreadProps(__spreadValues({ reload_token: 0, rotation: 0, created_at: (/* @__PURE__ */ new Date()).toISOString() }, s), { id: s.id || uid() });
        await put("screens", row);
        ping();
        return row;
      },
      async deleteScreen(id) {
        for (const i of await all("items")) if (i.screen_id === id) await del("items", i.id);
        await del("screens", id);
        await del("heartbeats", id);
        ping();
      },
      async saveItems(rows) {
        for (const r of rows) await put("items", __spreadProps(__spreadValues({}, r), { id: r.id || uid() }));
        ping();
      },
      async deleteItem(id) {
        await del("items", id);
        ping();
      },
      async saveSection(f) {
        const list = await all("sections");
        if (list.some((x) => x.id !== f.id && x.name.toLowerCase() === f.name.toLowerCase())) throw new Error("A section with this name already exists.");
        const row = Object.assign({ created_at: new Date().toISOString() }, f, { id: f.id || uid() });
        await put("sections", row);
        ping();
        return row;
      },
      async deleteSection(id) {
        for (const s of await all("screens")) if (s.section_id === id) await put("screens", Object.assign({}, s, { section_id: null }));
        await del("sections", id);
        ping();
      },
      async setSection(ids, section_id) {
        for (const s of await all("screens")) if (ids.includes(s.id)) await put("screens", Object.assign({}, s, { section_id }));
        ping();
      },
      async saveFolder(f) {
        const list = await all("folders");
        if (list.some((x) => x.id !== f.id && x.name.toLowerCase() === f.name.toLowerCase())) throw new Error("A folder with this name already exists.");
        const row = __spreadProps(__spreadValues({ created_at: (/* @__PURE__ */ new Date()).toISOString() }, f), { id: f.id || uid() });
        await put("folders", row);
        ping();
        return row;
      },
      async deleteFolder(id) {
        for (const m of await all("media")) if (m.folder_id === id) await put("media", __spreadProps(__spreadValues({}, m), { folder_id: null }));
        await del("folders", id);
        ping();
      },
      async moveMedia(ids, folder_id) {
        for (const m of await all("media")) if (ids.includes(m.id)) await put("media", __spreadProps(__spreadValues({}, m), { folder_id }));
        ping();
      },
      async upload(file, meta, progress) {
        const id = uid();
        await put("blobs", { id, blob: file });
        const row = __spreadValues({ id, path: id, url: "", created_at: (/* @__PURE__ */ new Date()).toISOString() }, meta);
        await put("media", row);
        progress && progress(1);
        ping();
        return row;
      },
      async saveThumb(m, blob) {
        const url = await new Promise((ok) => {
          const r = new FileReader();
          r.onload = () => ok(r.result);
          r.readAsDataURL(blob);
        });
        const row = (await all("media")).filter((x) => x.id === m.id)[0];
        if (row) await put("media", Object.assign({}, row, { thumb: url }));
        ping();
      },
      async deleteMedia(m) {
        for (const i of await all("items")) if (i.media_id === m.id) await del("items", i.id);
        await del("media", m.id);
        await del("blobs", m.id);
        ping();
      },
      async mediaSrc(m) {
        if (urls[m.id]) return urls[m.id];
        const r = await run("blobs", "readonly", (o) => o.get(m.id));
        return r ? urls[m.id] = URL.createObjectURL(r.blob) : "";
      },
      async downloads() {
        return [];
      },
      async downloaded() {
      },
      async heartbeat(id) {
        await put("heartbeats", { screen_id: id, last_seen: (/* @__PURE__ */ new Date()).toISOString() });
      },
      subscribe(cb) {
        bc.onmessage = () => cb();
      }
    };
  }
  function cloud() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
    const check = (r) => {
      if (r.error) throw new Error(r.error.code === "23505" ? "A screen with this name already exists." : r.error.message);
      return r.data;
    };
    const changed = (r) => {
      const d = check(r);
      if (!d || !d.length) throw new Error("Not saved. Is your email listed in the admins table?");
      return d;
    };
    return {
      isDemo: false,
      async user() {
        const { data } = await sb.auth.getSession();
        return data.session && data.session.user;
      },
      async signIn(email, password) {
        check(await sb.auth.signInWithPassword({ email, password }));
      },
      async signOut() {
        await sb.auth.signOut();
      },
      async load(admin) {
        const [screens, media, items] = await Promise.all(["screens", "media", "items"].map(async (t) => check(await sb.from(t).select("*").limit(1e3))));
        const heartbeats = admin ? check(await sb.from("heartbeats").select("*")) : [];
        const folders = admin ? (await sb.from("folders").select("*")).data : [];
        const sections = (await sb.from("sections").select("*")).data || [];
        return { screens, media, items, heartbeats, folders, sections };
      },
      async saveScreen(s) {
        return changed(await sb.from("screens").upsert(__spreadProps(__spreadValues({}, s), { id: s.id || uid() })).select())[0];
      },
      async deleteScreen(id) {
        changed(await sb.from("screens").delete().eq("id", id).select());
      },
      async saveItems(rows) {
        if (rows.length) changed(await sb.from("items").upsert(rows.map((r) => __spreadProps(__spreadValues({}, r), { id: r.id || uid() }))).select());
      },
      async deleteItem(id) {
        changed(await sb.from("items").delete().eq("id", id).select());
      },
      async downloads(since) {
        const { data, error } = await sb.from("downloads").select("*").gte("hour", since).order("hour").limit(1e3);
        if (error) throw new Error("Could not read usage. Try again.");
        return data;
      },
      // resolves to null for people who may not manage users
      async manageUsers(body) {
        const { data, error } = await sb.functions.invoke("admin-users", { body });
        if (error) {
          const status = error.context && error.context.status;
          if (status === 403 && body.action === "list") return null;
          throw new Error("Could not reach user management. Try again.");
        }
        if (data.error) throw new Error(data.error);
        return data;
      },
      async saveSection(f) {
        const r = await sb.from("sections").upsert(Object.assign({}, f, { id: f.id || uid() })).select();
        if (r.error && r.error.code === "23505") throw new Error("A section with this name already exists.");
        return changed(r)[0];
      },
      async deleteSection(id) {
        changed(await sb.from("sections").delete().eq("id", id).select());
      },
      async setSection(ids, section_id) {
        if (ids.length) changed(await sb.from("screens").update({ section_id }).in("id", ids).select());
      },
      async saveFolder(f) {
        const r = await sb.from("folders").upsert(__spreadProps(__spreadValues({}, f), { id: f.id || uid() })).select();
        if (r.error && r.error.code === "23505") throw new Error("A folder with this name already exists.");
        return changed(r)[0];
      },
      async deleteFolder(id) {
        changed(await sb.from("folders").delete().eq("id", id).select());
      },
      async moveMedia(ids, folder_id) {
        changed(await sb.from("media").update({ folder_id }).in("id", ids).select());
      },
      async upload(file, meta, progress) {
        if (file.size > 50 * 1024 * 1024) throw new Error(file.name + " is over 50 MB. Compress it and try again.");
        const id = uid();
        const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = id + "." + ext;
        const { data } = await sb.auth.getSession();
        await new Promise((ok, no) => {
          const x = new XMLHttpRequest();
          x.open("POST", "".concat(cfg.supabaseUrl, "/storage/v1/object/media/").concat(path));
          x.setRequestHeader("Authorization", "Bearer " + data.session.access_token);
          x.setRequestHeader("apikey", cfg.supabaseKey);
          x.setRequestHeader("Content-Type", file.type);
          x.setRequestHeader("cache-control", "max-age=31536000");
          x.upload.onprogress = (e) => e.lengthComputable && progress && progress(e.loaded / e.total);
          x.onload = () => x.status < 300 ? ok() : no(new Error("Upload failed: " + x.responseText));
          x.onerror = () => no(new Error("Upload failed. Check your connection."));
          x.send(file);
        });
        const url = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
        return changed(await sb.from("media").insert(__spreadValues({ id, path, url }, meta)).select())[0];
      },
      async saveThumb(m, blob) {
        const path = "t-" + m.id + ".jpg";
        check(await sb.storage.from("media").upload(path, blob, { upsert: true, cacheControl: "31536000", contentType: "image/jpeg" }));
        changed(await sb.from("media").update({ thumb: sb.storage.from("media").getPublicUrl(path).data.publicUrl }).eq("id", m.id).select());
      },
      async deleteMedia(m) {
        changed(await sb.from("media").delete().eq("id", m.id).select());
        check(await sb.storage.from("media").remove([m.path, "t-" + m.id + ".jpg"]));
      },
      async mediaSrc(m) {
        return m.url;
      },
      async heartbeat(id) {
        await sb.rpc("screen_heartbeat", { p_screen: id });
      },
      async downloaded(id, bytes) {
        await sb.rpc("screen_downloaded", { p_screen: id, p_bytes: bytes });
      },
      subscribe(cb) {
        const ch = sb.channel("signage");
        ["screens", "media", "items", "folders", "sections"].forEach((table) => ch.on("postgres_changes", { event: "*", schema: "public", table }, cb));
        ch.subscribe((status) => status === "SUBSCRIBED" && cb());
      }
    };
  }
  function isLive(i, now = /* @__PURE__ */ new Date()) {
    if (!i.enabled) return false;
    if (i.start_at && now < new Date(i.start_at)) return false;
    if (i.end_at && now >= new Date(i.end_at)) return false;
    const mins = now.getHours() * 60 + now.getMinutes();
    const m = (t) => {
      const [h, mm] = t.split(":");
      return +h * 60 + +mm;
    };
    const from = i.time_from ? m(i.time_from) : 0, to = i.time_to ? m(i.time_to) : 1440;
    let day = now.getDay(), inside;
    if (from < to) inside = mins >= from && mins < to;
    else if (from > to) {
      inside = mins >= from || mins < to;
      if (mins < to) day = (day + 6) % 7;
    } else inside = true;
    return inside && (i.days || []).includes(day);
  }
  window.Signage = { isLive, api: isDemo ? demo() : cloud() };
})();
