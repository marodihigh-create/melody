'use strict';
/* MELODY PLAYER — vanilla JS. Audio files + metadata live in IndexedDB (persist across sessions);
   playlists, favorites, history and preferences live in localStorage. */
const $ = s => document.querySelector(s);
const audio = $('#audio');
const IC = {
  play:'M8 5v14l11-7z', pause:'M6 5h4v14H6zM14 5h4v14h-4z', prev:'M6 6h2v12H6zM9.5 12l8.5 6V6z', next:'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
  shuf:'M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z',
  rep:'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z',
  heart:'M12 21l-1.5-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.5 11.2L12 21z',
  down:'M7.4 8.6L12 13.2l4.6-4.6L18 10l-6 6-6-6z', dots:'M12 8a2 2 0 100-4 2 2 0 000 4zm0 6a2 2 0 100-4 2 2 0 000 4zm0 6a2 2 0 100-4 2 2 0 000 4z',
  search:'M15.5 14h-.8l-.3-.3A6.5 6.5 0 109.5 16a6.5 6.5 0 004.2-1.6l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0a4.5 4.5 0 110-9 4.5 4.5 0 010 9z',
  plus:'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z', back:'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
  note:'M12 3v10.6A4 4 0 1014 17V7h4V3h-6z', x:'M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z',
  vol:'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0014 8v8a4.5 4.5 0 002.5-4z'
};
const ic = n => `<svg viewBox="0 0 24 24"><path d="${IC[n]}"/></svg>`;
const paint = (root = document) => root.querySelectorAll('[data-i]').forEach(e => e.innerHTML = ic(e.dataset.i));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt = t => { if (!isFinite(t) || t < 0) t = 0; t = Math.round(t); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); };

