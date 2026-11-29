'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'simulations.js'), 'utf8');

class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.innerHTML = '';
    this.textContent = '';
    this.hidden = false;
    this.listeners = {};
    this.timerNode = { textContent: '' };
    this.answeredNode = { textContent: '' };
    this.feedbackNode = { textContent: '' };
    this.checkNode = { hidden: false };
    this.nextNode = { hidden: true };
  }

  addEventListener(type, handler) { this.listeners[type] = handler; }
  scrollIntoView() {}
  querySelector(selector) {
    return {
      '[data-simulation-timer]': this.timerNode,
      '[data-simulation-answered]': this.answeredNode,
      '[data-simulation-feedback]': this.feedbackNode,
      '[data-simulation-check]': this.checkNode,
      '[data-simulation-next]': this.nextNode
    }[selector] || null;
  }
  querySelectorAll() { return []; }
}

function makeBank(type, count) {
  const category = type === 'jlpt' ? 'kotoba' : 'sehari-hari';
  return {
    items: Array.from({ length: count }, (_, index) => {
      const answer = `Benar ${type} ${index + 1}`;
      return {
        id: `${type}-${index + 1}`,
        kategori: category,
        pertanyaan: `Pertanyaan ${type} ${index + 1}`,
        pilihan: [answer, 'Pilihan salah 1', 'Pilihan salah 2', 'Pilihan salah 3'],
        jawaban: 0,
        penjelasan_id: 'Penjelasan tes.',
        level: type === 'jlpt' ? 'N5' : 'A1'
      };
    })
  };
}

async function createHarness(count = 30) {
  const mounts = { jlpt: new FakeElement('jlpt-simulation'), jft: new FakeElement('jft-simulation') };
  const statuses = { jlpt: new FakeElement('jlpt-bank-status'), jft: new FakeElement('jft-bank-status') };
  const sessions = { jlpt: new FakeElement('jlpt-simulation-session'), jft: new FakeElement('jft-simulation-session') };
  const intervals = new Map();
  const documentListeners = {};
  let intervalId = 0;
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const checkReady = () => {
    if (mounts.jlpt.listeners.click && mounts.jft.listeners.click) resolveReady();
  };
  mounts.jlpt.onListener = checkReady;
  mounts.jft.onListener = checkReady;

  const jlptBank = makeBank('jlpt', count);
  const jftBank = makeBank('jft', count);
  const api = {
    progress: { moduleProgress: {}, correctAnswers: 0, xpToday: 0 },
    loadData(name) { return Promise.resolve(name === 'jlpt_n5_bank' ? jlptBank : jftBank); },
    saveProgress() {},
    updateDashboard() {},
    touchStudy() {},
    moduleDone() {},
    speak() {},
    showToast() {}
  };
  const elements = {
    'jlpt-simulation': mounts.jlpt,
    'jft-simulation': mounts.jft,
    'jlpt-bank-status': statuses.jlpt,
    'jft-bank-status': statuses.jft,
    'jlpt-simulation-session': sessions.jlpt,
    'jft-simulation-session': sessions.jft
  };
  const document = {
    addEventListener(type, handler) { documentListeners[type] = handler; },
    getElementById(id) { return elements[id] || null; },
    querySelectorAll(selector) { return selector === '#jlpt-simulation,#jft-simulation' ? [mounts.jlpt, mounts.jft] : []; }
  };
  const window = { Konnichi: api };
  const context = vm.createContext({
    document,
    window,
    setInterval(callback) { const id = ++intervalId; intervals.set(id, callback); return id; },
    clearInterval(id) { intervals.delete(id); }
  });

  vm.runInContext(source, context, { filename: 'simulations.js' });
  await Promise.race([
    ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Simulasi gagal diinisialisasi.')), 1000))
  ]);

  function start(type, mode) {
    const button = { dataset: { simulationStart: type, simulationMode: mode } };
    mounts[type].listeners.click({ target: { closest(selector) { return selector === '[data-simulation-start]' ? button : null; } } });
  }

  return { api, mounts, statuses, sessions, intervals, start };
}

