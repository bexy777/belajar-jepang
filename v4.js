'use strict';

(() => {
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const shuffle = values => {
    const copy = [...values];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  };
  const dateInWIB = (date = new Date()) => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  };
  const shiftDate = (stamp, amount) => {
    const date = new Date(`${stamp}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  };
  let api;
  let episodes = [];
  let currentEpisodeId = '';
  let selectedDate = dateInWIB();
  let quizState = null;
  let playerTimer = null;
  let playerObserver = null;

  function progress() {
    const current = api.progress;
    if (!current.kaiwa || typeof current.kaiwa !== 'object') current.kaiwa = {};
    if (!current.kaiwaHistory || typeof current.kaiwaHistory !== 'object') current.kaiwaHistory = {};
    return current;
  }

  function episodeProgress(id) {
    const current = progress();
    if (!current.kaiwa[id] || typeof current.kaiwa[id] !== 'object') current.kaiwa[id] = {};
    const record = current.kaiwa[id];
    if (!Array.isArray(record.phrasesLearned)) record.phrasesLearned = [];
    if (!Number.isFinite(Number(record.bestScore))) record.bestScore = 0;
    if (typeof record.lastOpened !== 'string') record.lastOpened = '';
    return record;
  }

  function save() { api.saveProgress(); api.updateDashboard(); }
  function findEpisode(id) { return episodes.find(episode => episode.id === id); }
  function phraseCount(episode) { return episode.phrases.length; }
  function wibDateOffset(amount = 0) { return shiftDate(dateInWIB(), amount); }
  function dailyIndex(stamp) {
    const hash = Array.from(stamp).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 17);
    return hash % episodes.length;
  }
  function dailyEpisode(stamp) { return episodes.length ? episodes[dailyIndex(stamp)] : null; }
  function storeHistory(stamp, episode) {
    const current = progress();
    current.kaiwaHistory[stamp] = episode.id;
    Object.keys(current.kaiwaHistory).sort().slice(0, -30).forEach(key => delete current.kaiwaHistory[key]);
    save();
  }
  function buildSection() {
    const section = document.querySelector('#modul-13');
    section.innerHTML = `<div class="section-heading"><p class="eyebrow">MODUL 13 · LISTENING KONTEKSTUAL</p><h2 id="heading-13">Kaiwa dari Video</h2><p>Rotasi harian memilih satu video dari bank kurasi berdasarkan tanggal WIB. Pilihan harian berganti menurut tanggal, bukan berarti video baru terbit hari ini.</p></div><p class="kaiwa-disclosure">Modul ini tidak memakai TikTok. Semua video memakai pemutar resmi YouTube dan tetap di-host oleh YouTube. Tidak ada autoplay; video dimuat setelah tombol ditekan.</p><p class="kaiwa-bank-count" id="kaiwa-bank-count"></p><div class="kaiwa-daily-actions"><button class="button button-secondary" type="button" data-kaiwa-date-step="-1" aria-label="Hari sebelumnya">← Kemarin</button><button class="button button-secondary" type="button" data-kaiwa-today>Hari ini</button><button class="button button-secondary" type="button" data-kaiwa-date-step="1" aria-label="Hari berikutnya">Besok →</button><button class="button button-primary" type="button" data-kaiwa-random>Pilih acak</button><p id="kaiwa-daily-caption" role="status" aria-live="polite"></p></div><details class="kaiwa-history"><summary>Riwayat rotasi 7 hari</summary><div id="kaiwa-history-list"></div></details><div class="kaiwa-picker-controls"><label class="search-field kaiwa-search"><span class="sr-only">Cari video atau frasa</span><span class="search-icon" aria-hidden="true"></span><input id="kaiwa-search" type="search" placeholder="Cari judul, channel, topik, atau frasa…" autocomplete="off"></label><label class="kaiwa-filter">Tema<select id="kaiwa-filter-theme"><option value="">Semua tema</option><option value="percakapan">Percakapan</option><option value="keseharian">Keseharian</option><option value="perjalanan">Perjalanan</option><option value="belajar">Belajar</option><option value="anime">Anime</option></select></label><label class="kaiwa-unopened"><input id="kaiwa-filter-unopened" type="checkbox"> Belum dibuka</label></div><div class="kaiwa-catalog" id="kaiwa-catalog"></div><div class="kaiwa-episode-content" id="kaiwa-episode-content"><p>Pilih video untuk melihat atribusi sumber, frasa orisinal, dan latihan.</p></div>`;
  }

  function renderHistory() {
    const host = document.querySelector('#kaiwa-history-list');
    if (!host) return;
    const today = dateInWIB();
    const stamps = Array.from({ length: 7 }, (_, index) => shiftDate(today, index - 6));
    host.innerHTML = `<ol>${stamps.map(stamp => {
      const episode = dailyEpisode(stamp);
      return `<li><button class="text-button" type="button" data-kaiwa-history-date="${stamp}">${stamp} · ${escapeHTML(episode?.title || 'Belum tersedia')}</button></li>`;
    }).join('')}</ol>`;
  }

  function renderCatalog() {
    const host = document.querySelector('#kaiwa-catalog');
    if (!host) return;
    const search = document.querySelector('#kaiwa-search').value.trim().toLocaleLowerCase('id');
    const theme = document.querySelector('#kaiwa-filter-theme').value;
    const unopenedOnly = document.querySelector('#kaiwa-filter-unopened').checked;
    const current = progress();
    const filtered = episodes.filter(episode => {
      if (theme && !episode.tags.includes(theme)) return false;
      if (unopenedOnly && current.kaiwa[episode.id]?.lastOpened) return false;
      const text = [episode.title, episode.channel, episode.level, episode.note, ...episode.tags, ...episode.phrases.flatMap(phrase => [phrase.ja, phrase.romaji, phrase.meaning, phrase.context])].join(' ').toLocaleLowerCase('id');
      return !search || text.includes(search);
    });
    host.innerHTML = filtered.map(episode => {
      const state = episodeProgress(episode.id);
      return `<article class="kaiwa-episode-card"><div class="kaiwa-episode-card-body"><p class="eyebrow">${escapeHTML(episode.level)} · ${escapeHTML(episode.tags.join(' · '))}</p><h3>${escapeHTML(episode.title)}</h3><p>${escapeHTML(episode.duration)} · ${phraseCount(episode)} frasa orisinal</p><p class="kaiwa-creator-small">Channel: ${escapeHTML(episode.channel)}</p><p class="kaiwa-source-note">${escapeHTML(episode.note)}</p><p class="kaiwa-source-note"><a href="https://www.youtube.com/watch?v=${escapeHTML(episode.youtubeId)}" target="_blank" rel="noopener noreferrer">Sumber asli YouTube ↗</a> · Embed resmi, tidak di-host ulang.</p><p class="kaiwa-progress-label">${state.lastOpened ? 'Pernah dibuka' : 'Belum dibuka'} · skor terbaik ${state.bestScore || 0}/3</p><button class="button button-secondary" type="button" data-kaiwa-open="${escapeHTML(episode.id)}">Buka video & materi</button></div></article>`;
    }).join('') || '<p class="loading-note">Tidak ada video yang cocok dengan filter.</p>';
  }

  function phraseCard(phrase) {
    const state = episodeProgress(currentEpisodeId);
    const learned = state.phrasesLearned.includes(phrase.id);
    return `<details class="anime-phrase kaiwa-phrase"><summary><span class="jp"><ruby>${escapeHTML(phrase.ja)}<rt>${escapeHTML(phrase.furigana)}</rt></ruby></span><span class="romaji">${escapeHTML(phrase.romaji)}</span><span class="safety-label">◎ frasa orisinal</span></summary><div class="anime-phrase-body"><p class="anime-meaning">${escapeHTML(phrase.meaning)}</p><p>${escapeHTML(phrase.context)}</p><p><strong>Versi lebih sopan:</strong> <span class="jp">${escapeHTML(phrase.polite)}</span></p><p class="kaiwa-source-note">Contoh ditulis untuk latihan; bukan kutipan atau transkrip video.</p><div class="phrase-actions"><button class="btn" type="button" data-speak="${escapeHTML(phrase.ja)}" aria-label="Dengarkan frasa ${escapeHTML(phrase.ja)}"><span class="btn-icon" aria-hidden="true">♪</span><span class="btn-label">Dengarkan frasa</span></button><button class="btn ${learned ? 'is-learned' : ''}" type="button" data-kaiwa-phrase="${escapeHTML(phrase.id)}" aria-pressed="${learned}"><span class="btn-icon" aria-hidden="true">${learned ? '✓' : '+'}</span><span class="btn-label">${learned ? 'Sudah dipelajari' : 'Tandai dipelajari'}</span></button></div></div></details>`;
  }

  function facadeMarkup(episode) {
    return `<button class="youtube-facade" type="button" data-kaiwa-load-video="${escapeHTML(episode.id)}" aria-label="Muat video YouTube: ${escapeHTML(episode.title)}"><span class="youtube-play-mark" aria-hidden="true">▶</span><span><strong>Muat video dari YouTube</strong><small>Video hanya dimuat setelah tombol ini ditekan. Player tidak autoplay.</small></span></button>`;
  }

  function renderEpisode(episode, dailyStamp = '') {
    stopPlayer(false);
    currentEpisodeId = episode.id;
    const record = episodeProgress(episode.id);
    record.lastOpened = new Date().toISOString();
    if (dailyStamp) storeHistory(dailyStamp, episode);
    const host = document.querySelector('#kaiwa-episode-content');
    host.innerHTML = `<div class="kaiwa-detail-head"><div><p class="eyebrow">${escapeHTML(episode.level)} · ${escapeHTML(episode.duration)}</p><h3>${escapeHTML(episode.title)}</h3><p>${escapeHTML(episode.note)}</p></div><button class="text-button" type="button" data-kaiwa-close>Kembali ke katalog</button></div><div class="kaiwa-layout"><div class="kaiwa-media-column"><div class="kaiwa-player-region" id="kaiwa-player-region"><div class="youtube-player-frame" id="kaiwa-player-frame">${facadeMarkup(episode)}</div><div class="youtube-fallback-slot" id="kaiwa-fallback-slot"></div><p class="kaiwa-player-status" id="kaiwa-player-status" role="status" aria-live="polite">Tekan tombol muat, lalu gunakan kontrol YouTube untuk memulai video.</p><div class="kaiwa-player-actions"><button class="button button-secondary" type="button" data-kaiwa-toggle-video="hide">Sembunyikan video</button><a href="https://www.youtube.com/watch?v=${escapeHTML(episode.youtubeId)}" target="_blank" rel="noopener noreferrer">Buka sumber asli di YouTube ↗</a></div></div><div class="kaiwa-hidden-note" id="kaiwa-hidden-note" hidden><p>Video disembunyikan dan player dihentikan.</p><button class="button button-secondary" type="button" data-kaiwa-toggle-video="show">Tampilkan video</button></div><div class="kaiwa-video-meta"><p><strong>Atribusi lengkap</strong></p><p>Channel: ${escapeHTML(episode.channel)}</p><p>Judul persis: ${escapeHTML(episode.title)}</p><p><a href="https://www.youtube.com/watch?v=${escapeHTML(episode.youtubeId)}" target="_blank" rel="noopener noreferrer">Tautan YouTube asli ↗</a></p><p>Embed resmi YouTube (youtube-nocookie.com); video tidak di-host ulang oleh Konnichi.</p><p>${escapeHTML(episode.note)}</p></div></div><aside class="kaiwa-howto"><h4>Belajar dengan sumber ini</h4><ol><li>Dengarkan bagian yang kamu pahami; video tidak wajib untuk belajar.</li><li>Pelajari contoh frasa orisinal di bawah dan dengarkan TTS Jepang.</li><li>Kerjakan latihan tanpa kutipan atau transkrip video.</li></ol><p>Isi audio tidak diverifikasi dengan mendengarkan saat kurasi; jangan anggap kartu sebagai dialog dari video.</p></aside></div><section class="kaiwa-phrases"><h4>Frasa umum dan contoh orisinal</h4><div class="kaiwa-phrase-list">${episode.phrases.map(phraseCard).join('')}</div></section><section class="kaiwa-quiz-section"><h4>Latihan tiga cara</h4><p>Soal latihan dibuat khusus untuk Konnichi dan tidak mengutip video.</p><div class="toggle-group kaiwa-quiz-modes" role="group" aria-label="Mode latihan video"><button class="segmented active" type="button" data-kaiwa-mode="listening">Dengar, pilih arti</button><button class="segmented" type="button" data-kaiwa-mode="scenes">Pilih konteks</button><button class="segmented" type="button" data-kaiwa-mode="dialogues">Susun contoh</button></div><div class="kaiwa-quiz-mount" id="kaiwa-quiz-mount"><p>Pilih mode untuk mulai.</p></div></section>`;
    quizState = null;
    renderCatalog();
    save();
    watchPlayerArea();
  }

  function renderDailyCaption() {
    const episode = dailyEpisode(selectedDate);
    if (!episode) return;
    const today = dateInWIB();
    document.querySelector('#kaiwa-daily-caption').textContent = `Pilihan bank untuk ${selectedDate} (WIB): ${episode.title}. ${selectedDate === today ? 'Rotasi harian, bukan video yang baru terbit hari ini.' : ''}`;
    document.querySelectorAll('[data-kaiwa-date-step]').forEach(button => {
      const next = shiftDate(selectedDate, Number(button.dataset.kaiwaDateStep));
      const distance = Math.round((new Date(`${next}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000);
      button.disabled = Math.abs(distance) > 7;
    });
  }

  function openDaily(stamp = dateInWIB()) {
    selectedDate = stamp;
    const episode = dailyEpisode(stamp);
    renderDailyCaption();
    renderHistory();
    if (episode) {
      renderEpisode(episode, stamp);
      document.querySelector('#kaiwa-episode-content').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderQuiz() {
    const host = document.querySelector('#kaiwa-quiz-mount');
    const episode = findEpisode(currentEpisodeId);
    if (!host || !quizState || !episode) return;
    const question = quizState.questions[quizState.index];
    const options = shuffle(question.options);
    quizState.renderedOptions = options;
    host.innerHTML = `<article class="kaiwa-question"><p class="eyebrow">SOAL ${quizState.index + 1} DARI ${quizState.questions.length}</p><p>${escapeHTML(question.prompt)}</p>${question.speak ? `<button class="button button-secondary" type="button" data-speak="${escapeHTML(question.speak)}">Dengarkan</button>` : ''}<div class="anime-answer-options">${options.map((option, index) => `<button class="kaiwa-answer" type="button" data-kaiwa-answer="${index}">${escapeHTML(option)}</button>`).join('')}</div><p class="kaiwa-question-feedback" role="status" aria-live="polite">Pilih jawaban, lalu periksa.</p><div class="kaiwa-question-actions"><button class="button button-primary" type="button" data-kaiwa-check>Periksa</button><button class="button button-secondary" type="button" data-kaiwa-next hidden>${quizState.index + 1 === quizState.questions.length ? 'Selesai' : 'Lanjut'}</button></div></article>`;
  }

  function startQuiz(mode) {
    const episode = findEpisode(currentEpisodeId);
    if (!episode) return;
    const phrases = episode.phrases;
    const generated = mode === 'listening'
      ? phrases.map((phrase, index) => ({ prompt: 'Dengarkan frasa lalu pilih maknanya.', options: shuffle([phrase.meaning, ...phrases.filter(item => item.id !== phrase.id).map(item => item.meaning)]).slice(0, 4), answer: phrase.meaning, speak: phrase.ja, explanation: `${phrase.ja} berarti “${phrase.meaning}”.` }))
      : mode === 'scenes'
        ? phrases.map(phrase => ({ prompt: `${phrase.context} Pilih ungkapan yang paling sesuai.`, options: shuffle([phrase.ja, ...phrases.filter(item => item.id !== phrase.id).map(item => item.ja)]).slice(0, 4), answer: phrase.ja, explanation: `${phrase.ja} — ${phrase.meaning}.` }))
        : phrases.map(phrase => ({ prompt: `Pilih ungkapan sopan yang sepadan dengan: ${phrase.ja}`, options: shuffle([phrase.polite, ...phrases.filter(item => item.id !== phrase.id).map(item => item.polite)]).slice(0, 4), answer: phrase.polite, explanation: `Bentuk lebih sopan: ${phrase.polite}.` }));
    quizState = { mode, questions: generated, index: 0, selected: '', checked: false, correct: 0, results: [] };
    document.querySelectorAll('[data-kaiwa-mode]').forEach(button => button.classList.toggle('active', button.dataset.kaiwaMode === mode));
    renderQuiz();
  }

  function checkQuiz() {
    if (!quizState || quizState.checked) return;
    if (!quizState.selected) { api.showToast('Pilih jawaban terlebih dahulu.'); return; }
    const question = quizState.questions[quizState.index];
    const selected = quizState.renderedOptions[Number(quizState.selected)];
    const correct = selected === question.answer;
    quizState.checked = true;
    if (correct) quizState.correct += 1;
    quizState.results.push({ correct, selected, answer: question.answer, explanation: question.explanation });
    const host = document.querySelector('#kaiwa-quiz-mount');
    host.querySelector('.kaiwa-question-feedback').textContent = `${correct ? 'Tepat.' : `Belum tepat. Jawaban: ${question.answer}.`} ${question.explanation}`;
    host.querySelectorAll('.kaiwa-answer').forEach(button => {
      const answer = quizState.renderedOptions[Number(button.dataset.kaiwaAnswer)];
      button.disabled = true;
      button.classList.toggle('correct', answer === question.answer);
      button.classList.toggle('incorrect', answer === selected && !correct);
    });
    host.querySelector('[data-kaiwa-check]').hidden = true;
    host.querySelector('[data-kaiwa-next]').hidden = false;
  }

  function finishQuiz() {
    const episode = findEpisode(currentEpisodeId);
    if (!episode || !quizState) return;
    const score = quizState.correct;
    const total = quizState.questions.length;
    const state = episodeProgress(episode.id);
    state.bestScore = Math.max(Number(state.bestScore) || 0, score);
    document.querySelector('#kaiwa-quiz-mount').innerHTML = `<p>Latihan selesai: ${score} dari ${total} tepat.</p><p>Skor terbaik episode: ${state.bestScore}/${total}.</p><button class="button button-secondary" type="button" data-kaiwa-restart>Coba lagi</button>`;
    quizState = null;
    save();
    renderCatalog();
  }

  function loadPlayer(episode) {
    const frameHost = document.querySelector('#kaiwa-player-frame');
    const status = document.querySelector('#kaiwa-player-status');
    if (!frameHost || !episode) return;
    stopPlayer(false);
    if (!navigator.onLine) {
      status.textContent = 'Tidak ada koneksi. Buka tautan sumber YouTube saat online; frasa dan latihan tetap tersedia.';
      return;
    }
    document.querySelector('#kaiwa-fallback-slot')?.replaceChildren();
    frameHost.innerHTML = '<div class="youtube-loading" role="status">Memuat pemutar YouTube…</div>';
    status.textContent = 'Menghubungkan ke pemutar resmi YouTube. Jika tidak muncul dalam 15 detik, gunakan sumber asli di bawah.';
    const frame = document.createElement('iframe');
    const params = new URLSearchParams({ rel: '0', modestbranding: '1', playsinline: '1', controls: '1', fs: '1', cc_load_policy: '1', enablejsapi: '1', origin: location.origin });
    frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(episode.youtubeId)}?${params.toString()}`;
    frame.title = `${episode.title} — ${episode.channel}`;
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    frame.setAttribute('allow', 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('loading', 'eager');
    frame.addEventListener('load', () => {
      if (!frame.isConnected) return;
      clearTimeout(playerTimer);
      status.textContent = 'Pemutar YouTube dimuat. Tekan Play di dalam player untuk mulai; audio dan kontrol mengikuti YouTube.';
    }, { once: true });
    frame.addEventListener('error', () => { if (frame.isConnected) showPlayerFallback(episode, 'Pemutar tidak dapat dimuat.'); });
    frameHost.replaceChildren(frame);
    playerTimer = setTimeout(() => showPlayerFallback(episode, 'Pemutar belum merespons setelah 15 detik.'), 15000);
  }

  function showPlayerFallback(episode, message) {
    clearTimeout(playerTimer);
    const frameHost = document.querySelector('#kaiwa-player-frame');
    const fallbackSlot = document.querySelector('#kaiwa-fallback-slot');
    const status = document.querySelector('#kaiwa-player-status');
    const backup = episodes.find(item => item.id !== episode.id);
    if (frameHost) frameHost.innerHTML = facadeMarkup(episode);
    if (fallbackSlot) fallbackSlot.innerHTML = backup ? `<button class="button button-secondary youtube-fallback-action" type="button" data-kaiwa-fallback="${escapeHTML(backup.id)}">Coba episode cadangan: ${escapeHTML(backup.title)}</button>` : '';
    if (status) status.textContent = `${message} Coba muat ulang atau buka sumber asli di YouTube. Materi belajar tetap tersedia.`;
  }

  function stopPlayer(updateStatus = true) {
    clearTimeout(playerTimer);
    playerTimer = null;
    const episode = findEpisode(currentEpisodeId);
    const frameHost = document.querySelector('#kaiwa-player-frame');
    if (frameHost?.querySelector('iframe')) frameHost.innerHTML = episode ? facadeMarkup(episode) : '';
    document.querySelector('#kaiwa-fallback-slot')?.replaceChildren();
    if (updateStatus) {
      const status = document.querySelector('#kaiwa-player-status');
      if (status) status.textContent = 'Pemutar dihentikan. Tekan tombol muat untuk memulai sesi baru.';
    }
  }

  function watchPlayerArea() {
    if (playerObserver) playerObserver.disconnect();
    const target = document.querySelector('#kaiwa-player-frame');
    if (!target || !('IntersectionObserver' in window)) return;
    playerObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => !entry.isIntersecting) && document.querySelector('#kaiwa-player-frame iframe')) {
        stopPlayer(false);
        const status = document.querySelector('#kaiwa-player-status');
        if (status) status.textContent = 'Video dihentikan otomatis saat kamu menggulir menjauh.';
      }
    }, { rootMargin: '-80px 0px -80px 0px', threshold: 0.05 });
    playerObserver.observe(target);
  }

  function updateModuleProgress() {
    const current = progress();
    const done = episodes.filter(episode => current.kaiwa[episode.id]?.phrasesLearned?.length >= episode.phrases.length).length;
    current.moduleProgress.kaiwa = done;
    const module = api.modules?.find(item => item.key === 'kaiwa');
    if (module) module.total = Math.max(1, episodes.length);
    save();
  }

  function handleClick(event) {
    const open = event.target.closest('[data-kaiwa-open]');
    if (open) { renderEpisode(findEpisode(open.dataset.kaiwaOpen)); return; }
    if (event.target.closest('[data-kaiwa-close]')) {
      currentEpisodeId = '';
      stopPlayer(false);
      document.querySelector('#kaiwa-episode-content').innerHTML = '<p>Pilih video untuk melihat atribusi sumber, frasa orisinal, dan latihan.</p>';
      renderCatalog();
      return;
    }
    const daily = event.target.closest('[data-kaiwa-date-step]');
    if (daily) { const next = shiftDate(selectedDate, Number(daily.dataset.kaiwaDateStep)); const base = dateInWIB(); const gap = Math.round((new Date(`${next}T00:00:00Z`) - new Date(`${base}T00:00:00Z`)) / 86400000); if (Math.abs(gap) <= 7) openDaily(next); return; }
    if (event.target.closest('[data-kaiwa-today]')) { openDaily(dateInWIB()); return; }
    if (event.target.closest('[data-kaiwa-random]')) {
      const current = episodes.filter(episode => episode.id !== currentEpisodeId);
      const chosen = (current.length ? current : episodes)[Math.floor(Math.random() * (current.length || episodes.length))];
      if (chosen) { renderEpisode(chosen); document.querySelector('#kaiwa-episode-content').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      return;
    }
    const historyButton = event.target.closest('[data-kaiwa-history-date]');
    if (historyButton) { openDaily(historyButton.dataset.kaiwaHistoryDate); return; }
    const fallback = event.target.closest('[data-kaiwa-fallback]');
    if (fallback) { renderEpisode(findEpisode(fallback.dataset.kaiwaFallback)); return; }
    const load = event.target.closest('[data-kaiwa-load-video]');
    if (load) { loadPlayer(findEpisode(load.dataset.kaiwaLoadVideo)); return; }
    const toggle = event.target.closest('[data-kaiwa-toggle-video]');
    if (toggle) {
      if (toggle.dataset.kaiwaToggleVideo === 'hide') {
        stopPlayer(true);
        document.querySelector('#kaiwa-player-region').hidden = true;
        document.querySelector('#kaiwa-hidden-note').hidden = false;
      } else {
        document.querySelector('#kaiwa-player-region').hidden = false;
        document.querySelector('#kaiwa-hidden-note').hidden = true;
      }
      return;
    }
    const phrase = event.target.closest('[data-kaiwa-phrase]');
    if (phrase) {
      const episode = findEpisode(currentEpisodeId);
      const state = episodeProgress(episode.id);
      if (!state.phrasesLearned.includes(phrase.dataset.kaiwaPhrase)) state.phrasesLearned.push(phrase.dataset.kaiwaPhrase);
      updateModuleProgress();
      renderEpisode(episode);
      return;
    }
    const mode = event.target.closest('[data-kaiwa-mode]');
    if (mode) { startQuiz(mode.dataset.kaiwaMode); return; }
    const answer = event.target.closest('[data-kaiwa-answer]');
    if (answer && quizState && !quizState.checked) {
      quizState.selected = answer.dataset.kaiwaAnswer;
      document.querySelectorAll('#kaiwa-quiz-mount .kaiwa-answer').forEach(button => button.classList.toggle('selected', button === answer));
      return;
    }
    if (event.target.closest('[data-kaiwa-check]')) { checkQuiz(); return; }
    if (event.target.closest('[data-kaiwa-next]')) {
      if (!quizState) return;
      if (quizState.index + 1 >= quizState.questions.length) { finishQuiz(); return; }
      quizState.index += 1; quizState.selected = ''; quizState.checked = false; renderQuiz(); return;
    }
    if (event.target.closest('[data-kaiwa-restart]')) { startQuiz(document.querySelector('[data-kaiwa-mode].active')?.dataset.kaiwaMode || 'listening'); }
  }

  async function init() {
    if (window.__konnichiV5Initialized || !window.Konnichi) return;
    window.__konnichiV5Initialized = true;
    api = window.Konnichi;
    try {
      const source = await api.loadData('kaiwa_videos');
      episodes = Array.isArray(source.episodes) ? source.episodes.filter(item => item.youtubeId && item.title && item.channel && Array.isArray(item.phrases) && item.phrases.length) : [];
      buildSection();
      document.querySelector('#kaiwa-bank-count').textContent = `Bank episode: ${episodes.length} — episode baru ditambahkan tiap minggu. Delapan video terpilih berdasarkan metadata halaman; isi audio belum diverifikasi dengan mendengarkan.`;
      document.querySelector('#kaiwa-search').addEventListener('input', renderCatalog);
      document.querySelector('#kaiwa-filter-theme').addEventListener('change', renderCatalog);
      document.querySelector('#kaiwa-filter-unopened').addEventListener('change', renderCatalog);
      document.querySelector('#modul-13').addEventListener('click', handleClick);
      document.addEventListener('konnichi:progress-reset', () => { currentEpisodeId = ''; selectedDate = dateInWIB(); renderCatalog(); renderHistory(); renderDailyCaption(); document.querySelector('#kaiwa-episode-content').innerHTML = '<p>Pilih video untuk melihat atribusi sumber, frasa orisinal, dan latihan.</p>'; });
      document.addEventListener('konnichi:progress-imported', () => { renderCatalog(); renderHistory(); });
      renderCatalog();
      renderHistory();
      renderDailyCaption();
      updateModuleProgress();
    } catch (error) {
      const section = document.querySelector('#modul-13');
      section.innerHTML = `<div class="section-heading"><p class="eyebrow">MODUL 13 · LISTENING KONTEKSTUAL</p><h2 id="heading-13">Kaiwa dari Video</h2></div><p class="loading-note">Katalog video belum dapat dimuat. Materi lain tetap tersedia. ${escapeHTML(error.message)}</p>`;
    }
  }

  document.addEventListener('konnichi:ready', init, { once: true });
  if (window.Konnichi) init();
})();
