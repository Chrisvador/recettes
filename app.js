/* Mes recettes — livre de recettes du foyer.
   Données dans Supabase (projet perso, tables rec_*, stockage privé « recettes »), même foyer que la cave et Mes chats.
   Passerelle avec la cave : accords mets-vins sur les bouteilles en stock (fonction analyse-vin) et liens vers l'app cave. */
(() => {
'use strict';
const SB_URL = 'https://istppmzkpkwgxpyafcfw.supabase.co';
const SB_KEY = 'sb_publishable_ZPXa_NiEzsUTt-D1iMQC9g_lRQoBRtk';
const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'recettes-auth-perso' } });
const BUCKET = 'recettes';
const CAVE_URL = 'https://chrisvador.github.io/cave/';

/* ---------- utilitaires ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsg = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const lss = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const today = () => new Date().toLocaleDateString('sv-SE');
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const fmtDate = d => { if (!d) return '—'; const [y, m, j] = d.split('-').map(Number); return `${j} ${MOIS[m - 1]} ${y}`; };
const plur = (n, s, p) => `${n} ${Math.abs(n) > 1 ? (p || s + 's') : s}`;
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const val = id => { const v = $(id).value.trim(); return v === '' ? null : v; };
const int = id => { const v = val(id); if (v == null) return null; const n = parseInt(v, 10); return isNaN(n) ? null : n; };
const duree = m => { if (!m) return ''; const h = Math.floor(m / 60), r = m % 60; return h ? `${h} h${r ? ' ' + String(r).padStart(2, '0') : ''}` : `${r} min`; };

const CATS = { aperitif: 'Apéritif', entree: 'Entrée', plat: 'Plat', accompagnement: 'Accompagnement', dessert: 'Dessert', pain: 'Pain & viennoiserie', sauce: 'Sauce & condiment', boisson: 'Boisson', autre: 'Autre' };
const DIFF = { 1: 'Facile', 2: 'Moyen', 3: 'Difficile' };
const COUL = { rouge: '#7b1e34', blanc: '#c9a227', rose: '#e07a8f', effervescent: '#b9a46a', liquoreux: '#c97b12' };
const I_DISH = '<svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 15h18M5 15a7 7 0 0114 0M12 6v2M2 18h20"/></svg>';
const I_CLOSE = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const I_BACK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 5l-7 7 7 7"/></svg>';
const I_EDIT = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
const I_SHARE = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>';
const I_CAM = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';

/* ---------- état ---------- */
let me = null, foyer = null, membres = [];
let R = [], RL = [];   // recettes, réalisations
let MAG = [], CO = [], IM = {};   // magasins, articles de la liste de courses, magasin habituel par ingrédient
let selMode = false, sel = new Set(), magFiltre = lsg('rc-magf', 'tous');
let view = 'livre', cat = lsg('rc-cat', 'tous'), tri = lsg('rc-tri', 'recent'), recherche = '', openId = null;
const CACHE = 'rc-cache';
let iaDispo = lsg('rc-ia', true);

let toastT;
function toast(msg, ms = 2800) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }
const fail = e => { console.warn(e); toast((e && e.message) || 'Erreur'); };

/* ---------- photos : URLs signées ---------- */
let urls = lsg('rc-urls', {});
const URL_TTL = 7 * 24 * 3600;
async function signAll(paths) {
  const now = Date.now(), need = [...new Set(paths)].filter(p => p && !(urls[p] && urls[p].e > now + 24 * 3600e3));
  for (let i = 0; i < need.length; i += 100) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(need.slice(i, i + 100), URL_TTL);
    if (error) { console.warn(error); continue; }
    data.forEach(d => { if (d.signedUrl) urls[d.path] = { u: d.signedUrl, e: now + (URL_TTL - 3600) * 1e3 }; });
  }
  for (const k in urls) if (urls[k].e < now) delete urls[k];
  lss('rc-urls', urls);
}
const url = p => (p && urls[p] ? urls[p].u : '');
const thumb = p => p ? p.replace(/\.jpg$/, '_t.jpg') : '';

async function toJpeg(file, max, q = .85) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  let w, h, src = bmp;
  if (!bmp) { src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Image illisible')); i.src = URL.createObjectURL(file); }); }
  w = src.width; h = src.height; const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(src, 0, 0, w, h); bmp && bmp.close && bmp.close();
  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Conversion impossible')), 'image/jpeg', q));
}
// Rendu d'une page de PDF (pdf.js chargé à la demande)
let pdfjsP = null;
function pdfjs() {
  if (!pdfjsP) pdfjsP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; res(window.pdfjsLib); };
    s.onerror = () => { pdfjsP = null; rej(new Error('Lecteur PDF indisponible')); }; document.head.appendChild(s);
  });
  return pdfjsP;
}
async function pageCanvas(file, page) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pg = await doc.getPage(Math.min(Math.max(1, page || 1), doc.numPages));
  const v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(4, 2200 / Math.max(v0.width, v0.height)) });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise; doc.destroy();
  return c;
}
// Découpe la photo du plat repérée par Claude (cadre en fractions de page)
async function recadrer(file, cadre) {
  if (!cadre || !(cadre.largeur > .08) || !(cadre.hauteur > .05)) return null;
  const pdf = !/^image\//.test(file.type);
  let src;
  if (pdf) src = await pageCanvas(file, cadre.page);
  else src = await createImageBitmap(await toJpeg(file, 2200, .92));
  const W = src.width, H = src.height, m = .006;
  const x = Math.max(0, (cadre.x + m) * W), y = Math.max(0, (cadre.y + m) * H);
  const w = Math.min(W - x, (cadre.largeur - 2 * m) * W), h = Math.min(H - y, (cadre.hauteur - 2 * m) * H);
  if (w < 120 || h < 90) return null;
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
  c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(b => res(b), 'image/jpeg', .9));
}
async function dataUrlToBlob(d) { return await (await fetch(d)).blob(); }
// Enregistre une photo d'illustration (grande + vignette), renvoie le chemin
async function savePhoto(fileOrBlob) {
  const id = uuid(), p = `${foyer.id}/photos/${id}.jpg`;
  const [big, small] = await Promise.all([toJpeg(fileOrBlob, 1600), toJpeg(fileOrBlob, 600, .8)]);
  const a = await sb.storage.from(BUCKET).upload(p, big, { contentType: 'image/jpeg' }); if (a.error) throw a.error;
  const b = await sb.storage.from(BUCKET).upload(thumb(p), small, { contentType: 'image/jpeg' }); if (b.error) throw b.error;
  await signAll([p, thumb(p)]);
  return p;
}
async function removePhoto(p) { if (p) await sb.storage.from(BUCKET).remove([p, thumb(p)]).catch(() => {}); }

/* ---------- quantités ---------- */
const FRAC = [[.25, '¼'], [1 / 3, '⅓'], [.5, '½'], [2 / 3, '⅔'], [.75, '¾']];
function fmtNum(x, unite) {
  if (x == null) return '';
  const u = norm(unite || '');
  if (/^(g|ml)$/.test(u)) { x = x >= 100 ? Math.round(x / 5) * 5 : x >= 10 ? Math.round(x) : Math.round(x * 10) / 10; return x.toLocaleString('fr-FR'); }
  if (/^(kg|l|cl)$/.test(u)) return (Math.round(x * 100) / 100).toLocaleString('fr-FR');
  const e = Math.floor(x), f = x - e;
  if (f < .08) return String(e || (x > 0 ? '¼' : '0'));
  if (f > .92) return String(e + 1);
  const fr = FRAC.reduce((b, c) => Math.abs(c[0] - f) < Math.abs(b[0] - f) ? c : b);
  if (Math.abs(fr[0] - f) < .09) return (e ? e + ' ' : '') + fr[1];
  return (Math.round(x * 10) / 10).toLocaleString('fr-FR');
}
function fmtIng(i, k = 1) {
  const q = i.quantite != null ? fmtNum(i.quantite * k, i.unite) : '';
  return { q: [q, q || i.unite ? i.unite : ''].filter(Boolean).join(' '), n: i.nom, note: i.note };
}

/* ---------- données ---------- */
function saveCache() { lss(CACHE, { uid: me && me.id, foyer, membres, R, RL, MAG, CO, IM }); }
async function load() {
  const r = await Promise.all([
    sb.from('rec_recettes').select('*').order('created_at', { ascending: false }),
    sb.from('rec_realisations').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }),
    sb.from('foyer_membres').select('*'),
    sb.from('rec_magasins').select('*').order('ordre').order('created_at'),
    sb.from('rec_courses').select('*').order('created_at'),
    sb.from('rec_ingredient_magasin').select('cle,magasin_id')]);
  const err = r.find(x => x.error);
  if (err) { console.warn(err.error); if (!R.length) toast('Chargement impossible : ' + err.error.message); return; }
  let im; [R, RL, membres, MAG, CO, im] = r.map(x => x.data);
  IM = Object.fromEntries(im.map(x => [x.cle, x.magasin_id]));
  saveCache();
  await signAll(R.map(x => thumb(x.photo)));
  render();
}
const recette = id => R.find(x => x.id === id);
const realisations = id => RL.filter(x => x.recette_id === id);
const derniere = id => (realisations(id)[0] || {}).date;
const moyenne = id => { const n = realisations(id).filter(x => x.note); return n.length ? n.reduce((s, x) => s + x.note, 0) / n.length : null; };
const membre = uid => (membres.find(m => m.user_id === uid) || {}).prenom || '';
const stars = n => n ? `<span class="stars" aria-label="${n} sur 5">${'★'.repeat(Math.round(n))}${'☆'.repeat(5 - Math.round(n))}</span>` : '';

/* ---------- vues ---------- */
function setView(v) {
  view = v;
  document.querySelectorAll('.nav button').forEach(b => b.setAttribute('aria-current', b.dataset.v === v ? 'page' : 'false'));
  $('vLivre').hidden = v !== 'livre'; $('vImport').hidden = v !== 'import'; $('vCarnet').hidden = v !== 'carnet'; $('vCourses').hidden = v !== 'courses';
  if (v !== 'livre') { selMode = false; sel.clear(); }
  $('title').textContent = { livre: 'Mes recettes', import: 'Nouvelle recette', carnet: 'Carnet', courses: 'Courses' }[v];
  render(); $('scroller').scrollTop = 0;
}
function render() {
  if (!foyer) return;
  $('sub').textContent = foyer.nom;
  if (view === 'livre') renderLivre(); else if (view === 'import') renderImport(); else if (view === 'courses') renderCourses(); else renderCarnet();
  $('addBtn').hidden = view !== 'livre' || selMode;
  const nc = CO.filter(x => !x.coche).length, bd = $('coBadge'); if (bd) { bd.textContent = nc; bd.hidden = !nc; }
  paintSelBar();
}

function renderLivre() {
  const el = $('vLivre');
  const q = norm(recherche);
  const nb = k => k === 'tous' ? R.length : k === 'fav' ? R.filter(r => r.favori).length : k === 'bge' ? R.filter(r => r.bge).length : R.filter(r => r.categorie === k).length;
  let list = R.filter(r => cat === 'tous' || (cat === 'fav' ? r.favori : cat === 'bge' ? !!r.bge : r.categorie === cat));
  if (q) list = list.filter(r => norm([r.titre, r.description, (r.tags || []).join(' '), (r.ingredients || []).map(i => i.nom).join(' '), r.source, r.notes].join(' ')).includes(q));
  const cmp = {
    recent: (a, b) => b.created_at.localeCompare(a.created_at),
    nom: (a, b) => a.titre.localeCompare(b.titre, 'fr'),
    fait: (a, b) => (derniere(b.id) || '').localeCompare(derniere(a.id) || ''),
    note: (a, b) => (moyenne(b.id) || 0) - (moyenne(a.id) || 0),
    temps: (a, b) => tot(a) - tot(b),
  }[tri];
  list.sort(cmp);
  const chips = [['tous', 'Toutes'], ['fav', '♥ Favoris'], ['bge', 'Big Green Egg'], ...Object.entries(CATS)].filter(([k]) => k === 'tous' || nb(k) || cat === k);
  el.innerHTML = `
    <div class="tools">
      <input class="search" id="q" type="search" placeholder="Rechercher un plat, un ingrédient…" value="${esc(recherche)}" aria-label="Rechercher">
      <button class="btn ${selMode ? 'pri' : ''}" id="selBtn" aria-pressed="${selMode}">${selMode ? 'Terminer' : '🛒 Courses'}</button>
      <select id="tri" aria-label="Trier">
        ${[['recent', 'Plus récentes'], ['nom', 'Nom'], ['fait', 'Dernière réalisation'], ['note', 'Mieux notées'], ['temps', 'Plus rapides']].map(([k, l]) => `<option value="${k}"${tri === k ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    ${R.length ? `<div class="chips" role="group" aria-label="Filtrer">${chips.map(([k, l]) => `<button class="chip" data-c="${k}" aria-pressed="${cat === k}">${l} <small>${nb(k)}</small></button>`).join('')}</div>` : ''}
    ${!R.length ? `<div class="empty"><p>Le livre est vide.</p><p>Envoie une photo de recette, un PDF, un lien ou simplement une idée : la recette est rédigée et rangée automatiquement.</p><button class="btn pri" id="goImp">Ajouter une recette</button></div>`
      : !list.length ? `<div class="empty">Aucune recette ne correspond.</div>`
      : `<div class="grid">${list.map(card).join('')}</div>`}`;
  $('q').oninput = e => { recherche = e.target.value; const p = e.target.selectionStart; renderLivre(); const n = $('q'); n.focus(); n.setSelectionRange(p, p); };
  $('tri').onchange = e => { tri = e.target.value; lss('rc-tri', tri); renderLivre(); };
  el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cat = b.dataset.c; lss('rc-cat', cat); renderLivre(); });
  el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => {
    if (!selMode) return openRecette(b.dataset.id);
    const id = b.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id);
    b.classList.toggle('sel', sel.has(id)); paintSelBar();
  });
  $('selBtn').onclick = () => { selMode = !selMode; sel.clear(); render(); };
  if ($('goImp')) $('goImp').onclick = () => setView('import');
}
const tot = r => (r.temps_prep || 0) + (r.temps_cuisson || 0) + (r.temps_repos || 0);
function card(r) {
  const m = moyenne(r.id), t = (r.temps_prep || 0) + (r.temps_cuisson || 0);
  return `<button class="card${selMode && sel.has(r.id) ? ' sel' : ''}" data-id="${r.id}">${selMode ? '<span class="selmark" aria-hidden="true">✓</span>' : ''}
    <div class="ph">${r.photo ? `<img src="${esc(url(thumb(r.photo)))}" alt="" loading="lazy">` : I_DISH}
      ${r.bge ? '<span class="badge-egg">Big Green Egg</span>' : ''}${r.favori ? '<span class="fav" aria-label="Favori">♥</span>' : ''}</div>
    <div class="bd"><h3>${esc(r.titre)}</h3>
      <div class="meta"><span>${esc(CATS[r.categorie] || '')}</span>${t ? `<span>⏱ ${duree(t)}</span>` : ''}${m ? stars(m) : ''}</div></div></button>`;
}

function renderCarnet() {
  const el = $('vCarnet');
  if (!RL.length) { el.innerHTML = `<div class="empty"><p>Aucune réalisation notée.</p><p>Dans une recette, « Je l'ai faite » garde la date, ta note et tes remarques pour la prochaine fois.</p></div>`; return; }
  let html = '', mois = '';
  for (const x of RL) {
    const r = recette(x.recette_id); if (!r) continue;
    const [y, m] = x.date.split('-').map(Number), k = `${MOIS[m - 1]} ${y}`;
    if (k !== mois) { if (mois) html += '</div>'; html += `<h3 class="group">${k}</h3><div class="list">`; mois = k; }
    html += `<button class="item" data-id="${r.id}"><div class="th">${r.photo ? `<img src="${esc(url(thumb(r.photo)))}" alt="" loading="lazy">` : ''}</div>
      <div><div class="t">${esc(r.titre)}</div><div class="s">${x.note ? stars(x.note) + ' ' : ''}${esc((x.avis || '').slice(0, 90))}${(x.avis || '').length > 90 ? '…' : ''}</div></div>
      <div class="d">${fmtDate(x.date)}${x.portions ? `<br>${plur(x.portions, 'pers.', 'pers.')}` : ''}</div></button>`;
  }
  el.innerHTML = html + '</div>';
  el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => openRecette(b.dataset.id));
}

