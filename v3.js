'use strict';

(() => {
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const today = () => new Date().toISOString().slice(0, 10);
  const shiftDate = (date, days) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  const shuffle = values => {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  let api;
  let data = {};
  let traceItems = [];
  let traceIndex = 0;
  let traceContext = null;
  let traceDrawing = false;
  let traceHasInk = false;
  let traceLastPoint = null;
  let animeQuiz = null;
  let reviewQuiz = null;

  function progress() { return api.progress; }
  function save() { api.saveProgress(); api.updateDashboard(); }
  function kanaItems() { return data.kana.hiragana.flatMap(row => row.items); }

  function init() {
    if (window.__konnichiV3Initialized || !window.Konnichi) return;
    window.__konnichiV3Initialized = true;
    api = window.Konnichi;
    data.kaiwa_videos = { episodes: [] };
    Promise.all(['anime_quiz', 'book_lessons', 'vocab_themes', 'kana', 'vocab', 'phrases', 'grammar'].map(async name => {
      data[name] = await api.loadData(name);
    })).then(() => {
      renderBookLessons();
      renderVocabThemes();
      renderAnimePhrases();
      renderShadowing();
      buildSearchIndex();
      setupSearch();
      setupGuide();
      setupTrace();
      setupReview();
      setupAnimeQuiz();
      setupVideoFullscreen();
      api.loadData('kaiwa_videos').then(source => {
        data.kaiwa_videos = source;
        buildSearchIndex();
      }).catch(error => console.warn('Indeks pencarian Kaiwa tidak tersedia.', error));
    }).catch(error => api.showToast(`Materi tambahan gagal dimuat: ${error.message}`));
  }

  function renderBookLessons() {
    const host = document.querySelector('#adapted-lessons');
    if (!host) return;
    host.innerHTML = data.book_lessons.lessons.map((lesson, index) => `<details class="adapted-lesson" id="book-lesson-${index + 1}" ${index === 0 ? 'open' : ''}><summary><span>Pelajaran ${String(index + 1).padStart(2, '0')} · ${escapeHTML(lesson.title)}</span><span class="grammar-pattern jp">${escapeHTML(lesson.pattern)}</span></summary><p>${escapeHTML(lesson.explanation)}</p><div class="adapted-example-list">${lesson.examples.map(example => `<article><span class="jp">${escapeHTML(example[0])}</span><span class="romaji">${escapeHTML(example[1])}</span><span>${escapeHTML(example[2])}</span><button type="button" class="text-button" data-speak="${escapeHTML(example[0])}" aria-label="Dengarkan contoh">Dengarkan</button></article>`).join('')}</div><div class="dialogue"><strong>Dialog baru</strong>${lesson.dialogue.map(line => `<div class="dialogue-line"><span><span class="jp">${escapeHTML(line[0])}</span><br><span class="romaji">${escapeHTML(line[1])}</span> · ${escapeHTML(line[2])}</span><button class="speaker-button" type="button" data-speak="${escapeHTML(line[0])}" aria-label="Dengarkan dialog">Dengarkan</button></div>`).join('')}</div></details>`).join('');
  }

  function renderVocabThemes(term = '') {
    const host = document.querySelector('#vocab-themes');
    if (!host) return;
    const query = term.trim().toLocaleLowerCase('id');
    host.innerHTML = data.vocab_themes.themes.map(theme => {
      const matches = theme.words.map((word, index) => ({ word, index })).filter(item => !query || item.word.join(' ').toLocaleLowerCase('id').includes(query));
      if (!matches.length) return '';
      return `<details class="vocab-theme" ${query ? 'open' : ''}><summary>${escapeHTML(theme.title)} <span>${matches.length} kata</span></summary><div class="theme-word-grid">${matches.map(({ word, index }) => `<article class="theme-word" id="theme-${escapeHTML(theme.id)}-${index}"><div><span class="jp">${escapeHTML(word[0])}</span><span class="theme-reading jp">${escapeHTML(word[1])}</span><span class="romaji">${escapeHTML(word[2])}</span><span>${escapeHTML(word[3])}</span></div><button class="text-button theme-audio" type="button" data-speak="${escapeHTML(word[0])}" aria-label="Dengarkan ${escapeHTML(word[0])}">Dengarkan</button></article>`).join('')}</div></details>`;
    }).join('') || '<p class="loading-note">Tidak ada kosakata tema yang cocok.</p>';
  }

  function renderAnimePhrases() {
    const host = document.querySelector('#anime-phrase-list');
    if (!host) return;
    host.innerHTML = data.anime_quiz.phrases.map((phrase, index) => `<details class="anime-phrase" id="anime-phrase-${index + 1}"><summary><span class="jp">${escapeHTML(phrase.jp)}</span><span class="romaji">${escapeHTML(phrase.romaji)}</span><span class="safety-label">${escapeHTML(phrase.label)}</span></summary><div class="anime-phrase-body"><p class="anime-meaning">${escapeHTML(phrase.id)}</p><p>${escapeHTML(phrase.context)}</p><p><strong>Versi lebih sopan:</strong> <span class="jp">${escapeHTML(phrase.polite)}</span></p><p class="jp">${escapeHTML(phrase.example)}</p><p>${escapeHTML(phrase.exampleId)}</p><div class="phrase-actions"><button class="btn" type="button" data-speak="${escapeHTML(phrase.jp)}" aria-label="Dengarkan frasa ${escapeHTML(phrase.jp)}" aria-pressed="false"><span class="btn-icon" aria-hidden="true">♪</span><span class="btn-label">Dengarkan frasa</span></button><button class="btn" type="button" data-speak="${escapeHTML(phrase.dialogue.replace(/\n/g, ' '))}" aria-label="Dengarkan dialog orisinal" aria-pressed="false"><span class="btn-icon" aria-hidden="true">♪</span><span class="btn-label">Dengarkan dialog orisinal</span></button></div></div></details>`).join('');
  }

  function renderShadowing() {
    const host = document.querySelector('#shadowing-content');
    if (!host) return;
    const dialogues = data.phrases.dialogues.slice(0, 3);
    host.innerHTML = dialogues.map((dialogue, index) => `<article class="shadowing-item"><h4>${escapeHTML(dialogue.title)}</h4>${dialogue.lines.map(line => `<p><span class="jp">${escapeHTML(line.jp)}</span><br><span class="romaji">${escapeHTML(line.romaji)}</span> · ${escapeHTML(line.id)} <button class="text-button" type="button" data-speak="${escapeHTML(line.jp)}">Dengarkan</button></p>`).join('')}<button class="small-button" type="button" data-shadow-done="${index}">Sudah menirukan dialog ini</button></article>`).join('');
    host.addEventListener('click', event => {
      const button = event.target.closest('[data-shadow-done]');
      if (!button || button.disabled) return;
      button.disabled = true;
      button.textContent = 'Ditandai sudah dicoba';
      const current = progress();
      current.shadowingCount = (Number(current.shadowingCount) || 0) + 1;
      api.moduleDone('listening', 1);
      api.touchStudy();
      save();
    });
  }

  let searchIndex = [];
  function buildSearchIndex() {
    searchIndex = [];
    data.vocab.words.forEach(word => searchIndex.push({ terms: `${word.jp} ${word.reading} ${word.romaji} ${word.id}`, label: `${word.jp} · ${word.id}`, href: '#modul-6' }));
    data.vocab_themes.themes.forEach(theme => {
      searchIndex.push({ terms: theme.title, label: theme.title, href: '#vocab-themes' });
      theme.words.forEach((word, index) => searchIndex.push({ terms: word.join(' '), label: `${word[0]} · ${word[3]} (${theme.title})`, href: `#theme-${theme.id}-${index}` }));
    });
    data.phrases.phrases.forEach((phrase, index) => searchIndex.push({ terms: `${phrase.jp} ${phrase.reading} ${phrase.romaji} ${phrase.id}`, label: `${phrase.jp} · ${phrase.id}`, href: '#modul-5' }));
    data.anime_quiz.phrases.forEach((phrase, index) => searchIndex.push({ terms: `${phrase.jp} ${phrase.romaji} ${phrase.id} ${phrase.context}`, label: `${phrase.jp} · ${phrase.id}`, href: `#anime-phrase-${index + 1}` }));
    data.kaiwa_videos.episodes.filter(episode => episode.status === 'terverifikasi').forEach(episode => {
      searchIndex.push({ terms: `${episode.judul_anime} ${episode.judul_episode} ${episode.tema.join(' ')}`, label: `${episode.judul_anime} · ${episode.judul_episode}`, href: `#kaiwa-episode-${episode.id}` });
      episode.adegan.forEach(scene => scene.frasa.forEach(phrase => searchIndex.push({ terms: `${phrase.ja} ${phrase.furigana} ${phrase.romaji} ${phrase.arti_id} ${phrase.konteks_id}`, label: `${phrase.ja} · ${phrase.arti_id} (${scene.judul})`, href: `#kaiwa-phrase-${phrase.id}` })));
    });
    const allKanaCharacters = [
      ...data.kana.hiragana.flatMap(row => row.items),
      ...data.kana.katakana.flatMap(row => row.items),
      ...data.kana.voiced.hiragana, ...data.kana.voiced.katakana,
      ...data.kana.yoon.hiragana, ...data.kana.yoon.katakana
    ];
    const romajiMap = new Map(allKanaCharacters.map(item => [item.k, item.r]));
    const romanize = value => {
      const chars = Array.from(value || '');
      let result = '';
      for (let index = 0; index < chars.length; index += 1) {
        const char = chars[index];
        if (char === 'っ' || char === 'ッ') {
          result += (romajiMap.get(chars[index + 1]) || '')[0] || '';
          continue;
        }
        if (char === 'ー') {
          const lastIndex = result.length - 1;
          const macrons = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };
          result = result.slice(0, lastIndex) + (macrons[result[lastIndex]] || result[lastIndex] || '');
          continue;
        }
        const pair = char + (chars[index + 1] || '');
        if (romajiMap.has(pair)) {
          result += romajiMap.get(pair);
          index += 1;
        } else result += romajiMap.get(char) || char;
      }
      return result;
    };
    allKanaCharacters.forEach(item => searchIndex.push({
      terms: `${item.k} ${item.r} ${item.e} ${romanize(item.e)} ${item.m}`,
      label: item.e ? `${item.k} · ${item.r} (${item.e} · ${item.m})` : `${item.k} · ${item.r}`,
      href: '#modul-1'
    }));
    data.book_lessons.lessons.forEach((lesson, index) => searchIndex.push({ terms: `${lesson.title} ${lesson.pattern} ${lesson.explanation}`, label: `Pelajaran ${index + 1} · ${lesson.title}`, href: `#book-lesson-${index + 1}` }));
    data.grammar.chapters.forEach(chapter => searchIndex.push({ terms: `${chapter.title} ${chapter.pattern} ${chapter.explanation}`, label: `Tata bahasa · ${chapter.title}`, href: `#grammar-${chapter.chapter}` }));
  }

  function setupSearch() {
    const input = document.querySelector('#home-search');
    const results = document.querySelector('#home-search-results');
    results.addEventListener('click', event => {
      const link = event.target.closest('a[href^="#"]');
      const target = link && document.querySelector(link.getAttribute('href'));
      target?.closest('details')?.setAttribute('open', '');
    });
    const matchesQuery = (item, query) => query.split(/\s+/).filter(Boolean).every(token => {
      const terms = item.terms.toLocaleLowerCase('id');
      if (/[\u3040-\u30ff\u3400-\u9fff]/.test(token)) return terms.includes(token);
      const words = terms.split(/[^a-z0-9āīūō-]+/i).filter(Boolean);
      return words.some(word => word.startsWith(token));
    });
    input.addEventListener('input', () => {
      const query = input.value.trim().toLocaleLowerCase('id');
      const host = document.querySelector('#home-search-results');
      if (!query) { host.innerHTML = ''; return; }
      const matches = searchIndex.filter(item => matchesQuery(item, query)).slice(0, 8);
      host.innerHTML = matches.length ? `<p>${matches.length} hasil teratas</p><ul>${matches.map(item => `<li><a href="${item.href}">${escapeHTML(item.label)}</a></li>`).join('')}</ul>` : '<p>Tidak ada hasil. Coba kata Jepang, romaji, atau arti Indonesia.</p>';
    });
    document.querySelector('#vocab-search').addEventListener('input', event => renderVocabThemes(event.target.value));
  }

  function setupGuide() {
    const current = progress();
    document.querySelectorAll('[data-guide-day]').forEach(input => {
      input.checked = Boolean(current.guideChecklist?.[input.dataset.guideDay]);
      input.addEventListener('change', () => {
        const current = progress();
        current.guideChecklist = current.guideChecklist || {};
        current.guideChecklist[input.dataset.guideDay] = input.checked;
        save();
      });
    });
    const form = document.querySelector('#diagnostic-form');
    const refreshGuide = () => {
      form.reset();
      const saved = progress();
      document.querySelectorAll('[data-guide-day]').forEach(input => { input.checked = Boolean(saved.guideChecklist?.[input.dataset.guideDay]); });
      if (saved.guideDiagnostic) {
        for (const [name, value] of Object.entries(saved.guideDiagnostic)) {
          const control = form.elements.namedItem(name);
          if (control) control.value = String(value);
        }
      }
      const route = { basics: ['Bangun dari bunyi', '#modul-1'], conversation: ['Belajar untuk dipakai', '#modul-5'], exam: ['Ulangi sedikit demi sedikit', '#modul-8'] }[saved.guidePath];
      document.querySelector('#diagnostic-result').innerHTML = route ? `<p><strong>Jalur pilihanmu: ${route[0]}.</strong> Kamu bisa mengubahnya dengan menjawab ulang diagnosis.</p><a class="button button-secondary" href="${route[1]}">Buka jalur ini →</a>` : '';
    };
    document.addEventListener('konnichi:progress-imported', refreshGuide);
    document.addEventListener('konnichi:progress-reset', refreshGuide);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const answers = new FormData(form);
      const goal = answers.get('goal');
      const minutes = Number(answers.get('minutes')) || 5;
      const level = answers.get('level');
      const path = goal === 'exam' ? 'exam' : goal === 'conversation' ? 'conversation' : 'basics';
      const names = { basics: 'Bangun dari bunyi', conversation: 'Belajar untuk dipakai', exam: 'Ulangi sedikit demi sedikit' };
      const destinations = { basics: '#modul-1', conversation: '#modul-5', exam: '#modul-8' };
      const buttonLabels = { basics: 'Mulai dari Hiragana', conversation: 'Mulai dari ungkapan', exam: 'Lanjut jalur ujian' };
      const progressState = progress();
      progressState.guidePath = path;
      progressState.guideDiagnostic = { goal, minutes, level };
      save();
      document.querySelector('#diagnostic-result').innerHTML = `<p><strong>Rekomendasi: ${names[path]}.</strong> Mulai dengan ${minutes} menit sehari; ${level === 'zero' ? 'awali dari pengenalan Hiragana.' : 'gunakan materi dasar sebagai review, lalu lanjutkan bertahap.'}</p><a class="button button-secondary" href="${destinations[path]}">Buka jalur ini →</a>`;
      document.querySelector('#continue-button').href = destinations[path];
      document.querySelector('#continue-label').textContent = buttonLabels[path];
    });
    refreshGuide();
  }

  function setupTrace() {
    traceItems = kanaItems();
    const panel = document.querySelector('#kana-trace');
    const canvas = document.querySelector('#trace-canvas');
    traceContext = canvas.getContext('2d');
    const drawGuide = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * ratio);
      canvas.height = Math.round(rect.height * ratio);
      traceContext.setTransform(ratio, 0, 0, ratio, 0, 0);
      traceContext.clearRect(0, 0, rect.width, rect.height);
      traceHasInk = false;
      traceContext.textAlign = 'center';
      traceContext.textBaseline = 'middle';
      traceContext.font = `${Math.min(rect.height * 0.72, rect.width * 0.55)}px "Noto Sans JP", sans-serif`;
      traceContext.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#dedfdd';
      traceContext.globalAlpha = 0.76;
      traceContext.fillText(traceItems[traceIndex].k, rect.width / 2, rect.height / 2);
      traceContext.globalAlpha = 1;
      traceContext.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--shu-iro').trim() || '#ED514E';
      traceContext.lineWidth = 5;
      traceContext.lineCap = 'round';
      traceContext.lineJoin = 'round';
    };
    const renderTrace = () => {
      const item = traceItems[traceIndex];
      document.querySelector('#trace-character').textContent = item.k;
      document.querySelector('#trace-romaji').textContent = item.r;
      document.querySelector('#trace-counter').textContent = `Huruf ${traceIndex + 1} dari ${traceItems.length} · ikuti bentuk pudar dengan jari atau mouse.`;
      drawGuide();
    };
    document.querySelector('#open-trace').addEventListener('click', () => { panel.hidden = false; renderTrace(); panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
    document.querySelector('#close-trace').addEventListener('click', () => { panel.hidden = true; });
    document.querySelector('#trace-clear').addEventListener('click', drawGuide);
    document.querySelector('#trace-previous').addEventListener('click', () => { traceIndex = (traceIndex + traceItems.length - 1) % traceItems.length; renderTrace(); });
    document.querySelector('#trace-next').addEventListener('click', () => {
      if (!traceHasInk) { api.showToast('Gambarkan satu goresan di atas huruf pudar terlebih dahulu.'); return; }
      const item = traceItems[traceIndex];
      const current = progress();
      const record = current.learnedKana[item.k] || { correct: 0, wrong: 0, last: '' };
      record.last = today();
      record.nextReview = today();
      current.learnedKana[item.k] = record;
      current.moduleProgress.hiragana = kanaItems().filter(kana => current.learnedKana[kana.k]).length;
      current.lastModule = 1;
      api.touchStudy();
      save();
      traceIndex = (traceIndex + 1) % traceItems.length;
      renderTrace();
      api.showToast(`${item.k} ditandai sudah dicoba.`);
    });
    const point = event => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    canvas.addEventListener('pointerdown', event => {
      event.preventDefault();
      traceDrawing = true;
      traceLastPoint = point(event);
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!traceDrawing || !traceLastPoint) return;
      const next = point(event);
      traceContext.beginPath();
      traceContext.moveTo(traceLastPoint.x, traceLastPoint.y);
      traceContext.lineTo(next.x, next.y);
      traceContext.stroke();
      traceHasInk = true;
      traceLastPoint = next;
    });
    const stopTrace = () => { traceDrawing = false; traceLastPoint = null; };
    canvas.addEventListener('pointerup', stopTrace);
    canvas.addEventListener('pointercancel', stopTrace);
    window.addEventListener('resize', () => { if (!panel.hidden) drawGuide(); });
  }

  function getDueKana() {
    const current = progress();
    const currentDate = today();
    return kanaItems().filter(item => {
      const record = current.learnedKana[item.k];
      if (!record) return false;
      return !record.nextReview || record.nextReview <= currentDate;
    });
  }

  function setupReview() {
    const host = document.querySelector('#review-panel');
    const summary = document.querySelector('#review-summary');
    const start = document.querySelector('#start-review');
    const mount = document.createElement('div');
    mount.id = 'review-quiz-mount';
    mount.className = 'review-quiz-mount';
    host.append(mount);
    const update = () => {
      const due = getDueKana();
      summary.textContent = due.length ? `${due.length} huruf siap diulas.` : 'Belum ada huruf yang jatuh tempo. Pelajari atau trace beberapa Hiragana dulu.';
      start.disabled = due.length === 0;
    };
    const render = () => {
      if (!reviewQuiz) return;
      const item = reviewQuiz.items[reviewQuiz.index];
      const options = shuffle([...new Set([item.r, ...shuffle(kanaItems().map(kana => kana.r).filter(value => value !== item.r)).slice(0, 3)])]);
      mount.innerHTML = `<article class="review-question"><p>Huruf ${reviewQuiz.index + 1} dari ${reviewQuiz.items.length}</p><strong class="jp">${escapeHTML(item.k)}</strong><div class="review-options">${options.map(option => `<button type="button" class="small-button" data-review-answer="${escapeHTML(option)}">${escapeHTML(option)}</button>`).join('')}</div><p id="review-feedback" role="status">Pilih romaji, lalu tekan Periksa.</p><button class="button button-primary" type="button" id="review-check">Periksa</button></article>`;
      mount.querySelectorAll('[data-review-answer]').forEach(button => button.addEventListener('click', () => {
        if (reviewQuiz.checked) return;
        reviewQuiz.selected = button.dataset.reviewAnswer;
        mount.querySelectorAll('[data-review-answer]').forEach(option => option.classList.toggle('active', option === button));
      }));
      mount.querySelector('#review-check').addEventListener('click', check);
    };
    const check = () => {
      if (!reviewQuiz) return;
      if (reviewQuiz.checked) {
        if (reviewQuiz.index + 1 >= reviewQuiz.items.length) {
          mount.innerHTML = `<p>Review selesai: ${reviewQuiz.correct} dari ${reviewQuiz.items.length} tepat.</p><button class="button button-secondary" type="button" id="review-again">Perbarui daftar</button>`;
          mount.querySelector('#review-again').addEventListener('click', () => { reviewQuiz = null; update(); mount.innerHTML = ''; });
          update();
          return;
        }
        reviewQuiz.index += 1;
        reviewQuiz.selected = '';
        reviewQuiz.checked = false;
        render();
        return;
      }
      if (!reviewQuiz.selected) { api.showToast('Pilih romaji terlebih dahulu.'); return; }
      const item = reviewQuiz.items[reviewQuiz.index];
      const isCorrect = reviewQuiz.selected === item.r;
      const current = progress();
      const record = current.learnedKana[item.k] || { correct: 0, wrong: 0, last: '' };
      if (isCorrect) {
        api.touchStudy();
        record.correct = (Number(record.correct) || 0) + 1;
        record.interval = Math.min((Number(record.interval) || 0) + 1, 4);
        record.nextReview = shiftDate(today(), [1, 3, 7, 14][record.interval - 1]);
        reviewQuiz.correct += 1;
        current.correctAnswers = (Number(current.correctAnswers) || 0) + 1;
        current.xpToday = (Number(current.xpToday) || 0) + 5;
      } else {
        record.wrong = (Number(record.wrong) || 0) + 1;
        record.interval = 0;
        record.nextReview = today();
        if (!reviewQuiz.retried.has(item.k)) {
          reviewQuiz.retried.add(item.k);
          reviewQuiz.items.push(item);
        }
      }
      record.last = today();
      current.learnedKana[item.k] = record;
      reviewQuiz.checked = true;
      const feedback = mount.querySelector('#review-feedback');
      feedback.textContent = `${isCorrect ? 'Tepat.' : 'Belum tepat.'} ${item.k} dibaca ${item.r}. ${isCorrect ? `Ulas lagi ${record.nextReview}.` : 'Huruf ini akan muncul lagi dalam sesi ini.'}`;
      mount.querySelectorAll('[data-review-answer]').forEach(button => {
        button.disabled = true;
        if (button.dataset.reviewAnswer === item.r) button.classList.add('correct');
        else if (button.dataset.reviewAnswer === reviewQuiz.selected) button.classList.add('incorrect');
      });
      mount.querySelector('#review-check').textContent = reviewQuiz.index + 1 >= reviewQuiz.items.length ? 'Selesai' : 'Lanjut';
      save();
      update();
    };
    start.addEventListener('click', () => {
      const due = shuffle(getDueKana()).slice(0, 10);
      if (!due.length) { update(); return; }
      reviewQuiz = { items: due, index: 0, selected: '', checked: false, correct: 0, retried: new Set() };
      render();
      mount.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    document.addEventListener('konnichi:progress-reset', () => { reviewQuiz = null; mount.innerHTML = ''; update(); });
    document.addEventListener('konnichi:progress-imported', () => { reviewQuiz = null; mount.innerHTML = ''; update(); });
    update();
  }

  function setupAnimeQuiz() {
    const host = document.querySelector('#anime-quiz-mount');
    document.querySelectorAll('[data-anime-mode]').forEach(button => button.addEventListener('click', () => {
      document.querySelectorAll('[data-anime-mode]').forEach(item => item.classList.toggle('active', item === button));
      const mode = button.dataset.animeMode;
      animeQuiz = { mode, items: shuffle(data.anime_quiz.phrases).slice(0, 5), index: 0, selected: '', checked: false, correct: 0 };
      renderAnimeQuestion();
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
    host.addEventListener('click', event => {
      const option = event.target.closest('[data-anime-answer]');
      if (option && animeQuiz && !animeQuiz.checked) {
        animeQuiz.selected = option.dataset.animeAnswer;
        host.querySelectorAll('[data-anime-answer]').forEach(button => button.classList.toggle('selected', button === option));
      }
      if (event.target.closest('#anime-check')) checkAnimeAnswer();
      if (event.target.closest('#anime-next')) {
        if (animeQuiz.index + 1 >= animeQuiz.items.length) finishAnimeQuiz();
        else { animeQuiz.index += 1; animeQuiz.selected = ''; animeQuiz.checked = false; renderAnimeQuestion(); }
      }
    });
  }

  function renderAnimeQuestion() {
    const host = document.querySelector('#anime-quiz-mount');
    const question = animeQuiz.items[animeQuiz.index];
    const distractors = shuffle(data.anime_quiz.phrases.filter(item => item.jp !== question.jp)).slice(0, 3);
    const optionItems = shuffle([question, ...distractors]);
    animeQuiz.answer = animeQuiz.mode === 'context' ? question.jp : question.id;
    animeQuiz.options = animeQuiz.mode === 'context' ? optionItems.map(item => item.jp) : shuffle([question.id, ...distractors.map(item => item.id)]);
    const prompt = animeQuiz.mode === 'listen'
      ? `<p>Dengarkan frasa, lalu pilih artinya.</p><button type="button" class="button button-secondary" data-speak="${escapeHTML(question.jp)}">Dengarkan frasa</button>`
      : animeQuiz.mode === 'dialog'
        ? `<p>Baca atau dengarkan dialog singkat ini, lalu pilih arti ungkapan yang menjadi fokus.</p><p class="anime-dialog-prompt jp">${escapeHTML(question.dialogue).replace(escapeHTML(question.jp), `<strong>${escapeHTML(question.jp)}</strong>`)}</p><button type="button" class="button button-secondary" data-speak="${escapeHTML(question.dialogue.replace(/\n/g, ' '))}">Dengarkan dialog</button>`
        : `<p class="anime-context-prompt">${escapeHTML(question.context)}</p><p>Pilih frasa Jepang yang sesuai.</p>`;
    host.innerHTML = `<article class="anime-question"><p>Soal ${animeQuiz.index + 1} dari ${animeQuiz.items.length}</p>${prompt}<div class="anime-answer-options">${animeQuiz.options.map(option => `<button type="button" data-anime-answer="${escapeHTML(option)}">${escapeHTML(option)}</button>`).join('')}</div><p class="anime-feedback" id="anime-feedback" role="status">Pilih jawaban, lalu periksa.</p><div class="anime-question-actions"><button class="button button-primary" type="button" id="anime-check">Periksa</button></div></article>`;
  }

  function checkAnimeAnswer() {
    if (!animeQuiz) return;
    if (animeQuiz.checked) return;
    if (!animeQuiz.selected) { api.showToast('Pilih jawaban terlebih dahulu.'); return; }
    const question = animeQuiz.items[animeQuiz.index];
    const correctAnswer = animeQuiz.answer;
    const isCorrect = animeQuiz.selected === correctAnswer;
    animeQuiz.checked = true;
    if (isCorrect) {
      api.touchStudy();
      animeQuiz.correct += 1;
      const current = progress();
      current.correctAnswers = (Number(current.correctAnswers) || 0) + 1;
      current.xpToday = (Number(current.xpToday) || 0) + 5;
    }
    const answerLabel = animeQuiz.mode === 'context' ? `${question.jp} — ${question.id}` : question.id;
    document.querySelector('#anime-feedback').innerHTML = `${isCorrect ? 'Tepat.' : `Belum tepat. Jawaban: ${escapeHTML(answerLabel)}.`} ${escapeHTML(question.context)}<br><strong>Versi lebih sopan:</strong> <span class="jp">${escapeHTML(question.polite)}</span>`;
    document.querySelectorAll('[data-anime-answer]').forEach(button => {
      button.disabled = true;
      if (button.dataset.animeAnswer === correctAnswer) button.classList.add('correct');
      else if (button.dataset.animeAnswer === animeQuiz.selected) button.classList.add('incorrect');
    });
    document.querySelector('#anime-check').outerHTML = '<button class="button button-secondary" type="button" id="anime-next">Lanjut</button>';
    save();
  }

  function finishAnimeQuiz() {
    const score = animeQuiz.correct;
    const total = animeQuiz.items.length;
    document.querySelector('#anime-quiz-mount').innerHTML = `<p>Latihan selesai: ${score} dari ${total} tepat. Tidak ada perpindahan otomatis antarsoal.</p><button class="button button-secondary" type="button" id="anime-restart">Coba mode ini lagi</button>`;
    document.querySelector('#anime-restart').addEventListener('click', () => {
      const active = document.querySelector('[data-anime-mode].active');
      active?.click();
    });
    api.moduleDone('anime', total);
    animeQuiz = null;
  }

  function setupVideoFullscreen() {
    document.addEventListener('click', async event => {
      const button = event.target.closest('[data-video-fullscreen]');
      if (!button) return;
      const card = button.closest('.video-card');
      const shell = card?.querySelector('.video-player-shell');
      if (!shell) { api.showToast('Putar video terlebih dahulu untuk membuka layar penuh.'); return; }
      const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isIOS) {
        let hint = card.querySelector('.video-fullscreen-hint');
        if (!hint) { hint = document.createElement('p'); hint.className = 'video-fullscreen-hint'; hint.setAttribute('role', 'status'); card.querySelector('.video-info').append(hint); }
        hint.textContent = 'Di iPhone, ketuk tombol ⛶ di dalam video untuk layar penuh.';
        return;
      }
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (shell.requestFullscreen) await shell.requestFullscreen();
        else if (shell.webkitRequestFullscreen) shell.webkitRequestFullscreen();
        else api.showToast('Browser ini tidak menyediakan layar penuh untuk video. Gunakan kontrol di dalam pemutar.');
      } catch (error) {
        api.showToast('Layar penuh ditolak oleh browser. Gunakan tombol ⛶ di dalam pemutar.');
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const activeCard = document.fullscreenElement?.closest('.video-card');
      document.querySelectorAll('[data-video-fullscreen]').forEach(button => {
        button.textContent = activeCard && button.closest('.video-card') === activeCard ? 'Keluar layar penuh' : 'Layar penuh';
      });
    });
  }

  document.addEventListener('konnichi:ready', init, { once: true });
  if (window.Konnichi) init();
})();
