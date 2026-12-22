/* =========================================================================
   Hallen-Bildschirm: Ansichten „alle Scheiben auf einen Blick“ (für viele Scheiben)
     wall   Scheibenwand – je Scheibe eine Kachel, beide Spieler nebeneinander
     table  Anzeigetafel – je Scheibe eine Zeile, rechts Aufrufe + Rangliste
     spot   Spotlight – ein Spiel groß (Matchdarts/Checkout zuerst, sonst reihum), alle Scheiben kompakt
     band   Scheibenwand mit Laufband – große Reststände, unten Aufrufe + Ticker
   Aufrufe: „Jetzt an die Scheibe“ = aufgerufen, Scheibe steht fest (Status queued);
            „Gleich dran“ = spielbereit, wartet auf eine freie Scheibe (Status ready).
   ========================================================================= */
import {esc} from './ui/common.js';
import {rankings, entryName, roundOf, liveState} from './live-data.js';
import {checkout} from './engine/x01.js';
import {matchLabel} from './ui/bracket-view.js';

const HOT_MS = 25000;   // so lange steht „180!“ an der Kachel

/** Je aktiver Scheibe: läuft / aufgerufen / frei – mit allem, was die Kacheln brauchen */
export function boardInfos(S) {
  return S.boards.filter(b => b.active).sort((a, b) => a.number - b.number).map(b => {
    const live = S.matches.find(m => m.board_id === b.id && m.status === 'live');
    const call = S.matches.find(m => m.board_id === b.id && m.status === 'queued');
    if (live) return {no: b.number, kind: 'live', m: live, ...liveInfo(S, live)};
    if (call) return {no: b.number, kind: 'called', m: call, a: entryName(S, call.entry_a), b: entryName(S, call.entry_b), label: matchLabel(call.key)};
    return {no: b.number, kind: 'free'};
  });
}

function liveInfo(S, m) {
  const {st, sets, avg, last} = liveState(S, m);
  const r = roundOf(S, m), legsTo = m.legs_to_win ?? r.legs_to_win ?? 2, setsTo = m.sets_to_win ?? r.sets_to_win ?? 0;
  const side = s => {
    const on = !st.winner && st.toThrow === s, rest = st.rest[s];
    const path = rest <= 170 ? checkout(rest, 3, S.t.out_mode) : null;
    const lv = last(s), a = avg(s);
    return {name: entryName(S, m['entry_' + s]), on, rest: st.winner ? '' : rest, legs: st.legs[s], sets: st.sets[s],
      avg: a == null ? '–' : a.toFixed(1), path, last: lv ? (lv.bust ? '✕' : lv.score) : null,
      matchDart: !!path && st.legs[s] === legsTo - 1 && (!setsTo || st.sets[s] === setsTo - 1)};
  };
  const a = side('a'), b = side('b'), thr = a.on ? a : b.on ? b : null;
  const vs = S.byMatch[m.id] || [];
  const hot180 = vs.some(v => !v.bust && v.score === 180 && v.created_at && Date.now() - Date.parse(v.created_at) < HOT_MS);
  const tag = hot180 ? {t: '180!', k: 'max'} : thr && thr.matchDart ? {t: 'MATCHDARTS', k: 'md'} : thr && thr.path ? {t: 'CHECKOUT', k: 'co'} : null;
  const bo = x => 2 * x - 1;
  return {a, b, thr, tag, sets, label: matchLabel(m.key),
    legInfo: `${sets ? `Set ${st.setNo} · Leg ${st.legInSet}` : `Leg ${st.legNo}`} · Best of ${bo(setsTo || legsTo)}${sets ? ' Sets' : ''}`,
    hot: thr && thr.matchDart ? 3 : thr && thr.path ? 2 : hot180 ? 1 : 0};
}

const gridClass = n => n <= 2 ? 'c2 r1' : n <= 3 ? 'c3 r1' : n <= 4 ? 'c2 r2' : n <= 6 ? 'c3 r2' : n <= 8 ? 'c4 r2' : n <= 12 ? 'c4 r3 dense' : 'c5 r4 dense';
const nm = x => esc(x || '–');