/* ---------- liste de courses ---------- */
const UF = { g: ['g', 1], gr: ['g', 1], kg: ['g', 1000], mg: ['g', .001], ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000], litre: ['ml', 1000], litres: ['ml', 1000] };
const cleIng = nom => norm(String(nom || '').replace(/\(.*?\)/g, ' ')).replace(/[’']/g, "'").replace(/^(de |d'|du |des |la |le |les |l')/, '')
  .split(/\s+/).filter(Boolean).map(w => w.length > 3 ? w.replace(/(s|x)$/, '') : w).join(' ').trim();
const famille = u => { const k = norm(u || '').replace(/\.$/, ''); return UF[k] ? UF[k][0] : (k.replace(/s$/, '') || 'piece'); };
const enBase = (q, u) => { const k = norm(u || '').replace(/\.$/, ''); return q == null ? null : UF[k] ? q * UF[k][1] : q; };
function joli(qBase, fam, uOrig) {
  if (qBase == null) return { quantite: null, unite: fam === 'piece' ? null : uOrig || null };
  if (fam === 'g') return qBase >= 1000 ? { quantite: Math.round(qBase / 10) / 100, unite: 'kg' } : { quantite: Math.round(qBase * 10) / 10, unite: 'g' };
  if (fam === 'ml') return qBase >= 1000 ? { quantite: Math.round(qBase / 10) / 100, unite: 'l' } : { quantite: Math.round(qBase), unite: 'ml' };
  // pièces entières arrondies au-dessus (11,25 gousses → 12), demi-pièces conservées sous 1
  if (fam === 'piece') return { quantite: qBase >= 1 ? Math.ceil(qBase - .01) : Math.ceil(qBase * 4) / 4, unite: null };
  return { quantite: Math.round(qBase * 100) / 100, unite: uOrig || null };
}
const cleArticle = x => cleIng(x.nom) + '|' + famille(x.unite);
const magNom = id => (MAG.find(m => m.id === id) || {}).nom || '';
const sourcesTxt = x => (x.sources || []).map(s => s.titre + (s.portions ? ` (${s.portions} p.)` : '')).join(' · ');

// Ajoute les ingrédients de recettes à la liste, en regroupant avec les articles non cochés identiques
async function ajouterAuxCourses(choix) {
  const lignes = {};
  for (const { r, p } of choix) {
    const k = p / (r.portions || p || 1);
    for (const i of r.ingredients || []) {
      const fam = famille(i.unite), cle = cleIng(i.nom) + '|' + fam;
      const q = i.quantite != null ? enBase(i.quantite * k, i.unite) : null;
      const l = lignes[cle] || (lignes[cle] = { nom: i.nom, fam, uOrig: i.unite, q: null, aQ: false, sources: [] });
      if (q != null) { l.q = (l.q || 0) + q; l.aQ = true; }
      if (!l.sources.some(s => s.id === r.id)) l.sources.push({ id: r.id, titre: r.titre, portions: p });
    }
  }
  const ins = [], upd = [];
  for (const [cle, l] of Object.entries(lignes)) {
    const ex = CO.find(x => !x.coche && cleArticle(x) === cle);
    if (ex) {
      const qb = l.aQ || ex.quantite != null ? (enBase(ex.quantite, ex.unite) || 0) + (l.q || 0) : null;
      const j = joli(qb, l.fam, ex.unite || l.uOrig);
      const src = [...(ex.sources || [])]; l.sources.forEach(s => { const o = src.find(z => z.id === s.id); if (o) o.portions = (o.portions || 0) + s.portions; else src.push(s); });
      upd.push({ id: ex.id, ...j, sources: src });
    } else {
      ins.push({ foyer_id: foyer.id, nom: l.nom, ...joli(l.aQ ? l.q : null, l.fam, l.uOrig), magasin_id: IM[cleIng(l.nom)] || null, sources: l.sources });
    }
  }
  for (const u of upd) { const { id, ...rest } = u; const res = await sb.from('rec_courses').update(rest).eq('id', id).select().single(); if (res.error) throw res.error; CO = CO.map(x => x.id === id ? res.data : x); }
  if (ins.length) { const res = await sb.from('rec_courses').insert(ins).select(); if (res.error) throw res.error; CO = [...CO, ...res.data]; }
  saveCache(); render();
  return ins.length + upd.length;
}

function paintSelBar() {
  let b = $('selBar');
  if (!(view === 'livre' && selMode)) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'selBar'; b.className = 'selbar'; document.body.appendChild(b); }
  b.innerHTML = `<span>${sel.size ? plur(sel.size, 'recette sélectionnée', 'recettes sélectionnées') : 'Touche des recettes'}</span><button class="btn pri" id="selGo" ${sel.size ? '' : 'disabled'}>Ajouter aux courses</button>`;
  $('selGo').onclick = choisirPortions;
}
function choisirPortions() {
  const choix = [...sel].map(id => recette(id)).filter(Boolean).map(r => ({ r, p: r.portions }));
  const paint = () => {
    openSheet('Ajouter aux courses', `<p class="rdesc" style="margin-top:0">Choisis le nombre de personnes pour chaque recette : les quantités identiques seront additionnées.</p>
      <div class="list">${choix.map((c, n) => `<div class="item" style="cursor:default;grid-template-columns:1fr auto"><div><div class="t">${esc(c.r.titre)}</div><div class="s">${plur((c.r.ingredients || []).length, 'ingrédient')}</div></div>
        <div class="por" style="margin:0"><button data-m="${n}" aria-label="Moins">−</button><b style="min-width:70px">${c.p} pers.</b><button data-p="${n}" aria-label="Plus">+</button></div></div>`).join('')}</div>
      <div class="foot" style="margin-top:14px"><button class="btn pri" id="cGo">Ajouter à la liste</button></div>`);
    document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const c = choix[+b.dataset.m]; c.p = Math.max(1, c.p - 1); paint(); });
    document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { const c = choix[+b.dataset.p]; c.p = Math.min(60, c.p + 1); paint(); });
    $('cGo').onclick = async () => {
      $('cGo').disabled = true;
      try { const n = await ajouterAuxCourses(choix); selMode = false; sel.clear(); closeSheet(); setView('courses'); toast(`${plur(n, 'article ajouté', 'articles ajoutés')} à la liste`); }
      catch (e) { $('cGo').disabled = false; fail(e); }
    };
  };
  paint();
}