/* ---------- Persistent state ---------- */
const P = Object.assign({ playlists: [], favs: [], recent: [], shuffle: false, repeat: 0, vol: 1 }, JSON.parse(localStorage.getItem('melody') || '{}'));
const save = () => localStorage.setItem('melody', JSON.stringify(P));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* IndexedDB: stores {id, file, title, artist, album, dur, art} */
const DB = new Promise((res, rej) => { const r = indexedDB.open('melody', 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbx = async (mode, fn) => { const db = await DB; return new Promise((res, rej) => { const t = db.transaction('f', mode); const r = fn(t.objectStore('f'));
  t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); };

/* ---------- Library ---------- */
const S = new Map();
function hydrate(rec) { rec.url = URL.createObjectURL(rec.file); rec.artUrl = rec.art ? URL.createObjectURL(rec.art) : ''; S.set(rec.id, rec); }
const all = () => [...S.values()].sort((a, b) => a.title.localeCompare(b.title));

/* Minimal ID3v2 reader: title, artist, album, embedded cover */
async function readTags(file) {
  const t = {};
  try {
    const h = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (String.fromCharCode(h[0], h[1], h[2]) !== 'ID3') return t;
    const ver = h[3], size = (h[6] << 21) | (h[7] << 14) | (h[8] << 7) | h[9];
    const b = new Uint8Array(await file.slice(10, 10 + Math.min(size, 8e6)).arrayBuffer());
    const txt = d => new TextDecoder(['iso-8859-1', 'utf-16', 'utf-16be', 'utf-8'][d[0]] || 'utf-8').decode(d.subarray(1)).replace(/\0/g, '').trim();
    let p = 0;
    while (p + 10 < b.length) {
      const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]); if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const sz = ver === 4 ? (b[p + 4] << 21) | (b[p + 5] << 14) | (b[p + 6] << 7) | b[p + 7] : ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
      const d = b.subarray(p + 10, p + 10 + sz); p += 10 + sz;
      if (id === 'TIT2') t.title = txt(d); else if (id === 'TPE1') t.artist = txt(d); else if (id === 'TALB') t.album = txt(d);
      else if (id === 'APIC' && !t.art) {
        const enc = d[0]; let i = 1; while (d[i]) i++; const mime = String.fromCharCode(...d.subarray(1, i)); i += 2;
        if (enc === 1 || enc === 2) { while (i < d.length && !(d[i] === 0 && d[i + 1] === 0)) i += 2; i += 2; } else { while (d[i]) i++; i++; }
        t.art = new Blob([d.subarray(i)], { type: mime.includes('/') ? mime : 'image/jpeg' });
      }
    }
  } catch (e) { }
  return t;
}
const getDur = url => new Promise(r => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => r(a.duration); a.onerror = () => r(0); a.src = url; });

async function importFiles(files) {
  files = [...files].filter(f => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(f.name));
  if (!files.length) return toast('No audio files found');
  $('#loading').hidden = false; let n = 0;
  for (const f of files) {
    const id = f.name + '|' + f.size + '|' + f.lastModified; if (S.has(id)) continue;
    try {
      const t = await readTags(f);
      const rec = { id, file: f, title: t.title || f.name.replace(/\.[^.]+$/, ''), artist: t.artist || 'Unknown artist', album: t.album || 'Unknown album', art: t.art || null, dur: 0 };
      hydrate(rec); rec.dur = await getDur(rec.url);
      await dbx('readwrite', s => s.put({ id, file: f, title: rec.title, artist: rec.artist, album: rec.album, art: rec.art, dur: rec.dur })); n++;
    } catch (e) { console.error(e); }
  }
  $('#loading').hidden = true; toast(n + ' song' + (n === 1 ? '' : 's') + ' imported'); render();
}
async function removeSong(id) {
  const s = S.get(id); if (!s) return; if (cur() === id) { audio.pause(); audio.removeAttribute('src'); }
  URL.revokeObjectURL(s.url); S.delete(id); await dbx('readwrite', st => st.delete(id));
  P.favs = P.favs.filter(x => x !== id); P.recent = P.recent.filter(x => x !== id); P.playlists.forEach(p => p.ids = p.ids.filter(x => x !== id));
  queue = queue.filter(x => x !== id); qi = Math.min(qi, queue.length - 1); save(); render(); renderQueue(); updateUI();
}/* ---------- Playback engine ---------- */
let queue = [], qi = -1, hist = [], qLabel = 'Songs';
const cur = () => queue[qi], song = () => S.get(cur());
function playList(ids, i, label) { queue = ids.slice(); qi = i; hist = []; qLabel = label || 'Songs'; load(true); }
function load(autoplay) {
  const s = song(); if (!s) return;
  audio.src = s.url; audio.load();
  if (autoplay) audio.play().catch(e => toast('Tap play to start'));
  P.recent = [s.id, ...P.recent.filter(x => x !== s.id)].slice(0, 50); save();
  setColor(s); updateUI(); renderQueue(); media();
}
function next(auto) {
  if (!queue.length) return;
  if (auto && P.repeat === 1) { audio.currentTime = 0; audio.play(); return; }
  hist.push(qi);
  if (P.shuffle && queue.length > 1) { let r; do r = Math.floor(Math.random() * queue.length); while (r === qi); qi = r; }
  else if (qi + 1 < queue.length) qi++;
  else if (P.repeat === 2 || !auto) qi = 0;
  else { audio.pause(); audio.currentTime = 0; hist.pop(); return updateUI(); }
  load(true);
}
function prev() {
  if (!queue.length) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  qi = hist.length ? hist.pop() : (qi - 1 + queue.length) % queue.length; load(true);
}
const toggle = () => { if (!song()) { const a = all(); if (a.length) playList(a.map(x => x.id), 0); else toast('Import songs first'); return; }
  audio.paused ? audio.play().catch(() => toast('Cannot play this file')) : audio.pause(); };
function shuffleAll(ids, label) { if (!ids.length) return toast('Nothing to play'); P.shuffle = true; save(); playList(ids, Math.floor(Math.random() * ids.length), label); }
function enqueue(id, now) { if (!queue.length) return playList([id], 0); queue.splice(now ? qi + 1 : queue.length, 0, id); renderQueue(); toast(now ? 'Playing next' : 'Added to queue'); }

audio.addEventListener('ended', () => next(true));
audio.addEventListener('play', updateUI); audio.addEventListener('pause', updateUI);
audio.addEventListener('error', () => { if (audio.getAttribute('src')) { toast('Could not play this file'); } });
audio.addEventListener('loadedmetadata', () => { const s = song(); if (s && isFinite(audio.duration)) s.dur = audio.duration; $('#tTot').textContent = fmt(audio.duration); });
let seeking = false;
audio.addEventListener('timeupdate', () => {
  const d = audio.duration || 0, p = d ? audio.currentTime / d : 0;
  $('#tCur').textContent = fmt(audio.currentTime); $('#mBar').style.width = p * 100 + '%';
  if (!seeking) { $('#seek').value = p * 1000; $('#seek').style.setProperty('--p', p * 100 + '%'); }
});
$('#seek').addEventListener('input', e => { seeking = true; const p = e.target.value / 1000; e.target.style.setProperty('--p', p * 100 + '%'); $('#tCur').textContent = fmt(p * (audio.duration || 0)); });
$('#seek').addEventListener('change', e => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; seeking = false; });

