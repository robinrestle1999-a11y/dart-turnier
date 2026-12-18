// Abruf-Modus der Besucher-Ansicht: holt nur Änderungen, erkennt Rückgängig, pausiert im Hintergrund
import test from 'node:test';
import assert from 'node:assert/strict';
import {pollMode} from '../js/live-data.js';

function fakeDb() {
  const D = {matches: [], visits: [], calls: []};
  const ts = s => new Date(Date.UTC(2026, 11, 28, 12, 0, s)).toISOString();
  D.ts = ts;
  D.api = {
    async listMatchesSince(tid, since) { D.calls.push(['m', since]); return D.matches.filter(m => m.updated_at >= since).map(m => ({...m})); },
    async listVisitsSince(tid, since) { D.calls.push(['v', since]); return D.visits.filter(v => v.created_at >= since).map(v => ({...v})); },
    async listVisitsForMatches(ids) { D.calls.push(['vm', ids]); return D.visits.filter(v => ids.includes(v.match_id)).map(v => ({...v})); },
    async getTournament() { return {id: 't'}; }, async listMatches() { return D.matches.map(m => ({...m})); },
    async listRounds() { return []; }, async listEntriesPublic() { return []; }, async listBoardsPublic() { return []; },
  };
  return D;
}
const setup = (D, doc = {hidden: false}) => {
  const S = {matches: D.matches.map(m => ({...m})), visits: D.visits.map(v => ({...v})), byMatch: {}};
  let updates = 0;
  const index = () => { S.byMatch = {}; for (const v of S.visits) (S.byMatch[v.match_id] ||= []).push(v); };
  index();
  const L = pollMode(D.api, 't', S, index, async () => {}, () => updates++, doc);
  return {S, L, updates: () => updates};
};

test('neue Aufnahmen kommen an, ohne dass alles neu geladen wird', async () => {
  const D = fakeDb();
  D.matches = [{id: 'm1', status: 'live', legs_a: 0, updated_at: D.ts(0)}];
  D.visits = [{id: 'v1', match_id: 'm1', seq_no: 1, score: 60, created_at: D.ts(1)}];
  const {S, L, updates} = setup(D);
  D.visits.push({id: 'v2', match_id: 'm1', seq_no: 2, score: 100, created_at: D.ts(40)});
  await L.tick();
  assert.equal(S.visits.length, 2);
  assert.equal(updates(), 1);
  assert.ok(!D.calls.some(c => c[0] === 'vm'), 'kein Komplett-Abruf der Aufnahmen');
  // Zeitfenster: ab letzter bekannter Zeit minus Überlappung
  const vCall = D.calls.find(c => c[0] === 'v');
  assert.equal(vCall[1], new Date(Date.parse(D.ts(1)) - 15000).toISOString());
  // zweiter Abruf ohne Änderung: keine Aktualisierung, keine Dubletten
  await L.tick();
  assert.equal(S.visits.length, 2);
  assert.equal(updates(), 1);
  L.stop();
});

test('Rückgängig: Spiel gilt als geändert, Aufnahmen werden neu geholt', async () => {
  const D = fakeDb();
  D.matches = [{id: 'm1', status: 'live', updated_at: D.ts(0)}];
  D.visits = [{id: 'v1', match_id: 'm1', seq_no: 1, created_at: D.ts(1)}, {id: 'v2', match_id: 'm1', seq_no: 2, created_at: D.ts(2)}];
  const {S, L} = setup(D);
  D.visits = D.visits.filter(v => v.id !== 'v2');
  D.matches[0].updated_at = D.ts(30); // Trigger visits_changed
  await L.tick();
  assert.deepEqual(S.visits.map(v => v.id), ['v1']);
  assert.deepEqual(S.byMatch.m1.map(v => v.id), ['v1']);
  L.stop();
});

test('Spielende und neues Spiel werden übernommen', async () => {
  const D = fakeDb();
  D.matches = [{id: 'm1', status: 'live', updated_at: D.ts(0)}];
  const {S, L} = setup(D);
  D.matches[0] = {...D.matches[0], status: 'done', winner: 'e1', updated_at: D.ts(50)};
  D.matches.push({id: 'm2', status: 'queued', updated_at: D.ts(50)});
  await L.tick();
  assert.equal(S.matches.find(m => m.id === 'm1').status, 'done');
  assert.ok(S.matches.find(m => m.id === 'm2'));
  L.stop();
});

test('im Hintergrund wird nicht abgefragt, beim Zurückholen sofort', async () => {
  const D = fakeDb();
  const listeners = {};
  const doc = {hidden: true, addEventListener: (e, f) => { listeners[e] = f; }, removeEventListener: () => {}};
  const {L} = setup(D, doc);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(D.calls.length, 0);
  doc.hidden = false; listeners.visibilitychange();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(D.calls.length >= 2);
  L.stop();
});

test('nach Turnierende nur noch einmal pro Minute', async () => {
  const D = fakeDb();
  const S = {t: {status: 'finished'}, matches: [], visits: [], byMatch: {}};
  const realSI = globalThis.setInterval; let ms = null;
  globalThis.setInterval = (f, t) => { ms = t; return realSI(() => {}, 1e9); };
  try { const L = pollMode(D.api, 't', S, () => {}, async () => {}, () => {}, {hidden: false}); assert.equal(ms, 60000); L.stop(); }
  finally { globalThis.setInterval = realSI; }
});