function renderCourses() {
  const el = $('vCourses');
  const groupes = [...MAG.map(m => ({ id: m.id, nom: m.nom })), { id: null, nom: 'Sans magasin' }];
  const nb = id => CO.filter(x => !x.coche && (x.magasin_id || null) === id).length;
  if (magFiltre !== 'tous' && magFiltre !== 'sans' && !MAG.some(m => m.id === magFiltre)) magFiltre = 'tous';
  const visibles = g => magFiltre === 'tous' || (magFiltre === 'sans' ? g.id === null : g.id === magFiltre);
  const ligne = x => {
    const q = x.quantite != null ? fmtNum(Number(x.quantite), x.unite) + (x.unite ? ' ' + x.unite : '') : (x.unite || '');
    return `<div class="co${x.coche ? ' done' : ''}" data-co="${x.id}">
      <button class="cbox" data-ck="${x.id}" aria-label="${x.coche ? 'Décocher' : 'Cocher'} ${esc(x.nom)}">${x.coche ? '✓' : ''}</button>
      <div class="cbody"><div><b>${esc(q)}</b> ${esc(x.nom)}</div>${x.note || x.sources?.length ? `<small>${esc([x.note, sourcesTxt(x)].filter(Boolean).join(' — '))}</small>` : ''}</div>
      <select class="cmag" data-mg="${x.id}" aria-label="Magasin de ${esc(x.nom)}"><option value="">—</option>${MAG.map(m => `<option value="${m.id}"${x.magasin_id === m.id ? ' selected' : ''}>${esc(m.nom)}</option>`).join('')}</select>
      <button class="cdel" data-del="${x.id}" aria-label="Supprimer ${esc(x.nom)}">✕</button></div>`;
  };
  let corps = '';
  for (const g of groupes.filter(visibles)) {
    const items = CO.filter(x => (x.magasin_id || null) === g.id).sort((a, b) => a.coche - b.coche || a.nom.localeCompare(b.nom, 'fr'));
    if (!items.length) continue;
    corps += `<h3 class="group">${esc(g.nom)} <small>${nb(g.id) ? plur(nb(g.id), 'article') : 'tout est pris'}</small></h3><div class="colist">${items.map(ligne).join('')}</div>`;
  }
  const coches = CO.filter(x => x.coche).length;
  el.innerHTML = `
    <form class="addco" id="coAdd"><input id="coTxt" placeholder="Ajouter un article (ex. 2 kg pommes de terre)" autocomplete="off" aria-label="Ajouter un article">
      <select id="coMag" aria-label="Magasin"><option value="">Magasin…</option>${MAG.map(m => `<option value="${m.id}"${magFiltre === m.id ? ' selected' : ''}>${esc(m.nom)}</option>`).join('')}</select>
      <button class="btn pri" type="submit" aria-label="Ajouter l'article">+</button></form>
    <div class="chips" role="group" aria-label="Magasin">
      ${[['tous', 'Tous', CO.filter(x => !x.coche).length], ...MAG.map(m => [m.id, m.nom, nb(m.id)]), ['sans', 'Sans magasin', nb(null)]].map(([k, l, n]) => `<button class="chip" data-mf="${k}" aria-pressed="${magFiltre === k}">${esc(l)} <small>${n}</small></button>`).join('')}
      <button class="chip" id="magGer">⚙︎ Magasins</button></div>
    ${CO.length ? corps || '<div class="empty">Rien pour ce magasin.</div>' : `<div class="empty"><p>La liste de courses est vide.</p><p>Dans Recettes, touche « 🛒 Courses », sélectionne des recettes, puis « Ajouter aux courses ». Tu peux aussi ajouter un article ci-dessus.</p></div>`}
    ${CO.length ? `<div class="foot" style="margin-top:18px"><button class="btn" id="coShare">${I_SHARE}Partager</button>${coches ? `<button class="btn" id="coClean">Retirer les cochés (${coches})</button>` : ''}<button class="btn danger" id="coVider">Vider</button></div>` : ''}`;
  el.querySelectorAll('[data-mf]').forEach(b => b.onclick = () => { magFiltre = b.dataset.mf; lss('rc-magf', magFiltre); renderCourses(); });
  $('magGer').onclick = gererMagasins;
  $('coAdd').onsubmit = async e => {
    e.preventDefault(); const t = $('coTxt').value.trim(); if (!t) return;
    const i = texteVersIng(t)[0]; if (!i) return;
    const mag = $('coMag').value || IM[cleIng(i.nom)] || null;
    const res = await sb.from('rec_courses').insert({ foyer_id: foyer.id, nom: i.nom, quantite: i.quantite, unite: i.unite, note: i.note, magasin_id: mag }).select().single();
    if (res.error) return fail(res.error);
    CO = [...CO, res.data]; if ($('coMag').value) retenirMagasin(i.nom, $('coMag').value);
    saveCache(); render(); $('coTxt').focus();
  };
  el.querySelectorAll('[data-ck]').forEach(b => b.onclick = async e => {
    e.stopPropagation(); const x = CO.find(y => y.id === b.dataset.ck); const v = !x.coche;
    CO = CO.map(y => y.id === x.id ? { ...y, coche: v } : y); render();
    const { error } = await sb.from('rec_courses').update({ coche: v }).eq('id', x.id); if (error) fail(error);
    saveCache();
  });
  el.querySelectorAll('[data-co]').forEach(d => d.onclick = e => { if (e.target.closest('select,.cdel,.cbox')) return; editerArticle(CO.find(y => y.id === d.dataset.co)); });
  el.querySelectorAll('[data-mg]').forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = async () => {
    const x = CO.find(y => y.id === s.dataset.mg), v = s.value || null;
    const { error } = await sb.from('rec_courses').update({ magasin_id: v }).eq('id', x.id); if (error) return fail(error);
    CO = CO.map(y => y.id === x.id ? { ...y, magasin_id: v } : y); retenirMagasin(x.nom, v).catch(() => {});
    saveCache(); render(); toast(v ? `${x.nom} → ${magNom(v)}` : `${x.nom} : sans magasin`);
  }; });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const x = CO.find(y => y.id === b.dataset.del);
    openSheet('Supprimer l\'article', `<p style="margin-top:0">Retirer « <b>${esc(x.nom)}</b> » de la liste de courses ?</p><div class="foot"><button class="btn" id="sNo">Annuler</button><button class="btn pri" id="sYes" style="background:var(--red);border-color:var(--red)">Supprimer</button></div>`);
    $('sNo').onclick = closeSheet;
    $('sYes').onclick = async () => { const { error } = await sb.from('rec_courses').delete().eq('id', x.id); if (error) return fail(error); CO = CO.filter(y => y.id !== x.id); saveCache(); closeSheet(); render(); };
  });
  if ($('coShare')) $('coShare').onclick = partagerCourses;
  if ($('coClean')) $('coClean').onclick = async () => {
    const ids = CO.filter(x => x.coche).map(x => x.id);
    const { error } = await sb.from('rec_courses').delete().in('id', ids); if (error) return fail(error);
    CO = CO.filter(x => !x.coche); saveCache(); render(); toast('Articles cochés retirés');
  };
  if ($('coVider')) $('coVider').onclick = () => {
    openSheet('Vider la liste', `<p style="margin-top:0">Supprimer les ${plur(CO.length, 'article')} de la liste de courses ?</p><div class="foot"><button class="btn" id="vNo">Annuler</button><button class="btn pri" id="vYes" style="background:var(--red);border-color:var(--red)">Vider</button></div>`);
    $('vNo').onclick = closeSheet;
    $('vYes').onclick = async () => { const { error } = await sb.from('rec_courses').delete().eq('foyer_id', foyer.id); if (error) return fail(error); CO = []; saveCache(); closeSheet(); render(); };
  };
}
async function retenirMagasin(nom, magId) {
  const cle = cleIng(nom); if (!cle) return;
  if (magId) { IM[cle] = magId; await sb.from('rec_ingredient_magasin').upsert({ foyer_id: foyer.id, cle, magasin_id: magId }); }
  else { delete IM[cle]; await sb.from('rec_ingredient_magasin').delete().eq('foyer_id', foyer.id).eq('cle', cle); }
}
const pas = (q, u) => { const f = famille(u); if (f === 'g' || f === 'ml') { const b = enBase(q || 0, u); const s = b >= 1000 ? 250 : b >= 200 ? 50 : 10; return s / (enBase(1, u) || 1); } return q != null && q < 1 ? .25 : 1; };
function editerArticle(x) {
  let q = x.quantite != null ? Number(x.quantite) : null;
  openSheet('Article', `<form class="f" id="fA">
    <label class="field"><span>Article</span><input id="aN" value="${esc(x.nom)}" required></label>
    <div class="field"><span>Quantité</span>
      <div style="display:flex;gap:8px;align-items:center"><div class="por" style="margin:0"><button type="button" id="qM" aria-label="Moins">−</button>
        <input id="aQ" inputmode="decimal" value="${q != null ? String(q).replace('.', ',') : ''}" style="width:90px;text-align:center;border:0;background:transparent;font-weight:700;font-size:17px" aria-label="Quantité">
        <button type="button" id="qP" aria-label="Plus">+</button></div>
        <input id="aU" value="${esc(x.unite)}" placeholder="unité" style="width:110px;border:1px solid var(--line);background:var(--paper);border-radius:10px;padding:10px 12px;min-height:44px" aria-label="Unité"></div></div>
    <label class="field"><span>Magasin</span><select id="aM"><option value="">— Aucun —</option>${MAG.map(m => `<option value="${m.id}"${x.magasin_id === m.id ? ' selected' : ''}>${esc(m.nom)}</option>`).join('')}<option value="+">+ Nouveau magasin…</option></select>
      <div id="aMNew" hidden style="display:flex;gap:8px;margin-top:6px"><input id="aMNom" placeholder="Nom du magasin" style="flex:1;border:1px solid var(--line);background:var(--paper);border-radius:10px;padding:10px 12px"><button type="button" class="btn sm" id="aMOk">Créer</button></div>
      <small>Le magasin est retenu pour cet ingrédient la prochaine fois.</small></label>
    <label class="field"><span>Note</span><input id="aNo" value="${esc(x.note)}" placeholder="Ex. bio, marque…"></label>
    ${x.sources?.length ? `<p class="rdesc" style="font-size:14px;margin:0">Pour : ${esc(sourcesTxt(x))}</p>` : ''}
    <div class="foot"><button type="button" class="btn danger" id="aDel">Retirer</button><span class="spacer"></span><button type="submit" class="btn pri">Enregistrer</button></div></form>`);
  const lireQ = () => { const v = $('aQ').value.trim().replace(',', '.'); return v === '' ? null : Number(v); };
  const ecrire = v => { $('aQ').value = v == null ? '' : String(Math.round(v * 100) / 100).replace('.', ','); };
  $('qM').onclick = () => { const v = lireQ(); if (v == null) return; ecrire(Math.max(0, v - pas(v, $('aU').value))); };
  $('qP').onclick = () => { const v = lireQ(); ecrire((v || 0) + pas(v, $('aU').value)); };
  $('aM').onchange = () => { $('aMNew').hidden = $('aM').value !== '+'; if (!$('aMNew').hidden) $('aMNom').focus(); };
  $('aMOk').onclick = async () => {
    const nom = $('aMNom').value.trim(); if (!nom) return;
    const m = await nouveauMagasin(nom); if (!m) return;
    const o = document.createElement('option'); o.value = m.id; o.textContent = m.nom; $('aM').insertBefore(o, $('aM').lastElementChild); $('aM').value = m.id; $('aMNew').hidden = true;
  };
  $('aDel').onclick = async () => { const { error } = await sb.from('rec_courses').delete().eq('id', x.id); if (error) return fail(error); CO = CO.filter(y => y.id !== x.id); saveCache(); closeSheet(); render(); };
  $('fA').onsubmit = async e => {
    e.preventDefault();
    const v = lireQ(); if (v != null && isNaN(v)) return toast('Quantité invalide');
    const row = { nom: $('aN').value.trim(), quantite: v, unite: $('aU').value.trim() || null, magasin_id: $('aM').value && $('aM').value !== '+' ? $('aM').value : null, note: $('aNo').value.trim() || null };
    const res = await sb.from('rec_courses').update(row).eq('id', x.id).select().single(); if (res.error) return fail(res.error);
    if (row.magasin_id !== (x.magasin_id || null)) retenirMagasin(row.nom, row.magasin_id).catch(() => {});
    CO = CO.map(y => y.id === x.id ? res.data : y); saveCache(); closeSheet(); render();
  };
}
async function nouveauMagasin(nom) {
  const res = await sb.from('rec_magasins').insert({ foyer_id: foyer.id, nom, ordre: MAG.length + 1 }).select().single();
  if (res.error) { fail(res.error); return null; }
  MAG = [...MAG, res.data]; saveCache(); return res.data;
}
function gererMagasins() {
  openSheet('Magasins', `<p class="rdesc" style="margin-top:0">L'ordre des magasins est celui de la liste de courses.</p>
    <div class="list" id="mList">${MAG.map((m, n) => `<div class="item" style="cursor:default;grid-template-columns:1fr auto">
      <input data-mn="${m.id}" value="${esc(m.nom)}" style="border:1px solid var(--line);background:var(--bg);border-radius:10px;padding:8px 10px;min-height:40px;width:100%" aria-label="Nom du magasin">
      <div style="display:flex"><button class="iconbtn" data-mu="${n}" ${n ? '' : 'disabled'} aria-label="Monter">↑</button><button class="iconbtn" data-md="${m.id}" aria-label="Supprimer">✕</button></div></div>`).join('')}</div>
    <form class="addco" id="mAdd" style="margin-top:12px"><input id="mNom" placeholder="Nouveau magasin (ex. Grand Frais)" aria-label="Nouveau magasin"><button class="btn pri" type="submit">Ajouter</button></form>`, { back: () => { closeSheet(); render(); } });
  $('mAdd').onsubmit = async e => { e.preventDefault(); const v = $('mNom').value.trim(); if (!v) return; if (await nouveauMagasin(v)) { gererMagasins(); render(); } };
  document.querySelectorAll('[data-mn]').forEach(i => i.onchange = async () => {
    const v = i.value.trim(); if (!v) return; const { error } = await sb.from('rec_magasins').update({ nom: v }).eq('id', i.dataset.mn); if (error) return fail(error);
    MAG = MAG.map(m => m.id === i.dataset.mn ? { ...m, nom: v } : m); saveCache(); render();
  });
  document.querySelectorAll('[data-mu]').forEach(b => b.onclick = async () => {
    const n = +b.dataset.mu; [MAG[n - 1], MAG[n]] = [MAG[n], MAG[n - 1]];
    MAG = MAG.map((m, i) => ({ ...m, ordre: i + 1 }));
    await Promise.all(MAG.map(m => sb.from('rec_magasins').update({ ordre: m.ordre }).eq('id', m.id)));
    saveCache(); gererMagasins(); render();
  });
  document.querySelectorAll('[data-md]').forEach(b => b.onclick = async () => {
    const m = MAG.find(z => z.id === b.dataset.md), n = CO.filter(x => x.magasin_id === m.id).length;
    openSheet('Supprimer le magasin', `<p style="margin-top:0">Supprimer « ${esc(m.nom)} » ?${n ? ` Ses ${plur(n, 'article')} passeront dans « Sans magasin ».` : ''}</p><div class="foot"><button class="btn" id="mNo">Annuler</button><button class="btn pri" id="mYes" style="background:var(--red);border-color:var(--red)">Supprimer</button></div>`, { back: gererMagasins });
    $('mNo').onclick = gererMagasins;
    $('mYes').onclick = async () => {
      const { error } = await sb.from('rec_magasins').delete().eq('id', m.id); if (error) return fail(error);
      MAG = MAG.filter(z => z.id !== m.id); CO = CO.map(x => x.magasin_id === m.id ? { ...x, magasin_id: null } : x);
      for (const k in IM) if (IM[k] === m.id) delete IM[k];
      saveCache(); gererMagasins(); render();
    };
  });
}
async function partagerCourses() {
  const groupes = [...MAG.map(m => ({ id: m.id, nom: m.nom })), { id: null, nom: 'Autres' }];
  let t = 'Liste de courses\n';
  for (const g of groupes) {
    if (magFiltre !== 'tous' && (magFiltre === 'sans' ? g.id !== null : g.id !== magFiltre)) continue;
    const it = CO.filter(x => !x.coche && (x.magasin_id || null) === g.id).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    if (!it.length) continue;
    t += `\n${g.nom}\n` + it.map(x => `- ${x.quantite != null ? fmtNum(Number(x.quantite), x.unite) + (x.unite ? ' ' + x.unite : '') + ' ' : ''}${x.nom}${x.note ? ` (${x.note})` : ''}`).join('\n') + '\n';
  }
  try { if (navigator.share) await navigator.share({ title: 'Liste de courses', text: t }); else { await navigator.clipboard.writeText(t); toast('Liste copiée'); } } catch {}
}

