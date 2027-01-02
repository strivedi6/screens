(function () {
  const { api, isLive } = window.Signage;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  let db = { screens: [], media: [], items: [], heartbeats: [], folders: [], sections: [] };
  let openSection = null;
  const closed = new Set((() => { try { return JSON.parse(localStorage.getItem('sg-closed')) || []; } catch { return []; } })());
  let lastSync = null, syncError = false;
  let tab = 'home', openScreen = null, openFolder = null, openSetting = null, user = null, seq = 0;
  const srcs = {};

  const buzz = () => navigator.vibrate && navigator.vibrate(10);
  let tt;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }

  /* Save buttons disable and spin until the work is done. */
  async function busy(btn, fn) {
    if (btn.disabled) return;
    const html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>'; buzz();
    try { await fn(); } catch (e) { toast(e.message || 'Something went wrong'); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
  }

  async function reload() {
    const mine = ++seq;
    let fresh;
    try { fresh = await api.load(true); }
    catch (e) { if (mine === seq && lastSync) { syncError = true; render(); } throw e; }
    if (mine !== seq) return;
    lastSync = Date.now(); syncError = false;
    for (const m of fresh.media) if (!srcs[m.id]) srcs[m.id] = await api.mediaSrc(m);
    db = fresh; render();
    makeThumbs().catch(() => {});
  }

  /* ---------- helpers ---------- */
  const media = id => db.media.find(m => m.id === id);
  const itemsOf = sid => db.items.filter(i => i.screen_id === sid && media(i.media_id)).sort((a, b) => a.position - b.position);
  const online = sid => { const h = db.heartbeats.find(x => x.screen_id === sid); return h && Date.now() - new Date(h.last_seen) < 90000; };
  const ratio = s => s.orientation === 'portrait' ? 'Vertical · 9:16' : 'Horizontal · 16:9';
  /* Lists show a small saved picture for a video, so browsing never downloads the video itself. */
  const thumb = (m, cls = '', fit = 'cover') => m.type === 'video' && !m.thumb
    ? `<i class="noposter ${cls}">▶</i>`
    : `<img class="${cls}" style="object-fit:${fit}" src="${esc(m.type === 'video' ? m.thumb : srcs[m.id])}" alt="" loading="lazy">`;
  const player = m => `<video class="preview" src="${esc(srcs[m.id])}" ${m.thumb ? `poster="${esc(m.thumb)}"` : ''} controls muted playsinline preload="none"></video>`;
  const fmt = d => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const local = iso => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  function status(i) {
    if (!i.enabled) return ['', 'Off'];
    if (i.end_at && new Date(i.end_at) <= new Date()) return ['', 'Ended'];
    return isLive(i) ? ['live', 'Live'] : ['soon', 'Scheduled'];
  }
  function summary(i, m) {
    const out = [m.type === 'video' ? 'Video' : i.duration + ' sec'];
    if (i.start_at) out.push('from ' + fmt(i.start_at));
    if (i.end_at) out.push('until ' + fmt(i.end_at));
    if (i.days.length < 7) out.push(i.days.slice().sort().map(d => DAYS[d]).join(' '));
    if (i.time_from || i.time_to) out.push((i.time_from || '00:00') + '–' + (i.time_to || '24:00'));
    return out.join(' · ');
  }
  const playerLink = s => new URL('screen.html' + (s ? '?screen=' + encodeURIComponent(s.name) : ''), location.href).href;
  async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Link copied'); } catch { prompt('Copy this link', text); } }

  /* ---------- pages ---------- */
  const icons = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7.5 9 7.5M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5"/></svg>',
    screens: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/></svg>',
    library: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.8"/><path d="M21 15l-5-5L5 21"/></svg>',
    settings: '<svg viewBox="0 0 24 24"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.8"/><circle cx="8" cy="17" r="2.8"/></svg>'
  };

  function render() {
    if (!user) return;
    document.body.classList.add('in');
    $('#tabs').hidden = false;
    if (!$('#tabs button')) {
      $('#tabs').innerHTML = [['home', 'Home'], ['screens', 'Screens'], ['library', 'Library'], ['settings', 'Settings']]
        .map(([k, n]) => `<button data-tab="${k}">${icons[k]}<span>${n}</span></button>`).join('');
      $$('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; openScreen = openFolder = openSetting = selected = null; buzz(); render(); });
    }
    $$('#tabs button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    document.body.classList.toggle('selecting', tab === 'library' && !!selected);
    ({ home: homePage, screens: screensPage, library: libraryPage, settings: settingsPage })[tab]();
  }

  /* The top bar stays put and only the part below it scrolls. Pictures and videos already
     on the phone are moved into the new page, so nothing reloads or flickers. */
  const kept = new Map();
  function page(html) {
    const app = $('#app');
    const key = [tab, openScreen, openFolder, openSetting].join('|');
    const top = app.dataset.key === key ? $('.scroll', app)?.scrollTop || 0 : 0;
    app.dataset.key = key;
    const el = document.createElement('div');
    el.className = 'page';
    el.innerHTML = html;
    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    scroll.append(...[...el.childNodes].filter(n => !n.classList?.contains('topbar')));
    el.append(scroll);
    const used = new Map();
    $$('img,video', el).forEach(node => {
      const id = node.getAttribute('src') + '|' + node.className;
      const n = used.get(id) || 0;
      used.set(id, n + 1);
      const list = kept.get(id) || kept.set(id, []).get(id);
      if (list[n]) { list[n].style.cssText = node.style.cssText; node.replaceWith(list[n]); }
      else list[n] = node;
    });
    app.replaceChildren(el);
    scroll.scrollTop = top;
    return el;
  }
  const wide = matchMedia('(min-width:760px)');
  wide.addEventListener?.('change', () => user && render());

  /* A bar that stays at the top while the page scrolls. */
  const topbar = (title, right = '', left = '', below = '') => `<div class="topbar"><div class="navrow">${left}<h1>${title}</h1><span class="acts">${right}</span></div>${below}</div>`;
  const shapeIcon = s => `<svg class="shapeicon" viewBox="0 0 30 30" aria-label="${ratio(s)}">${s.orientation === 'portrait' ? '<rect x="8" y="2" width="14" height="25" rx="3"/>' : '<rect x="2" y="7" width="26" height="15" rx="3"/>'}</svg>`;

  /* Even token: push (restart the playlist). Odd token: refresh (also download every file again). */
  const token = refresh => { const t = Date.now(); return t - (t % 2) + (refresh ? 1 : 0); };

  const firstName = () => {
    const n = user.user_metadata?.name || String(user.email || '').split(/[@._+\-\d]/)[0];
    return n ? n[0].toUpperCase() + n.slice(1) : 'there';
  };
  const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const go = (to, screen = null) => { tab = to; openScreen = screen; openFolder = openSetting = selected = null; buzz(); render(); };

  /* ---------- screen sections (a hotel, a floor) ---------- */
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const allScreens = () => db.screens.slice().sort(byName);
  const sections = () => (db.sections || []).slice().sort(byName);
  const sectionOf = s => sections().find(x => x.id === s.section_id);
  function grouped() {
    const list = allScreens();
    if (!sections().length) return [{ sec: null, name: '', screens: list }];
    const out = sections().map(sec => ({ sec, name: sec.name, screens: list.filter(s => s.section_id === sec.id) }));
    const rest = list.filter(s => !sectionOf(s));
    if (rest.length) out.push({ sec: null, name: 'Not in a section', screens: rest });
    return out;
  }
  const plural = n => n + (n === 1 ? ' screen' : ' screens');

  async function push(screens, message) {
    const t = token(false);
    for (const x of screens) await api.saveScreen({ ...x, reload_token: t });
    await reload(); toast(message);
  }

  function sectionForm(sec) {
    const el = sheet(sec ? 'Rename Section' : 'New Section', `
      <div class="group"><div class="row"><input id="sname" type="text" placeholder="e.g. DXBAI · Floor 1" aria-label="Section name" maxlength="40" value="${esc(sec?.name)}"></div></div>
      <button class="filled" id="save">${sec ? 'Save' : 'Create Section'}</button>`);
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      const name = $('#sname', el).value.trim();
      if (!name) throw new Error('Enter a section name');
      const row = await api.saveSection({ ...(sec || {}), name });
      el.close(); await reload();
      if (!sec && db.screens.length) chooseScreens(row);
    });
  }

  function chooseScreens(sec) {
    const list = allScreens();
    const el = sheet(sec.name, `<div class="group"><button class="row action" id="every">Select All</button></div>
      <h2>Screens in this section</h2><div class="group">${list.map(s => pickRow(s, s.section_id === sec.id, s.section_id === sec.id ? ratio(s) : sectionOf(s) ? 'In ' + sectionOf(s).name : ratio(s))).join('')}</div>
      <button class="filled" id="save">Save</button>`);
    wirePicks(el);
    $('#every', el).onclick = () => { const on = $$('[data-s]', el).some(b => b.getAttribute('aria-pressed') !== 'true'); $$('[data-s]', el).forEach(b => setPick(b, on)); buzz(); };
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      const ids = picked(el);
      await api.setSection(list.filter(s => ids.includes(s.id) && s.section_id !== sec.id).map(s => s.id), sec.id);
      await api.setSection(list.filter(s => !ids.includes(s.id) && s.section_id === sec.id).map(s => s.id), null);
      el.close(); await reload(); toast('Saved ' + sec.name);
    });
  }

  function manageSection(sec) {
    const list = allScreens().filter(s => s.section_id === sec.id);
    const el = sheet(sec.name, `<div class="group"><button class="row action" id="members">Add or Remove Screens</button>
      ${list.length ? '<button class="row action" id="pushsec">Push to This Section</button>' : ''}<button class="row action" id="rename">Rename</button></div>
      <div class="group" style="margin-top:12px"><button class="row destructive" id="del">Delete Section</button></div>`);
    $('#members', el).onclick = () => { el.close(); chooseScreens(sec); };
    $('#rename', el).onclick = () => { el.close(); sectionForm(sec); };
    if (list.length) $('#pushsec', el).onclick = e => busy(e.currentTarget, async () => { await push(list, 'Pushed to ' + sec.name); el.close(); });
    $('#del', el).onclick = () => confirmSheet('Delete Section', `“${sec.name}” will be removed. Its screens and their content stay.`, 'Delete Section', async () => { await api.deleteSection(sec.id); openSection = null; el.close(); await reload(); });
  }

  /* Tick lists of screens, grouped by section with a select-all per section. */
  const pickRow = (s, on, sub) => `<button class="row" data-s="${s.id}" aria-pressed="${!!on}"><span class="check">${on ? '✓' : ''}</span>${shapeIcon(s)}<span class="grow"><b>${esc(s.name)}</b><span class="sub">${esc(sub)}</span></span></button>`;
  const setPick = (b, on) => { b.setAttribute('aria-pressed', on); $('.check', b).textContent = on ? '✓' : ''; };
  const picked = el => $$('[data-s][aria-pressed=true]', el).map(b => b.dataset.s);
  const wirePicks = el => $$('[data-s]', el).forEach(b => b.onclick = () => { setPick(b, b.getAttribute('aria-pressed') !== 'true'); buzz(); });
  const groupedPicks = () => grouped().filter(g => g.screens.length).map(g => `<div class="pickgroup">${g.name ? `<div class="sechead"><span class="grow">${esc(g.name)}</span><button type="button" class="link" data-all>Select all</button></div>` : ''}<div class="group">${g.screens.map(s => pickRow(s, false, ratio(s))).join('')}</div></div>`).join('');
  const wireGroupedPicks = el => {
    wirePicks(el);
    $$('[data-all]', el).forEach(a => a.onclick = () => { const rows = $$('[data-s]', a.closest('.pickgroup')); const on = rows.some(b => b.getAttribute('aria-pressed') !== 'true'); rows.forEach(b => setPick(b, on)); buzz(); });
  };

  /* Everything that needs a person, worst first. */
  function problems(screens, used) {
    const out = [];
    if (syncError) out.push({ bad: true, title: 'Sync failed', text: 'Showing data from ' + clock(lastSync) + '. Tap to try again.', retry: true });
    for (const s of screens.filter(s => !online(s.id))) {
      const h = db.heartbeats.find(x => x.screen_id === s.id);
      const missed = s.reload_token && (!h || new Date(h.last_seen) < s.reload_token);
      out.push({ bad: true, title: s.name + ' is offline', text: (h ? 'Last seen ' + fmt(h.last_seen) : 'Never connected') + (missed ? ' · has not received your last push' : ''), screen: s.id });
    }
    const full = used / LIMIT;
    if (full >= 0.8) out.push({ bad: full >= 0.95, title: full >= 0.95 ? 'Storage almost full' : 'Storage running low', text: mb(Math.max(0, LIMIT - used)) + ' left', storage: true });
    for (const s of screens) {
      const live = itemsOf(s.id).filter(i => isLive(i));
      const last = live.length && live.every(i => i.end_at) ? Math.max(...live.map(i => +new Date(i.end_at))) : 0;
      if (!live.length) out.push({ title: s.name + ' has nothing to show', text: 'Add content or check its schedule', screen: s.id });
      else if (last && last - Date.now() < 3 * 86400000) out.push({ title: s.name + ' content ends soon', text: 'Goes blank after ' + fmt(last), screen: s.id });
    }
    return out;
  }
  /* With many screens, four or more of the same problem become one line. */
  function summed(list) {
    const kinds = [[' is offline', 'screens are offline'], [' has nothing to show', 'screens have nothing to show'], [' content ends soon', 'screens have content ending soon']];
    let out = list;
    for (const [end, many] of kinds) {
      const same = out.filter(a => a.screen && a.title.endsWith(end));
      if (same.length < 4) continue;
      const one = { bad: same[0].bad, title: same.length + ' ' + many, text: same.slice(0, 3).map(a => a.title.slice(0, -end.length)).join(', ') + ' and ' + (same.length - 3) + ' more', screen: null };
      out = out.flatMap(a => a === same[0] ? [one] : same.includes(a) ? [] : [a]);
    }
    return out;
  }

  function homePage() {
    const screens = db.screens.slice().sort((a, b) => a.name.localeCompare(b.name));
    const used = db.media.reduce((t, m) => t + (m.size || 0), 0);
    const up = screens.filter(s => online(s.id)).length;
    const alerts = summed(problems(screens, used));
    const h = new Date().getHours();
    const hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const offline = screens.length - up;
    const state = syncError ? 'Sync failed' : !screens.length ? 'No screens yet' : offline ? `${offline} of ${screens.length} screens offline` : 'All Screens Online';
    const stat = (id, label, value, sub, warn) => `<button class="stat ${warn ? 'warn' : ''}" data-stat="${id}"><span>${label}</span><b>${value}</b><span>${sub}</span></button>`;
    const recent = newest(db.media).slice(0, 4);
    const p = page(topbar('Home') + `
      <div class="welcome"><b>${hello}, ${esc(firstName())}</b><span>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
      ${alerts.length ? `<h2>Needs attention</h2><div class="group">${alerts.map((a, n) => `<button class="row alert ${a.bad ? 'bad' : ''}" data-alert="${n}"><i>!</i><span class="grow"><b>${esc(a.title)}</b><span class="sub">${esc(a.text)}</span></span><span class="chev">›</span></button>`).join('')}</div>` : ''}
      <h2>Overview</h2><div class="stats">
        ${stat('screens', 'Screens', `${up}/${screens.length}`, 'connected', offline > 0)}
        ${stat('library', 'Media', db.media.length, db.media.length === 1 ? 'file' : 'files')}
        ${stat('storage', 'Storage', mb(used), 'of 1 GB', used / LIMIT >= 0.8)}</div>
      <h2>Quick actions</h2><div class="buttons two"><button class="filled" id="qadd">Add Content</button><button class="filled tinted" id="qman">Manage Screens</button></div>
      <h2>Recent content</h2>${recent.length ? tiles(recent) : '<p class="note">Nothing uploaded yet.</p>'}
      <h2>System status</h2><div class="group"><div class="row"><span class="dot ${syncError || offline ? 'used' : screens.length ? 'on' : ''}"></span><span class="grow"><b>${state}</b><span class="sub">Last synchronized ${lastSync ? clock(lastSync) : 'never'}</span></span></div></div>`);
    $$('[data-alert]', p).forEach(b => b.onclick = () => {
      const a = alerts[b.dataset.alert];
      if (a.retry) return busy(b, async () => { await reload(); toast('Synchronized'); });
      if (a.storage) { go('settings'); openSetting = 'storage'; return render(); }
      go('screens', a.screen);
    });
    $$('[data-stat]', p).forEach(b => b.onclick = () => {
      const k = b.dataset.stat;
      if (k !== 'storage') return go(k);
      tab = 'settings'; openSetting = 'storage'; buzz(); render();
    });
    $$('.tile', p).forEach(t => t.onclick = () => mediaSheet(media(t.dataset.id)));
    $('#qman', p).onclick = () => go('screens');
    $('#qadd', p).onclick = () => {
      if (!screens.length) { go('screens'); return screenForm(); }
      if (screens.length === 1) return addContent(screens[0]);
      const el = sheet('Add Content To', grouped().filter(g => g.screens.length).map(g => `${g.name ? `<h2>${esc(g.name)}</h2>` : ''}<div class="group">${g.screens.map(s => `<button class="row screenrow" data-s="${s.id}">${shapeIcon(s)}<span class="grow"><b>${esc(s.name)}</b><span class="sub">${ratio(s)}</span></span><span class="chev">›</span></button>`).join('')}</div>`).join(''));
      $$('[data-s]', el).forEach(b => b.onclick = () => { el.close(); addContent(screens.find(s => s.id === b.dataset.s)); });
    };
  }

  function screensPage() {
    const list = allScreens();
    if (!sections().some(x => x.id === openSection)) openSection = null;
    const shown = wide.matches && openSection && list.some(x => x.section_id === openSection) ? list.filter(x => x.section_id === openSection) : list;
    const s = shown.find(x => x.id === openScreen) || (wide.matches ? shown[0] : list.find(x => x.id === openScreen));
    openScreen = s ? s.id : null;
    const pushAll = list.length > 1 ? '<div class="buttons"><button class="filled tinted" id="all">Push to All Screens</button></div>' : '';
    const wireAll = p => {
      const all = $('#all', p);
      if (all) all.onclick = () => busy(all, () => push(list, 'Pushed to all screens'));
    };
    const add = '<button class="round" id="add" aria-label="Add screen">+</button>';
    const newSec = '<button class="link" id="newsec">New Section</button>';
    if (!s && (list.length || sections().length)) {
      const row = x => `<button class="row screenrow" data-id="${x.id}">${shapeIcon(x)}<span class="grow"><b>${esc(x.name)}</b><span class="sub"><span class="dot ${online(x.id) ? 'on' : ''}"></span>${online(x.id) ? 'Online' : 'Offline'} · ${itemsOf(x.id).filter(i => isLive(i)).length} live</span></span><span class="chev">›</span></button>`;
      const body = grouped().map(g => {
        const key = g.sec ? g.sec.id : 'none', shut = closed.has(key);
        const head = g.name ? `<div class="sechead"><button class="grow" data-fold="${key}" aria-expanded="${!shut}"><i>${shut ? '▸' : '▾'}</i><span><b>${esc(g.name)}</b><span class="sub">${plural(g.screens.length)} · ${g.screens.filter(x => online(x.id)).length} online</span></span></button>${g.sec ? `<button class="link" data-manage="${key}">Manage</button>` : ''}</div>` : '';
        const rows = shut ? '' : g.screens.length ? `<div class="group">${g.screens.map(row).join('')}</div>` : `<div class="group"><button class="row action" data-fill="${key}">Add Screens</button></div>`;
        return head + rows;
      }).join('');
      const p = page(topbar('Screens', newSec + add) + body + pushAll);
      $('#newsec', p).onclick = () => sectionForm();
      $$('[data-fold]', p).forEach(b => b.onclick = () => { const k = b.dataset.fold; closed.has(k) ? closed.delete(k) : closed.add(k); try { localStorage.setItem('sg-closed', JSON.stringify([...closed])); } catch {} buzz(); render(); });
      $$('[data-manage]', p).forEach(b => b.onclick = () => manageSection(sections().find(x => x.id === b.dataset.manage)));
      $$('[data-fill]', p).forEach(b => b.onclick = () => db.screens.length ? chooseScreens(sections().find(x => x.id === b.dataset.fill)) : screenForm());
      $$('[data-id]', p).forEach(b => b.onclick = () => { openScreen = b.dataset.id; buzz(); render(); });
      $('#add', p).onclick = () => screenForm();
      wireAll(p);
      return;
    }
    if (!s) {
      const p = page(topbar('Screens', add) + `<div class="empty"><b>No Screens</b>Add your first screen, then open the screen link on the display.<button class="filled" id="add2">Add Screen</button></div>`);
      $$('#add,#add2', p).forEach(b => b.onclick = () => screenForm());
      return;
    }
    const chips = !wide.matches || !sections().length ? '' : `<div class="chips"><button data-sec="" aria-pressed="${!openSection}">All</button>${sections().map(x => `<button data-sec="${x.id}" aria-pressed="${x.id === openSection}">${esc(x.name)}</button>`).join('')}${openSection ? '<button class="link" id="manage">Manage</button>' : ''}</div>`;
    const strip = !wide.matches ? '' : chips + `<div class="screentabs" role="tablist">${shown.map(x => `<button role="tab" data-id="${x.id}" aria-selected="${x.id === s.id}">${shapeIcon(x)}<span><i class="dot ${online(x.id) ? 'on' : ''}"></i>${esc(x.name)}</span></button>`).join('')}</div>`;
    const items = itemsOf(s.id);
    const scrolled = $('.screentabs')?.scrollLeft || 0;
    const bar = wide.matches
      ? topbar('Screens', `${newSec}<button class="link" id="edit">Edit</button>${add}`, '', strip)
      : topbar(esc(s.name), '<button class="link" id="edit">Edit</button>', '<button class="link back" id="back" aria-label="Back to Screens">‹</button>');
    const p = page(bar + `
      <p class="note status"><span class="dot ${online(s.id) ? 'on' : ''}"></span>${online(s.id) ? 'Online' : 'Offline'} · ${ratio(s)}</p>
      <div class="buttons"><button class="filled" id="push">Push</button><button class="filled tinted" id="refresh">Refresh</button><button class="filled tinted" id="open">Preview</button></div>
      <h2>Playlist</h2>
      <div class="group">${items.map((i, n) => { const m = media(i.media_id), [c, t] = status(i); return `<div class="row" data-item="${i.id}">${thumb(m, 'thumb')}
        <button class="grow" data-edit style="text-align:left"><b>${esc(m.name)}</b><span class="sub"><span class="pill ${c}">${t}</span>${esc(summary(i, m))}</span></button>
        <span class="order"><button data-up aria-label="Move up" ${n ? '' : 'disabled'}>▲</button><button data-down aria-label="Move down" ${n < items.length - 1 ? '' : 'disabled'}>▼</button></span></div>`; }).join('')}
        <button class="row action" id="addc">Add Content</button></div>
      <p class="note">Changes reach the screen automatically. Push restarts the playlist. Refresh also downloads the files again, for a screen that looks stuck.</p>
      ${wide.matches ? pushAll : ''}`);
    if (wide.matches) {
      const tabs = $('.screentabs', p);
      tabs.scrollLeft = scrolled;
      $$('button', tabs).forEach(b => b.onclick = () => { openScreen = b.dataset.id; buzz(); render(); });
      $('#add', p).onclick = () => screenForm();
      $('#newsec', p).onclick = () => sectionForm();
      $$('.chips [data-sec]', p).forEach(b => b.onclick = () => {
        const sec = sections().find(x => x.id === b.dataset.sec);
        if (sec && !db.screens.some(x => x.section_id === sec.id)) return manageSection(sec);
        openSection = sec ? sec.id : null; buzz(); render();
      });
      if ($('#manage', p)) $('#manage', p).onclick = () => manageSection(sections().find(x => x.id === openSection));
      wireAll(p);
    } else $('#back', p).onclick = () => { openScreen = null; buzz(); render(); };
    $('#edit', p).onclick = () => screenForm(s);
    $('#open', p).onclick = () => previewSheet(s);
    const send = (btn, refresh, done) => busy(btn, async () => { await api.saveScreen({ ...s, reload_token: token(refresh) }); await reload(); toast(online(s.id) ? done : 'Saved. The screen updates when it comes online.'); });
    $('#push', p).onclick = e => send(e.currentTarget, false, 'Pushed to ' + s.name);
    $('#refresh', p).onclick = e => send(e.currentTarget, true, 'Refreshing ' + s.name);
    $('#addc', p).onclick = () => addContent(s);
    $$('.row[data-item]', p).forEach((row, n) => {
      const i = items[n];
      $('[data-edit]', row).onclick = () => itemForm(i);
      const move = async (d, btn) => busy(btn, async () => {
        const order = items.slice(); [order[n], order[n + d]] = [order[n + d], order[n]];
        await api.saveItems(order.map((x, k) => ({ ...x, position: k }))); await reload();
      });
      $('[data-up]', row).onclick = e => move(-1, e.currentTarget);
      $('[data-down]', row).onclick = e => move(1, e.currentTarget);
    });
  }

  const newest = list => list.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
  const folders = () => (db.folders || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const inFolder = id => db.media.filter(m => (m.folder_id || null) === id);
  const count = n => n + (n === 1 ? ' file' : ' files');
  /* width ÷ height of the real file, and a short name for it */
  const aspect = m => (m.width && m.height ? m.width / m.height : 1);
  function shape(m) {
    const r = aspect(m);
    const known = [['16:9', 16 / 9], ['9:16', 9 / 16], ['4:3', 4 / 3], ['3:4', 3 / 4], ['3:2', 3 / 2], ['2:3', 2 / 3], ['4:5', 4 / 5], ['5:4', 5 / 4], ['1:1', 1]].find(k => Math.abs(r - k[1]) / k[1] < 0.02);
    return known ? known[0] : m.width + '×' + m.height;
  }
  const size = b => !b ? '0 KB' : b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
  const day = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric', year: '2-digit' }) : '';
  /* The picture keeps its own shape inside an equal-sized box, as in the iOS Files app. */
  const pic = m => `<span class="pic"><span class="shot ${aspect(m) >= 4 / 3 ? 'wide' : 'tall'}" style="aspect-ratio:${aspect(m)}">${thumb(m)}${m.type === 'video' ? '<i class="play">▶</i>' : ''}</span></span>`;
  const tile = (m, extra = '', note = '') => `<button class="tile" data-id="${m.id}" aria-label="${esc(m.name)}" ${extra}>${pic(m)}<b>${esc(m.name)}</b><span class="sub">${day(m.created_at)}</span><span class="sub">${size(m.size)}${note ? ' · ' + note : ''}</span></button>`;
  const tiles = (list, extra) => `<div class="tiles">${list.map(m => tile(m, extra ? extra(m) : '')).join('')}</div>`;

  /* ---------- library: view, sorting, selecting ---------- */
  const prefs = Object.assign({ view: 'icons', sort: 'date', dir: -1 }, (() => { try { return JSON.parse(localStorage.getItem('sg-library')) || {}; } catch { return {}; } })());
  const savePrefs = () => { try { localStorage.setItem('sg-library', JSON.stringify(prefs)); } catch { } };
  const SORTS = { name: ['Name', 'A to Z', 'Z to A'], kind: ['Kind', 'A to Z', 'Z to A'], date: ['Date', 'Oldest to Newest', 'Newest to Oldest'], size: ['Size', 'Smallest to Largest', 'Largest to Smallest'] };
  let selected = null; // a Set while selecting
  const ext = m => (String(m.name).split('.').pop() || '').toLowerCase();
  const sorted = list => list.slice().sort((a, b) => {
    const k = prefs.sort;
    const d = k === 'date' ? String(a.created_at).localeCompare(String(b.created_at)) : k === 'size' ? (a.size || 0) - (b.size || 0) : k === 'kind' ? ext(a).localeCompare(ext(b)) : 0;
    return (d || byName(a, b)) * prefs.dir;
  });
  const folderIcon = '<svg class="folder" viewBox="0 0 48 40" aria-hidden="true"><path class="back" d="M2 7a4 4 0 014-4h11l5 5h20a4 4 0 014 4v4H2z"/><rect x="2" y="11" width="44" height="27" rx="4"/></svg>';
  const check = '<i class="check">✓</i>';

  function libraryPage() {
    const folder = folders().find(f => f.id === openFolder);
    if (!folder) openFolder = null;
    const files = sorted(inFolder(openFolder));
    if (selected) selected.forEach(id => { if (!files.some(m => m.id === id)) selected.delete(id); });
    const list = prefs.view === 'list';
    const inside = folder ? [] : folders().sort((a, b) => prefs.sort === 'name' ? byName(a, b) * prefs.dir : prefs.sort === 'date' ? String(a.created_at).localeCompare(String(b.created_at)) * prefs.dir : byName(a, b));
    const title = folder ? esc(folder.name) : 'Library';
    const head = selected
      ? topbar(selected.size ? selected.size + ' Selected' : 'Select', '<button class="link strong" id="done">Done</button>', '<button class="link" id="selall">Select All</button>')
      : topbar(title, '<button class="round" id="more" aria-label="More options" aria-haspopup="menu">⋯</button><button class="round" id="up" aria-label="Upload">+</button>', folder ? '<button class="link back" id="back" aria-label="Back to Library">‹</button>' : '');
    const mark = m => selected ? `aria-pressed="${selected.has(m.id)}"` : '';
    const fileRow = m => `<button class="row file" data-id="${m.id}" ${mark(m)}>${selected ? check : ''}${pic(m)}<span class="grow"><b>${esc(m.name)}</b><span class="sub">${day(m.created_at)} - ${size(m.size)}</span></span></button>`;
    const group = (name, items) => !items.length ? '' : `<h2 class="kind">${name}</h2>` + (list
      ? `<div class="rows">${items.map(fileRow).join('')}</div>`
      : `<div class="tiles">${items.map(m => tile(m, mark(m)).replace('<span class="pic">', (selected ? check : '') + '<span class="pic">')).join('')}</div>`);
    const dirs = !inside.length || selected ? '' : '<h2 class="kind">Folders</h2>' + (list
      ? `<div class="rows">${inside.map(f => `<button class="row file" data-f="${f.id}"><span class="pic">${folderIcon}</span><span class="grow"><b>${esc(f.name)}</b><span class="sub">${day(f.created_at)} - ${count(inFolder(f.id).length)}</span></span><span class="chev">›</span></button>`).join('')}</div>`
      : `<div class="tiles">${inside.map(f => `<button class="tile" data-f="${f.id}"><span class="pic">${folderIcon}</span><b>${esc(f.name)}</b><span class="sub">${count(inFolder(f.id).length)}</span></button>`).join('')}</div>`);
    const empty = files.length || inside.length ? '' : `<div class="empty"><b>${folder ? 'Empty Folder' : 'No Photos or Videos'}</b>${folder ? 'Upload here, or move files in from the library.' : 'Upload once, then use on any screen.'}<button class="filled" id="up2">Upload</button></div>`;
    const tools = selected ? `<div class="toolbar"><button class="link" id="pmove" ${selected.size && db.folders ? '' : 'disabled'}>Move</button><button class="link danger" id="pdel" ${selected.size ? '' : 'disabled'}>Delete</button></div>` : '';
    const p = page(head + dirs + group('Images', files.filter(m => m.type !== 'video')) + group('Videos', files.filter(m => m.type === 'video')) + empty + tools);
    if (tools) p.append($('.toolbar', p));
    const open = id => { openFolder = id; render(); };
    $$('#up,#up2', p).forEach(b => b.onclick = () => pickFiles(null, openFolder));
    $$('[data-f]', p).forEach(b => b.onclick = () => open(b.dataset.f));
    $$('[data-id]', p).forEach(t => t.onclick = () => {
      if (!selected) return mediaSheet(media(t.dataset.id));
      selected.has(t.dataset.id) ? selected.delete(t.dataset.id) : selected.add(t.dataset.id); buzz(); render();
    });
    if (selected) {
      $('#done', p).onclick = () => { selected = null; render(); };
      $('#selall', p).onclick = () => { files.forEach(m => selected.add(m.id)); render(); };
      $('#pmove', p).onclick = () => moveTo([...selected]);
      $('#pdel', p).onclick = () => deleteMany([...selected]);
      return;
    }
    if (folder) $('#back', p).onclick = () => open(null);
    $('#more', p).onclick = () => libraryMenu(folder, files);
  }

  function libraryMenu(folder, files) {
    const el = document.createElement('div');
    el.className = 'menuscrim';
    const item = (act, label, on, sub = '', off = false) => `<button role="menuitem" data-act="${act}" ${off ? 'disabled' : ''}><i>${on ? '✓' : ''}</i><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></button>`;
    const elsewhere = folder && db.media.some(m => m.folder_id !== folder.id);
    el.innerHTML = `<div class="menu" role="menu">
      ${item('select', 'Select', false, '', !files.length)}
      ${folder ? item('editf', 'Rename or Delete Folder') + item('movein', 'Move Files Here', false, '', !elsewhere) : db.folders ? item('newf', 'New Folder') : ''}
      <hr>${item('icons', 'Icons', prefs.view === 'icons')}${item('list', 'List', prefs.view === 'list')}
      <hr>${Object.entries(SORTS).map(([k, [n, asc, desc]]) => item('sort-' + k, n, prefs.sort === k, prefs.sort === k ? (prefs.dir > 0 ? asc : desc) : '')).join('')}</div>`;
    el.close = () => el.remove();
    el.onclick = e => {
      const b = e.target.closest('[data-act]');
      if (!b) { if (e.target === el) el.close(); return; }
      const act = b.dataset.act;
      el.close(); buzz();
      if (act === 'newf') return folderForm();
      if (act === 'editf') return folderForm(folder);
      if (act === 'movein') return moveSheet(folder);
      if (act === 'select') selected = new Set();
      else if (act.startsWith('sort-')) {
        const k = act.slice(5);
        prefs.dir = prefs.sort === k ? -prefs.dir : k === 'date' || k === 'size' ? -1 : 1;
        prefs.sort = k; savePrefs();
      } else { prefs.view = act; savePrefs(); }
      render();
    };
    $('#sheets').appendChild(el);
  }

  function moveTo(ids) {
    const el = sheet('Move ' + count(ids.length), `<div class="group">${folders().map(f => `<button class="row" data-to="${f.id}">${folderIcon}<span class="grow"><b>${esc(f.name)}</b></span></button>`).join('')}<button class="row action" data-to="">Library (no folder)</button></div>`);
    $$('[data-to]', el).forEach(b => b.onclick = () => busy(b, async () => { await api.moveMedia(ids, b.dataset.to || null); selected = null; el.close(); await reload(); toast('Moved'); }));
  }
  function deleteMany(ids) {
    const slots = db.items.filter(i => ids.includes(i.media_id)).length;
    confirmSheet('Delete ' + count(ids.length), `This removes ${ids.length === 1 ? 'the file' : 'these files'} and takes ${ids.length === 1 ? 'it' : 'them'} off ${slots} playlist slot${slots === 1 ? '' : 's'}.`, 'Delete ' + count(ids.length), async () => {
      try { for (const id of ids) { const m = media(id); if (m) { await api.deleteMedia(m); delete srcs[id]; } } }
      finally { selected = null; await reload(); }
    });
  }

  function folderForm(f) {
    const el = sheet(f ? 'Edit Folder' : 'New Folder', `
      <div class="group"><div class="row"><input id="fname" type="text" placeholder="Folder name, e.g. New Year" aria-label="Folder name" maxlength="40" value="${esc(f?.name)}"></div></div>
      <button class="filled" id="save">${f ? 'Save' : 'Create Folder'}</button>
      ${f ? '<div class="group" style="margin-top:24px"><button class="row destructive" id="del">Delete Folder</button></div>' : ''}`);
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      const name = $('#fname', el).value.trim();
      if (!name) throw new Error('Enter a folder name');
      const row = await api.saveFolder({ ...(f || {}), name });
      el.close(); openFolder = row.id; await reload();
    });
    if (f) $('#del', el).onclick = () => confirmSheet('Delete Folder', `“${f.name}” will be removed. Its files stay in the library and on their screens.`, 'Delete Folder', async () => { await api.deleteFolder(f.id); openFolder = null; el.close(); await reload(); });
  }

  function moveSheet(folder) {
    const chosen = new Set();
    const el = sheet('Move Files Here', `<h2>Tap to select</h2><div class="tiles">${newest(db.media.filter(m => m.folder_id !== folder.id)).map(m => tile(m, 'aria-pressed="false"')).join('')}</div><button class="filled" id="save">Move to ${esc(folder.name)}</button>`);
    $$('.tile', el).forEach(t => t.onclick = () => { chosen.has(t.dataset.id) ? chosen.delete(t.dataset.id) : chosen.add(t.dataset.id); t.setAttribute('aria-pressed', chosen.has(t.dataset.id)); buzz(); });
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      if (!chosen.size) throw new Error('Select at least one file');
      await api.moveMedia([...chosen], folder.id); el.close(); await reload();
    });
  }

  /* ---------- auto-delete ---------- */
  const WEEK = 7 * 864e5;
  /* A file is expired when it has been off every screen for a week, or every slot it has ended over a week ago. */
  function expired() {
    const cut = Date.now() - WEEK;
    return db.media.filter(m => {
      const slots = db.items.filter(i => i.media_id === m.id);
      if (slots.length) return slots.every(i => i.end_at && new Date(i.end_at) < cut);
      const since = m.unused_since || (api.isDemo ? m.created_at : null);
      return !!since && new Date(since) < cut;
    });
  }
  const autoOn = () => { try { return localStorage.getItem('sg-autoclean') === '1'; } catch { return false; } };
  const setAuto = v => { try { localStorage.setItem('sg-autoclean', v ? '1' : '0'); } catch { } };
  let cleaning = false;
  async function cleanup(list) {
    if (cleaning || !list.length) return;
    cleaning = true;
    let n = 0;
    try {
      for (const m of list) { await api.deleteMedia(m); delete srcs[m.id]; n++; }
    } finally {
      cleaning = false;
      if (n) { toast(`Deleted ${count(n).replace('file', 'unused file')}`); await reload(); }
    }
  }

  const LIMIT = 1024 ** 3; // Supabase free plan file storage
  const mb = b => b >= LIMIT ? (b / LIMIT).toFixed(2) + ' GB' : Math.round(b / 1048576) + ' MB';

  /* ---------- users ---------- */
  let users; // undefined: not asked yet, null: not allowed
  async function loadUsers() {
    const r = await api.manageUsers({ action: 'list' });
    users = r && r.users;
    if (tab === 'settings') render();
  }
  function userForm() {
    const el = sheet('Add User', `
      <div class="group"><div class="row"><input id="uemail" type="email" placeholder="Email" aria-label="Email" autocomplete="off" autocapitalize="off"></div>
        <div class="row"><input id="upass" type="password" placeholder="Password (8+ characters)" aria-label="Password" autocomplete="new-password"></div></div>
      <p class="note">They can manage screens, content and folders. They cannot add or remove users. Give them the password yourself.</p>
      <button class="filled" id="save">Add User</button>`);
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      await api.manageUsers({ action: 'create', email: $('#uemail', el).value, password: $('#upass', el).value });
      el.close(); await loadUsers(); toast('User added');
    });
  }

  /* Laid out like iPhone's Battery page. Downloads are counted by the screens, per hour. */
  let dl = null, dlAt = 0;
  const gb = b => b >= LIMIT ? (b / LIMIT).toFixed(2) + ' GB' : b >= 10485760 || !b ? Math.round(b / 1048576) + ' MB' : (b / 1048576).toFixed(1) + ' MB';
  async function showUsage(box) {
    try {
      if (!dl || Date.now() - dlAt > 60000) {
        const now = new Date();
        dlAt = Date.now();
        dl = api.downloads(new Date(Math.min(new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7))).toISOString());
      }
      box.innerHTML = usageHtml(await dl);
    } catch (e) {
      dl = null;
      box.innerHTML = `<div class="panel">${esc(e.message)}</div>`;
    }
  }
  function usageHtml(rows) {
    const now = new Date(), midnight = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
    const first = rows.length ? Math.min(...rows.map(r => +new Date(r.hour))) : Infinity;
    const days = [7, 6, 5, 4, 3, 2, 1, 0].map(n => {
      const from = midnight(n), to = midnight(n - 1);
      const mine = rows.filter(r => new Date(r.hour) >= from && new Date(r.hour) < to);
      const sum = list => list.reduce((t, r) => t + Number(r.bytes), 0);
      return { from, all: sum(mine), byNow: sum(mine.filter(r => new Date(r.hour).getHours() <= now.getHours())), counted: +to > first };
    });
    const today = days[7], before = days.slice(0, 7).filter(d => d.counted);
    const mean = k => before.length ? before.reduce((t, d) => t + d[k], 0) / before.length : 0;
    const usual = mean('byNow'), average = mean('all'), at = clock(now);
    const say = !rows.length ? 'No downloads counted yet. Screens report each file they fetch.'
      : !before.length ? 'Counting has just started. A comparison appears tomorrow.'
      : Math.abs(today.byNow - usual) <= Math.max(usual * 0.15, 1048576) ? `Screens have downloaded a similar amount today as they usually do by ${at}.`
      : `Screens have downloaded ${today.byNow > usual ? 'more' : 'less'} today than they usually do by ${at}.`;
    const top = Math.max(1, average, ...days.map(d => d.all));
    const pc = v => (v / top * 100).toFixed(1) + '%';
    const month = rows.filter(r => new Date(r.hour) >= new Date(now.getFullYear(), now.getMonth(), 1)).reduce((t, r) => t + Number(r.bytes), 0);
    const cap = 5 * LIMIT;
    return `<div class="panel"><p class="say">${say}</p><hr>
        <div class="figures"><span>Average<b>${before.length ? gb(average) : '–'}</b></span><span class="now">Today<b>${gb(today.all)}</b></span></div>
        <div class="chart" role="img" aria-label="Downloads for the last 8 days">
          <div class="plot">${average ? `<i class="avg" style="bottom:${pc(average)}"></i>` : ''}${days.map((d, n) => `<span class="${n === 7 ? 'now' : ''}" title="${d.from.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${gb(d.all)}">${d.all ? `<i class="all" style="height:${pc(d.all)}"></i>` : ''}${d.byNow ? `<i class="part" style="height:${pc(d.byNow)}"></i>` : ''}</span>`).join('')}</div>
          <div class="axis">${days.map((d, n) => `<span class="${n === 7 ? 'now' : ''}">${'SMTWTFS'[d.from.getDay()]}</span>`).join('')}</div></div>
        <div class="key"><span><em></em>All Day</span><span><em class="part"></em>Daily by ${at}</span></div></div>
      <h2 class="big-head">This Month</h2>
      <div class="panel"><div class="big">${gb(month)}</div><p class="say">of 5 GB downloads<span> · ${gb(Math.max(0, cap - month))} left</span></p>
        <span class="bar"><i style="width:${month ? Math.min(100, month / cap * 100) : 0}%;${month ? '' : 'min-width:0'}"></i></span></div>
      <p class="note">Counted by your screens, so it is an estimate. A screen starts counting once its page has been reloaded. Supabase’s own page has the official figure.</p>`;
  }

  function settingsPage() {
    const used = db.media.reduce((t, m) => t + (m.size || 0), 0);
    if (!api.isDemo && users === undefined) { users = null; loadUsers().catch(e => { users = undefined; toast(e.message); }); }
    const sections = {
      storage: ['Storage & Usage', `${mb(used)} of 1 GB used`],
      link: ['Screen Link', 'For your TVs and displays'],
      install: ['Install on Your Phone', 'iPhone, iPad and Android'],
      ...(users ? { users: ['Users', `${users.length} ${users.length === 1 ? 'person' : 'people'}`] } : {}),
      account: ['Account', user.email]
    };
    if (openSetting && !sections[openSetting]) openSetting = null;
    if (!openSetting) {
      const p = page(topbar('Settings') + `<div class="group">${Object.entries(sections).map(([k, [n, sub]]) => `<button class="row" data-sec="${k}"><span class="grow"><b>${n}</b><span class="sub">${esc(sub)}</span></span><span class="chev">›</span></button>`).join('')}</div>`);
      $$('[data-sec]', p).forEach(b => b.onclick = () => { openSetting = b.dataset.sec; buzz(); render(); });
      return;
    }
    const gone = expired();
    const body = {
      storage: () => `<div class="panel"><div class="big red">${Math.round(used / LIMIT * 100)}<small>%</small></div>
          <p class="say">${mb(used)} used<span>: ${mb(Math.max(0, LIMIT - used))} free of 1 GB</span></p>
          <span class="bar" role="img" aria-label="${mb(used)} of ${mb(LIMIT)} used"><i style="width:${Math.min(100, used / LIMIT * 100)}%"></i></span>
          <p class="say"><span>${count(db.media.length)}</span></p></div>
        <h2 class="big-head">Daily Usage</h2>
        <div id="usage"><div class="panel"><span class="spin"></span></div></div>
        <div class="group" style="margin-top:12px"><a class="row action" href="https://supabase.com/dashboard/org/qhifdpfievvvfrmtuzcs/usage" target="_blank" rel="noopener">Open Supabase Usage Page</a></div>
        <h2>Cleanup</h2><div class="group">
        <div class="row"><label for="auto" class="grow">Auto-delete unused files<span class="sub">After 7 days off every screen or expired</span></label><input id="auto" class="switch" type="checkbox" ${autoOn() ? 'checked' : ''}></div>
        <button class="row ${gone.length ? 'destructive' : 'muted'}" id="clean" ${gone.length ? '' : 'disabled'}>${gone.length ? 'Delete ' + count(gone.length) + ' Now' : 'Nothing to Delete'}</button></div>
        <p class="note">Auto-delete runs when you open the admin on this device. Deleted files cannot be restored.</p>`,
      link: () => `<div class="group"><button class="row" id="copy"><span class="grow"><b>Copy screen link</b><span class="sub">${esc(playerLink())}</span></span><span class="chev">›</span></button></div>
        <p class="note">Open this link on each display and choose its name.</p>`,
      install: () => `<div class="group"><div class="row"><span class="grow">iPhone / iPad<span class="sub">Safari → Share → Add to Home Screen</span></span></div><div class="row"><span class="grow">Android<span class="sub">Chrome → menu ⋮ → Install app</span></span></div></div>`,
      users: () => `<div class="group">${users.map(u => `<div class="row"><span class="grow"><b>${esc(u.email)}</b><span class="sub">${u.can_manage_users ? 'Manages users' : 'Editor'}</span></span>${u.can_manage_users ? '' : `<button class="link remove" data-user="${esc(u.email)}">Remove</button>`}</div>`).join('')}<button class="row action" id="adduser">Add User</button></div>`,
      account: () => `<div class="group"><div class="row"><span class="grow">${esc(user.email)}</span></div>${api.isDemo ? '' : '<button class="row destructive" id="out">Sign Out</button>'}</div>
        ${api.isDemo ? '<p class="note warn">Demo mode: content stays in this browser only. Fill in config.js to connect your screens (see README).</p>' : ''}`
    };
    const p = page(topbar(sections[openSetting][0], '', '<button class="link back" id="back" aria-label="Back to Settings">‹</button>') + body[openSetting]());
    $('#back', p).onclick = () => { openSetting = null; buzz(); render(); };
    if ($('#usage', p)) showUsage($('#usage', p));
    if ($('#copy', p)) $('#copy', p).onclick = () => copy(playerLink());
    if ($('#adduser', p)) $('#adduser', p).onclick = userForm;
    $$('[data-user]', p).forEach(b => b.onclick = () => confirmSheet('Remove User', `${b.dataset.user} will lose access and their account will be deleted.`, 'Remove User', async () => { await api.manageUsers({ action: 'remove', email: b.dataset.user }); await loadUsers(); }));
    const confirmDelete = (title, after) => {
      const list = expired();
      confirmSheet(title, `${list.map(m => m.name).join(', ')} will be permanently deleted.`, 'Delete ' + count(list.length), async () => { if (after) after(); await cleanup(list); render(); });
    };
    if ($('#clean', p)) $('#clean', p).onclick = () => confirmDelete('Delete Unused Files');
    if ($('#auto', p)) $('#auto', p).onchange = e => {
      if (!e.target.checked) return setAuto(false);
      if (!expired().length) { setAuto(true); return toast('Auto-delete is on'); }
      e.target.checked = false;
      confirmDelete('Turn On Auto-delete', () => setAuto(true));
    };
    const out = $('#out', p); if (out) out.onclick = () => busy(out, async () => { await api.signOut(); location.reload(); });
  }

  /* ---------- sheets ---------- */
  function sheet(title, html) {
    const el = document.createElement('div');
    el.className = 'scrim';
    el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><button class="close" data-close aria-label="Close">✕</button></header><div class="body"><h3>${esc(title)}</h3>${html}</div></div>`;
    $('#sheets').appendChild(el);
    el.close = () => { el.remove(); if (!$('#sheets').children.length) document.body.style.overflow = ''; };
    el.onclick = e => { if (e.target === el || e.target.closest('[data-close]')) el.close(); };
    document.body.style.overflow = 'hidden';
    return el;
  }
  function confirmSheet(title, message, action, fn) {
    const el = sheet(title, `<p class="note">${esc(message)}</p><div class="group" style="margin-top:14px"><button class="row destructive" id="yes">${esc(action)}</button></div>`);
    $('#yes', el).onclick = e => busy(e.currentTarget, async () => { await fn(); el.close(); });
  }
  const segment = (id, opts, val) => `<div class="segment" id="${id}">${opts.map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${v === val}">${n}</button>`).join('')}</div>`;
  function wireSegment(root, id) {
    const s = $('#' + id, root);
    $$('button', s).forEach(b => b.onclick = () => { $$('button', s).forEach(x => x.setAttribute('aria-pressed', x === b)); buzz(); });
    return () => $('[aria-pressed=true]', s).dataset.v;
  }

  function screenForm(s) {
    const el = sheet(s ? 'Edit Screen' : 'New Screen', `
      <div class="group"><div class="row"><input id="name" type="text" placeholder="Screen name, e.g. Lobby TV" aria-label="Screen name" maxlength="40" value="${esc(s?.name)}"></div></div>
      ${sections().length ? `<div class="group" style="margin-top:12px"><div class="row"><label for="insec">Section</label><select id="insec"><option value="">None</option>${sections().map(x => `<option value="${x.id}" ${x.id === (s ? s.section_id : openSection) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div></div>` : ''}
      <h2>Orientation</h2>${segment('orient', [['landscape', 'Horizontal 16:9'], ['portrait', 'Vertical 9:16']], s?.orientation || 'landscape')}
      <h2>Rotate picture</h2>${segment('rot', [['0', 'None'], ['90', '90° right'], ['270', '90° left']], String(s?.rotation || 0))}
      <p class="note">Use rotation only if a TV is mounted vertically but its player still shows a horizontal picture.</p>
      <button class="filled" id="save">${s ? 'Save' : 'Add Screen'}</button>
      ${s ? '<div class="group" style="margin-top:24px"><button class="row action" id="copyscreen">Copy This Screen’s Link</button></div><div class="group" style="margin-top:12px"><button class="row destructive" id="del">Delete Screen</button></div>' : ''}`);
    if (s) $('#copyscreen', el).onclick = () => copy(playerLink(s));
    const orient = wireSegment(el, 'orient'), rot = wireSegment(el, 'rot');
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      const name = $('#name', el).value.trim();
      if (!name) throw new Error('Enter a screen name');
      const row = await api.saveScreen({ ...(s || {}), name, orientation: orient(), rotation: +rot(), ...($('#insec', el) ? { section_id: $('#insec', el).value || null } : {}) });
      el.close(); openScreen = row.id; await reload();
    });
    if (s) $('#del', el).onclick = () => confirmSheet('Delete Screen', `“${s.name}” and its playlist will be removed. Files stay in the library.`, 'Delete Screen', async () => { await api.deleteScreen(s.id); openScreen = null; el.close(); await reload(); });
  }

  /* Shared schedule fields */
  const scheduleHTML = i => `
    <h2>Schedule</h2><div class="group">
      <div class="row"><label for="start">Starts</label><input id="start" type="datetime-local" value="${local(i.start_at)}"></div>
      <div class="row"><label for="end">Ends</label><input id="end" type="datetime-local" value="${local(i.end_at)}"></div></div>
    <p class="note">Leave empty to start now and run with no end date.</p>
    <h2>Repeat</h2><div class="group"><div class="days">${DAYS.map((d, n) => `<button type="button" data-d="${n}" aria-pressed="${i.days.includes(n)}">${d}</button>`).join('')}</div>
      <div class="row"><label for="from">Daily from</label><input id="from" type="time" value="${esc(i.time_from)}"></div>
      <div class="row"><label for="to">Daily until</label><input id="to" type="time" value="${esc(i.time_to)}"></div></div>
    <h2>Display</h2>${segment('fit', [['cover', 'Fill screen'], ['contain', 'Show whole file']], i.fit)}
    <div class="group" style="margin-top:12px">
      <div class="row"><label for="dur" class="grow">Photo duration (seconds)</label><input id="dur" type="number" inputmode="numeric" min="3" max="3600" value="${i.duration}" style="max-width:80px"></div>
      <div class="row"><label for="sound" class="grow">Video sound</label><input id="sound" class="switch" type="checkbox" ${i.sound ? 'checked' : ''}></div></div>`;
  function wireSchedule(el) {
    $$('[data-d]', el).forEach(b => b.onclick = () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); buzz(); });
    const fit = wireSegment(el, 'fit');
    $$('input[type=datetime-local],input[type=time]', el).forEach(input => {
      input.insertAdjacentHTML('beforebegin', '<span class="unsetlabel">Not set</span>');
      input.insertAdjacentHTML('afterend', '<button type="button" class="clear" aria-label="Clear">✕</button>');
      const sync = () => input.parentNode.classList.toggle('unset', !input.value);
      input.addEventListener('input', sync); input.addEventListener('change', sync);
      input.nextElementSibling.onclick = () => { input.value = ''; sync(); buzz(); };
      sync();
    });
    return () => {
      const start = $('#start', el).value, end = $('#end', el).value;
      const days = $$('[data-d][aria-pressed=true]', el).map(b => +b.dataset.d);
      if (start && end && new Date(end) <= new Date(start)) throw new Error('End must be after the start');
      if (!days.length) throw new Error('Choose at least one day');
      return {
        start_at: start ? new Date(start).toISOString() : null, end_at: end ? new Date(end).toISOString() : null, days,
        time_from: $('#from', el).value || null, time_to: $('#to', el).value || null, fit: fit(),
        duration: Math.min(3600, Math.max(3, Math.round(+$('#dur', el).value) || 10)), sound: $('#sound', el).checked
      };
    };
  }
  const blank = () => ({ start_at: null, end_at: null, days: [0, 1, 2, 3, 4, 5, 6], time_from: null, time_to: null, fit: 'cover', duration: 10, sound: false, enabled: true });
  const nextPos = sid => itemsOf(sid).reduce((m, i) => Math.max(m, i.position + 1), 0);

  function itemForm(i) {
    const m = media(i.media_id);
    const el = sheet('Edit Content', `${m.type === 'video' ? player(m) : `<img class="preview" src="${esc(srcs[m.id])}" alt="">`}
      <div class="group" style="margin-top:14px"><div class="row"><label for="on" class="grow">Enabled</label><input id="on" class="switch" type="checkbox" ${i.enabled ? 'checked' : ''}></div></div>
      ${scheduleHTML(i)}<button class="filled" id="save">Save</button>
      <div class="group" style="margin-top:24px"><button class="row destructive" id="rm">Remove from Screen</button></div>`);
    const read = wireSchedule(el);
    $('#save', el).onclick = e => busy(e.currentTarget, async () => { await api.saveItems([{ ...i, ...read(), enabled: $('#on', el).checked }]); el.close(); await reload(); toast('Saved and sent to screen'); });
    $('#rm', el).onclick = e => busy(e.currentTarget, async () => { await api.deleteItem(i.id); el.close(); await reload(); });
  }

  /* Choose files from the library (or upload) for one screen, with a schedule. */
  function addContent(s) {
    const chosen = new Set();
    const el = sheet('Add Content', `<button class="filled tinted" id="up" style="margin-top:4px">Upload Photos or Videos</button>
      <h2>Library · tap to select</h2>${folders().length ? `<div class="group" style="margin-bottom:8px"><div class="row"><label for="pick">Folder</label><select id="pick"><option value="">All files</option>${folders().map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select></div></div>` : ''}<div class="tiles" id="grid"></div>
      ${scheduleHTML(blank())}<button class="filled" id="save">Add to ${esc(s.name)}</button>`);
    const read = wireSchedule(el);
    const grid = () => {
      const pick = $('#pick', el)?.value;
      $('#grid', el).innerHTML = newest(db.media.filter(m => !pick || m.folder_id === pick)).map(m => {
        const fits = (m.width >= m.height) === (s.orientation === 'landscape');
        return tile(m, `aria-pressed="${chosen.has(m.id)}"`, fits ? '' : 'Other shape');
      }).join('') || '<p class="note">Nothing here yet. Upload a file.</p>';
      $$('.tile', el).forEach(t => t.onclick = () => { chosen.has(t.dataset.id) ? chosen.delete(t.dataset.id) : chosen.add(t.dataset.id); t.setAttribute('aria-pressed', chosen.has(t.dataset.id)); buzz(); });
    };
    grid();
    if ($('#pick', el)) $('#pick', el).onchange = grid;
    $('#up', el).onclick = () => pickFiles(rows => { rows.forEach(r => chosen.add(r.id)); if (el.isConnected) grid(); }, $('#pick', el)?.value || null);
    $('#save', el).onclick = e => busy(e.currentTarget, async () => {
      if (!chosen.size) throw new Error('Select at least one file');
      const f = read(), at = nextPos(s.id);
      await api.saveItems([...chosen].map((media_id, k) => ({ screen_id: s.id, media_id, position: at + k, enabled: true, ...f })));
      el.close(); await reload(); toast('Sent to ' + s.name);
    });
  }

  /* One file → many screens. */
  function mediaSheet(m) {
    const screens = db.screens.slice().sort((a, b) => a.name.localeCompare(b.name));
    const used = db.items.filter(i => i.media_id === m.id).length;
    const el = sheet('File', `${m.type === 'video' ? player(m) : `<img class="preview" src="${esc(srcs[m.id])}" alt="">`}
      <p class="note">${esc(m.name)} · ${m.width}×${m.height} · ${size(m.size)}</p>
      ${folders().length ? `<div class="group" style="margin-top:12px"><div class="row"><label for="folder">Folder</label><select id="folder"><option value="">None</option>${folders().map(f => `<option value="${f.id}" ${f.id === m.folder_id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div></div>` : ''}
      ${screens.length ? `<h2>Add to screens</h2>${groupedPicks()}${scheduleHTML(blank())}<button class="filled" id="save">Add to Screens</button>` : '<p class="note">Add a screen first.</p>'}
      <div class="group" style="margin-top:24px"><button class="row destructive" id="del">Delete from Library</button></div>`);
    const move = $('#folder', el);
    if (move) move.onchange = async () => { try { await api.moveMedia([m.id], move.value || null); await reload(); m = media(m.id) || m; toast('Moved'); } catch (e) { toast(e.message); } };
    wireGroupedPicks(el);
    if (screens.length) {
      const read = wireSchedule(el);
      $('#save', el).onclick = e => busy(e.currentTarget, async () => {
        const ids = $$('[data-s][aria-pressed=true]', el).map(b => b.dataset.s);
        if (!ids.length) throw new Error('Select at least one screen');
        const f = read();
        await api.saveItems(ids.map(screen_id => ({ screen_id, media_id: m.id, position: nextPos(screen_id), enabled: true, ...f })));
        el.close(); await reload(); toast(`Sent to ${ids.length} screen${ids.length > 1 ? 's' : ''}`);
      });
    }
    $('#del', el).onclick = () => confirmSheet('Delete File', `This removes the file and takes it off ${used} playlist slot${used === 1 ? '' : 's'}.`, 'Delete File', async () => { await api.deleteMedia(m); delete srcs[m.id]; el.close(); await reload(); });
  }

  function previewSheet(s) {
    const list = itemsOf(s.id).filter(i => isLive(i));
    const el = sheet('Preview', `<div class="hero" style="height:min(60vh,460px)"><div class="shape ${s.orientation}" id="pv">No content</div></div><p class="note">What is live on ${esc(s.name)} right now.</p>`);
    let n = 0;
    (function step() {
      if (!el.isConnected || !list.length) return;
      const i = list[n++ % list.length], m = media(i.media_id);
      $('#pv', el).innerHTML = m.type === 'video' ? `<video style="object-fit:${i.fit}" muted playsinline></video>` : thumb(m, '', i.fit);
      const v = $('#pv video', el);
      if (v) { v.src = srcs[m.id]; v.onended = step; v.play().catch(() => setTimeout(step, 5000)); }
      else setTimeout(step, i.duration * 1000);
    })();
  }

  /* ---------- uploads ---------- */
  /* HEVC (H.265) plays on phones and Macs but not on many TV browsers. */
  async function isHEVC(file) {
    const text = new TextDecoder('latin1').decode(await file.arrayBuffer());
    return /hvc1|hev1/.test(text.slice(Math.max(0, text.lastIndexOf('moov'))));
  }
  function probe(file) {
    return new Promise((ok, no) => {
      const url = URL.createObjectURL(file), video = file.type.startsWith('video');
      const el = document.createElement(video ? 'video' : 'img');
      const done = (w, h) => { URL.revokeObjectURL(url); ok({ name: file.name, type: video ? 'video' : 'image', width: w, height: h, size: file.size }); };
      el.onerror = () => { URL.revokeObjectURL(url); no(new Error(`${file.name} can’t be played in a browser. Use JPG, PNG, WebP or MP4 (H.264).`)); };
      if (video) { el.preload = 'metadata'; el.onloadedmetadata = () => done(el.videoWidth, el.videoHeight); }
      else el.onload = () => done(el.naturalWidth, el.naturalHeight);
      el.src = url;
    });
  }
  /* The first frame of a video as a small JPEG. */
  function frame(src) {
    return new Promise((ok, no) => {
      const v = document.createElement('video');
      const end = (blob) => { clearTimeout(limit); v.onerror = v.onloadeddata = v.onseeked = null; v.removeAttribute('src'); v.load(); blob ? ok(blob) : no(new Error('No picture')); };
      const limit = setTimeout(end, 45000);
      const draw = () => {
        const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(end, 'image/jpeg', 0.7); }
        catch (e) { end(); }
      };
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      if (!src.startsWith('blob:')) v.crossOrigin = 'anonymous';
      v.onerror = () => end();
      v.onloadeddata = () => { v.onloadeddata = null; v.pause(); v.onseeked = draw; v.currentTime = Math.min(0.1, v.duration / 2); };
      v.src = src;
      v.play().catch(() => {});
    });
  }
  /* Videos uploaded before pictures existed get one, once, one at a time. */
  const tried = new Set();
  let making = false;
  async function makeThumbs() {
    if (making) return;
    making = true;
    let made = 0, m;
    while ((m = db.media.find(x => x.type === 'video' && !x.thumb && !tried.has(x.id)))) {
      tried.add(m.id);
      try {
        const src = srcs[m.id];
        await api.saveThumb(m, await frame(src.startsWith('blob:') ? src : src + '?poster=1'));
        made++;
      } catch (e) { /* tried again the next time the app opens */ }
    }
    making = false;
    if (made) await reload();
  }
  function pickFiles(after, folder) {
    const input = $('#file');
    input.value = '';
    input.onchange = async () => {
      const files = [...input.files]; if (!files.length) return;
      await upload(files, after, folder);
    };
    input.click();
  }
  async function upload(files, after, folder) {
    const done = []; let n = 0;
    const t = $('#toast');
    for (const f of files) {
      n++;
      const show = p => { clearTimeout(tt); t.textContent = `Uploading ${n} of ${files.length} · ${Math.round(p * 100)}%`; t.classList.add('on'); };
      try { show(0); if (f.type.startsWith('video') && f.size <= 52428800 && await isHEVC(f)) throw new Error(f.name + ' is HEVC (H.265), which many TVs can’t play. Export it as MP4 H.264 and upload again.'); const meta = await probe(f); const row = await api.upload(f, folder ? { ...meta, folder_id: folder } : meta, show); srcs[row.id] = await api.mediaSrc(row); if (row.type === 'video') { tried.add(row.id); const url = URL.createObjectURL(f); try { await api.saveThumb(row, await frame(url)); } catch (e) { tried.delete(row.id); } URL.revokeObjectURL(url); } done.push(row); }
      catch (e) { toast(e.message); await new Promise(r => setTimeout(r, 2500)); }
    }
    await reload();
    if (done.length) { toast(`${done.length} file${done.length > 1 ? 's' : ''} uploaded`); buzz(); after && after(done); }
  }
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files].filter(f => /^(image|video)\//.test(f.type)); if (user && f.length) upload(f, null, tab === 'library' ? openFolder : null); });
  addEventListener('keydown', e => { if (e.key === 'Escape') { const last = $('#sheets').lastElementChild; last && last.close(); } });

  /* ---------- start ---------- */
  function login() {
    const p = page(`<form class="login"><h1>Signage</h1><div class="group"><div class="row"><input id="email" type="email" placeholder="Email" autocomplete="username" required aria-label="Email"></div><div class="row"><input id="pw" type="password" placeholder="Password" autocomplete="current-password" required aria-label="Password"></div></div><button class="filled">Sign In</button></form>`);
    $('form', p).onsubmit = e => { e.preventDefault(); busy($('.filled', p), async () => { await api.signIn($('#email', p).value.trim(), $('#pw', p).value); await start(); }); };
  }
  let started = false;
  async function start() {
    user = await api.user();
    if (!user) return login();
    await reload();
    if (autoOn()) cleanup(expired()).catch(e => toast(e.message));
    if (started) return; started = true;
    let t; api.subscribe(() => { clearTimeout(t); t = setTimeout(() => reload().catch(() => {}), 300); });
    setInterval(() => reload().catch(() => {}), 30000);
  }
  start().catch(e => page(`<div class="empty"><b>Can’t Connect</b>${esc(e.message)}<button class="filled" onclick="location.reload()">Try Again</button></div>`));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