/* ---------- Player UI ---------- */
function thumb(s) { return s && s.artUrl ? `<img src="${s.artUrl}" alt="">` : ic('note'); }
function setColor(s) {
  const set = c => $('#player').style.setProperty('--c', c);
  if (!s.artUrl) { const h = [...s.title].reduce((a, c) => a + c.charCodeAt(0), 0) % 360; return set(`hsl(${h},25%,22%)`); }
  const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 1, 1);
    const [r, g, b] = x.getImageData(0, 0, 1, 1).data; set(`rgb(${r * .6 | 0},${g * .6 | 0},${b * .6 | 0})`); }; im.src = s.artUrl;
}
function updateUI() {
  const s = song(), playing = !audio.paused && !!s;
  $('#pTitle').textContent = s ? s.title : 'Nothing is playing'; $('#pArtist').textContent = s ? s.artist + (s.album !== 'Unknown album' ? ' • ' + s.album : '') : '';
  $('#pArt').innerHTML = thumb(s); $('#mArt').innerHTML = thumb(s); $('#mText').textContent = s ? s.title : 'Nothing is playing';
  $('#pArt').classList.toggle('pause', !playing);
  $('#bPlay').innerHTML = ic(playing ? 'pause' : 'play'); $('#mPlay').innerHTML = ic(playing ? 'pause' : 'play');
  $('#pFav').classList.toggle('on', !!s && P.favs.includes(s.id));
  $('#bShuf').classList.toggle('off', !P.shuffle); $('#bRep').classList.toggle('off', P.repeat === 0); $('#bRep').classList.toggle('one', P.repeat === 1);
  $('#qName').textContent = qLabel; $('#tTot').textContent = fmt(s ? s.dur : 0);
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('cur', r.dataset.id === cur()));
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}
function renderQueue() {
  const el = $('#qList');
  if (!queue.length) { el.innerHTML = '<div class="empty">Queue is empty</div>'; return; }
  el.innerHTML = queue.map((id, i) => { const s = S.get(id); return s ? `<div class="row qrow ${i === qi ? 'cur' : ''}" data-q="${i}"><div class="th">${thumb(s)}</div>
    <div class="rt"><b>${esc(s.title)}</b><span>${esc(s.artist)} • ${fmt(s.dur)}</span></div><button class="ic x" data-qd="${s.id}">${ic('dots')}</button></div>` : ''; }).join('');
}
$('#qList').addEventListener('click', e => {
  const qd = e.target.closest('[data-qd]'); if (qd) return songMenu(qd.dataset.qd);
  const q = e.target.closest('[data-q]');
  if (q) { qi = +q.dataset.q; load(true); }
});
$('#qClear').onclick = () => { queue = []; qi = -1; audio.pause(); audio.removeAttribute('src'); renderQueue(); updateUI(); toast('Queue cleared'); };
$('#qShuf').onclick = () => { if (queue.length < 3) return; const c = queue[qi], rest = queue.filter((_, i) => i !== qi);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  queue = [c, ...rest]; qi = 0; renderQueue(); toast('Queue shuffled'); };
$('#bPlay').onclick = $('#mPlay').onclick = e => { e.stopPropagation(); toggle(); };
$('#bNext').onclick = () => next(false); $('#bPrev').onclick = prev;
$('#bShuf').onclick = () => { P.shuffle = !P.shuffle; save(); updateUI(); toast('Shuffle ' + (P.shuffle ? 'on' : 'off')); };
$('#bRep').onclick = () => { P.repeat = (P.repeat + 1) % 3; save(); updateUI(); toast(['Repeat off', 'Repeat one', 'Repeat all'][P.repeat]); };
$('#pFav').onclick = () => { const id = cur(); if (id) toggleFav(id); };
$('#pAdd').onclick = () => { const id = cur(); if (id) addToPlaylist(id); };
$('#pMenu').onclick = () => { const id = cur(); if (id) songMenu(id); };
$('#mini').onclick = () => $('#player').classList.add('open');
$('#pClose').onclick = () => $('#player').classList.remove('open');