/* ---------- Aufrufe ---------- */
function callsBlock(S, h, {max = 4, layout = 'row'} = {}) {
  const c = h.called(S), w = h.waiting(S).slice(0, Math.max(1, max - Math.min(c.length, max - 1)));
  const pair = m => `${nm(entryName(S, m.entry_a))} <em>–</em> ${nm(entryName(S, m.entry_b))}`;
  return `<div class="wc ${layout}">
    <div class="wc-now"><div class="wc-h">Jetzt an die Scheibe</div>
      ${c.length ? c.map(m => `<div class="wc-call"><b class="w-bno">${h.bno(S, m.board_id) || '–'}</b><span>${pair(m)}</span></div>`).join('') : '<div class="wc-empty">Gerade niemand aufgerufen</div>'}</div>
    ${w.length ? `<div class="wc-next"><div class="wc-h">Gleich dran</div>
      ${w.map(m => `<div class="wc-wait"><small>${esc(matchLabel(m.key))}</small><span>${pair(m)}</span></div>`).join('')}</div>` : ''}
  </div>`;
}
const qrBox = (h, text = 'Live am Handy') => h.qr ? `<div class="w-qr">${h.qr}<span>${text}</span></div>` : '';

/* ---------- A · Scheibenwand ---------- */
function wallTile(x) {
  if (x.kind === 'free') return `<article class="w-tile free"><div class="w-th"><b class="w-bno">${x.no}</b><span>Scheibe ${x.no}</span></div><div class="w-freebody">frei</div></article>`;
  if (x.kind === 'called') return `<article class="w-tile called"><div class="w-th"><b class="w-bno">${x.no}</b><span>${esc(x.label)}</span><em class="w-tag call">AUFGERUFEN</em></div>
    <div class="w-callbody"><span>${nm(x.a)}</span><em>gegen</em><span>${nm(x.b)}</span><b>Bitte an Scheibe ${x.no}</b></div></article>`;
  const p = (s, cls) => `<div class="w-p ${s.on ? 'on' : ''} ${cls}"><i class="w-turn">${s.on ? '● AM WURF' : ''}</i>
    <span class="w-name">${nm(s.name)}</span><b class="w-rest ${s.path ? 'fin' : ''}">${s.rest}</b>
    <small class="w-hint ${s.on && s.path ? 'path' : ''}">${s.on && s.path ? esc(s.path.join(' ')) : s.last != null ? `zuletzt ${s.last}` : ''}</small></div>`;
  return `<article class="w-tile live ${x.tag ? 'tag-' + x.tag.k : ''}"><div class="w-th"><b class="w-bno">${x.no}</b><span>${esc(x.label)}</span>${x.tag ? `<em class="w-tag ${x.tag.k}">${x.tag.t}</em>` : ''}</div>
    <div class="w-duel">${p(x.a, 'l')}<div class="w-legs"><span>${x.sets ? 'SETS · LEGS' : 'LEGS'}</span>
      <b>${x.sets ? `<small>${x.a.sets}</small>` : ''}${x.a.legs}</b><i></i><b>${x.sets ? `<small>${x.b.sets}</small>` : ''}${x.b.legs}</b></div>${p(x.b, 'r')}</div>
    <div class="w-tf"><span>Ø ${x.a.avg} : ${x.b.avg}</span><span>${esc(x.legInfo)}</span></div></article>`;
}
export function wall(S, h) {
  const bs = boardInfos(S);
  return `<div class="w-wrap">
    <section class="w-grid ${gridClass(bs.length)}">${bs.map(wallTile).join('') || '<div class="h-empty">Keine Scheiben angelegt</div>'}</section>
    <footer class="w-foot">${callsBlock(S, h, {max: 4})}${qrBox(h)}</footer></div>`;
}