/* ---------- panneau générique ---------- */
let sheetKind = null;
function openSheet(title, body, { back = null, actions = '', kind = 'form' } = {}) {
  const s = $('sheet'); sheetKind = kind;
  s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="panel-head">
    ${back ? `<button class="iconbtn" id="shBack" aria-label="Retour">${I_BACK}</button>` : ''}<h2>${esc(title)}</h2>${actions}
    <button class="iconbtn" id="shClose" aria-label="Fermer">${I_CLOSE}</button></div><div class="panel-body">${body}</div></div>`;
  s.hidden = false; document.body.style.overflow = 'hidden';
  $('shClose').onclick = closeSheet;
  if (back) $('shBack').onclick = back;
  s.onclick = e => { if (e.target === s) closeSheet(); };
}
function closeSheet() { accordsVus = {}; sheetKind = null; $('sheet').hidden = true; $('sheet').innerHTML = ''; document.body.style.overflow = ''; openId = null; if (/^#r\//.test(location.hash)) history.replaceState(null, '', location.pathname); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('viewer').hidden) closeViewer(); else if (!$('cook').hidden) closeCook(); else if (!$('sheet').hidden) closeSheet(); } });
function viewer(src) { const v = $('viewer'); v.innerHTML = `<img src="${esc(src)}" alt=""><div class="vbar"><button class="btn" id="vClose">Fermer</button></div>`; v.hidden = false; $('vClose').onclick = closeViewer; }
// Affiche les documents d'origine dans l'app : photos telles quelles, PDF rendus page par page
async function voirDocuments(paths) {
  const v = $('viewer');
  v.innerHTML = `<div id="vDocs" style="flex:1;overflow:auto;display:grid;gap:12px;align-content:start;padding:12px;justify-items:center"><div class="spin" style="margin:40px auto"></div></div><div class="vbar"><button class="btn" id="vClose">Fermer</button></div>`;
  v.hidden = false; $('vClose').onclick = closeViewer;
  try {
    const box = $('vDocs'); let html = '';
    for (const p of paths) {
      const { data, error } = await sb.storage.from(BUCKET).download(p); if (error) throw error;
      if ($('viewer').hidden) return;
      if (/\.pdf$/i.test(p)) {
        const lib = await pdfjs(), doc = await lib.getDocument({ data: new Uint8Array(await data.arrayBuffer()) }).promise;
        for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
          const pg = await doc.getPage(i), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(3, 1600 / v0.width) });
          const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
          const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          await pg.render({ canvasContext: ctx, viewport: vp }).promise;
          html += `<img src="${c.toDataURL('image/jpeg', .85)}" alt="Page ${i}" style="flex:none;width:100%;max-width:900px;height:auto;border-radius:6px">`;
        }
        doc.destroy();
      } else html += `<img src="${URL.createObjectURL(data)}" alt="" style="flex:none;width:100%;max-width:900px;height:auto;border-radius:6px">`;
    }
    box.innerHTML = html;
  } catch (e) { closeViewer(); fail(e); }
}
function closeViewer() { $('viewer').hidden = true; $('viewer').innerHTML = ''; }

/* ---------- fiche recette ---------- */
let portions = {}, coches = {}, accordsVus = {};
function corpsRecette(r, { apercu = false } = {}) {
  const k = (portions[r.id || 'apercu'] || r.portions) / r.portions;
  const ck = coches[r.id || 'apercu'] || (coches[r.id || 'apercu'] = new Set());
  let g = null, ing = '';
  (r.ingredients || []).forEach((i, n) => {
    if ((i.groupe || null) !== g) { g = i.groupe || null; if (g) ing += `<li class="g">${esc(g)}</li>`; }
    const f = fmtIng(i, k);
    ing += `<li data-i="${n}" class="${ck.has(n) ? 'done' : ''}"><input type="checkbox" ${ck.has(n) ? 'checked' : ''} aria-label="${esc(i.nom)}" tabindex="-1"><span class="q">${esc(f.q)}</span><span class="n">${esc(f.n)}${f.note ? ` <small>— ${esc(f.note)}</small>` : ''}</span></li>`;
  });
  const b = r.bge;
  const real = apercu ? [] : realisations(r.id), m = apercu ? null : moyenne(r.id);
  const src = r.source || '';
  const srcHtml = esc(src).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  return `
    ${apercu ? '' : `<div class="rhero">${r.photo ? `<img id="rPh" src="${esc(url(r.photo) || url(thumb(r.photo)))}" alt="">` : I_DISH}
      <button class="btn sm addph" id="rPhBtn">${I_CAM}${r.photo ? 'Changer' : 'Ajouter une photo'}</button></div>`}
    <h3 class="rtitle">${esc(r.titre)}</h3>
    ${r.description ? `<p class="rdesc">${esc(r.description)}</p>` : ''}
    <div class="tags"><span class="tag cat">${esc(CATS[r.categorie] || r.categorie)}</span>${r.bge ? '<span class="tag bge">Big Green Egg</span>' : ''}${(r.tags || []).filter(t => !/big green egg|bge/i.test(t)).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div class="facts">
      ${r.temps_prep ? `<div class="fact"><span>Préparation</span><strong>${duree(r.temps_prep)}</strong></div>` : ''}
      ${r.temps_cuisson ? `<div class="fact"><span>Cuisson</span><strong>${duree(r.temps_cuisson)}</strong></div>` : ''}
      ${r.temps_repos ? `<div class="fact"><span>Repos</span><strong>${duree(r.temps_repos)}</strong></div>` : ''}
      ${r.difficulte ? `<div class="fact"><span>Difficulté</span><strong>${DIFF[r.difficulte]}</strong></div>` : ''}
      ${m ? `<div class="fact"><span>Note (${real.filter(x => x.note).length})</span><strong>${stars(m)}</strong></div>` : ''}
    </div>
    ${apercu ? '' : `<div class="acts">
      <button class="btn pri" id="rCook">Mode cuisine</button>
      <button class="btn" id="rDone">Je l'ai faite</button>
      <button class="btn" id="rAcc">Accords avec la cave</button>
      <button class="btn" id="rCourses">🛒 Ajouter aux courses</button></div>`}
    ${b ? `<div class="egg"><h4>Big Green Egg</h4><dl>
      <dt>Mode</dt><dd>${esc(b.mode)}${b.convegg ? ' · convEGGtor' : ' · sans convEGGtor'}</dd>
      ${b.temp_dome ? `<dt>Dôme</dt><dd>${b.temp_dome} °C</dd>` : ''}
      ${b.temp_coeur ? `<dt>À cœur</dt><dd>${b.temp_coeur} °C</dd>` : ''}
      ${b.bois ? `<dt>Bois</dt><dd>${esc(b.bois)}</dd>` : ''}
      ${b.accessoires ? `<dt>Matériel</dt><dd>${esc(b.accessoires)}</dd>` : ''}
      ${b.conseils ? `<dt>Feu</dt><dd>${esc(b.conseils)}</dd>` : ''}</dl></div>` : ''}
    <div class="cols">
      <div class="ing"><h4>Ingrédients</h4>
        <div class="por"><button id="pMoins" aria-label="Moins de portions">−</button><b id="pNb">${plur(portions[r.id || 'apercu'] || r.portions, 'personne')}</b><button id="pPlus" aria-label="Plus de portions">+</button></div>
        <ul class="ingl" id="ingl">${ing}</ul></div>
      <div><h4>Préparation</h4><ol class="steps">${(r.etapes || []).map((e, n) => `<li><b>${esc(e.titre)}</b><p>${esc(e.texte)}</p>${e.minutes && !apercu ? `<button class="btn sm" data-t="${n}">⏱ ${duree(e.minutes)}</button>` : ''}</li>`).join('')}</ol></div>
    </div>
    ${r.conseils ? `<h4>Conseils</h4><div class="note">${esc(r.conseils)}</div>` : ''}
    ${apercu ? '' : `<h4><span class="grow">Mes notes</span><small id="nSt" style="font:400 13px var(--f-body);color:var(--muted)"></small></h4>
      <textarea id="rNotes" class="mynotes" placeholder="Tes remarques sur cette recette : astuces, variantes, ce qu'il faut changer…" aria-label="Mes notes">${esc(r.notes)}</textarea>`}
    ${!apercu && accordsVus[r.id] ? accordsHtml(accordsVus[r.id]) : ''}
    ${!apercu ? `<h4><span class="grow">Réalisations</span></h4>
      ${real.length ? `<ul class="real">${real.map(x => `<li><button class="iconbtn x" data-rl="${x.id}" aria-label="Modifier">${I_EDIT}</button><span class="d">${fmtDate(x.date)}</span>${x.note ? stars(x.note) : ''}${x.portions ? ` · ${x.portions} pers.` : ''}${membre(x.created_by) ? ` · ${esc(membre(x.created_by))}` : ''}${x.avis ? `<p>${esc(x.avis)}</p>` : ''}</li>`).join('')}</ul>` : '<p class="rdesc">Pas encore réalisée.</p>'}` : ''}
    ${src || r.consignes ? `<h4>Origine</h4>${src ? `<div class="note"><b>Source</b>${srcHtml}</div>` : ''}${r.consignes ? `<div class="note"><b>Consignes données</b>${esc(r.consignes)}</div>` : ''}` : ''}
    ${!apercu && r.source_fichier ? `<div class="foot" style="justify-content:flex-start"><button class="btn sm" id="rSrc">Voir le document d'origine</button></div>` : ''}
    ${!apercu ? `<div class="foot" style="margin-top:22px"><button class="btn danger" id="rDel">Supprimer</button><span class="spacer"></span><span class="rdesc" style="margin:0;font-size:13px">Ajoutée le ${fmtDate(r.created_at.slice(0, 10))}${membre(r.created_by) ? ' par ' + esc(membre(r.created_by)) : ''}</span></div>` : ''}`;
}
function accordsHtml(a) {
  const v = (a.suggestions || []);
  return `<h4><span class="grow">Accords avec la cave</span></h4><div class="acc">
    ${v.map(s => `<div class="vin" style="--cc:${COUL[s.couleur] || 'var(--wine)'}"><i></i><div><b>${esc(s.libelle || 'Vin')}</b><span>${'★'.repeat(s.score || 0)}${s.quantite != null ? ` · ${plur(s.quantite, 'bouteille')} en cave` : ''}</span><p>${esc(s.raison)}</p></div>
      <a href="${CAVE_URL}#vin/${encodeURIComponent(s.id)}" target="_blank" rel="noopener">Voir →</a></div>`).join('')}
    ${!v.length ? '<p class="rdesc">Aucune bouteille de la cave ne convient vraiment.</p>' : ''}
    ${a.a_acheter ? `<div class="hint"><b>À acheter :</b> ${esc(a.a_acheter)}</div>` : ''}
    ${a.conseil ? `<div class="note">${esc(a.conseil)}</div>` : ''}
    <p class="rdesc" style="font-size:13px;margin:0">D'après la cave du moment — ces propositions disparaissent à la fermeture de la recette.</p></div>`;
}
function bindCorps(r, apercu, rerender) {
  const key = r.id || 'apercu';
  const setP = n => { portions[key] = Math.max(1, Math.min(60, n)); rerender(); };
  $('pMoins').onclick = () => setP((portions[key] || r.portions) - 1);
  $('pPlus').onclick = () => setP((portions[key] || r.portions) + 1);
  document.querySelectorAll('#ingl li[data-i]').forEach(li => li.onclick = () => {
    const n = +li.dataset.i, s = coches[key]; s.has(n) ? s.delete(n) : s.add(n);
    li.classList.toggle('done', s.has(n)); li.querySelector('input').checked = s.has(n);
  });
  if (apercu) return;
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { const e = r.etapes[+b.dataset.t]; startTimer(e.titre, e.minutes); toast(`Minuteur lancé : ${duree(e.minutes)}`); });
}

function openRecette(id, keepScroll = false) {
  const r = recette(id); if (!r) return;
  const panel = document.querySelector('#sheet .panel'), y = keepScroll && panel ? panel.scrollTop : 0;
  openId = id;
  if (location.hash !== '#r/' + id) history.replaceState(null, '', '#r/' + id);
  openSheet(r.titre, corpsRecette(r), { kind: 'recette', actions: `
    <button class="iconbtn ${r.favori ? 'on' : ''}" id="rFav" aria-label="${r.favori ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${r.favori}">${r.favori ? '♥' : '♡'}</button>
    <button class="iconbtn" id="rShare" aria-label="Partager">${I_SHARE}</button>
    <button class="iconbtn" id="rEdit" aria-label="Modifier">${I_EDIT}</button>` });
  if (y) document.querySelector('#sheet .panel').scrollTop = y;
  bindCorps(r, false, () => openRecette(id, true));
  if ($('rPh')) $('rPh').onclick = () => viewer(url(r.photo) || url(thumb(r.photo)));
  $('rPhBtn').onclick = () => pickPhoto(async f => {
    try { toast('Envoi de la photo…', 8000); const p = await savePhoto(f); const old = r.photo;
      const u = await sb.from('rec_recettes').update({ photo: p }).eq('id', r.id).select().single(); if (u.error) throw u.error;
      maj(u.data); removePhoto(old); toast('Photo enregistrée'); openRecette(id, true); } catch (e) { fail(e); } });
  $('rFav').onclick = async () => { const u = await sb.from('rec_recettes').update({ favori: !r.favori }).eq('id', r.id).select().single(); if (u.error) return fail(u.error); maj(u.data); openRecette(id, true); };
  $('rShare').onclick = () => partager(r);
  $('rEdit').onclick = () => editForm(r);
  let nT = null;
  const saveNotes = async () => {
    clearTimeout(nT); const v = $('rNotes') ? $('rNotes').value.trim() || null : null;
    if ((v || null) === (r.notes || null)) return;
    if ($('nSt')) $('nSt').textContent = 'Enregistrement…';
    const res = await sb.from('rec_recettes').update({ notes: v }).eq('id', r.id).select().single();
    if (res.error) { if ($('nSt')) $('nSt').textContent = ''; return fail(res.error); }
    r.notes = v; R = R.map(x => x.id === r.id ? res.data : x); saveCache();
    if ($('nSt')) $('nSt').textContent = 'Enregistré';
  };
  $('rNotes').oninput = () => { $('nSt').textContent = ''; clearTimeout(nT); nT = setTimeout(saveNotes, 1200); };
  $('rNotes').onblur = saveNotes;
  const autoH = () => { const t = $('rNotes'); t.style.height = 'auto'; t.style.height = Math.max(90, t.scrollHeight + 2) + 'px'; };
  $('rNotes').addEventListener('input', autoH); autoH();
  $('rCook').onclick = () => openCook(r);
  $('rDone').onclick = () => realForm(r, null);
  $('rAcc').onclick = () => accords(r);
  $('rCourses').onclick = async () => { try { const n = await ajouterAuxCourses([{ r, p: portions[r.id] || r.portions }]); toast(`${plur(n, 'ingrédient ajouté', 'ingrédients ajoutés')} à la liste de courses`); } catch (e) { fail(e); } };
  $('rDel').onclick = () => {
    const n = realisations(r.id).length;
    openSheet('Supprimer la recette', `<p style="margin-top:0">Supprimer définitivement « <b>${esc(r.titre)}</b> »${n ? ` et ses ${plur(n, 'réalisation')}` : ''} ? Cette action ne peut pas être annulée.</p>
      <div class="foot"><button class="btn" id="dNo">Annuler</button><button class="btn pri" id="dYes" style="background:var(--red);border-color:var(--red)">Supprimer</button></div>`, { back: () => openRecette(r.id) });
    $('dNo').onclick = () => openRecette(r.id);
    $('dYes').onclick = async () => {
      $('dYes').disabled = true;
      const { error } = await sb.from('rec_recettes').delete().eq('id', r.id); if (error) { $('dYes').disabled = false; return fail(error); }
      removePhoto(r.photo); if (r.source_fichier) sb.storage.from(BUCKET).remove(r.source_fichier.split('\n')).catch(() => {});
      R = R.filter(x => x.id !== r.id); RL = RL.filter(x => x.recette_id !== r.id); saveCache(); closeSheet(); render(); toast('Recette supprimée');
    };
  };
  if ($('rSrc')) $('rSrc').onclick = () => voirDocuments(r.source_fichier.split('\n'));
  document.querySelectorAll('[data-rl]').forEach(b => b.onclick = () => realForm(r, RL.find(x => x.id === b.dataset.rl)));
}
const maj = row => { R = R.some(x => x.id === row.id) ? R.map(x => x.id === row.id ? row : x) : [row, ...R]; saveCache(); render(); };
function pickPhoto(cb) { const i = $('photoPick'); i.value = ''; i.onchange = () => { if (i.files[0]) cb(i.files[0]); }; i.click(); }