/* Media Session (lock screen / notification controls) */
function media() {
  if (!('mediaSession' in navigator)) return; const s = song(); if (!s) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.artist, album: s.album, artwork: s.artUrl ? [{ src: s.artUrl, sizes: '512x512', type: s.art.type }] : [] });
  const h = { play: () => audio.play(), pause: () => audio.pause(), previoustrack: prev, nexttrack: () => next(false),
    seekto: d => { audio.currentTime = d.seekTime; } };
  for (const k in h) try { navigator.mediaSession.setActionHandler(k, h[k]); } catch (e) { }
}

/* ---------- Sheets / playlists ---------- */
function sheet(title, items) {
  $('#sheet').innerHTML = `<h3>${esc(title)}</h3>` + items.map((it, i) => `<button data-s="${i}">${esc(it[0])}</button>`).join('');
  $('#sheet').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; closeSheet(); items[b.dataset.s][1](); };
  document.body.classList.add('sh');
}
const closeSheet = () => document.body.classList.remove('sh'); $('#sheetBg').onclick = closeSheet;
function toggleFav(id) { const i = P.favs.indexOf(id); i < 0 ? P.favs.push(id) : P.favs.splice(i, 1); save(); updateUI(); if (tab === 'fav') render(); toast(i < 0 ? 'Added to favorites' : 'Removed from favorites'); }
function newPlaylist(id) { const n = (prompt('Playlist name') || '').trim(); if (!n) return; const p = { id: uid(), name: n, ids: id ? [id] : [] }; P.playlists.push(p); save(); render(); toast('Playlist created'); }
function addToPlaylist(id) {
  sheet('Add to playlist', [['＋ New playlist', () => newPlaylist(id)], ...P.playlists.map(p => [p.name, () => { if (!p.ids.includes(id)) p.ids.push(id); save(); toast('Added to ' + p.name); }])]);
}
function songMenu(id, plId) {
  const items = [['Play next', () => enqueue(id, true)], ['Add to queue', () => enqueue(id)],
    [P.favs.includes(id) ? 'Remove from favorites' : 'Add to favorites', () => toggleFav(id)], ['Add to playlist', () => addToPlaylist(id)]];
  if (plId) items.push(['Remove from this playlist', () => { const p = P.playlists.find(x => x.id === plId); p.ids = p.ids.filter(x => x !== id); save(); render(); }]);
  items.push(['Remove from library', () => { if (confirm('Remove this song from Melody?')) removeSong(id); }]);
  sheet(S.get(id).title, items);
}
function playlistMenu(p) {
  sheet(p.name, [['Rename', () => { const n = (prompt('New name', p.name) || '').trim(); if (n) { p.name = n; save(); render(); } }],
    ['Delete playlist', () => { if (confirm('Delete "' + p.name + '"?')) { P.playlists = P.playlists.filter(x => x !== p); save(); detail = null; render(); } }]]);
     }/* ---------- Library views ---------- */