test('answer balancing preserves the correct choice and distributes keys by category', async () => {
  const harness = await createHarness(30);
  for (const type of ['jlpt', 'jft']) {
    const bank = type === 'jlpt' ? 'jlpt_n5_bank' : 'jft_basic_bank';
    const questions = await harness.api.loadData(bank);
    const positions = [0, 0, 0, 0];
    questions.items.forEach(question => {
      positions[question.jawaban] += 1;
      assert.equal(question.pilihan[question.jawaban], `Benar ${type} ${question.id.split('-').at(-1)}`);
    });
    assert.ok(Math.max(...positions) - Math.min(...positions) <= 1, `${type}: posisi jawaban tidak seimbang`);
  }
});

test('quick sessions draw unseen questions first, then reset the exhausted deck without duplicates in a session', async () => {
  const harness = await createHarness(30);
  const usedAcrossSessions = new Set();

  for (let session = 0; session < 3; session += 1) {
    harness.start('jlpt', 'quick');
    const ids = harness.api.progress.simulations.jlpt.lastSessionIds;
    assert.equal(ids.length, 10);
    assert.equal(new Set(ids).size, 10, 'Satu sesi tidak boleh berisi soal duplikat');
    ids.forEach(id => {
      assert.ok(!usedAcrossSessions.has(id), `Soal ${id} terulang sebelum deck habis`);
      usedAcrossSessions.add(id);
    });
  }

  assert.equal(usedAcrossSessions.size, 30);
  assert.equal(harness.api.progress.simulasi.jlpt.sudah_ditampilkan.length, 30);
  assert.match(harness.statuses.jlpt.textContent, /0 soal belum pernah/);

  harness.start('jlpt', 'quick');
  const nextRoundIds = harness.api.progress.simulations.jlpt.lastSessionIds;
  assert.equal(nextRoundIds.length, 10);
  assert.equal(new Set(nextRoundIds).size, 10);
  assert.match(harness.statuses.jlpt.textContent, /putaran baru dimulai/);
  assert.equal(harness.api.progress.simulasi.jlpt.sudah_ditampilkan.length, 10);
});

test('a nearly exhausted deck fills the session with unique questions before resetting next time', async () => {
  const harness = await createHarness(12);
  harness.start('jft', 'quick');
  harness.start('jft', 'quick');
  const completedDeckIds = harness.api.progress.simulations.jft.lastSessionIds;
  assert.equal(completedDeckIds.length, 10);
  assert.equal(new Set(completedDeckIds).size, 10);
  assert.equal(harness.api.progress.simulasi.jft.sudah_ditampilkan.length, 12);

  harness.start('jft', 'quick');
  assert.equal(new Set(harness.api.progress.simulations.jft.lastSessionIds).size, 10);
  assert.match(harness.statuses.jft.textContent, /putaran baru dimulai/);
});

test('full simulation timer counts down and records unanswered questions when time expires', async () => {
  const harness = await createHarness(30);
  harness.start('jlpt', 'full');
  assert.equal(harness.sessions.jlpt.timerNode.textContent, '25:00');

  const [timerId, tick] = harness.intervals.entries().next().value;
  for (let second = 0; second < 25 * 60 && harness.intervals.has(timerId); second += 1) tick();

  assert.equal(harness.sessions.jlpt.timerNode.textContent, '00:00');
  assert.match(harness.sessions.jlpt.innerHTML, /Waktu habis/);
  assert.equal(harness.api.progress.simulations.jlpt.wrongIds.length, 25);
  assert.equal(harness.api.progress.simulations.jlpt.sessions, 1);
  assert.equal(harness.intervals.size, 0, 'Timer harus berhenti setelah waktu habis');
});