/* ---------- B · Anzeigetafel ---------- */
let lastRank = null;
export function table(S, h, tick = 0) {
  const bs = boardInfos(S);
  const row = (x, i) => {
    const z = i % 2 ? 'odd' : '';
    if (x.kind === 'free') return `<div class="t-row free ${z}"><b class="w-bno">${x.no}</b><span class="t-span">frei</span></div>`;
    if (x.kind === 'called') return `<div class="t-row called ${z}"><b class="w-bno">${x.no}</b><span class="t-na">${nm(x.a)}</span><span class="t-mid">aufgerufen – bitte an Scheibe ${x.no}</span><span class="t-nb">${nm(x.b)}</span></div>`;
    const leg = s => `<span class="t-leg">${x.sets ? `<small>${s.sets}</small>` : ''}${s.legs}</span>`;
    return `<div class="t-row live ${z} ${x.tag ? 'tag-' + x.tag.k : ''}"><b class="w-bno">${x.no}</b>
      <span class="t-na ${x.a.on ? 'on' : ''}">${nm(x.a.name)}</span><b class="t-rest ${x.a.on ? 'on' : ''} ${x.a.path ? 'fin' : ''}">${x.a.rest}</b>
      <span class="t-legs">${leg(x.a)}<i>:</i>${leg(x.b)}</span>
      <b class="t-rest r ${x.b.on ? 'on' : ''} ${x.b.path ? 'fin' : ''}">${x.b.rest}</b><span class="t-nb ${x.b.on ? 'on' : ''}">${nm(x.b.name)}</span>
      ${x.tag ? `<em class="w-tag ${x.tag.k}">${x.tag.t}</em>` : ''}</div>`;
  };
  // Rangliste rechts wechselt durch alle gewählten Listen mit Werten (Takt: screen.rankSec, Standard 10 s)
  const R = rankings(S), ks = h.rankSel(S).filter(k => R[k] && R[k].items.length), k = ks.length ? ks[tick % ks.length] : null, rk = k && R[k];
  const fresh = k !== lastRank; lastRank = k;
  const sets = bs.some(x => x.sets);
  return `<div class="t-wrap ${bs.length > 10 ? 'dense' : ''}">
    <main class="t-main">
      <div class="t-row t-cols"><span>Scheibe</span><span class="t-na">Spieler</span><span class="t-rest">Rest</span><span class="t-legs">${sets ? 'Sets · Legs' : 'Legs'}</span><span class="t-rest r">Rest</span><span class="t-nb">Spieler</span></div>
      <div class="t-rows">${bs.map(row).join('') || '<div class="h-empty">Keine Scheiben angelegt</div>'}</div>
      <p class="t-legend">Fett = ist am Wurf · Grün = kann checken</p>
    </main>
    <aside class="t-side">
      <section class="t-box">${callsBlock(S, h, {max: 5, layout: 'col'})}</section>
      ${rk ? `<section class="t-box t-rank ${fresh ? 'in' : ''}"><div class="t-rkh"><div class="wc-h">${esc(rk.title)}</div>${ks.length > 1 ? `<div class="s-dots">${ks.map(x => `<i class="${x === k ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>
        ${rk.items.slice(0, 5).map((x, i) => `<div class="t-rk"><span>${i + 1}</span><span>${esc(x.name)}</span><b>${rk.fmt(x[k])}</b></div>`).join('')}</section>` : ''}
      ${qrBox(h, 'Live am Handy: Mein Spieler, Turnierbaum, Statistik')}
    </aside></div>`;
}

/* ---------- C · Spotlight ---------- */
function cmpStats(S, m) {
  const vs = S.byMatch[m.id] || [];
  const of = s => { const x = vs.filter(v => v.side === s), d = x.reduce((a, v) => a + v.darts, 0), pts = v => (v.bust ? 0 : v.score);
    return {avg: d ? (x.reduce((a, v) => a + pts(v), 0) / d * 3).toFixed(1) : '–', n180: x.filter(v => pts(v) === 180).length, n140: x.filter(v => pts(v) >= 140).length, n100: x.filter(v => pts(v) >= 100).length}; };
  return {a: of('a'), b: of('b')};
}
/** Welches Spiel groß? Matchdarts vor Checkout vor 180 – sonst reihum alle laufenden */
export function spotPick(S, tick) {
  const live = boardInfos(S).filter(x => x.kind === 'live');
  if (!live.length) return {live, cur: null};
  const top = Math.max(...live.map(x => x.hot));
  const pool = top >= 2 ? live.filter(x => x.hot === top) : live;
  return {live, cur: pool[tick % pool.length], pool};
}
export function spot(S, h, tick) {
  const {live, cur, pool} = spotPick(S, tick);
  const bs = boardInfos(S);
  let main;
  if (!cur) main = `<main class="s-main idle"><div class="h-big">Gerade läuft kein Spiel<small>Die nächsten Aufrufe stehen rechts.</small></div></main>`;
  else {
    const c = cmpStats(S, cur.m), thr = cur.thr;
    const head = thr && thr.matchDart ? `Matchdarts für ${nm(thr.name)}` : thr && thr.path ? `${nm(thr.name)} kann checken` : cur.tag && cur.tag.k === 'max' ? '180!' : esc(roundOf(S, cur.m).name || '');
    const headCls = thr && thr.path ? 'hot' : cur.tag && cur.tag.k === 'max' ? 'max' : '';
    const p = s => `<div class="s-p ${s.on ? 'on' : ''}"><i class="w-turn">${s.on ? '● AM WURF' : ''}</i><span class="s-name">${nm(s.name)}</span>
      <b class="s-rest ${s.path ? 'fin' : ''}">${s.rest}</b><small class="${s.path ? 'path' : ''}">${s.path ? 'Weg: ' + esc(s.path.join(' · ')) : s.last != null ? `zuletzt ${s.last}` : ''}</small></div>`;
    const line = (l, a, b) => `<div class="s-cmp"><b>${a}</b><span>${l}</span><b>${b}</b></div>`;
    const cmps = `<div class="s-cmps">${line('Average', c.a.avg, c.b.avg)}${line('180er', c.a.n180, c.b.n180)}${line('140+', c.a.n140, c.b.n140)}${line('100+', c.a.n100, c.b.n100)}</div>`;
    main = `<main class="s-main ${cur.tag ? 'tag-' + cur.tag.k : ''}">
      <div class="s-head"><b class="w-bno big">${cur.no}</b><div><span>Scheibe ${cur.no} · ${esc(cur.label)} · ${esc(cur.legInfo)}</span><strong class="${headCls}">${head}</strong></div>
        <div class="s-dots">${live.map(x => `<i class="${x === cur ? 'on' : ''} ${pool.includes(x) ? '' : 'out'}"></i>`).join('')}</div></div>
      <div class="s-duel">${p(cur.a)}<div class="s-mid">${cur.sets ? `<div class="s-legs sets"><span>SETS</span><b>${cur.a.sets}:${cur.b.sets}</b></div>` : ''}<div class="s-legs"><span>LEGS</span><b>${cur.a.legs}:${cur.b.legs}</b></div>${cmps}</div>${p(cur.b)}</div>
</main>`;
  }
  const row = x => x.kind === 'live'
    ? `<div class="s-row ${x === cur ? 'cur' : ''}"><b class="w-bno">${x.no}</b><span class="${x.a.on ? 'on' : ''}">${nm(x.a.name)}</span><i>${x.sets ? x.a.sets + '·' : ''}${x.a.legs}</i><b class="${x.a.path ? 'fin' : ''}">${x.a.rest}</b>
        <span class="${x.b.on ? 'on' : ''}">${nm(x.b.name)}</span><i>${x.sets ? x.b.sets + '·' : ''}${x.b.legs}</i><b class="${x.b.path ? 'fin' : ''}">${x.b.rest}</b></div>`
    : x.kind === 'called' ? `<div class="s-row called"><b class="w-bno">${x.no}</b><span class="s-one">${nm(x.a)} – ${nm(x.b)}</span><em>aufgerufen</em></div>`
    : `<div class="s-row free"><b class="w-bno">${x.no}</b><span class="s-one">frei</span></div>`;
  return `<div class="b-wrap s-band"><div class="s-wrap">${main}
    <aside class="s-side"><div class="wc-h">Alle Scheiben</div><div class="s-rows ${bs.length > 8 ? 'dense' : ''}">${bs.map(row).join('')}</div></aside></div>
    ${bandBottom(S, h)}</div>`;
}

/* ---------- D · Scheibenwand mit Laufband ---------- */
function bandTile(x) {
  if (x.kind === 'free') return `<article class="b-tile free"><div class="b-th"><b>SCHEIBE ${x.no}</b></div><div class="w-freebody">frei</div></article>`;
  if (x.kind === 'called') return `<article class="b-tile called"><div class="b-th"><b>SCHEIBE ${x.no}</b><em class="w-tag call">AUFGERUFEN</em></div>
    <div class="w-callbody"><span>${nm(x.a)}</span><em>gegen</em><span>${nm(x.b)}</span><b>Bitte an Scheibe ${x.no}</b></div></article>`;
  const r = s => `<div class="b-r ${s.on ? 'on' : ''}"><span class="b-name">${nm(s.name)}</span><b class="b-rest ${s.path ? 'fin' : ''}">${s.rest}</b>
    <small>${x.sets ? `Sets <b>${s.sets}</b> · ` : ''}Legs <b>${s.legs}</b> · Ø ${s.avg}${s.on && s.path ? ` · <span class="b-path">${esc(s.path.join(' '))}</span>` : ''}</small></div>`;
  return `<article class="b-tile live ${x.tag ? 'tag-' + x.tag.k : ''}"><div class="b-th"><b>SCHEIBE ${x.no}</b>${x.tag ? `<em class="w-tag ${x.tag.k}">${x.tag.t}</em>` : `<span>${esc(x.label)}</span>`}</div>${r(x.a)}${r(x.b)}</article>`;
}
/** Laufband-Meldungen: 180er, High Finishes, Ergebnisse, Bester Average – neueste zuerst */
export function tickerItems(S) {
  const name = v => entryName(S, v.entry_id), board = v => { const m = S.matches.find(x => x.id === v.match_id); const b = m && S.boards.find(x => x.id === m.board_id); return b ? ` (Scheibe ${b.number})` : ''; };
  const t = v => Date.parse(v.created_at || 0) || 0;
  const ev = [];
  for (const v of S.visits) {
    if (!v.bust && v.score === 180) ev.push({at: t(v), k: 'max', tag: '180!', text: `${name(v)}${board(v)}`});
    else if (v.checkout && v.score >= 100) ev.push({at: t(v), k: 'co', tag: 'High Finish', text: `${v.score} – ${name(v)}`});
  }
  for (const m of S.matches) {
    if (m.status !== 'done' || m.result_source === 'bye' || !m.entry_a || !m.entry_b) continue;
    const sets = (m.sets_a || m.sets_b) > 0, x = sets ? [m.sets_a, m.sets_b] : [m.legs_total_a ?? m.legs_a, m.legs_total_b ?? m.legs_b];
    ev.push({at: Date.parse(m.finished_at || 0) || 0, k: 'res', tag: 'Ergebnis', text: m.result_source === 'walkover'
      ? `${matchLabel(m.key)}: ${entryName(S, m.winner)} kampflos weiter` : `${matchLabel(m.key)}: ${entryName(S, m.entry_a)} ${x[0]} : ${x[1]} ${entryName(S, m.entry_b)}`});
  }
  const items = ev.sort((a, b) => b.at - a.at).slice(0, 12);
  const R = rankings(S), top = R.average && R.average.items[0];
  if (top) items.push({k: 'top', tag: 'Top-Average', text: `${top.average.toFixed(2)} – ${top.name}`});
  return items;
}
let tickT0 = Date.now();
/** Unterer Rand für Laufband-Ansichten: rotes Band „Jetzt an die Scheibe“ (sonst „Gleich dran“) + Ticker */
function bandBottom(S, h) {
  const c = h.called(S), w = h.waiting(S).slice(0, 4);
  const pair = m => `${nm(entryName(S, m.entry_a))} – ${nm(entryName(S, m.entry_b))}`;
  const items = tickerItems(S);
  const html = (items.length ? items : [{k: 'top', tag: 'Willkommen', text: `${S.t.name} – live am Handy: QR-Code scannen`}])
    .map(i => `<span class="b-ti ${i.k}"><b>${esc(i.tag)}</b> ${esc(i.text)}</span>`).join('');
  // Laufband läuft gleichmäßig weiter, auch wenn der Bildschirm neu gezeichnet wird (negative Verzögerung)
  const chars = items.reduce((a, i) => a + i.tag.length + i.text.length + 6, 0) || 60, dur = Math.max(20, Math.round(chars * 0.22));
  const delay = -(((Date.now() - tickT0) / 1000) % dur).toFixed(2);
  return `<div class="b-calls ${c.length ? '' : 'none'}"><b class="b-lbl">${c.length ? 'JETZT AN DIE SCHEIBE' : 'GLEICH DRAN'}</b>
      <div class="b-list">${c.length ? c.map(m => `<span><b class="w-bno">${h.bno(S, m.board_id) || '–'}</b>${pair(m)}</span>`).join('') + (w.length ? `<span class="b-sep">Gleich dran:</span>${w.slice(0, 2).map(m => `<span class="b-w">${pair(m)}</span>`).join('')}` : '')
        : w.length ? w.map(m => `<span class="b-w">${pair(m)}</span>`).join('') : '<span class="b-w">Keine wartenden Spiele</span>'}</div></div>
    <div class="b-tick"><b class="b-lbl t">TICKER</b><div class="b-track"><div class="b-run" style="animation-duration:${dur}s;animation-delay:${delay}s"><div class="b-seg">${html}</div><div class="b-seg" aria-hidden="true">${html}</div></div></div>${h.qr ? `<div class="b-qr">${h.qr}<span>Live am Handy</span></div>` : ''}</div>`;
}
export function band(S, h) {
  const bs = boardInfos(S);
  return `<div class="b-wrap">
    <section class="b-grid ${gridClass(bs.length)}">${bs.map(bandTile).join('')}</section>
    ${bandBottom(S, h)}
  </div>`;
}