const TABS = [['songs', 'Device files'], ['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artists'], ['recent', 'Recent'], ['fav', 'Favorites']];
let tab = 'songs', detail = null, ctx = [], ctxLabel = 'Songs', ctxPl = null, query = '';
const rowHtml = s => `<div class="row" data-id="${s.id}"><div class="th">${thumb(s)}</div><div class="rt"><b>${esc(s.title)}</b><span>${esc(s.artist)} • ${fmt(s.dur)}</span></div><button class="ic" data-dots="${s.id}">${ic('dots')}</button></div>`;
const grpRow = (kind, key, name, sub, s) => `<div class="row" data-g="${kind}" data-k="${esc(key)}"><div class="th">${thumb(s)}</div><div class="rt"><b>${esc(name)}</b><span>${esc(sub)}</span></div></div>`;
const empty = (msg, btn) => `<div class="empty">${ic('note')}${msg}${btn ? `<br><button class="pill w" data-import>Import music</button>` : ''}</div>`;
const group = (key) => { const m = new Map(); all().forEach(s => { const k = s[key]; (m.get(k) || m.set(k, []).get(k)).push(s); }); return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])); };
const songsOf = d => d.type === 'playlist' ? P.playlists.find(p => p.id === d.key)?.ids.map(i => S.get(i)).filter(Boolean) || [] : all().filter(s => s[d.type] === d.key);

function render() {
  const view = $('#view'); let h = '';
  $('#chips').innerHTML = TABS.map(t => `<button data-t="${t[0]}" class="${tab === t[0] && !detail ? 'on' : ''}">${t[1]}</button>`).join('');
  $('#chips').hidden = !!detail || !$('#search').hidden; $('#btnBack').hidden = !detail;
  $('#title').textContent = detail ? detail.name : (TABS.find(t => t[0] === tab)[1]); ctxPl = null;
  if (!$('#search').hidden && query) return renderSearch(view);
  if (detail) {
    const list = songsOf(detail); ctx = list.map(s => s.id); ctxLabel = detail.name; if (detail.type === 'playlist') ctxPl = detail.key;
    h = `<div class="actions"><button class="pill w" data-playall>Play</button><button class="pill" data-shufall>Shuffle</button>${detail.type === 'playlist' ? '<button class="pill" data-plmenu>Edit</button>' : ''}</div>` +
      (list.length ? list.map(rowHtml).join('') : empty('Nothing here yet'));
  } else if (tab === 'songs' || tab === 'recent' || tab === 'fav') {
    const list = tab === 'songs' ? all() : (tab === 'recent' ? P.recent : P.favs).map(i => S.get(i)).filter(Boolean);
    ctx = list.map(s => s.id); ctxLabel = TABS.find(t => t[0] === tab)[1];
    h = list.length ? list.map(rowHtml).join('') : empty(tab === 'songs' ? 'Your library is empty.<br>Import songs from your device.' : tab === 'recent' ? 'Nothing played yet' : 'No favorites yet', tab === 'songs');
  } else if (tab === 'playlists') {
    h = `<div class="actions"><button class="pill w" data-newpl>＋ New playlist</button></div>` + (P.playlists.length ? P.playlists.map(p => grpRow('playlist', p.id, p.name, p.ids.length + ' songs', S.get(p.ids[0]))).join('') : empty('No playlists yet'));
  } else {
    const kind = tab === 'albums' ? 'album' : 'artist', g = group(kind);
    h = g.length ? g.map(([k, a]) => grpRow(kind, k, k, kind === 'album' ? a[0].artist + ' • ' + a.length + ' tracks' : a.length + ' songs', a.find(s => s.artUrl) || a[0])).join('') : empty('Nothing here yet', true);
  }
  view.innerHTML = h; $('#fab').hidden = !(tab === 'songs' && !detail && S.size && $('#search').hidden); updateUI();
}
function renderSearch(view) {
  const q = query.toLowerCase(), has = x => x.toLowerCase().includes(q); let h = '';
  const songs = all().filter(s => has(s.title) || has(s.artist) || has(s.album)); ctx = songs.map(s => s.id); ctxLabel = 'Search';
  const albums = group('album').filter(([k]) => has(k)), artists = group('artist').filter(([k]) => has(k)), pls = P.playlists.filter(p => has(p.name));
  if (songs.length) h += '<div class="sec">Songs</div>' + songs.map(rowHtml).join('');
  if (albums.length) h += '<div class="sec">Albums</div>' + albums.map(([k, a]) => grpRow('album', k, k, a[0].artist, a[0])).join('');
  if (artists.length) h += '<div class="sec">Artists</div>' + artists.map(([k, a]) => grpRow('artist', k, k, a.length + ' songs', a[0])).join('');
  if (pls.length) h += '<div class="sec">Playlists</div>' + pls.map(p => grpRow('playlist', p.id, p.name, p.ids.length + ' songs', S.get(p.ids[0]))).join('');
  view.innerHTML = h || empty('No results for "' + esc(query) + '"'); $('#fab').hidden = true; updateUI();
}
$('#chips').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; detail = null; render(); $('#view').scrollTop = 0; } };
$('#view').onclick = e => {
  const t = e.target;
  if (t.closest('[data-import]')) return openImport();
  if (t.closest('[data-newpl]')) return newPlaylist();
  if (t.closest('[data-playall]')) return ctx.length ? playList(ctx, 0, ctxLabel) : toast('Nothing to play');
  if (t.closest('[data-shufall]')) return shuffleAll(ctx, ctxLabel);
  if (t.closest('[data-plmenu]')) return playlistMenu(P.playlists.find(p => p.id === detail.key));
  const d = t.closest('[data-dots]'); if (d) return songMenu(d.dataset.dots, ctxPl);
  const g = t.closest('[data-g]');
  if (g) { const k = g.dataset.k, ty = g.dataset.g; detail = { type: ty, key: k, name: ty === 'playlist' ? P.playlists.find(p => p.id === k).name : k }; $('#search').hidden = true; render(); return; }
  const r = t.closest('.row[data-id]'); if (r) playList(ctx, ctx.indexOf(r.dataset.id), ctxLabel);
};
$('#btnBack').onclick = () => { detail = null; render(); };
$('#fab').onclick = () => shuffleAll(ctx, 'Songs');
$('#btnSearch').onclick = () => { const s = $('#search'); s.hidden = !s.hidden; query = ''; s.value = ''; detail = null; render(); if (!s.hidden) s.focus(); };
$('#search').oninput = e => { query = e.target.value.trim(); render(); };