function texteRecette(r) {
  const k = (portions[r.id] || r.portions) / r.portions;
  let g = null, out = `${r.titre}\n${r.description ? r.description + '\n' : ''}\nPour ${plur(portions[r.id] || r.portions, 'personne')}${tot(r) ? ' · ' + duree(tot(r)) : ''}\n`;
  if (r.bge) out += `\nBig Green Egg : ${r.bge.mode}${r.bge.convegg ? ' avec convEGGtor' : ''}${r.bge.temp_dome ? `, dôme ${r.bge.temp_dome} °C` : ''}${r.bge.temp_coeur ? `, ${r.bge.temp_coeur} °C à cœur` : ''}\n`;
  out += '\nIngrédients\n';
  (r.ingredients || []).forEach(i => { if ((i.groupe || null) !== g) { g = i.groupe || null; if (g) out += `\n${g}\n`; } const f = fmtIng(i, k); out += `- ${[f.q, f.n].filter(Boolean).join(' ')}${f.note ? ` (${f.note})` : ''}\n`; });
  out += '\nPréparation\n';
  (r.etapes || []).forEach((e, n) => { out += `${n + 1}. ${e.titre} — ${e.texte}\n`; });
  if (r.conseils) out += `\nConseils\n${r.conseils}\n`;
  if (r.notes) out += `\nMes notes\n${r.notes}\n`;
  return out;
}
async function partager(r) {
  const t = texteRecette(r);
  try { if (navigator.share) await navigator.share({ title: r.titre, text: t }); else { await navigator.clipboard.writeText(t); toast('Recette copiée'); } } catch {}
}

