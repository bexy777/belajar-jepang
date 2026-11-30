'use strict';

const MODULES = [
  { id: 0, key: 'start', name: 'Mulai di sini', section: 'modul-0', total: 1 },
  { id: 1, key: 'hiragana', name: 'Hiragana 46', section: 'modul-1', total: 46 },
  { id: 2, key: 'kanaExtra', name: 'Dakuten & yōon', section: 'modul-2', total: 58 },
  { id: 3, key: 'katakana', name: 'Katakana', section: 'modul-3', total: 46 },
  { id: 4, key: 'numbers', name: 'Angka & waktu', section: 'modul-4', total: 13 },
  { id: 5, key: 'phrases', name: 'Sapaan & ungkapan', section: 'modul-5', total: 30 },
  { id: 6, key: 'vocab', name: 'Kosakata N5', section: 'modul-6', total: 100 },
  { id: 7, key: 'kanji', name: 'Kanji N5', section: 'modul-7', total: 20 },
  { id: 8, key: 'grammar', name: 'Tata bahasa pemula', section: 'modul-8', total: 25 },
  { id: 9, key: 'listening', name: 'Percakapan & listening', section: 'modul-9', total: 6 },
  { id: 10, key: 'jlpt', name: 'Simulasi JLPT N5', section: 'modul-10', total: 300 },
  { id: 11, key: 'jft', name: 'Pengantar JFT-Basic / SSW', section: 'modul-11', total: 200 },
  { id: 12, key: 'anime', name: 'Anime & film', section: 'modul-12', total: 30 },
  { id: 13, key: 'kaiwa', name: 'Kaiwa dari Video', section: 'modul-13', total: 1 }
];
const STORAGE_KEY = 'konnichi:v1';
const today = () => new Date().toISOString().slice(0, 10);
const freshProgress = () => ({
  learnedKana: {}, moduleProgress: {}, streak: { lastDate: '', count: 0 }, xpToday: 0,
  settings: { rate: 0.7, romaji: true, theme: 'light' }, lastModule: 1, correctAnswers: 0,
  guidePath: '', guideChecklist: {}, shadowingCount: 0, kaiwa: {}
});
let progress = loadProgress();
let datasets = {};
let datasetRequests = {};
let currentKanaScript = 'hiragana';
let currentKanaSet = 'basic';
let currentVocabFilter = 'all';
let quizState = null;
let voiceList = [];
let activeUtterance = null;
let activeSpeechText = '';
let speechSession = 0;
let activeVideo = null;
let activeVideoId = '';
let pendingSeek = 0;
let videoPoll = null;
let saveTimer = null;
let toastTimer = null;
let navigationLockUntil = 0;
let navigationTargetId = '';
let navigationLockTimer = null;