/* ---------- Import ---------- */
function openImport() { sheet('Import music', [['Choose audio files', () => $('#fileIn').click()], ['Choose a folder (if supported)', () => $('#dirIn').click()]]); }
$('#btnImport').onclick = openImport;
$('#fileIn').onchange = e => { importFiles(e.target.files); e.target.value = ''; };
$('#dirIn').onchange = e => { importFiles(e.target.files); e.target.value = ''; };

/* ---------- Vertical volume slider (drives the same audio element) ---------- */
function setVol(v) {
  v = Math.max(0, Math.min(1, v)); audio.volume = P.vol = v;
  $('#vFill').style.height = v * 100 + '%'; $('#vol').value = v * 100; save();
}
const vBox = $('#vBox'), vTrack = $('#vTrack');
function vFrom(e) { const r = vTrack.getBoundingClientRect(); setVol(1 - (e.clientY - r.top) / r.height); }
vBox.addEventListener('pointerdown', e => { e.preventDefault(); vBox.setPointerCapture(e.pointerId); vBox.classList.add('act'); vFrom(e); });
vBox.addEventListener('pointermove', e => { if (vBox.classList.contains('act')) vFrom(e); });
['pointerup', 'pointercancel'].forEach(t => vBox.addEventListener(t, () => vBox.classList.remove('act')));
document.addEventListener('contextmenu', e => e.preventDefault());
['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, e => e.preventDefault()));

/* ---------- Init ---------- */
(async function init() {
  paint(); setVol(P.vol);
  try { (await dbx('readonly', s => s.getAll())).forEach(hydrate); } catch (e) { toast('Storage unavailable: files will not persist'); }
  render(); renderQueue(); updateUI();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