/* ---------- réalisations ---------- */
function realForm(r, x) {
  let note = x ? x.note : null;
  openSheet(x ? 'Réalisation' : "Je l'ai faite", `<form class="f" id="fR">
    <div class="row2"><label class="field"><span>Date</span><input type="date" id="rlD" value="${x ? x.date : today()}" required></label>
      <label class="field"><span>Pour combien</span><input id="rlP" inputmode="numeric" value="${x ? x.portions || '' : portions[r.id] || r.portions}"></label></div>
    <div class="field"><span>Note</span><div class="ratepick" id="rate">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-n="${n}" aria-label="${n} sur 5">★</button>`).join('')}</div></div>
    <label class="field"><span>Avis, remarques pour la prochaine fois</span><textarea id="rlA" placeholder="Ex. un peu trop salé, cuire 10 min de moins, très apprécié des invités…">${esc(x ? x.avis : '')}</textarea></label>
    <p class="err" id="rlE"></p>
    <div class="foot">${x ? '<button type="button" class="btn danger" id="rlDel">Supprimer</button><span class="spacer"></span>' : ''}<button type="submit" class="btn pri">Enregistrer</button></div></form>`, { back: () => openRecette(r.id) });
  const paint = () => document.querySelectorAll('#rate button').forEach(b => b.classList.toggle('on', note && +b.dataset.n <= note));
  document.querySelectorAll('#rate button').forEach(b => b.onclick = () => { note = note === +b.dataset.n ? null : +b.dataset.n; paint(); }); paint();
  if (x) $('rlDel').onclick = async () => { const { error } = await sb.from('rec_realisations').delete().eq('id', x.id); if (error) return fail(error); RL = RL.filter(y => y.id !== x.id); saveCache(); render(); openRecette(r.id); };
  $('fR').onsubmit = async e => {
    e.preventDefault();
    const row = { date: $('rlD').value, portions: int('rlP'), note, avis: val('rlA') };
    const q = x ? sb.from('rec_realisations').update(row).eq('id', x.id) : sb.from('rec_realisations').insert({ ...row, foyer_id: foyer.id, recette_id: r.id });
    const res = await q.select().single(); if (res.error) return ($('rlE').textContent = res.error.message);
    RL = x ? RL.map(y => y.id === x.id ? res.data : y) : [res.data, ...RL];
    RL.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
    saveCache(); render(); openRecette(r.id); toast(x ? 'Réalisation modifiée' : 'Réalisation notée');
  };
}

/* ---------- édition manuelle ---------- */
const UNITES = ['kg', 'g', 'mg', 'l', 'cl', 'dl', 'ml', 'c. à s.', 'c. à c.', 'pincée', 'pincées', 'gousse', 'gousses', 'tranche', 'tranches', 'feuille', 'feuilles', 'brin', 'brins', 'botte', 'bottes', 'sachet', 'sachets', 'boîte', 'boîtes', 'cm'];
function ingVersTexte(list) {
  let g = null, out = [];
  (list || []).forEach(i => {
    if ((i.groupe || null) !== g) { g = i.groupe || null; if (g) out.push(`# ${g}`); }
    out.push([i.quantite != null ? String(i.quantite).replace('.', ',') : '', i.unite || '', i.nom].filter(Boolean).join(' ') + (i.note ? ` — ${i.note}` : ''));
  });
  return out.join('\n');
}
function texteVersIng(t) {
  let g = null; const out = [];
  const ur = UNITES.map(u => u.replace(/\./g, '\\.')).join('|');
  const re = new RegExp(`^([\\d]+(?:[.,]\\d+)?|[\\d]*\\s?[½¼¾⅓⅔])\\s*(${ur})?\\s+(.+)$`, 'i');
  for (let l of t.split('\n')) {
    l = l.trim().replace(/^[-•*]\s*/, ''); if (!l) continue;
    if (l.startsWith('#')) { g = l.replace(/^#+\s*/, '') || null; continue; }
    let note = null; const s = l.split(/\s+—\s+/); if (s.length > 1) { l = s[0]; note = s.slice(1).join(' — '); }
    const m = l.match(re);
    if (m) {
      const fr = { '½': .5, '¼': .25, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3 };
      let q = m[1].trim(), n = 0; const f = q.slice(-1); if (fr[f]) { n = fr[f]; q = q.slice(0, -1).trim(); }
      out.push({ groupe: g, quantite: (q ? Number(q.replace(',', '.')) : 0) + n, unite: m[2] || null, nom: m[3], note });
    } else out.push({ groupe: g, quantite: null, unite: null, nom: l, note });
  }
  return out;
}
function editForm(r) {
  const neuf = !r.id;
  let etapes = (r.etapes || []).map(e => ({ ...e }));
  if (!etapes.length) etapes = [{ titre: '', texte: '', minutes: null }];
  let bge = r.bge ? { ...r.bge } : null;
  openSheet(neuf ? 'Nouvelle recette' : 'Modifier la recette', `<form class="f" id="fE">
    <label class="field"><span>Titre</span><input id="eT" value="${esc(r.titre)}" required></label>
    <label class="field"><span>Description</span><textarea id="eD" style="min-height:60px">${esc(r.description)}</textarea></label>
    <div class="row2"><label class="field"><span>Catégorie</span><select id="eC">${Object.entries(CATS).map(([k, l]) => `<option value="${k}"${r.categorie === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Personnes</span><input id="eP" inputmode="numeric" value="${r.portions || 4}" required></label></div>
    <div class="row3"><label class="field"><span>Préparation (min)</span><input id="eTp" inputmode="numeric" value="${r.temps_prep ?? ''}"></label>
      <label class="field"><span>Cuisson (min)</span><input id="eTc" inputmode="numeric" value="${r.temps_cuisson ?? ''}"></label>
      <label class="field"><span>Repos (min)</span><input id="eTr" inputmode="numeric" value="${r.temps_repos ?? ''}"></label></div>
    <div class="row2"><label class="field"><span>Difficulté</span><select id="eDi"><option value="">—</option>${[1, 2, 3].map(n => `<option value="${n}"${r.difficulte === n ? ' selected' : ''}>${DIFF[n]}</option>`).join('')}</select></label>
      <label class="field"><span>Mots-clés</span><input id="eK" value="${esc((r.tags || []).join(', '))}" placeholder="bœuf, été, rapide"></label></div>
    <label class="field"><span>Ingrédients</span><textarea id="eI" style="min-height:180px" placeholder="Un par ligne : 200 g farine — tamisée&#10;# Marinade (titre de groupe)">${esc(ingVersTexte(r.ingredients))}</textarea>
      <small>Une ligne par ingrédient : quantité, unité, nom, puis « — précision » si besoin. Une ligne commençant par # crée un groupe.</small></label>
    <div class="field"><span>Étapes</span><div id="eS" style="display:grid;gap:8px"></div><div><button type="button" class="btn sm" id="eSAdd">+ Étape</button></div></div>
    <div class="field"><span>Big Green Egg</span><div class="ste" id="eB"></div></div>
    <label class="field"><span>Conseils</span><textarea id="eCo">${esc(r.conseils)}</textarea></label>
    <label class="field"><span>Source</span><input id="eSo" value="${esc(r.source)}"></label>
    <p class="err" id="eE"></p>
    <div class="foot"><button type="submit" class="btn pri">Enregistrer</button></div></form>`, { back: neuf ? null : () => openRecette(r.id) });
  const lireS = () => { document.querySelectorAll('#eS .ste').forEach((d, n) => { etapes[n] = { titre: d.querySelector('[data-k=t]').value.trim(), texte: d.querySelector('[data-k=x]').value.trim(), minutes: parseInt(d.querySelector('[data-k=m]').value, 10) || null }; }); };
  const paintS = () => {
    $('eS').innerHTML = etapes.map((e, n) => `<div class="ste"><div class="h"><b>${n + 1}</b><input data-k="t" placeholder="Titre de l'étape" value="${esc(e.titre)}"><input class="mn" data-k="m" inputmode="numeric" placeholder="min" value="${e.minutes ?? ''}" aria-label="Minutes à minuter">
      <button type="button" class="iconbtn" data-up="${n}" aria-label="Monter" ${n ? '' : 'disabled'}>↑</button><button type="button" class="iconbtn" data-rm="${n}" aria-label="Supprimer">✕</button></div>
      <textarea data-k="x" placeholder="Ce qu'il faut faire">${esc(e.texte)}</textarea></div>`).join('');
    $('eS').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { lireS(); etapes.splice(+b.dataset.rm, 1); paintS(); });
    $('eS').querySelectorAll('[data-up]').forEach(b => b.onclick = () => { lireS(); const n = +b.dataset.up; [etapes[n - 1], etapes[n]] = [etapes[n], etapes[n - 1]]; paintS(); });
  };
  const paintB = () => {
    $('eB').innerHTML = bge ? `<div class="row2"><label class="field"><span>Mode</span><input id="bM" value="${esc(bge.mode)}" placeholder="indirect, direct, reverse sear…"></label>
      <label class="field"><span>convEGGtor</span><select id="bC"><option value="1"${bge.convegg ? ' selected' : ''}>Oui</option><option value="0"${!bge.convegg ? ' selected' : ''}>Non</option></select></label></div>
      <div class="row2"><label class="field"><span>Dôme (°C)</span><input id="bD" inputmode="numeric" value="${bge.temp_dome ?? ''}"></label><label class="field"><span>À cœur (°C)</span><input id="bH" inputmode="numeric" value="${bge.temp_coeur ?? ''}"></label></div>
      <div class="row2"><label class="field"><span>Bois</span><input id="bW" value="${esc(bge.bois)}"></label><label class="field"><span>Matériel</span><input id="bA" value="${esc(bge.accessoires)}"></label></div>
      <label class="field"><span>Gestion du feu</span><textarea id="bN" style="min-height:56px">${esc(bge.conseils)}</textarea></label>
      <div><button type="button" class="btn sm danger" id="bOff">Retirer la fiche BGE</button></div>`
      : `<p class="rdesc" style="margin:0">Pas de cuisson au Big Green Egg.</p><div><button type="button" class="btn sm" id="bOn">Ajouter une fiche BGE</button></div>`;
    if ($('bOn')) $('bOn').onclick = () => { bge = { mode: 'indirect', convegg: true }; paintB(); };
    if ($('bOff')) $('bOff').onclick = () => { bge = null; paintB(); };
  };
  const lireB = () => bge && ({ mode: val('bM') || 'indirect', convegg: $('bC').value === '1', temp_dome: int('bD'), temp_coeur: int('bH'), bois: val('bW'), accessoires: val('bA'), conseils: val('bN') });
  paintS(); paintB();
  $('eSAdd').onclick = () => { lireS(); etapes.push({ titre: '', texte: '', minutes: null }); paintS(); };
  $('fE').onsubmit = async e => {
    e.preventDefault(); lireS();
    const row = { titre: val('eT'), description: val('eD'), categorie: $('eC').value, portions: Math.max(1, int('eP') || 4),
      temps_prep: int('eTp'), temps_cuisson: int('eTc'), temps_repos: int('eTr'), difficulte: int('eDi'),
      tags: ($('eK').value || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean), ingredients: texteVersIng($('eI').value),
      etapes: etapes.filter(x => x.titre || x.texte).map(x => ({ ...x, titre: x.titre || x.texte.slice(0, 40) })), bge: lireB(), conseils: val('eCo'), source: val('eSo') };
    const res = neuf ? await sb.from('rec_recettes').insert({ ...row, foyer_id: foyer.id }).select().single() : await sb.from('rec_recettes').update(row).eq('id', r.id).select().single();
    if (res.error) return ($('eE').textContent = res.error.message);
    maj(res.data); delete portions[res.data.id]; openRecette(res.data.id); toast('Recette enregistrée');
  };
}

/* ---------- faire évoluer avec Claude ---------- */
function evolForm(r) {
  openSheet('Faire évoluer', `<form class="f" id="fV">
    <label class="field"><span>Que faut-il changer ?</span><textarea id="vC" style="min-height:110px" placeholder="Ex. version Big Green Egg en reverse sear ; pour 8 personnes ; sans lactose ; moins sucré ; ajoute une sauce chimichurri…"></textarea></label>
    <div class="qk">${['Version Big Green Egg', 'Pour 8 personnes', 'Plus rapide', 'Sans gluten', 'Sans lactose', 'Plus léger', 'Ajoute un accompagnement'].map(t => `<button type="button">${t}</button>`).join('')}</div>
    <p class="err" id="vE"></p>
    <div class="foot"><button type="submit" class="btn pri" id="vGo">Proposer la nouvelle version</button></div></form>`, { back: () => openRecette(r.id) });
  document.querySelectorAll('.qk button').forEach(b => b.onclick = () => { const t = $('vC'); t.value = (t.value.trim() ? t.value.trim() + ' ; ' : '') + b.textContent.toLowerCase(); t.focus(); });
  $('fV').onsubmit = async e => {
    e.preventDefault(); const c = val('vC'); if (!c) return ($('vE').textContent = 'Indiquez ce qu\'il faut changer.');
    attente('Nouvelle version en préparation…', () => openRecette(r.id));
    const { data, error } = await sb.functions.invoke('recette', { body: { modifier: { recette: r, consignes: c } } }).catch(err => ({ error: err }));
    if (sheetKind !== 'attente') return;
    if (error || !data || data.error || data.ia === false) { evolForm(r); $('vC').value = c; $('vE').textContent = erreurIa(error, data); return; }
    apercu({ ...data.recette, consignes: [r.consignes, c].filter(Boolean).join('\n') }, {
      titre: 'Nouvelle version', retour: () => evolForm(r),
      boutons: [['Remplacer la recette', async nv => {
        const res = await sb.from('rec_recettes').update(nettoie(nv)).eq('id', r.id).select().single(); if (res.error) throw res.error;
        maj(res.data); delete portions[r.id]; openRecette(r.id); toast('Recette mise à jour'); }],
      ['Garder les deux', async nv => {
        const res = await sb.from('rec_recettes').insert({ ...nettoie(nv), foyer_id: foyer.id, photo: null, source: nv.source || r.source }).select().single(); if (res.error) throw res.error;
        maj(res.data); openRecette(res.data.id); toast('Nouvelle recette ajoutée'); }]] });
  };
}
const CHAMPS = ['titre', 'description', 'categorie', 'tags', 'portions', 'temps_prep', 'temps_cuisson', 'temps_repos', 'difficulte', 'ingredients', 'etapes', 'bge', 'conseils', 'source', 'consignes'];
function nettoie(x) {
  const o = {}; CHAMPS.forEach(k => { if (x[k] !== undefined) o[k] = x[k]; });
  o.portions = Math.max(1, parseInt(o.portions, 10) || 4); o.tags = (o.tags || []).map(t => String(t).toLowerCase());
  if (!CATS[o.categorie]) o.categorie = 'plat';
  ['temps_prep', 'temps_cuisson', 'temps_repos', 'difficulte'].forEach(k => { o[k] = o[k] == null ? null : parseInt(o[k], 10) || null; });
  return o;
}
function erreurIa(error, data) {
  if (data && data.ia === false) return 'La clé API Claude n\'est pas configurée dans Supabase (secret ANTHROPIC_API_KEY).';
  if (data && data.error) return data.error;
  const m = (error && error.message) || '';
  return /fetch|network|Failed/i.test(m) ? 'Pas de réseau.' : (m || 'Erreur inattendue');
}
function attente(msg, retour) {
  openSheet('Un instant', `<div class="wait"><div class="spin"></div><p>${esc(msg)}</p><p style="font-size:14px">Compter 20 à 60 secondes selon la taille du document.</p></div>`, { kind: 'attente', back: retour });
}
// Aperçu d'une recette proposée, avant enregistrement
function apercu(r, { titre, retour, boutons, extra = '' }) {
  delete portions.apercu; delete coches.apercu;
  const show = () => {
    openSheet(titre, corpsRecette(r, { apercu: true }) + extra + `<div class="preview-bar"><button class="btn" id="aRetour">Changer les consignes</button><button class="btn" id="aEdit">Retoucher</button>${boutons.map((b, n) => `<button class="btn ${n === 0 ? 'pri' : ''}" data-b="${n}">${esc(b[0])}</button>`).join('')}</div>`, { back: retour, kind: 'apercu' });
    bindCorps(r, true, show);
    $('aRetour').onclick = retour;
    $('aEdit').onclick = () => retouche(r, show);
    document.querySelectorAll('[data-b]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await boutons[+b.dataset.b][1](r); } catch (e) { b.disabled = false; fail(e); }
    });
  };
  show();
}
// Retouche rapide du titre, de la catégorie et des portions dans l'aperçu
function retouche(r, back) {
  openSheet('Retoucher', `<form class="f" id="fA">
    <label class="field"><span>Titre</span><input id="aT" value="${esc(r.titre)}"></label>
    <div class="row2"><label class="field"><span>Catégorie</span><select id="aC">${Object.entries(CATS).map(([k, l]) => `<option value="${k}"${r.categorie === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Mots-clés</span><input id="aK" value="${esc((r.tags || []).join(', '))}"></label></div>
    <label class="field"><span>Ingrédients</span><textarea id="aI" style="min-height:160px">${esc(ingVersTexte(r.ingredients))}</textarea></label>
    <div class="foot"><button class="btn pri" type="submit">Valider</button></div></form>
    <p class="rdesc" style="font-size:14px">Les étapes et la fiche BGE se modifient après l'enregistrement (crayon).</p>`, { back });
  $('fA').onsubmit = e => { e.preventDefault(); r.titre = val('aT') || r.titre; r.categorie = $('aC').value; r.tags = ($('aK').value || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean); r.ingredients = texteVersIng($('aI').value); back(); };
}

/* ---------- accords avec la cave (passerelle) ---------- */
async function accords(r) {
  attente('Le sommelier fouille la cave…', () => openRecette(r.id));
  try {
    const { data: vins, error: e1 } = await sb.from('cave_vins').select('id,nom,domaine,appellation,region,pays,cepages,couleur,millesime,quantite,garde_debut,garde_fin').gt('quantite', 0);
    if (e1) throw e1;
    if (!vins.length) throw new Error('La cave est vide.');
    const plat = `${r.titre}${r.description ? ' — ' + r.description : ''}\nIngrédients : ${(r.ingredients || []).map(i => i.nom).join(', ')}${r.bge ? `\nCuisson au Big Green Egg (${r.bge.mode}${r.bge.bois ? ', fumé au ' + r.bge.bois : ''})` : ''}`;
    const compact = vins.map(v => Object.fromEntries(Object.entries(v).filter(([, x]) => x != null && x !== '')));
    const { data, error } = await sb.functions.invoke('analyse-vin', { body: { accords: { plat, vins: compact, annee: new Date().getFullYear() } } });
    if (sheetKind !== 'attente') return;
    if (error || !data || data.error || data.ia === false) throw new Error(erreurIa(error, data));
    const lib = v => [v.domaine, v.nom, v.appellation, v.millesime].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' · ');
    const acc = { date: today(), a_acheter: data.a_acheter || null, conseil: data.conseil || null,
      suggestions: (data.suggestions || []).map(s => { const v = vins.find(x => x.id === s.id) || {}; return { ...s, libelle: lib(v), couleur: v.couleur, quantite: v.quantite }; }) };
    accordsVus = { [r.id]: acc }; openRecette(r.id);
    setTimeout(() => { const h = [...document.querySelectorAll('#sheet h4')].find(x => /Accords/.test(x.textContent)); if (h) h.scrollIntoView({ behavior: 'smooth' }); }, 50);
  } catch (e) { if (sheetKind === 'attente') openRecette(r.id); fail(e); }
}

/* ---------- import ---------- */
let imp = { mode: lsg('rc-imp', 'fichier'), files: [], url: '', texte: '', consignes: '' };
function renderImport() {
  const el = $('vImport');
  if (imp.mode === 'lot') return renderLot();
  el.innerHTML = `<div class="imp">
    <div class="seg" role="group" aria-label="Source">
      ${[['fichier', 'Photo ou PDF'], ['lot', 'En lot'], ['lien', 'Lien web'], ['texte', 'Texte ou idée']].map(([k, l]) => `<button data-m="${k}" aria-pressed="${imp.mode === k}">${l}</button>`).join('')}</div>
    <div class="card-box">
      ${imp.mode === 'fichier' ? `<div class="drop" id="drop"><span>Photos d'une page de livre, d'une fiche manuscrite, captures d'écran ou PDF.<br>Plusieurs pages possibles.</span>
          <button class="btn pri" id="iPick">${I_CAM}Choisir ou prendre une photo</button></div>
          <div class="files" id="files"></div>`
      : imp.mode === 'lien' ? `<label class="field"><span>Adresse de la recette</span><input id="iUrl" type="url" inputmode="url" placeholder="https://…" value="${esc(imp.url)}"></label>
          <div class="foot" style="justify-content:flex-start"><button class="btn sm" id="iPaste">Coller</button></div>`
      : `<label class="field"><span>Recette, notes ou simple idée</span><textarea id="iTxt" style="min-height:140px" placeholder="Colle une recette, ou décris ce que tu veux : « une picanha au Big Green Egg pour 8 avec une sauce chimichurri »">${esc(imp.texte)}</textarea></label>`}
    </div>
    <div class="card-box"><label class="field"><span>Tes consignes (facultatif)</span><textarea id="iCons" placeholder="Ex. pour 6 personnes, version Big Green Egg, sans gluten, garde la recette d'origine telle quelle…">${esc(imp.consignes)}</textarea></label>
      <div class="qk">${['Pour 4 personnes', 'Pour 8 personnes', 'Version Big Green Egg', 'Garde la recette telle quelle', 'Sans gluten', 'Simplifie'].map(t => `<button type="button">${t}</button>`).join('')}</div></div>
    <p class="err" id="iErr"></p>
    <div class="foot"><button class="btn" id="iManuel">Saisir à la main</button><button class="btn pri" id="iGo">Créer la recette</button></div>
    ${iaDispo ? '' : '<p class="rdesc" style="font-size:14px">La lecture automatique demande la clé API Claude dans Supabase (voir Réglages).</p>'}</div>`;
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { garder(); imp.mode = b.dataset.m; lss('rc-imp', imp.mode); renderImport(); });
  el.querySelectorAll('.qk button').forEach(b => b.onclick = () => { const t = $('iCons'); t.value = (t.value.trim() ? t.value.trim() + ' ; ' : '') + b.textContent.toLowerCase(); imp.consignes = t.value; });
  $('iCons').oninput = e => { imp.consignes = e.target.value; };
  if ($('iUrl')) $('iUrl').oninput = e => { imp.url = e.target.value; };
  if ($('iTxt')) $('iTxt').oninput = e => { imp.texte = e.target.value; };
  if ($('iPaste')) $('iPaste').onclick = async () => { try { const t = await navigator.clipboard.readText(); $('iUrl').value = imp.url = t.trim(); } catch { toast('Collez avec un appui long'); } };
  if ($('iPick')) {
    $('iPick').onclick = () => { const i = $('filePick'); i.value = ''; i.onchange = () => ajouterFichiers(i.files); i.click(); };
    const d = $('drop');
    d.ondragover = e => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = () => d.classList.remove('over');
    d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); ajouterFichiers(e.dataTransfer.files); };
    paintFiles();
  }
  $('iManuel').onclick = () => editForm({ titre: '', categorie: 'plat', portions: 4, ingredients: [], etapes: [] });
  $('iGo').onclick = lancerImport;
}
/* ---------- import en lot : un fichier = une recette ---------- */
let lot = { items: [], run: false, stop: false, titres: new Set() };
const ST = { attente: 'En attente', envoi: 'Envoi…', lecture: 'Lecture par Claude…', photo: 'Photo…', ok: 'Ajoutée', doublon: 'Déjà dans le livre', erreur: 'Erreur' };
function renderLot() {
  const el = $('vImport');
  const n = s => lot.items.filter(x => x.statut === s).length;
  const reste = lot.items.filter(x => x.statut === 'attente' || x.statut === 'erreur').length;
  el.innerHTML = `<div class="imp">
    <div class="seg" role="group" aria-label="Source">
      ${[['fichier', 'Photo ou PDF'], ['lot', 'En lot'], ['lien', 'Lien web'], ['texte', 'Texte ou idée']].map(([k, l]) => `<button data-m="${k}" aria-pressed="${imp.mode === k}">${l}</button>`).join('')}</div>
    <div class="card-box">
      <div class="drop" id="drop"><span><b>Un fichier = une recette.</b> Sélectionne d'un coup tous les PDF (ou photos) de tes recettes : chacune est lue, mise au propre et rangée avec sa photo.</span>
        <button class="btn pri" id="lPick" ${lot.run ? 'disabled' : ''}>Choisir les fichiers</button></div>
      ${lot.items.length ? `<p class="rdesc" style="margin:12px 0 6px;font-size:14px">${plur(lot.items.length, 'fichier')} · ${n('ok')} ajoutée${n('ok') > 1 ? 's' : ''}${n('doublon') ? ` · ${n('doublon')} déjà présente${n('doublon') > 1 ? 's' : ''}` : ''}${n('erreur') ? ` · ${n('erreur')} en erreur` : ''}</p>
      <div class="list" id="lList">${lot.items.map((x, i) => `<div class="item" style="cursor:default;grid-template-columns:1fr auto">
        <div style="min-width:0"><div class="t" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.titre || x.f.name)}</div>
          <div class="s" style="color:${x.statut === 'erreur' ? 'var(--red)' : x.statut === 'ok' ? 'var(--olive)' : 'var(--muted)'}">${ST[x.statut]}${x.msg ? ' — ' + esc(x.msg) : ''}</div></div>
        <div>${(x.statut === 'ok' || x.statut === 'doublon') && x.recId ? `<button class="btn sm" data-o="${x.recId}">Voir</button>` : x.statut === 'attente' && !lot.run ? `<button class="iconbtn" data-x="${i}" aria-label="Retirer">✕</button>` : x.statut === 'envoi' || x.statut === 'lecture' || x.statut === 'photo' ? '<div class="spin" style="width:22px;height:22px;border-width:3px"></div>' : ''}</div></div>`).join('')}</div>` : ''}
    </div>
    <div class="card-box"><label class="field"><span>Consignes communes (facultatif)</span><textarea id="iCons" placeholder="Ex. garde les recettes telles quelles ; ajoute une version Big Green Egg quand c'est pertinent">${esc(imp.consignes)}</textarea></label></div>
    <div class="foot">${lot.items.some(x => x.statut === 'ok' || x.statut === 'doublon') && !lot.run ? '<button class="btn" id="lClear">Vider la liste</button>' : ''}
      ${lot.run ? '<button class="btn" id="lStop">Arrêter après les recettes en cours</button>' : reste ? `<button class="btn pri" id="lGo">Importer ${plur(reste, 'recette')}</button>` : ''}</div>
    ${lot.run ? '<p class="rdesc" style="font-size:14px">Garde l\'app ouverte au premier plan pendant l\'import (environ 30 secondes par recette).</p>' : ''}</div>`;
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { if (lot.run && b.dataset.m !== 'lot') return toast('Import en cours'); garder(); imp.mode = b.dataset.m; lss('rc-imp', imp.mode); renderImport(); });
  $('iCons').oninput = e => { imp.consignes = e.target.value; };
  $('lPick').onclick = () => { const i = $('filePick'); i.value = ''; i.onchange = () => ajouterLot(i.files); i.click(); };
  const d = $('drop');
  d.ondragover = e => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = () => d.classList.remove('over');
  d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); if (!lot.run) ajouterLot(e.dataTransfer.files); };
  el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { lot.items.splice(+b.dataset.x, 1); renderLot(); });
  el.querySelectorAll('[data-o]').forEach(b => b.onclick = () => openRecette(b.dataset.o));
  if ($('lClear')) $('lClear').onclick = () => { lot.items = lot.items.filter(x => x.statut !== 'ok' && x.statut !== 'doublon'); renderLot(); };
  if ($('lStop')) $('lStop').onclick = () => { lot.stop = true; toast('Arrêt après les recettes en cours'); };
  if ($('lGo')) $('lGo').onclick = lancerLot;
}
function ajouterLot(list) {
  for (const f of list) {
    if (!/^image\//.test(f.type) && !/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { toast(`${f.name} : format non pris en charge`); continue; }
    if (lot.items.some(x => x.f.name === f.name && x.f.size === f.size)) continue;
    lot.items.push({ f, pdf: !/^image\//.test(f.type), statut: 'attente' });
  }
  renderLot();
}
const paintLot = () => { if (view === 'import' && imp.mode === 'lot') renderLot(); };
async function lancerLot() {
  garder();
  lot.run = true; lot.stop = false; lot.titres = new Set();
  lot.items.forEach(x => { if (x.statut === 'erreur') { x.statut = 'attente'; x.msg = ''; } });
  let wl = null; try { if ('wakeLock' in navigator) wl = await navigator.wakeLock.request('screen'); } catch {}
  paintLot();
  const worker = async () => {
    for (;;) {
      if (lot.stop) return;
      const x = lot.items.find(y => y.statut === 'attente'); if (!x) return;
      x.statut = 'envoi'; paintLot();
      await importerUn(x).catch(e => { x.statut = 'erreur'; x.msg = e.message || 'Erreur'; });
      paintLot();
    }
  };
  await Promise.all([worker(), worker()]);
  lot.run = false; if (wl) wl.release().catch(() => {});
  const ok = lot.items.filter(x => x.statut === 'ok').length;
  paintLot(); toast(lot.stop ? 'Import arrêté' : `Import terminé : ${plur(ok, 'recette ajoutée', 'recettes ajoutées')}`, 4000);
}
async function importerUn(x) {
  const id = uuid(), p = `${foyer.id}/sources/${id}.${x.pdf ? 'pdf' : 'jpg'}`;
  if (x.pdf && x.f.size > 25e6) throw new Error('fichier de plus de 25 Mo');
  const u = await sb.storage.from(BUCKET).upload(p, x.pdf ? x.f : await toJpeg(x.f, 2200, .88), { contentType: x.pdf ? 'application/pdf' : 'image/jpeg' });
  if (u.error) throw u.error;
  try {
    x.statut = 'lecture'; paintLot();
    let data, error;
    for (let essai = 0; essai < 2; essai++) {
      ({ data, error } = await sb.functions.invoke('recette', { body: { creer: { consignes: imp.consignes.trim(), fichiers: [{ chemin: p }] } } }));
      if (!error && data && !data.error) break;
      if (data && /illisible|indisponible \((429|5\d\d)/i.test(data.error || '')) { await new Promise(r => setTimeout(r, 4000)); continue; }
      break;
    }
    if (error || !data || data.error || data.ia === false) throw new Error(erreurIa(error, data));
    const cadre = data.recette.photo || null;
    x.titre = data.recette.titre;
    const cle = norm(data.recette.titre), dup = R.find(r => norm(r.titre) === cle);
    if (dup || lot.titres.has(cle)) { x.statut = 'doublon'; x.recId = dup && dup.id; sb.storage.from(BUCKET).remove([p]).catch(() => {}); return; }
    lot.titres.add(cle);
    const res = await sb.from('rec_recettes').insert({ ...nettoie(data.recette), consignes: imp.consignes.trim() || null, foyer_id: foyer.id, source_fichier: p }).select().single();
    if (res.error) throw res.error;
    let rec = res.data;
    if (cadre) {
      x.statut = 'photo'; paintLot();
      try { const b = await recadrer(x.f, cadre); if (b) { const ph = await savePhoto(b); const up = await sb.from('rec_recettes').update({ photo: ph }).eq('id', rec.id).select().single(); if (!up.error) rec = up.data; } }
      catch (e) { console.warn('photo', e); }
    }
    R = [rec, ...R.filter(r => r.id !== rec.id)]; saveCache();
    x.statut = 'ok'; x.recId = rec.id; x.msg = rec.photo ? '' : 'sans photo';
  } catch (e) { if (x.statut !== 'ok') sb.storage.from(BUCKET).remove([p]).catch(() => {}); throw e; }
}
function garder() { if ($('iUrl')) imp.url = $('iUrl').value; if ($('iTxt')) imp.texte = $('iTxt').value; if ($('iCons')) imp.consignes = $('iCons').value; }
function ajouterFichiers(list) {
  for (const f of list) {
    if (!/^image\//.test(f.type) && !/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { toast(`${f.name} : format non pris en charge`); continue; }
    if (imp.files.length >= 10) { toast('10 fichiers au maximum'); break; }
    imp.files.push({ f, pdf: !/^image\//.test(f.type), apercu: /^image\//.test(f.type) ? URL.createObjectURL(f) : null });
  }
  paintFiles();
}
function paintFiles() {
  const el = $('files'); if (!el) return;
  el.innerHTML = imp.files.map((x, n) => `<div class="fi">${x.apercu ? `<img src="${x.apercu}" alt="">` : `PDF<br>${esc(x.f.name.slice(0, 22))}`}<button data-x="${n}" aria-label="Retirer">×</button></div>`).join('');
  el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { imp.files.splice(+b.dataset.x, 1); paintFiles(); });
}
async function lancerImport() {
  garder(); $('iErr').textContent = '';
  const body = { consignes: imp.consignes.trim() };
  if (imp.mode === 'fichier' && !imp.files.length) return ($('iErr').textContent = 'Ajoutez au moins une photo ou un PDF.');
  if (imp.mode === 'lien' && !/^https?:\/\/\S+\.\S+/.test(imp.url.trim())) return ($('iErr').textContent = 'Collez une adresse complète (https://…).');
  if (imp.mode === 'texte' && !imp.texte.trim()) return ($('iErr').textContent = 'Écrivez la recette ou votre idée.');
  attente(imp.mode === 'fichier' ? 'Lecture du document…' : imp.mode === 'lien' ? 'Lecture de la page…' : 'Rédaction de la recette…', closeSheet);
  const chemins = [];
  try {
    if (imp.mode === 'fichier') {
      for (const x of imp.files) {
        const id = uuid();
        if (x.pdf) {
          if (x.f.size > 25e6) throw new Error(`${x.f.name} dépasse 25 Mo`);
          const p = `${foyer.id}/sources/${id}.pdf`; const u = await sb.storage.from(BUCKET).upload(p, x.f, { contentType: 'application/pdf' }); if (u.error) throw u.error; chemins.push(p);
        } else {
          const p = `${foyer.id}/sources/${id}.jpg`; const u = await sb.storage.from(BUCKET).upload(p, await toJpeg(x.f, 2200, .88), { contentType: 'image/jpeg' }); if (u.error) throw u.error; chemins.push(p);
        }
      }
      body.fichiers = chemins.map(chemin => ({ chemin }));
    } else if (imp.mode === 'lien') body.url = imp.url.trim();
    else body.texte = imp.texte.trim();
    const { data, error } = await sb.functions.invoke('recette', { body: { creer: body } });
    if (sheetKind !== 'attente') { nettoyerSources(chemins); return; }
    if (error || !data || data.error || data.ia === false) throw new Error(erreurIa(error, data));
    const cadre = data.recette.photo || null;
    const r = { ...data.recette, consignes: body.consignes || null }; delete r.photo;
    const sauver = async nv => {
      const row = { ...nettoie(nv), foyer_id: foyer.id, source_fichier: chemins.join('\n') || null };
      if (!row.source && imp.mode === 'lien') row.source = imp.url.trim();
      const res = await sb.from('rec_recettes').insert(row).select().single(); if (res.error) throw res.error;
      let rec = res.data;
      try {
        let photo = null;
        if (data.image) photo = await savePhoto(await dataUrlToBlob(data.image));
        else if (imp.mode === 'fichier' && cadre) { const f = imp.files[(cadre.document || 1) - 1]; const b = f && await recadrer(f.f, cadre); if (b) photo = await savePhoto(b); }
        if (photo) { const u = await sb.from('rec_recettes').update({ photo }).eq('id', rec.id).select().single(); if (!u.error) rec = u.data; }
      } catch (e) { console.warn(e); }
      maj(rec);
      imp = { mode: imp.mode, files: [], url: '', texte: '', consignes: '' };
      setView('livre'); openRecette(rec.id); toast('Recette ajoutée au livre');
    };
    const extra = data.image ? `<p class="rdesc" style="font-size:14px;margin-top:14px">La photo de la page web sera reprise comme illustration.</p>`
      : cadre ? `<p class="rdesc" style="font-size:14px;margin-top:14px">La photo du plat a été repérée dans le document et sera reprise comme illustration.</p>` : '';
    apercu(r, { titre: 'Recette proposée', retour: () => { nettoyerSources(chemins); closeSheet(); }, boutons: [['Enregistrer dans le livre', sauver]], extra });
  } catch (e) {
    nettoyerSources(chemins);
    if (sheetKind === 'attente') closeSheet();
    $('iErr').textContent = e.message || 'Erreur';
  }
}
function nettoyerSources(ch) { if (ch.length && !R.some(r => r.source_fichier && ch.some(c => r.source_fichier.includes(c)))) sb.storage.from(BUCKET).remove(ch).catch(() => {}); }

/* ---------- mode cuisine ---------- */
let ck = null, wake = null;
async function openCook(r) {
  ck = { r, n: -1 };
  $('cook').hidden = false; paintCook();
  try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch {}
}
function closeCook() { $('cook').hidden = true; $('cook').innerHTML = ''; ck = null; if (wake) { wake.release().catch(() => {}); wake = null; } }
document.addEventListener('visibilitychange', async () => { if (!document.hidden && ck && 'wakeLock' in navigator) { try { wake = await navigator.wakeLock.request('screen'); } catch {} } });
function paintCook() {
  const { r, n } = ck, et = r.etapes || [], k = (portions[r.id] || r.portions) / r.portions;
  const total = et.length + 1;
  let corps;
  if (n < 0) {
    let g = null, ing = '';
    (r.ingredients || []).forEach(i => { if ((i.groupe || null) !== g) { g = i.groupe || null; if (g) ing += `<li class="g">${esc(g)}</li>`; } const f = fmtIng(i, k); ing += `<li><span></span><span class="q">${esc(f.q)}</span><span class="n">${esc(f.n)}${f.note ? ` <small>— ${esc(f.note)}</small>` : ''}</span></li>`; });
    corps = `<div class="k">Mise en place · ${plur(portions[r.id] || r.portions, 'personne')}</div><h3>Rassembler les ingrédients</h3>
      ${r.bge ? `<div class="egg" style="font-size:18px"><b>Big Green Egg :</b> ${esc(r.bge.mode)}${r.bge.convegg ? ', convEGGtor en place' : ''}${r.bge.temp_dome ? `, stabiliser à ${r.bge.temp_dome} °C au dôme` : ''}${r.bge.temp_coeur ? ` · cible ${r.bge.temp_coeur} °C à cœur` : ''}${r.bge.bois ? ` · bois : ${esc(r.bge.bois)}` : ''}</div>` : ''}
      <ul class="ingl">${ing}</ul>`;
  } else {
    const e = et[n];
    corps = `<div class="k">Étape ${n + 1} sur ${et.length}</div><h3>${esc(e.titre)}</h3><p>${esc(e.texte)}</p>
      ${e.minutes ? `<button class="btn pri tbig" id="ckT">⏱ Lancer ${duree(e.minutes)}</button>` : ''}`;
  }
  $('cook').innerHTML = `<div class="cook-h"><h2>${esc(r.titre)}</h2><button class="iconbtn" id="ckX" aria-label="Quitter le mode cuisine">${I_CLOSE}</button></div>
    <div class="cook-prog"><i style="width:${((n + 1) / total) * 100}%"></i></div>
    <div class="timers" id="timers"></div>
    <div class="cook-b">${corps}</div>
    <div class="cook-f"><button class="btn" id="ckP" ${n < 0 ? 'disabled' : ''}>← Précédent</button><button class="btn pri" id="ckN">${n >= et.length - 1 ? 'Terminé' : 'Suivant →'}</button></div>`;
  paintTimers();
  $('ckX').onclick = closeCook;
  $('ckP').onclick = () => { ck.n--; paintCook(); };
  $('ckN').onclick = () => { if (ck.n >= et.length - 1) { const rr = ck.r; closeCook(); realForm(rr, null); } else { ck.n++; paintCook(); } };
  if ($('ckT')) $('ckT').onclick = () => { const e = et[n]; startTimer(e.titre, e.minutes); };
  let x0 = null; const b = document.querySelector('.cook-b');
  b.ontouchstart = e => { x0 = e.touches[0].clientX; };
  b.ontouchend = e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 70) { if (dx < 0 && n < et.length - 1) { ck.n++; paintCook(); } else if (dx > 0 && n >= 0) { ck.n--; paintCook(); } } };
}

/* ---------- minuteurs ---------- */
let timers = [], tick = null, actx = null;
function startTimer(nom, min) {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch {}
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  timers.push({ id: uuid(), nom, fin: Date.now() + min * 60e3, ring: false });
  if (!tick) tick = setInterval(onTick, 500);
  paintTimers();
}
function bip() {
  if (!actx) return;
  try { const t = actx.currentTime; [0, .3, .6].forEach(d => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(.25, t + d); g.gain.exponentialRampToValueAtTime(.001, t + d + .25); o.start(t + d); o.stop(t + d + .26); }); } catch {}
}
function onTick() {
  const now = Date.now();
  timers.forEach(t => {
    if (!t.ring && now >= t.fin) { t.ring = true; t.lastBip = 0;
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
      try { if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('Minuteur terminé', { body: t.nom }); } catch {}
      toast(`⏰ ${t.nom} : c'est prêt !`, 6000); }
    if (t.ring && now - (t.lastBip || 0) > 3000) { t.lastBip = now; bip(); }
  });
  if (!timers.length) { clearInterval(tick); tick = null; }
  paintTimers();
}
function paintTimers() {
  const el = $('timers'); if (!el) return;
  const now = Date.now();
  el.innerHTML = timers.map(t => { const s = Math.max(0, Math.round((t.fin - now) / 1000)); return `<span class="timer ${t.ring ? 'ring' : ''}">${esc(t.nom.slice(0, 22))} · ${t.ring ? 'prêt !' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}<button data-k="${t.id}" aria-label="Arrêter">×</button></span>`; }).join('');
  el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { timers = timers.filter(t => t.id !== b.dataset.k); paintTimers(); });
}

/* ---------- réglages ---------- */
async function openSettings() {
  const moi = membres.find(m => m.user_id === me.id) || {};
  openSheet('Réglages', `
    <div class="box"><h3>Le livre</h3><p>${plur(R.length, 'recette')} · ${plur(RL.length, 'réalisation')}</p>
      <div class="foot" style="justify-content:flex-start"><a class="btn" href="${CAVE_URL}" target="_blank" rel="noopener">Ouvrir la cave à vin</a></div></div>
    <div class="box"><h3>Lecture automatique des recettes</h3><p id="sIa">Vérification…</p></div>
    <div class="box"><h3>Foyer : ${esc(foyer.nom)}</h3>
      <p>Membres : ${membres.map(m => esc(m.prenom || 'Sans prénom') + (m.user_id === me.id ? ' (vous)' : '')).join(', ')}</p>
      <p>Le foyer est le même que pour la cave et Mes chats. Pour inviter quelqu'un : il se connecte (ou crée son compte), choisit « Rejoindre avec un code » et saisit :</p>
      <div class="code">${esc(foyer.code)}</div>
      <div class="foot" style="justify-content:flex-start"><button class="btn" id="fShare">Partager l'invitation</button></div></div>
    <div class="box"><h3>Mon compte</h3>
      <label class="field"><span>Mon prénom</span><input id="mPrenom" value="${esc(moi.prenom)}"></label>
      <p style="margin-top:10px">${esc(me.email)}</p>
      <div class="foot" style="justify-content:flex-start"><button class="btn danger" id="logout">Se déconnecter</button></div></div>`);
  $('mPrenom').onchange = async () => { const v = $('mPrenom').value.trim() || null; const { error } = await sb.from('foyer_membres').update({ prenom: v }).eq('foyer_id', foyer.id).eq('user_id', me.id); if (error) return fail(error); membres = membres.map(m => m.user_id === me.id ? { ...m, prenom: v } : m); saveCache(); };
  $('fShare').onclick = async () => {
    const txt = `Rejoins le livre de recettes « ${foyer.nom} » : ${location.origin + location.pathname}\nConnecte-toi avec ton compte de la cave (ou crée-le) puis choisis « Rejoindre avec un code » : ${foyer.code}`;
    try { if (navigator.share) await navigator.share({ title: 'Mes recettes', text: txt }); else { await navigator.clipboard.writeText(txt); toast('Invitation copiée'); } } catch {}
  };
  $('logout').onclick = async () => { await sb.auth.signOut(); localStorage.removeItem(CACHE); location.reload(); };
  const { data, error } = await sb.functions.invoke('recette', { body: { ping: true } }).catch(e => ({ error: e }));
  iaDispo = !!(data && data.ia && data.ok); lss('rc-ia', iaDispo);
  const msg = error ? 'Vérification impossible (pas de réseau ?).'
    : !data || data.ia === false ? 'Inactive : ajoutez une clé API Claude dans Supabase (secret ANTHROPIC_API_KEY). La saisie manuelle reste possible.'
    : data.ok ? 'Active : photos, PDF, liens et idées sont transformés en recettes ; « Faire évoluer » adapte une recette selon vos consignes.'
    : data.status === 401 ? 'Clé API refusée par Anthropic : vérifiez le secret ANTHROPIC_API_KEY dans Supabase.'
    : /credit|balance/i.test(data.detail || '') ? 'Clé valide mais crédit Anthropic insuffisant : ajoutez du crédit dans la console Anthropic (Billing).'
    : `Clé présente mais Anthropic répond une erreur ${data.status}.`;
  if ($('sIa')) $('sIa').textContent = msg;
}

/* ---------- liens profonds ---------- */
function route() { const m = location.hash.slice(1).match(/^r\/(.+)$/); if (m && recette(m[1]) && openId !== m[1]) openRecette(m[1]); }
window.addEventListener('hashchange', route);

/* ---------- foyer ---------- */
let onbMode = 'creer';
document.querySelectorAll('#onbForm .seg button').forEach(b => b.onclick = () => {
  onbMode = b.dataset.o; document.querySelectorAll('#onbForm .seg button').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('onbNomF').hidden = onbMode !== 'creer'; $('onbCodeF').hidden = onbMode === 'creer';
});
$('onbOut').onclick = async () => { await sb.auth.signOut(); location.reload(); };
$('onbForm').onsubmit = async e => {
  e.preventDefault(); $('onbErr').textContent = ''; $('onbGo').disabled = true;
  try {
    const prenom = $('onbPrenom').value.trim();
    const r = onbMode === 'creer' ? await sb.rpc('creer_foyer', { p_nom: $('onbNom').value.trim(), p_prenom: prenom })
      : await sb.rpc('rejoindre_foyer', { p_code: $('onbCode').value.trim(), p_prenom: prenom });
    if (r.error) throw r.error;
    await enter();
  } catch (err) { $('onbErr').textContent = /Code inconnu/.test(err.message) ? 'Code inconnu : vérifiez-le auprès du membre qui vous invite.' : err.message; }
  finally { $('onbGo').disabled = false; }
};
async function enter() {
  const { data, error } = await sb.from('foyers').select('*').limit(1);
  if (error) { if (foyer) return showApp(); toast('Pas de réseau'); return; }
  if (!data.length) { $('auth').hidden = true; $('app').hidden = true; $('nav').hidden = true; $('onb').hidden = false; return; }
  foyer = data[0]; showApp(); await load(); route(); tempsReel();
}
function showApp() { $('auth').hidden = true; $('onb').hidden = true; $('app').hidden = false; $('nav').hidden = false; setView(view); }

/* ---------- connexion ---------- */
let mode = 'login';
function paintMode() {
  const L = { login: ['Mes recettes', 'Se connecter', 'Créer un compte', true], signup: ['Créer un compte', 'Créer le compte', "J'ai déjà un compte", false],
    reset: ['Mot de passe oublié', 'Envoyer le lien', 'Retour', false], newpw: ['Nouveau mot de passe', 'Enregistrer', '', false] }[mode];
  $('authTitle').textContent = L[0]; $('authGo').textContent = L[1]; $('authAlt').textContent = L[2]; $('authAlt').hidden = !L[2];
  $('authForgot').hidden = !L[3]; $('authEmailF').hidden = mode === 'newpw'; $('authPwF').hidden = mode === 'reset';
  $('authPw').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
}
function showLogin(m) { $('app').hidden = true; $('nav').hidden = true; $('onb').hidden = true; $('auth').hidden = false; $('authErr').textContent = m || ''; paintMode(); }
$('authAlt').onclick = () => { mode = mode === 'login' ? 'signup' : 'login'; $('authErr').textContent = ''; paintMode(); };
$('authForgot').onclick = () => { mode = 'reset'; $('authErr').textContent = ''; paintMode(); };
$('authForm').onsubmit = async e => {
  e.preventDefault();
  const email = $('authEmail').value.trim().toLowerCase(), pw = $('authPw').value, err = $('authErr'), go = $('authGo');
  err.textContent = ''; go.disabled = true;
  try {
    const back = location.origin + location.pathname;
    if (mode === 'login') { const { data, error } = await sb.auth.signInWithPassword({ email, password: pw }); if (error) throw error; if (data.session) start(data.session); }
    else if (mode === 'signup') {
      if (pw.length < 8) throw new Error("Choisissez un mot de passe d'au moins 8 caractères.");
      const { data, error } = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: back } }); if (error) throw error;
      if (data.session) start(data.session);
      else { mode = 'login'; paintMode(); err.textContent = 'Compte créé. Confirmez via le lien reçu par e-mail, puis connectez-vous.'; }
    } else if (mode === 'reset') {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); if (error) throw error;
      mode = 'login'; paintMode(); err.textContent = 'E-mail envoyé. Suivez le lien pour choisir un nouveau mot de passe.';
    } else if (mode === 'newpw') {
      if (pw.length < 8) throw new Error('Au moins 8 caractères.');
      const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw error;
      mode = 'login'; const { data } = await sb.auth.getSession(); if (data.session) start(data.session);
    }
  } catch (e2) {
    const m = e2 && e2.message || '';
    err.textContent = /invalid login/i.test(m) ? 'E-mail ou mot de passe incorrect.' : /not confirmed/i.test(m) ? 'Adresse pas encore confirmée : ouvrez le lien reçu par e-mail.'
      : /already registered/i.test(m) ? 'Ce compte existe déjà : connectez-vous.' : /rate limit/i.test(m) ? 'Trop de tentatives, réessayez dans quelques minutes.'
      : /fetch|network/i.test(m) ? 'Pas de réseau.' : (m || 'Erreur inattendue.');
  } finally { go.disabled = false; }
};
function start(session) {
  if (me && me.id === session.user.id) return;
  me = session.user;
  const c = lsg(CACHE, null);
  if (c && c.uid === me.id && c.foyer) { ({ foyer, membres = [], R = [], RL = [], MAG = [], CO = [], IM = {} } = c); showApp(); }
  enter();
}
/* ---------- temps réel : les changements faits dans les autres apps du foyer (organiseur, cave, recettes, chats) arrivent tout de suite ---------- */
let rtCh = null, rtT = null;
function tempsReel() {
  if (rtCh || !foyer) return;
  rtCh = sb.channel('recettes-' + foyer.id);
  ['rec_recettes', 'rec_realisations', 'rec_magasins', 'rec_courses', 'rec_ingredient_magasin'].forEach(t => rtCh.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => { clearTimeout(rtT); rtT = setTimeout(rtMaj, 400); }));
  rtCh.subscribe();
}
function rtMaj() {
  if (document.hidden || !me || !foyer || sheetKind === 'attente' || sheetKind === 'apercu') return;
  const a = document.activeElement;   // pas pendant une saisie : on réessaie un peu plus tard
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'file') { rtT = setTimeout(rtMaj, 1500); return; }
  load();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && me && foyer && sheetKind !== 'attente' && sheetKind !== 'apercu') load(); });
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'PASSWORD_RECOVERY') { mode = 'newpw'; showLogin('Choisissez votre nouveau mot de passe.'); return; }
  if (ev === 'SIGNED_IN' && session) start(session);
});
sb.auth.getSession().then(({ data }) => { if (data.session) start(data.session); else if (mode !== 'newpw') showLogin(); });

/* ---------- navigation ---------- */
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => setView(b.dataset.v));
$('acctBtn').onclick = openSettings;
$('addBtn').onclick = () => setView('import');
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