function loadProgress() {
  const base = freshProgress();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          ...base, ...parsed,
          learnedKana: parsed.learnedKana && typeof parsed.learnedKana === 'object' ? parsed.learnedKana : {},
          moduleProgress: parsed.moduleProgress && typeof parsed.moduleProgress === 'object' ? parsed.moduleProgress : {},
          guideChecklist: parsed.guideChecklist && typeof parsed.guideChecklist === 'object' ? parsed.guideChecklist : {},
          kaiwa: parsed.kaiwa && typeof parsed.kaiwa === 'object' ? parsed.kaiwa : {},
          guidePath: typeof parsed.guidePath === 'string' ? parsed.guidePath : '',
          shadowingCount: Number(parsed.shadowingCount) || 0,
          streak: { ...base.streak, ...(parsed.streak || {}) },
          settings: { ...base.settings, ...(parsed.settings || {}) }
        };
      }
    }
    const oldKana = JSON.parse(localStorage.getItem('konnichi-learned') || '[]');
    if (Array.isArray(oldKana)) oldKana.forEach(kana => { base.learnedKana[kana] = { correct: 0, wrong: 0, last: today() }; });
    const oldScore = Number(localStorage.getItem('konnichi-score') || 0);
    base.correctAnswers = Number.isFinite(oldScore) ? oldScore : 0;
  } catch (error) {
    console.warn('Progres lama tidak terbaca; mulai progres baru.', error);
  }
  return base;
}
function saveProgress() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushProgress, 180);
}
function flushProgress() {
  clearTimeout(saveTimer);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); }
  catch (error) { showToast('Penyimpanan lokal penuh. Ekspor progres untuk mencadangkan.'); }
}
function safeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function loadData(name) {
  if (datasets[name]) return Promise.resolve(datasets[name]);
  if (datasetRequests[name]) return datasetRequests[name];
  datasetRequests[name] = fetch(`./data/${name}.json`)
    .then(response => {
      if (!response.ok) throw new Error(`Tidak dapat memuat data/${name}.json (${response.status})`);
      return response.json().catch(error => {
        throw new Error(`Format data/${name}.json tidak valid: ${error.message}`);
      });
    })
    .then(data => { datasets[name] = data; return data; })
    .catch(error => { delete datasetRequests[name]; throw error; });
  return datasetRequests[name];
}
function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
}
function progressCount(key) { return Number(progress.moduleProgress[key] || 0); }
function touchStudy() {
  const date = today();
  if (progress.streak.lastDate !== date) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayString = yesterday.toISOString().slice(0, 10);
    progress.streak.count = progress.streak.lastDate === yesterdayString ? progress.streak.count + 1 : 1;
    progress.streak.lastDate = date;
    progress.xpToday = 0;
  }
  saveProgress();
  updateDashboard();
}
function setModuleProgress(key, value) {
  const module = MODULES.find(item => item.key === key);
  if (!module) return;
  progress.moduleProgress[key] = Math.min(module.total, Math.max(0, value));
}
function knownKanaCount(script) {
  if (!datasets.kana) return 0;
  const chars = datasets.kana[script].flatMap(row => row.items.map(item => item.k));
  return chars.filter(char => progress.learnedKana[char]).length;
}
function updateDashboard() {
  const learned = Object.keys(progress.learnedKana).length;
  document.querySelector('#learned-count').textContent = learned;
  document.querySelector('#quiz-correct').textContent = Number(progress.correctAnswers || 0);
  document.querySelector('#streak-count').textContent = progress.streak.count || 0;
  document.querySelector('#xp-today').textContent = progress.xpToday || 0;
  const last = MODULES.find(item => item.id === Number(progress.lastModule)) || MODULES[1];
  const route = { basics: { section: 'modul-1', label: 'Jalur fondasi', button: 'Mulai dari Hiragana' }, conversation: { section: 'modul-5', label: 'Jalur komunikasi', button: 'Mulai dari ungkapan' }, exam: { section: 'modul-8', label: 'Jalur persiapan ujian', button: 'Lanjut jalur ujian' } }[progress.guidePath];
  const continueButton = document.querySelector('#continue-button');
  continueButton.href = `#${route?.section || last.section}`;
  document.querySelector('#continue-label').textContent = route?.button || 'Lanjutkan belajar';
  document.querySelector('#continue-caption').textContent = route
    ? `${route.label} · ${progress.guideDiagnostic?.minutes || 5} menit per hari`
    : last.id === 1 && learned === 0 ? 'Mulai dari Hiragana · kira-kira 5 menit' : `Lanjutkan: ${last.name} · progres tersimpan di perangkat ini`;
  const continueLink = document.querySelector('[data-quick="continue"]');
  if (continueLink) continueLink.href = `#${route?.section || last.section}`;
  document.querySelector('#progress-message').textContent = (progress.xpToday || 0) >= 20
    ? 'Target harianmu tercapai. Bagus!'
    : 'Belajar 5 menit hari ini sudah cukup untuk menjaga ritme.';
  renderModuleNav();
  document.querySelectorAll('.kana-card[data-kana]').forEach(card => {
    card.classList.toggle('is-known', Boolean(progress.learnedKana[card.dataset.kana]));
  });
}
function renderModuleNav(filter = '') {
  const nav = document.querySelector('#module-nav');
  if (!nav) return;
  const query = filter || document.querySelector('#module-search')?.value || '';
  const term = query.trim().toLocaleLowerCase('id');
  const filteredModules = MODULES.filter(item => `${item.id} ${item.name}`.toLocaleLowerCase('id').includes(term));
  nav.innerHTML = filteredModules.map(item => {
    const done = Math.min(progressCount(item.key), item.total);
    const percent = Math.round(done / item.total * 100);
    return `<a class="module-link" href="#${item.section}" data-module-key="${item.key}"><span class="module-number">${String(item.id).padStart(2, '0')}</span><span><strong>${safeText(item.name)}</strong><small>${item.id === Number(progress.lastModule) ? 'Kamu di sini · ' : ''}${done}/${item.total} selesai</small></span><span>${percent === 100 ? '<span class="module-check" aria-label="Selesai">✓</span>' : `<span class="mini-progress"><i style="width:${percent}%"></i></span>`}</span></a>`;
  }).join('') || '<p class="loading-note">Materi tidak ditemukan.</p>';
  nav.querySelectorAll('.module-link').forEach(link => {
    const item = MODULES.find(module => module.key === link.dataset.moduleKey);
    if (item && item.id === Number(progress.lastModule)) link.setAttribute('aria-current', 'location');
  });
  updateModuleNavHint();
}
function updateModuleNavHint() {
  const nav = document.querySelector('#module-nav');
  const hint = document.querySelector('.drawer-scroll-hint');
  if (!nav || !hint) return;
  const query = document.querySelector('#module-search')?.value.trim();
  if (query) hint.textContent = 'Daftar difilter sesuai pencarian.';
  else if (nav.scrollHeight > nav.clientHeight && nav.scrollTop + nav.clientHeight >= nav.scrollHeight - 4) hint.textContent = 'Akhir daftar · gulir ke atas untuk kembali';
  else hint.textContent = 'Gulir daftar untuk melihat semua 14 modul';
}
function markKanaSeen(kana, script, kanaSet = 'basic') {
  const record = progress.learnedKana[kana] || { correct: 0, wrong: 0, last: '' };
  record.last = today();
  progress.learnedKana[kana] = record;
  if (kanaSet === 'basic' && script === 'katakana') setModuleProgress('katakana', knownKanaCount('katakana'));
  else if (kanaSet === 'basic') setModuleProgress('hiragana', knownKanaCount('hiragana'));
  else if (script === 'hiragana') {
    const extended = [...datasets.kana.voiced.hiragana, ...datasets.kana.yoon.hiragana];
    setModuleProgress('kanaExtra', extended.filter(item => progress.learnedKana[item.k]).length);
  }
  progress.lastModule = script === 'katakana' ? 3 : kanaSet === 'basic' ? 1 : 2;
  touchStudy();
}
function recordKanaAnswer(kana, correct) {
  if (!kana) return;
  const record = progress.learnedKana[kana] || { correct: 0, wrong: 0, last: '' };
  record[correct ? 'correct' : 'wrong'] += 1;
  record.last = today();
  progress.learnedKana[kana] = record;
  const hira = datasets.kana.hiragana.flatMap(row => row.items).some(item => item.k === kana);
  const kata = datasets.kana.katakana.flatMap(row => row.items).some(item => item.k === kana);
  if (hira) setModuleProgress('hiragana', knownKanaCount('hiragana'));
  if (kata) setModuleProgress('katakana', knownKanaCount('katakana'));
}
function moduleDone(key, amount = 1) {
  const module = MODULES.find(item => item.key === key);
  if (!module) return;
  if (key === 'hiragana') setModuleProgress(key, knownKanaCount('hiragana'));
  else if (key === 'katakana') setModuleProgress(key, knownKanaCount('katakana'));
  else setModuleProgress(key, progressCount(key) + amount);
  progress.lastModule = module.id;
  saveProgress();
  updateDashboard();
}
function setTheme(theme) {
  progress.settings.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('#theme-toggle').checked = theme === 'dark';
  saveProgress();
}
function setRomaji(value) {
  const active = document.activeElement;
  const activeTop = active?.id === 'romaji-toggle' ? active.getBoundingClientRect().top : null;
  progress.settings.romaji = Boolean(value);
  document.documentElement.classList.toggle('hide-romaji', !progress.settings.romaji);
  document.querySelector('#romaji-toggle').checked = progress.settings.romaji;
  saveProgress();
  if (activeTop !== null) requestAnimationFrame(() => window.scrollBy(0, active.getBoundingClientRect().top - activeTop));
}
function speak(text, button) {
  if (!('speechSynthesis' in window)) { showToast('Audio tidak didukung oleh browser ini.'); return; }
  speechSession += 1;
  window.speechSynthesis.cancel();
  document.querySelectorAll('.is-speaking').forEach(element => element.classList.remove('is-speaking'));
  const utterance = new SpeechSynthesisUtterance(String(text));
  utterance.lang = 'ja-JP';
  utterance.rate = Number(progress.settings.rate) || 0.7;
  utterance.pitch = 1;
  utterance.volume = 1;
  const voice = voiceList.find(item => item.lang.toLowerCase().startsWith('ja') && item.localService)
    || voiceList.find(item => item.lang.toLowerCase().startsWith('ja'));
  if (voice) utterance.voice = voice;
  activeUtterance = utterance;
  activeSpeechText = String(text);
  if (button) { button.classList.add('is-speaking'); button.setAttribute('aria-pressed', 'true'); }
  utterance.onstart = () => { if (button) button.classList.add('is-speaking'); };
  const reset = () => {
    if (button) { button.classList.remove('is-speaking'); button.setAttribute('aria-pressed', 'false'); }
    activeUtterance = null;
  };
  utterance.onend = reset;
  utterance.onerror = reset;
  window.speechSynthesis.speak(utterance);
}
function speakSequence(texts) {
  if (!('speechSynthesis' in window)) { showToast('Audio tidak didukung oleh browser ini.'); return; }
  const queue = (Array.isArray(texts) ? texts : []).map(String).filter(Boolean);
  if (!queue.length) return;
  speechSession += 1;
  const session = speechSession;
  window.speechSynthesis.cancel();
  document.querySelectorAll('.is-speaking').forEach(element => element.classList.remove('is-speaking'));
  const next = () => {
    if (session !== speechSession || !queue.length) { activeUtterance = null; return; }
    const utterance = new SpeechSynthesisUtterance(queue.shift());
    utterance.lang = 'ja-JP';
    utterance.rate = Number(progress.settings.rate) || 0.7;
    utterance.pitch = 1;
    utterance.volume = 1;
    const voice = voiceList.find(item => item.lang.toLowerCase().startsWith('ja') && item.localService)
      || voiceList.find(item => item.lang.toLowerCase().startsWith('ja'));
    if (voice) utterance.voice = voice;
    activeUtterance = utterance;
    utterance.onend = () => { if (session === speechSession) { activeUtterance = null; setTimeout(next, 180); } };
    utterance.onerror = () => { if (session === speechSession) { speechSession += 1; activeUtterance = null; } };
    window.speechSynthesis.speak(utterance);
  };
  next();
}
function stopSpeech() {
  speechSession += 1;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  document.querySelectorAll('.is-speaking').forEach(element => {
    element.classList.remove('is-speaking');
    element.setAttribute('aria-pressed', 'false');
  });
  activeUtterance = null;
}
function updateVoiceStatus() {
  voiceList = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  const voice = voiceList.find(item => item.lang.toLowerCase().startsWith('ja') && item.localService)
    || voiceList.find(item => item.lang.toLowerCase().startsWith('ja'));
  const message = voice ? `Suara: ${voice.name} (${voice.lang}) · Siap` : 'Suara Jepang tidak ditemukan di perangkat ini';
  document.querySelector('#voice-status').textContent = message;
  document.querySelector('#voice-status-settings').textContent = message;
}
function kanaCard(item, script, kanaSet = 'basic') {
  const known = Boolean(progress.learnedKana[item.k]);
  const example = item.e
    ? `<p class="kana-example"><span class="jp">${safeText(item.e)}</span> · ${safeText(item.m || '')} <button class="text-button" data-speak="${safeText(item.e)}" aria-label="Dengarkan contoh ${safeText(item.e)}">Dengarkan</button></p>`
    : '';
  return `<article class="kana-card ${known ? 'is-known' : ''}" data-kana="${safeText(item.k)}" data-script="${script}" data-kana-set="${kanaSet}"><button class="speaker-button" data-kana-learn="${safeText(item.k)}" data-speak="${safeText(item.k)}" aria-label="Dengarkan ${safeText(item.k)}" aria-pressed="false">🔊</button><span class="kana-char jp">${safeText(item.k)}</span><span class="kana-romaji romaji">${safeText(item.r)}</span>${example}</article>`;
}
function renderChart(target, rows, script, kanaSet = 'basic') {
  const host = document.querySelector(target);
  if (!host) return;
  host.innerHTML = rows.map(row => `<div class="kana-row-label">${safeText(row.label || '')}</div>${row.items.map(item => kanaCard(item, script, row.kanaSet || kanaSet)).join('')}`).join('');
}
function renderSelectedKana() {
  loadData('kana').then(data => {
    if (currentKanaSet === 'basic') {
      renderChart('#kana-chart', data[currentKanaScript], currentKanaScript);
      return;
    }
    const items = data[currentKanaSet][currentKanaScript];
    const label = currentKanaSet === 'voiced' ? 'DAKUTEN & HANDAKUTEN' : 'YŌON';
    renderChart('#kana-chart', [{ label, items }], currentKanaScript, currentKanaSet);
  }).catch(error => showToast(error.message));
}
function renderKana() {
  loadData('kana').then(data => {
    renderChart('#katakana-chart', data.katakana, 'katakana');
    renderChart('#extended-kana', [
      { label: 'HIRAGANA · DAKUTEN / HANDAKUTEN', items: data.voiced.hiragana, kanaSet: 'voiced' },
      { label: 'HIRAGANA · YŌON', items: data.yoon.hiragana, kanaSet: 'yoon' }
    ], 'hiragana');
    renderChart('#extended-katakana', [
      { label: 'KATAKANA · DAKUTEN / HANDAKUTEN', items: data.voiced.katakana, kanaSet: 'voiced' },
      { label: 'KATAKANA · YŌON', items: data.yoon.katakana, kanaSet: 'yoon' }
    ], 'katakana');
    renderSelectedKana();
  }).catch(error => showToast(error.message));
}
function renderPhrases() {
  loadData('phrases').then(data => {
    document.querySelector('#phrase-list').innerHTML = data.phrases.map(phrase => `<article class="phrase-card"><div class="phrase-main"><span class="phrase-jp jp"><ruby>${safeText(phrase.jp)}<rt>${safeText(phrase.reading)}</rt></ruby></span><span class="romaji">${safeText(phrase.romaji)}</span><span class="phrase-translation">${safeText(phrase.id)}</span></div><button class="speaker-button" data-speak="${safeText(phrase.jp)}" aria-label="Dengarkan ${safeText(phrase.jp)}">🔊</button></article>`).join('');
    document.querySelector('#conversation-list').innerHTML = data.dialogues.map(dialogue => `<article class="conversation-card"><h3>${safeText(dialogue.title)}</h3>${dialogue.lines.map(line => `<div class="dialogue-line"><span><span class="jp">${safeText(line.jp)}</span><br><span class="romaji">${safeText(line.romaji)}</span> · ${safeText(line.id)}</span><button class="speaker-button" data-speak="${safeText(line.jp)}" aria-label="Dengarkan dialog">🔊</button></div>`).join('')}</article>`).join('');
  }).catch(error => showToast(error.message));
}
function renderVocab(filter = 'all', term = '') {
  loadData('vocab').then(data => {
    currentVocabFilter = filter;
    const semanticWords = filter === 'pronoun'
      ? new Set(['私', 'あなた', '誰'])
      : filter === 'place'
        ? new Set(['国', '日本', '学校', '大学', '会社', '家', '部屋', '駅', '店', '町', 'これ', 'それ', 'あれ', 'どれ', 'ここ', 'そこ', 'あそこ', 'どこ'])
        : null;
    const words = data.words.filter(word => (filter === 'all' || word.type === filter || semanticWords?.has(word.jp))
      && `${word.jp} ${word.reading} ${word.romaji} ${word.id}`.toLocaleLowerCase('id').includes(term.toLocaleLowerCase('id')));
    document.querySelector('#vocab-list').innerHTML = words.map(word => `<article class="vocab-card"><div class="vocab-main"><span class="vocab-jp jp"><ruby>${safeText(word.jp)}<rt>${safeText(word.reading)}</rt></ruby></span><span class="romaji">${safeText(word.romaji)}</span><span class="vocab-meaning"><span class="vocab-separator" aria-hidden="true">·</span>${safeText(word.id)}</span><span class="vocab-example"><span class="jp">${safeText(word.ex)}</span> · ${safeText(word.exId)}</span></div><div class="vocab-audio"><button class="speaker-button" data-speak="${safeText(word.jp)}" aria-label="Dengarkan ${safeText(word.jp)}">🔊</button><button class="text-button" data-speak="${safeText(word.ex)}" aria-label="Dengarkan contoh">Contoh</button></div></article>`).join('') || '<p class="loading-note">Tidak ada kata yang cocok.</p>';
    document.querySelector('#vocab-count').textContent = `Menampilkan ${words.length} dari ${data.words.length} kosakata.`;
  }).catch(error => showToast(error.message));
}
function renderKanji() {
  loadData('kanji').then(data => {
    document.querySelector('#kanji-list').innerHTML = data.kanji.map(item => `<article class="kanji-card"><span class="kanji-char jp">${safeText(item.k)}</span><div class="kanji-details"><strong>${safeText(item.id)}</strong><br>On: <span class="jp">${safeText(item.on)}</span> · Kun: <span class="jp">${safeText(item.kun)}</span><div class="kanji-examples"><span class="jp">${safeText(item.ex)}</span> · ${safeText(item.exId)} · ${item.strokes} goresan</div></div><button class="speaker-button" data-speak="${safeText(item.ex)}" aria-label="Dengarkan contoh kanji">🔊</button></article>`).join('');
  }).catch(error => showToast(error.message));
}
function renderGrammar() {
  loadData('grammar').then(data => {
    document.querySelector('#grammar-list').innerHTML = data.chapters.map(chapter => `<details class="grammar-card" id="grammar-${chapter.chapter}" ${chapter.chapter <= 5 ? 'open' : ''}><summary><span>Bab ${chapter.chapter} · ${safeText(chapter.title)}</span><span class="grammar-pattern jp">${safeText(chapter.pattern)}</span></summary><p class="grammar-explanation">${safeText(chapter.explanation)}</p>${(chapter.examples || []).map(example => `<div class="example-row"><div><p class="example-jp jp"><ruby>${safeText(example.jp)}<rt>${safeText(example.reading)}</rt></ruby></p><p class="romaji">${safeText(example.romaji)}</p><p class="example-translation">${safeText(example.id)}</p></div><button class="speaker-button example-audio" data-speak="${safeText(example.jp)}" aria-label="Dengarkan contoh">🔊</button></div>`).join('')}${chapter.dialogue ? `<div class="dialogue"><strong>Dialog singkat</strong>${chapter.dialogue.map(line => `<div class="dialogue-line"><span><span class="jp">${safeText(line.jp)}</span><br><span class="romaji">${safeText(line.romaji)}</span> · ${safeText(line.id)}</span><button class="speaker-button" data-speak="${safeText(line.jp)}" aria-label="Dengarkan dialog">🔊</button></div>`).join('')}</div>` : ''}${chapter.quiz && chapter.quiz.length ? `<button class="button button-secondary quiz-launch" data-start-quiz="grammar" data-chapter="${chapter.chapter}">Kuis Bab ${chapter.chapter} · ${chapter.quiz.length} soal</button>` : ''}</details>`).join('');
    renderNumbers(data);
  }).catch(error => showToast(error.message));
}
function renderNumbers(data) {
  const host = document.querySelector('#number-grid');
  if (!host) return;
  host.innerHTML = data.numberBasics.map(item => `<article class="number-card"><h3>${safeText(item.title)}</h3><p class="number-jp jp">${safeText(item.jp)}</p>${item.reading && item.reading !== item.jp ? `<p class="number-reading jp">${safeText(item.reading)}</p>` : ''}<p class="romaji">${safeText(item.romaji)}</p><p class="number-note">${safeText(item.id)}</p><button class="text-button" type="button" data-speak="${safeText(item.jp)}" aria-label="Dengarkan ${safeText(item.title)}">Dengarkan</button></article>`).join('');
}
function videoCard(video) {
  const chapters = video.chapters || [];
  const chapterList = chapters.length
    ? `<div class="chapter-list" aria-label="Bab video">${chapters.map(chapter => `<button type="button" class="chapter-button" data-seek="${chapter.start}" data-video="${safeText(video.id)}"><span class="chapter-time">${safeText(chapter.time)}</span><span>${safeText(chapter.title)}</span></button>`).join('')}</div>`
    : `<p class="video-note">${safeText(video.transcriptNote || 'Belum ada transkrip bertimestamp yang terverifikasi. Caption YouTube mungkin tersedia di pemutar.')}</p>`;
  return `<article class="video-card" data-video-card="${safeText(video.id)}"><div class="video-facade" id="facade-${safeText(video.id)}"><img src="https://i.ytimg.com/vi/${safeText(video.youtubeId)}/hqdefault.jpg" alt="Sampul video ${safeText(video.title_id)}" loading="lazy" width="480" height="360"><button class="play-video" type="button" data-play-video="${safeText(video.id)}" aria-label="Putar video ${safeText(video.title_id)}">▶</button><span class="video-duration">${safeText(video.duration)}</span></div><div class="video-info"><h3>${safeText(video.title_id)}</h3><p>${safeText(video.description)}</p><div class="video-meta"><span>${safeText(video.level)} · ${safeText(video.topic)}</span><span>${safeText(video.channel)}</span></div><div class="video-controls"><a class="video-source" href="https://www.youtube.com/watch?v=${safeText(video.youtubeId)}" target="_blank" rel="noopener noreferrer">Sumber YouTube ↗</a><button type="button" class="fullscreen-video" data-video-fullscreen="${safeText(video.id)}" disabled>Layar penuh</button></div>${chapterList}</div></article>`;
}
function renderVideos() {
  loadData('videos').then(data => {
    document.querySelector('#video-grid').innerHTML = data.videos.map(videoCard).join('');
    document.querySelectorAll('.video-slot').forEach(slot => {
      slot.innerHTML = '<a class="module-quick-links" href="#video-library">Buka koleksi video belajar →</a>';
    });
  }).catch(error => showToast(error.message));
}
function stopVideo() {
  if (videoPoll) { clearInterval(videoPoll); videoPoll = null; }
  if (activeVideo) { try { activeVideo.destroy(); } catch (error) { console.warn('Pemutar video tidak dapat ditutup.', error); } }
  activeVideo = null;
  activeVideoId = '';
  document.querySelectorAll('[data-video-fullscreen]').forEach(button => { button.disabled = true; button.textContent = 'Layar penuh'; });
  document.querySelectorAll('.chapter-button').forEach(button => button.classList.remove('is-active'));
  document.querySelectorAll('.video-facade').forEach(facade => {
    const videoId = facade.id.replace('facade-', '');
    const video = datasets.videos?.videos.find(item => item.id === videoId);
    if (video) facade.innerHTML = `<img src="https://i.ytimg.com/vi/${safeText(video.youtubeId)}/hqdefault.jpg" alt="Sampul video ${safeText(video.title_id)}" loading="lazy" width="480" height="360"><button class="play-video" type="button" data-play-video="${safeText(video.id)}" aria-label="Putar video ${safeText(video.title_id)}">▶</button><span class="video-duration">${safeText(video.duration)}</span>`;
  });
}
function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve();
  if (window.youtubeApiReady) return window.youtubeApiReady;
  window.youtubeApiReady = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Pemutar YouTube tidak merespons.')), 12000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { clearTimeout(timeout); reject(new Error('Pemutar video tidak dapat dimuat.')); };
    document.head.append(script);
  });
  return window.youtubeApiReady;
}
async function playVideo(id, startAt = 0) {
  if (!navigator.onLine) {
    document.querySelector('#offline-note').hidden = false;
    showToast('Butuh internet untuk memutar video.');
    return;
  }
  stopVideo();
  const video = datasets.videos.videos.find(item => item.id === id);
  const facade = document.querySelector(`#facade-${CSS.escape(id)}`);
  if (!video || !facade) return;
  pendingSeek = Number(startAt) || 0;
  facade.innerHTML = '<div class="video-player-shell"><div id="youtube-player" class="video-player" title="Pemutar video YouTube"></div><span class="video-ad-note">Iklan dan kontrol mengikuti YouTube.</span></div>';
  try {
    await loadYouTubeAPI();
    activeVideoId = id;
    activeVideo = new YT.Player('youtube-player', {
      host: 'https://www.youtube-nocookie.com',
      videoId: video.youtubeId,
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin, cc_load_policy: 1, fs: 1, controls: 1 },
      events: {
        onReady(event) {
          const iframe = event.target.getIframe();
          iframe.setAttribute('allowfullscreen', '');
          iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
          const fullscreenButton = document.querySelector(`[data-video-fullscreen="${CSS.escape(id)}"]`);
          if (fullscreenButton) fullscreenButton.disabled = false;
          if (pendingSeek) event.target.seekTo(pendingSeek, true);
          event.target.playVideo();
        },
        onStateChange(event) {
          if (videoPoll) clearInterval(videoPoll);
          if (event.data !== YT.PlayerState.PLAYING) return;
          videoPoll = setInterval(() => {
            if (!activeVideo || activeVideoId !== id) return;
            const time = activeVideo.getCurrentTime();
            video.chapters.forEach((chapter, index) => {
              const next = video.chapters[index + 1];
              const button = document.querySelector(`.chapter-button[data-video="${CSS.escape(id)}"][data-seek="${chapter.start}"]`);
              if (button) button.classList.toggle('is-active', time >= chapter.start && (!next || time < next.start));
            });
          }, 250);
        }
      }
    });
  } catch (error) {
    activeVideoId = '';
    facade.innerHTML = `<p class="video-note">${safeText(error.message)} Coba lagi saat koneksi stabil.</p>`;
  }
}
function seekVideo(id, time) {
  if (activeVideo && activeVideoId === id) {
    activeVideo.seekTo(Number(time), true);
    activeVideo.playVideo();
  } else playVideo(id, time);
}
function buildQuestions(kind, chapterNumber) {
  if (kind === 'kana' || kind === 'kanaInput' || kind === 'listening') {
    const items = datasets.kana.hiragana.flatMap(row => row.items);
    return Array.from({ length: 5 }, () => {
      const item = items[Math.floor(Math.random() * items.length)];
      const options = new Set([item.r]);
      while (options.size < 4) options.add(items[Math.floor(Math.random() * items.length)].r);
      return { prompt: item.k, answer: item.r, options: [...options].sort(() => Math.random() - 0.5), speak: item.k, explanation: `${item.k} dibaca ${item.r}.` };
    });
  }
  if (kind === 'grammar') {
    const chapter = datasets.grammar.chapters.find(item => item.chapter === Number(chapterNumber));
    return (chapter?.quiz || []).map(question => ({ ...question, options: [...question.options] }));
  }
  if (kind === 'numbers') return datasets.grammar.numbersQuiz.map(question => ({ ...question, options: [...question.options] }));
  const items = kind === 'kanji' ? datasets.kanji.kanji : datasets.vocab.words;
  return Array.from({ length: 5 }, () => {
    const item = items[Math.floor(Math.random() * items.length)];
    const options = new Set([item.id]);
    while (options.size < 4) options.add(items[Math.floor(Math.random() * items.length)].id);
    return { prompt: item.jp, answer: item.id, options: [...options].sort(() => Math.random() - 0.5), speak: item.jp, explanation: `${item.jp} berarti ${item.id}.` };
  });
}
function updateQuizPresentation(kind, chapterNumber) {
  const titles = {
    kana: 'Tebak bunyi huruf ini', kanaInput: 'Ketik romaji yang tepat', listening: 'Dengarkan dan pilih',
    numbers: 'Latihan angka & waktu', grammar: `Kuis tata bahasa · Bab ${Number(chapterNumber) || ''}`,
    jlpt: 'Simulasi JLPT N5', jft: 'Latihan pengantar JFT-Basic', kanji: 'Latihan kanji', vocab: 'Latihan kosakata'
  };
  const descriptions = {
    kana: 'Pilih romaji yang cocok. Jawaban dinilai setelah menekan Periksa.',
    kanaInput: 'Ketik romaji yang cocok dengan huruf Jepang, lalu periksa jawabanmu.',
    listening: 'Dengarkan bunyi Jepang, lalu pilih jawaban yang cocok.',
    numbers: 'Pilih jawaban yang tepat tentang angka, waktu, dan hitungan Jepang.',
    grammar: 'Jawab soal berdasarkan pola tata bahasa pada bab ini.',
    jlpt: 'Latihan mandiri buatan Konnichi, bukan soal resmi JLPT.',
    jft: 'Latihan situasi sehari-hari buatan Konnichi, bukan soal resmi ujian.',
    kanji: 'Pilih arti yang sesuai dengan kanji yang ditampilkan.',
    vocab: 'Pilih arti kosakata Jepang yang ditampilkan.'
  };
  const modeGroup = document.querySelector('.quiz-modes');
  const isKanaMode = ['kana', 'kanaInput', 'listening'].includes(kind);
  modeGroup.hidden = !isKanaMode;
  modeGroup.querySelectorAll('[data-start-quiz]').forEach(button => {
    button.classList.toggle('active', button.dataset.startQuiz === kind);
  });
  document.querySelector('#quick-quiz-title').textContent = titles[kind] || 'Latihan bahasa Jepang';
  document.querySelector('#quick-quiz-description').textContent = descriptions[kind] || 'Jawab soal berikut, lalu periksa jawabanmu.';
}
function startQuiz(kind = 'kana', chapterNumber) {
  stopSpeech();
  quizState = { kind, chapter: Number(chapterNumber) || 0, questions: buildQuestions(kind, chapterNumber), index: 0, selected: '', checked: false, correct: 0 };
  updateQuizPresentation(kind, chapterNumber);
  document.body.classList.add('quiz-active');
  document.querySelector('#quiz-dock').hidden = false;
  renderQuestion();
  document.querySelector('#quick-quiz').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function renderQuestion() {
  if (!quizState) return;
  const question = quizState.questions[quizState.index];
  const mount = document.querySelector('#quiz-mount');
  const percent = Math.round(quizState.index / quizState.questions.length * 100);
  const prompt = quizState.kind === 'listening'
    ? `<button class="speaker-button" data-speak="${safeText(question.speak)}" aria-label="Dengarkan soal">🔊 Putar soal</button>`
    : `<div class="quiz-prompt jp">${safeText(question.prompt)}</div>`;
  const inputMode = quizState.kind === 'kanaInput';
  mount.innerHTML = `<div class="quiz-card"><div class="quiz-progress" aria-label="Progres soal"><i style="width:${percent}%"></i></div><span class="quiz-counter">Soal ${quizState.index + 1} dari ${quizState.questions.length}</span>${prompt}${inputMode ? '<input class="quiz-input" id="quiz-answer-input" autocomplete="off" aria-label="Ketik jawaban romaji" placeholder="Ketik romaji…">' : `<div class="quiz-options">${question.options.map(option => `<button type="button" class="quiz-option" data-answer="${safeText(option)}">${safeText(option)}</button>`).join('')}</div>`}<p class="quiz-explanation" id="quiz-explanation"></p></div>`;
  document.querySelector('#quiz-check').textContent = quizState.checked ? (quizState.index === quizState.questions.length - 1 ? 'Selesai' : 'Lanjut') : 'Periksa';
  document.querySelector('#quiz-feedback').textContent = quizState.checked
    ? (quizState.selected.toLowerCase() === String(question.answer).toLowerCase() ? 'Tepat!' : 'Coba ingat pola ini.')
    : 'Pilih atau ketik jawaban, lalu periksa.';
}
function checkAnswer() {
  if (!quizState) return;
  const question = quizState.questions[quizState.index];
  if (quizState.checked) {
    if (quizState.index + 1 < quizState.questions.length) {
      quizState.index += 1; quizState.selected = ''; quizState.checked = false; renderQuestion();
    } else finishQuiz();
    return;
  }
  if (quizState.kind === 'kanaInput') quizState.selected = document.querySelector('#quiz-answer-input')?.value.trim().toLowerCase() || '';
  if (!quizState.selected) { showToast('Pilih atau ketik jawaban terlebih dahulu.'); return; }
  quizState.checked = true;
  const correct = quizState.selected.toLowerCase() === String(question.answer).toLowerCase();
  if (correct) {
    quizState.correct += 1;
    progress.correctAnswers = (progress.correctAnswers || 0) + 1;
    touchStudy();
    progress.xpToday = (progress.xpToday || 0) + 5;
  }
  if (['kana', 'kanaInput', 'listening'].includes(quizState.kind)) recordKanaAnswer(question.prompt, correct);
  const explanation = document.querySelector('#quiz-explanation');
  explanation.innerHTML = `${correct ? 'Benar.' : 'Belum tepat.'} ${safeText(question.explanation || `Jawaban yang benar: ${question.answer}.`)} ${question.speak ? `<button class="text-button" data-speak="${safeText(question.speak)}">Dengarkan lagi</button>` : ''}`;
  document.querySelectorAll('.quiz-option').forEach(button => {
    if (button.dataset.answer === question.answer) button.classList.add('correct');
    else if (button.dataset.answer === quizState.selected && !correct) button.classList.add('incorrect');
    button.disabled = true;
  });
  document.querySelector('#quiz-check').textContent = quizState.index === quizState.questions.length - 1 ? 'Selesai' : 'Lanjut';
  document.querySelector('#quiz-feedback').textContent = correct ? 'Jawabanmu tepat.' : 'Lihat lagi contoh jawabannya.';
  saveProgress();
  updateDashboard();
}
function finishQuiz() {
  const total = quizState.questions.length;
  const kind = quizState.kind;
  const chapter = quizState.chapter;
  const key = kind === 'grammar' ? 'grammar' : kind === 'jlpt' ? 'jlpt' : kind === 'jft' ? 'jft' : kind === 'listening' ? 'listening' : kind === 'kana' || kind === 'kanaInput' ? 'hiragana' : kind;
  showToast(`Latihan selesai: ${quizState.correct} dari ${total} benar.`);
  document.querySelector('#quiz-mount').innerHTML = `<div class="lesson-reading"><h3>Latihan selesai</h3><p>Kamu menjawab ${quizState.correct} dari ${total} soal dengan benar. Ulangi materi yang masih terasa sulit.</p><button class="button button-secondary" id="quiz-again" data-replay-kind="${safeText(kind)}" data-replay-chapter="${chapter}">Coba lagi</button></div>`;
  document.querySelector('#quiz-dock').hidden = true;
  document.body.classList.remove('quiz-active');
  document.querySelector('.quiz-modes').hidden = false;
  document.querySelector('#quick-quiz-title').textContent = 'Latihan selesai';
  document.querySelector('#quick-quiz-description').textContent = 'Pilih mode latihan berikutnya atau ulangi latihan terakhir.';
  moduleDone(key, total);
  quizState = null;
}
function openDrawer() {
  const drawer = document.querySelector('#primary-menu');
  const toggle = document.querySelector('#menu-toggle');
  const search = document.querySelector('#module-search');
  search.value = '';
  renderModuleNav();
  document.querySelector('#module-nav').scrollTop = 0;
  drawer.scrollTop = 0;
  drawer.classList.add('is-open'); drawer.removeAttribute('inert'); drawer.setAttribute('aria-hidden', 'false');
  toggle.setAttribute('aria-expanded', 'true'); toggle.setAttribute('aria-label', 'Tutup menu');
  document.querySelector('#drawer-scrim').hidden = false;
  document.documentElement.style.overflow = 'hidden';
  document.querySelector('#module-search').focus();
  requestAnimationFrame(() => document.querySelector('#module-nav [aria-current="location"]')?.scrollIntoView({ block: 'nearest' }));
}
function closeDrawer(restoreFocus = true) {
  const drawer = document.querySelector('#primary-menu');
  const toggle = document.querySelector('#menu-toggle');
  drawer.classList.remove('is-open'); drawer.setAttribute('inert', ''); drawer.setAttribute('aria-hidden', 'true');
  toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-label', 'Buka menu');
  document.querySelector('#drawer-scrim').hidden = true;
  document.documentElement.style.overflow = '';
  if (restoreFocus) toggle.focus();
}
function trapDrawerFocus(event) {
  if (event.key !== 'Tab' || document.querySelector('#primary-menu').getAttribute('aria-hidden') === 'true') return;
  const focusable = [...document.querySelector('#primary-menu').querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select')].filter(element => element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0]; const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}
function navigateTo(link) {
  const target = document.querySelector(link.getAttribute('href'));
  if (!target) return;
  const module = MODULES.find(item => item.section === target.id);
  if (module) {
    progress.lastModule = module.id;
    navigationTargetId = module.section;
    navigationLockUntil = Date.now() + 4000;
    clearTimeout(navigationLockTimer);
    navigationLockTimer = setTimeout(() => {
      if (navigationTargetId !== module.section) return;
      navigationTargetId = '';
      navigationLockUntil = 0;
      progress.lastModule = module.id;
      saveProgress();
      updateDashboard();
    }, 4000);
    saveProgress();
    updateDashboard();
  }
  closeDrawer(false);
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const heading = target.querySelector('h1,h2') || target;
  heading.setAttribute('tabindex', '-1');
  setTimeout(() => heading.focus({ preventScroll: true }), 250);
}
function exportProgress() {
  const blob = new Blob([JSON.stringify(progress, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `konnichi-progress-${today()}.json`; link.click();
  URL.revokeObjectURL(url); showToast('Cadangan progres diunduh.');
}
function importProgress(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || !parsed.moduleProgress) throw new Error('Format progres tidak sesuai.');
      progress = {
        ...freshProgress(), ...parsed,
        learnedKana: parsed.learnedKana || {}, moduleProgress: parsed.moduleProgress || {},
        kaiwa: parsed.kaiwa && typeof parsed.kaiwa === 'object' ? parsed.kaiwa : {},
        streak: { ...freshProgress().streak, ...parsed.streak }, settings: { ...freshProgress().settings, ...parsed.settings }
      };
      saveProgress(); setTheme(progress.settings.theme); setRomaji(progress.settings.romaji); updateDashboard(); renderKana();
      showToast('Progres berhasil diimpor.');
      document.dispatchEvent(new CustomEvent('konnichi:progress-imported'));
    } catch (error) { showToast(error.message || 'File progres tidak valid.'); }
  };
  reader.readAsText(file);
}
function setupSectionObserver() {
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    if (window.scrollY < 20 || (navigationTargetId && Date.now() < navigationLockUntil)) return;
    if (navigationTargetId) {
      navigationTargetId = '';
      clearTimeout(navigationLockTimer);
    }
    const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (!visible) return;
    const module = MODULES.find(item => item.section === visible.target.id);
    if (!module) return;
    progress.lastModule = module.id;
    saveProgress(); renderModuleNav();
  }, { rootMargin: '-20% 0px -65% 0px', threshold: [0, 0.2, 0.5] });
  MODULES.forEach(module => { const section = document.getElementById(module.section); if (section) observer.observe(section); });
}
function setup() {
  window.addEventListener('pagehide', flushProgress);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushProgress();
  });
  document.documentElement.dataset.theme = progress.settings.theme || 'light';
  setRomaji(progress.settings.romaji !== false);
  document.querySelector('#speech-rate').value = String(progress.settings.rate || 0.7);
  document.querySelector('#theme-toggle').checked = progress.settings.theme === 'dark';
  renderKana(); renderPhrases(); renderVocab(); renderKanji(); renderGrammar(); renderVideos(); updateDashboard(); setupSectionObserver();
  if ('speechSynthesis' in window) {
    updateVoiceStatus();
    window.speechSynthesis.addEventListener('voiceschanged', updateVoiceStatus);
  } else {
    document.querySelector('#voice-status').textContent = 'Audio tidak didukung browser ini';
    document.querySelector('#voice-status-settings').textContent = 'Tidak didukung';
  }
  document.querySelector('#menu-toggle').addEventListener('click', () => document.querySelector('#menu-toggle').getAttribute('aria-expanded') === 'true' ? closeDrawer() : openDrawer());
  document.querySelector('#drawer-close').addEventListener('click', () => closeDrawer());
  document.querySelector('#drawer-scrim').addEventListener('click', () => closeDrawer());
  document.querySelector('#module-search').addEventListener('input', event => renderModuleNav(event.target.value));
  document.querySelector('#module-nav').addEventListener('scroll', updateModuleNavHint, { passive: true });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.querySelector('#menu-toggle').getAttribute('aria-expanded') === 'true') closeDrawer();
    trapDrawerFocus(event);
  });
  document.querySelector('#module-nav').addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (link) { event.preventDefault(); navigateTo(link); }
  });
  document.querySelector('#primary-menu').addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (link && !link.closest('#module-nav')) { event.preventDefault(); navigateTo(link); }
  });
  document.addEventListener('click', event => {
    const vocabFilterLink = event.target.closest('[data-vocab-filter-link]');
    if (vocabFilterLink) {
      const filter = [...document.querySelectorAll('#vocab-filters [data-vocab-filter]')]
        .find(button => button.dataset.vocabFilter === vocabFilterLink.dataset.vocabFilterLink);
      if (filter) {
        document.querySelector('#vocab-search').value = '';
        document.querySelectorAll('#vocab-filters [data-vocab-filter]').forEach(button => button.classList.toggle('active', button === filter));
        renderVocab(filter.dataset.vocabFilter, '');
      }
    }
    const link = event.target.closest('a[href^="#"]');
    if (link && !link.closest('#primary-menu') && link.id !== 'continue-button') {
      const target = document.querySelector(link.getAttribute('href'));
      const module = MODULES.find(item => item.section === target?.id);
      if (module) { progress.lastModule = module.id; saveProgress(); updateDashboard(); }
    }
    const speaker = event.target.closest('[data-speak]');
    if (speaker) speak(speaker.dataset.speak, speaker);
    const kanaButton = event.target.closest('[data-kana-learn]');
    if (kanaButton) {
      const card = kanaButton.closest('.kana-card');
      markKanaSeen(kanaButton.dataset.kanaLearn, card?.dataset.script || 'hiragana', card?.dataset.kanaSet || 'basic');
    }
    const playButton = event.target.closest('[data-play-video]');
    if (playButton) {
      document.dispatchEvent(new CustomEvent('konnichi:youtube-play-request'));
      playVideo(playButton.dataset.playVideo);
    }
    const chapterButton = event.target.closest('[data-seek]');
    if (chapterButton) seekVideo(chapterButton.dataset.video, chapterButton.dataset.seek);
    const quizButton = event.target.closest('[data-start-quiz]');
    if (quizButton) startQuiz(quizButton.dataset.startQuiz, quizButton.dataset.chapter);
  });
  document.querySelector('#quiz-check').addEventListener('click', checkAnswer);
  document.querySelector('#quiz-mount').addEventListener('click', event => {
    const option = event.target.closest('.quiz-option');
    if (option && quizState && !quizState.checked) {
      quizState.selected = option.dataset.answer;
      document.querySelectorAll('.quiz-option').forEach(button => button.classList.toggle('selected', button === option));
    }
    const replay = event.target.closest('#quiz-again');
    if (replay) startQuiz(replay.dataset.replayKind || 'kana', replay.dataset.replayChapter);
  });
  document.querySelector('#quiz-mount').addEventListener('input', event => {
    if (event.target.id === 'quiz-answer-input' && quizState) quizState.selected = event.target.value;
  });
  document.querySelectorAll('[data-kana-script]').forEach(button => button.addEventListener('click', () => {
    currentKanaScript = button.dataset.kanaScript;
    document.querySelectorAll('[data-kana-script]').forEach(item => item.classList.toggle('active', item === button));
    renderSelectedKana();
  }));
  document.querySelectorAll('[data-kana-set]').forEach(button => button.addEventListener('click', () => {
    currentKanaSet = button.dataset.kanaSet;
    document.querySelectorAll('[data-kana-set]').forEach(item => item.classList.toggle('active', item === button));
    renderSelectedKana();
  }));
  document.querySelector('#vocab-search').addEventListener('input', event => renderVocab(currentVocabFilter, event.target.value));
  document.querySelector('#vocab-filters').addEventListener('click', event => {
    const button = event.target.closest('[data-vocab-filter]');
    if (!button) return;
    document.querySelectorAll('[data-vocab-filter]').forEach(item => item.classList.toggle('active', item === button));
    renderVocab(button.dataset.vocabFilter, document.querySelector('#vocab-search').value);
  });
  document.querySelector('#speech-rate').addEventListener('change', event => { progress.settings.rate = Number(event.target.value); saveProgress(); stopSpeech(); });
  document.querySelector('#romaji-toggle').addEventListener('change', event => setRomaji(event.target.checked));
  document.querySelector('#theme-toggle').addEventListener('change', event => setTheme(event.target.checked ? 'dark' : 'light'));
  document.querySelector('#repeat-audio').addEventListener('click', () => activeSpeechText && speak(activeSpeechText));
  document.querySelector('#stop-audio').addEventListener('click', stopSpeech);
  document.querySelector('#export-progress').addEventListener('click', exportProgress);
  document.querySelector('#import-progress').addEventListener('change', event => event.target.files[0] && importProgress(event.target.files[0]));
  document.querySelector('#reset-progress').addEventListener('click', () => {
    if (!confirm('Hapus semua progres belajar dari perangkat ini?')) return;
    progress = freshProgress(); saveProgress(); updateDashboard(); setTheme('light'); setRomaji(true); renderKana(); showToast('Progres lokal sudah dihapus.');
    document.dispatchEvent(new CustomEvent('konnichi:progress-reset'));
  });
  window.addEventListener('online', () => { document.querySelector('#offline-note').hidden = true; });
  window.addEventListener('offline', () => { document.querySelector('#offline-note').hidden = false; });
  if (!navigator.onLine) document.querySelector('#offline-note').hidden = false;
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Service worker tidak terdaftar', error));
  window.Konnichi = {
    get progress() { return progress; },
    modules: MODULES,
    saveProgress, updateDashboard, renderModuleNav, speak, speakSequence, stopSpeech, stopVideo, loadData, touchStudy, moduleDone, showToast
  };
  document.dispatchEvent(new CustomEvent('konnichi:ready'));
}
function navigateToInitialHash() {
  if (!location.hash) return;
  let target;
  try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); }
  catch (error) { return; }
  if (!target) return;
  const module = MODULES.find(item => item.section === target.id);
  if (module) {
    progress.lastModule = module.id;
    saveProgress();
    updateDashboard();
  }
  const root = document.documentElement;
  const previousScrollBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  target.scrollIntoView({ block: 'start' });
  root.style.scrollBehavior = previousScrollBehavior;
}
document.addEventListener('DOMContentLoaded', () => {
  Promise.all(['kana', 'phrases', 'vocab', 'kanji', 'grammar', 'videos'].map(loadData))
    .then(setup)
    .then(() => setTimeout(navigateToInitialHash, 0))
    .catch(error => { console.error(error); showToast(`Materi gagal dimuat: ${error.message}`); });
});
