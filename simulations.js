'use strict';

(() => {
  const shuffle = values => {
    const copy = [...values];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  };
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let api;
  const banks = {};
  const sessions = {};
  const definitions = {
    jlpt: { mount: 'jlpt-simulation', data: 'jlpt_n5_bank', label: 'JLPT N5', quick: 10, full: 25, minutes: 25 },
    jft: { mount: 'jft-simulation', data: 'jft_basic_bank', label: 'JFT-Basic', quick: 10, full: 20, minutes: 20 }
  };

  function stateFor(type) {
    const progress = api.progress;
    if (!progress.simulations || typeof progress.simulations !== 'object') progress.simulations = {};
    if (!progress.simulations[type] || typeof progress.simulations[type] !== 'object') progress.simulations[type] = {};
    const state = progress.simulations[type];
    if (!Array.isArray(state.wrongIds)) state.wrongIds = [];
    if (!Array.isArray(state.lastSessionIds)) state.lastSessionIds = [];
    if (!state.best || typeof state.best !== 'object') state.best = { score: 0, total: 0, date: '' };
    return state;
  }

  function deckFor(type) {
    const progress = api.progress;
    if (!progress.simulasi || typeof progress.simulasi !== 'object') progress.simulasi = {};
    if (!progress.simulasi[type] || typeof progress.simulasi[type] !== 'object') progress.simulasi[type] = {};
    const deck = progress.simulasi[type];
    if (!Array.isArray(deck.sudah_ditampilkan)) deck.sudah_ditampilkan = [];
    return deck;
  }

  function save() { api.saveProgress(); api.updateDashboard(); }

  function updateBankStatus(type, note = '') {
    if (!banks.jlpt || !banks.jft) return;
    const definition = definitions[type];
    const host = document.getElementById(`${type}-bank-status`);
    if (!host) return;
    const deck = deckFor(type);
    const ids = new Set(banks[type].items.map(question => question.id));
    const seen = new Set(deck.sudah_ditampilkan.filter(id => ids.has(id)));
    const remaining = [...ids].filter(id => !seen.has(id)).length;
    host.textContent = `Bank soal: ${banks.jlpt.items.length} soal JLPT · ${banks.jft.items.length} soal JFT — ${remaining} soal belum pernah kamu coba${note ? `. ${note}` : ''}`;
  }

  function renderControls(type) {
    const definition = definitions[type];
    const host = document.getElementById(definition.mount);
    host.innerHTML = `<div class="simulation-card"><p class="simulation-status">${definition.label}: bank latihan orisinal buatan Konnichi. Bukan soal resmi dan bukan jaminan lulus.</p><p class="simulation-status" id="${type}-bank-status"></p><div class="simulation-start-row"><button class="button button-primary" type="button" data-simulation-start="${type}" data-simulation-mode="quick">Latihan cepat · 10 soal</button><button class="button button-secondary" type="button" data-simulation-start="${type}" data-simulation-mode="full">Simulasi penuh · ${definition.full} soal · ${definition.minutes} menit</button><button class="button button-secondary" type="button" data-simulation-start="${type}" data-simulation-mode="review">Ulas soal salah</button></div><div class="simulation-mount" id="${type}-simulation-session"></div></div>`;
    updateBankStatus(type);
  }

  function chooseQuestions(type, mode) {
    const definition = definitions[type];
    const state = stateFor(type);
    const source = [...new Map(banks[type].items.map(question => [question.id, question])).values()];
    if (mode === 'review') {
      const wrong = new Set(state.wrongIds);
      return { questions: shuffle(source.filter(question => wrong.has(question.id))), roundReset: false };
    }
    const count = mode === 'full' ? definition.full : definition.quick;
    const deck = deckFor(type);
    const validIds = new Set(source.map(question => question.id));
    deck.sudah_ditampilkan = [...new Set(deck.sudah_ditampilkan.filter(id => validIds.has(id)))];
    let seen = new Set(deck.sudah_ditampilkan);
    let unseen = source.filter(question => !seen.has(question.id));
    let roundReset = false;
    if (!unseen.length) {
      deck.sudah_ditampilkan = [];
      seen = new Set();
      unseen = source;
      roundReset = true;
    }
    const chosen = shuffle(unseen).slice(0, Math.min(count, source.length));
    if (chosen.length < Math.min(count, source.length)) {
      const chosenIds = new Set(chosen.map(question => question.id));
      const reused = shuffle(source.filter(question => seen.has(question.id) && !chosenIds.has(question.id)));
      chosen.push(...reused.slice(0, Math.min(count, source.length) - chosen.length));
    }
    const selectedIds = [...new Set(chosen.map(question => question.id))];
    deck.sudah_ditampilkan = [...new Set([...deck.sudah_ditampilkan, ...selectedIds])];
    state.lastSessionIds = selectedIds;
    save();
    return { questions: chosen, roundReset };
  }

  function start(type, mode) {
    const definition = definitions[type];
    const previous = sessions[type];
    if (previous?.timer) clearInterval(previous.timer);
    delete sessions[type];
    const selection = chooseQuestions(type, mode);
    const questions = selection.questions;
    if (mode !== 'review') {
      const total = banks[type].items.length;
      const label = type === 'jlpt' ? 'JLPT' : 'JFT';
      const note = selection.roundReset ? `Kamu sudah menyelesaikan semua ${total} soal ${label} — putaran baru dimulai, soal akan diacak lagi.` : '';
      updateBankStatus(type, note);
    }
    const host = document.getElementById(`${type}-simulation-session`);
    if (!questions.length) {
      host.innerHTML = '<p class="simulation-status">Belum ada soal salah untuk diulas. Selesaikan latihan untuk mengisi daftar review.</p>';
      return;
    }
    const session = { type, mode, questions, index: 0, selected: null, checked: false, results: [], seconds: mode === 'full' ? definition.minutes * 60 : 0, timer: null };
    sessions[type] = session;
    if (mode === 'full') session.timer = setInterval(() => {
      session.seconds -= 1;
      if (sessions[type] !== session) return;
      const timer = host.querySelector('[data-simulation-timer]');
      if (timer) timer.textContent = formatTime(session.seconds);
      if (session.seconds <= 0) finish(type, true);
    }, 1000);
    renderQuestion(type);
    host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function formatTime(totalSeconds) {
    const seconds = Math.max(0, totalSeconds);
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function renderQuestion(type) {
    const session = sessions[type];
    if (!session) return;
    const host = document.getElementById(`${type}-simulation-session`);
    const question = session.questions[session.index];
    const prompt = question.kategori === 'listening' ? 'Dengarkan kalimat berikut, lalu pilih jawaban yang sesuai.' : question.pertanyaan;
    const options = shuffle(question.pilihan.map((text, originalIndex) => ({ text, originalIndex })));
    session.renderedOptions = options;
    const modeLabel = session.mode === 'review' ? 'ULAS SOAL SALAH' : session.mode === 'full' ? 'SIMULASI PENUH' : 'LATIHAN CEPAT';
    const timer = session.mode === 'full' ? `<span class="simulation-timer" data-simulation-timer>${formatTime(session.seconds)}</span>` : '';
    host.innerHTML = `<article class="simulation-question"><p class="eyebrow">${modeLabel} · ${escapeHTML(question.kategori)} · SOAL ${session.index + 1}/${session.questions.length}</p><div class="simulation-actions"><span data-simulation-answered>${session.results.length} telah dijawab</span>${timer}</div><h3>${escapeHTML(prompt)}</h3>${question.tts_ja ? `<button class="button button-secondary" type="button" data-simulation-speak="${escapeHTML(question.tts_ja)}">Dengarkan soal</button>` : ''}<div class="simulation-options">${options.map((option, index) => `<button type="button" data-simulation-option="${index}" ${session.checked ? 'disabled' : ''}>${escapeHTML(option.text)}</button>`).join('')}</div><p class="simulation-status" data-simulation-feedback role="status" aria-live="polite">Pilih jawaban, lalu tekan Periksa.</p><div class="simulation-actions"><button class="button button-secondary" type="button" data-simulation-exit>Hentikan latihan</button><button class="button button-primary" type="button" data-simulation-check ${session.checked ? 'hidden' : ''}>Periksa</button><button class="button button-primary" type="button" data-simulation-next ${session.checked ? '' : 'hidden'}>${session.index + 1 === session.questions.length ? 'Lihat hasil' : 'Lanjut'}</button></div></article>`;
    if (session.mode === 'full') {
      const timerNode = host.querySelector('[data-simulation-timer]');
      if (timerNode) timerNode.textContent = formatTime(session.seconds);
    }
  }

  function recordAnswer(type, timedOut = false) {
    const session = sessions[type];
    if (!session || session.checked) return;
    const question = session.questions[session.index];
    const chosen = session.selected === null ? null : session.renderedOptions[session.selected];
    const correct = Boolean(chosen && chosen.originalIndex === question.jawaban);
    const result = { question, correct, chosen: chosen?.text ?? 'Tidak dijawab', answer: question.pilihan[question.jawaban], timedOut };
    session.results.push(result);
    session.checked = true;
    const state = stateFor(type);
    if (correct) {
      state.wrongIds = state.wrongIds.filter(id => id !== question.id);
      api.progress.correctAnswers = (Number(api.progress.correctAnswers) || 0) + 1;
      api.progress.xpToday = (Number(api.progress.xpToday) || 0) + 5;
    } else if (!state.wrongIds.includes(question.id)) state.wrongIds.push(question.id);
    api.progress.moduleProgress[type] = Math.min(definitions[type] ? banks[type].items.length : 0, (Number(api.progress.moduleProgress[type]) || 0) + 1);
    api.progress.lastModule = type === 'jlpt' ? 10 : 11;
    api.touchStudy();
    save();
    const host = document.getElementById(`${type}-simulation-session`);
    const answered = host.querySelector('[data-simulation-answered]');
    if (answered) answered.textContent = `${session.results.length} telah dijawab`;
    const feedback = host.querySelector('[data-simulation-feedback]');
    if (feedback) feedback.textContent = `${correct ? 'Benar.' : timedOut ? 'Waktu habis; soal tidak dijawab.' : `Belum tepat. Jawaban: ${result.answer}.`} ${question.penjelasan_id}${question.tts_ja ? ` Teks audio: ${question.tts_ja}` : ''}`;
    host.querySelectorAll('[data-simulation-option]').forEach(button => {
      const option = session.renderedOptions[Number(button.dataset.simulationOption)];
      button.disabled = true;
      button.classList.toggle('correct', option.originalIndex === question.jawaban);
      button.classList.toggle('incorrect', chosen === option && !correct);
    });
    host.querySelector('[data-simulation-check]').hidden = true;
    host.querySelector('[data-simulation-next]').hidden = false;
  }

  function advance(type) {
    const session = sessions[type];
    if (!session) return;
    if (session.index + 1 >= session.questions.length) { finish(type, false); return; }
    session.index += 1;
    session.selected = null;
    session.checked = false;
    renderQuestion(type);
  }

  function finish(type, timedOut) {
    const session = sessions[type];
    if (!session) return;
    if (session.timer) clearInterval(session.timer);
    if (timedOut) {
      if (!session.checked) recordAnswer(type, session.selected === null);
      while (session.results.length < session.questions.length) {
        const question = session.questions[session.results.length];
        session.results.push({ question, correct: false, chosen: 'Tidak dijawab', answer: question.pilihan[question.jawaban], timedOut: true });
        const state = stateFor(type);
        if (!state.wrongIds.includes(question.id)) state.wrongIds.push(question.id);
      }
    }
    const score = session.results.filter(result => result.correct).length;
    const total = session.questions.length;
    const categories = {};
    session.results.forEach(result => {
      const category = result.question.kategori;
      if (!categories[category]) categories[category] = { correct: 0, total: 0 };
      categories[category].total += 1;
      if (result.correct) categories[category].correct += 1;
    });
    const state = stateFor(type);
    const percent = Math.round(score / total * 100);
    const bestPercent = Number(state.best.percent) || 0;
    if (percent > bestPercent || Number(state.best.total) === 0) state.best = { score, total, percent, date: new Date().toISOString().slice(0, 10) };
    state.sessions = (Number(state.sessions) || 0) + 1;
    api.progress.moduleProgress[type] = Math.min(banks[type].items.length, (Number(api.progress.moduleProgress[type]) || 0));
    save();
    const host = document.getElementById(`${type}-simulation-session`);
    const wrong = session.results.filter(result => !result.correct);
    host.innerHTML = `<section class="simulation-result"><p class="eyebrow">HASIL ${escapeHTML(definitions[type].label)}</p><h3>${score} dari ${total} benar · ${Math.round(score / total * 100)}%</h3><p>Skor terbaik tersimpan di perangkat ini: ${state.best.score}/${state.best.total}. Hasil latihan bukan sertifikat, bukan prediksi nilai, dan bukan jaminan lulus.</p>${timedOut ? '<p>Waktu habis; sisa soal dicatat sebagai belum dijawab.</p>' : ''}<h4>Skor per kategori</h4><ul class="simulation-category-results">${Object.entries(categories).map(([name, value]) => `<li>${escapeHTML(name)}: ${value.correct}/${value.total}</li>`).join('')}</ul><h4>Soal yang perlu diulas (${wrong.length})</h4>${wrong.length ? wrong.map(result => `<details><summary>${escapeHTML(result.question.pertanyaan)}</summary><p>Jawabanmu: ${escapeHTML(result.chosen)}</p><p><strong>Jawaban benar:</strong> ${escapeHTML(result.answer)}</p>${result.question.tts_ja ? `<p>Teks audio: ${escapeHTML(result.question.tts_ja)}</p>` : ''}<p>${escapeHTML(result.question.penjelasan_id)}</p></details>`).join('') : '<p>Semua jawaban benar. Bagus untuk latihan ini.</p>'}<div class="simulation-start-row"><button class="button button-primary" type="button" data-simulation-start="${type}" data-simulation-mode="quick">Soal baru · latihan cepat</button><button class="button button-secondary" type="button" data-simulation-start="${type}" data-simulation-mode="review">Ulas soal salah</button></div></section>`;
    delete sessions[type];
    api.moduleDone(type, 0);
  }

  function handleClick(event) {
    const startButton = event.target.closest('[data-simulation-start]');
    if (startButton) { start(startButton.dataset.simulationStart, startButton.dataset.simulationMode); return; }
    const option = event.target.closest('[data-simulation-option]');
    if (option) {
      const type = option.closest('.simulation-mount')?.id.startsWith('jlpt') ? 'jlpt' : 'jft';
      const session = sessions[type];
      if (!session || session.checked) return;
      session.selected = Number(option.dataset.simulationOption);
      option.closest('.simulation-options').querySelectorAll('[data-simulation-option]').forEach(button => button.classList.toggle('selected', button === option));
      return;
    }
    const exit = event.target.closest('[data-simulation-exit]');
    if (exit) {
      const type = exit.closest('.simulation-mount')?.id.startsWith('jlpt') ? 'jlpt' : 'jft';
      const session = sessions[type];
      if (session?.timer) clearInterval(session.timer);
      delete sessions[type];
      document.getElementById(`${type}-simulation-session`).innerHTML = '<p class="simulation-status">Latihan dihentikan. Jawaban yang sudah diperiksa tetap tersimpan.</p>';
      return;
    }
    const check = event.target.closest('[data-simulation-check]');
    if (check) {
      const type = check.closest('.simulation-mount')?.id.startsWith('jlpt') ? 'jlpt' : 'jft';
      if (sessions[type]?.selected === null) { api.showToast('Pilih satu jawaban terlebih dahulu.'); return; }
      recordAnswer(type); return;
    }
    const next = event.target.closest('[data-simulation-next]');
    if (next) {
      const type = next.closest('.simulation-mount')?.id.startsWith('jlpt') ? 'jlpt' : 'jft';
      advance(type); return;
    }
    const speak = event.target.closest('[data-simulation-speak]');
    if (speak) api.speak(speak.dataset.simulationSpeak, speak);
  }

  function balanceBank(type) {
    const categories = new Map();
    banks[type].items.forEach(question => {
      if (type === 'jft' && ['layanan', 'kesehatan'].includes(question.kategori)) question.kategori = 'sehari-hari';
      if (!categories.has(question.kategori)) categories.set(question.kategori, []);
      categories.get(question.kategori).push(question);
    });
    categories.forEach(questions => questions.forEach((question, index) => {
      if (!Array.isArray(question.pilihan) || question.pilihan.length !== 4 || !Number.isInteger(question.jawaban)) return;
      const destination = index % 4;
      if (question.jawaban === destination) return;
      [question.pilihan[question.jawaban], question.pilihan[destination]] = [question.pilihan[destination], question.pilihan[question.jawaban]];
      question.jawaban = destination;
    }));
  }

  async function init() {
    if (window.__konnichiSimulationsInitialized || !window.Konnichi) return;
    window.__konnichiSimulationsInitialized = true;
    api = window.Konnichi;
    try {
      await Promise.all(Object.entries(definitions).map(async ([type, definition]) => { banks[type] = await api.loadData(definition.data); }));
      Object.keys(definitions).forEach(type => { balanceBank(type); stateFor(type); deckFor(type); });
      Object.keys(definitions).forEach(renderControls);
      document.querySelectorAll('#jlpt-simulation,#jft-simulation').forEach(host => host.addEventListener('click', handleClick));
      document.addEventListener('konnichi:progress-reset', () => {
        Object.keys(sessions).forEach(type => { if (sessions[type].timer) clearInterval(sessions[type].timer); delete sessions[type]; });
        renderControls('jlpt'); renderControls('jft');
      });
      document.addEventListener('konnichi:progress-imported', () => {
        Object.keys(definitions).forEach(type => { stateFor(type); deckFor(type); updateBankStatus(type); });
      });
    } catch (error) {
      document.querySelectorAll('#jlpt-simulation,#jft-simulation').forEach(host => { host.innerHTML = `<p class="simulation-status">Bank latihan belum dapat dimuat: ${escapeHTML(error.message)}</p>`; });
    }
  }

  document.addEventListener('konnichi:ready', init, { once: true });
  if (window.Konnichi) init();
})();
