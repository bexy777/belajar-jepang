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

  let api;
  let episodes = [];
  let currentEpisodeId = '';
  let quizState = null;

  function progress() {
    const current = api.progress;
    if (!current.kaiwa || typeof current.kaiwa !== 'object') current.kaiwa = {};
    return current;
  }

  function episodeProgress(id) {
    const current = progress();
    if (!current.kaiwa[id] || typeof current.kaiwa[id] !== 'object') current.kaiwa[id] = {};
    const record = current.kaiwa[id];
    if (!Array.isArray(record.adegan_selesai)) record.adegan_selesai = [];
    if (!Array.isArray(record.frasa_dipelajari)) record.frasa_dipelajari = [];
    if (!Number.isFinite(Number(record.quiz_skor_terbaik))) record.quiz_skor_terbaik = 0;
    if (typeof record.terakhir_dibuka !== 'string') record.terakhir_dibuka = '';
    return record;
  }

  function save() {
    api.saveProgress();
    api.updateDashboard();
  }

  function findEpisode(id) {
    return episodes.find(episode => episode.id === id);
  }

  function findPhrase(episode, phraseId) {
    for (const scene of episode.adegan) {
      const phrase = scene.frasa.find(item => item.id === phraseId);
      if (phrase) return { phrase, scene };
    }
    return null;
  }

  function humanLabel(label) {
    if (label === 'kasual') return '△ kasual';
    if (label === 'hindari') return '✗ kenali saja';
    return '◎ aman';
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(Number(seconds))) return 'Durasi belum diverifikasi';
    const value = Math.max(0, Number(seconds));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  }

  function phraseCard(phrase, scene, episode) {
    const record = episodeProgress(episode.id);
    const learned = record.frasa_dipelajari.includes(phrase.id);
    const label = humanLabel(phrase.label_aman);
    const statusLabel = phrase.sumber === 'terverifikasi dari video' && phrase.timestamp
      ? `Teks layar terverifikasi · ${phrase.timestamp}`
      : 'Frasa umum / contoh orisinal · bukan transkrip video';
    return `<details class="anime-phrase kaiwa-phrase" id="kaiwa-phrase-${escapeHTML(phrase.id)}"><summary><span class="jp"><ruby>${escapeHTML(phrase.ja)}<rt>${escapeHTML(phrase.furigana)}</rt></ruby></span><span class="romaji">${escapeHTML(phrase.romaji)}</span><span class="safety-label">${escapeHTML(label)}</span></summary><div class="anime-phrase-body"><p class="anime-meaning">${escapeHTML(phrase.arti_id)}</p><p>${escapeHTML(phrase.konteks_id)}</p><p><strong>Adegan:</strong> ${escapeHTML(scene.judul)}</p><p><strong>Versi lebih sopan:</strong> <span class="jp">${escapeHTML(phrase.versi_sopan)}</span></p><p class="kaiwa-source-note">${escapeHTML(statusLabel)}</p><div class="phrase-actions"><button class="btn" type="button" data-speak="${escapeHTML(phrase.ja)}" aria-label="Dengarkan ${escapeHTML(phrase.ja)}" aria-pressed="false"><span class="btn-icon" aria-hidden="true">♪</span><span class="btn-label">Dengarkan frasa</span></button><button class="btn ${learned ? 'is-learned' : ''}" type="button" data-kaiwa-phrase="${escapeHTML(phrase.id)}" aria-pressed="${learned}"><span class="btn-icon" aria-hidden="true">${learned ? '✓' : '+'}</span><span class="btn-label">${learned ? 'Sudah dipelajari' : 'Tandai dipelajari'}</span></button></div></div></details>`;
  }

  function renderEpisodeCard(episode) {
    const record = episodeProgress(episode.id);
    const finishedScenes = record.adegan_selesai.filter(id => episode.adegan.some(scene => scene.id === id)).length;
    const percent = episode.adegan.length ? Math.round(finishedScenes / episode.adegan.length * 100) : 0;
    const nextScene = episode.adegan.find(scene => !record.adegan_selesai.includes(scene.id));
    const status = percent === 100 ? (record.quiz_jumlah ? `Selesai · kuis terbaik ${record.quiz_skor_terbaik || 0}/${record.quiz_jumlah}` : 'Adegan selesai · kuis belum dicoba')
      : finishedScenes ? `Sedang · lanjutkan ${nextScene ? nextScene.judul : 'kuis'}` : 'Belum mulai';
    const tags = episode.adegan.map(scene => scene.judul.replace(/^Adegan \d+ — /, '')).join(' · ');
    const phraseCount = episode.adegan.reduce((count, scene) => count + scene.frasa.length, 0);
    const buttonLabel = finishedScenes ? `Lanjutkan ${nextScene ? `adegan ${episode.adegan.indexOf(nextScene) + 1}` : 'belajar'}` : 'Mulai belajar';
    return `<article class="anime-phrase kaiwa-episode-card" id="kaiwa-episode-${escapeHTML(episode.id)}"><div class="anime-phrase-body"><p class="eyebrow">${escapeHTML(episode.judul_anime)} · ${escapeHTML(episode.level.replace('-', '–'))}</p><h3>${escapeHTML(episode.judul_episode)}</h3><p><strong>Scene/tema:</strong> ${escapeHTML(tags)}</p><p>${escapeHTML(formatDuration(episode.durasi_detik))} video · ±${escapeHTML(episode.durasi_belajar_menit)} menit belajar · ${phraseCount} frasa · ${episode.adegan.length} adegan</p><div class="kaiwa-card-progress" role="progressbar" aria-label="Progres adegan" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${percent}%"></span></div><p class="kaiwa-progress-label">${escapeHTML(status)}</p><p class="kaiwa-creator-small">Video oleh ${escapeHTML(episode.kreator.nama)} @${escapeHTML(episode.kreator.username)} · ${escapeHTML(episode.kreator.platform)}</p><div class="phrase-actions"><button class="btn" type="button" data-kaiwa-open="${escapeHTML(episode.id)}"><span class="btn-icon" aria-hidden="true">→</span><span class="btn-label">${escapeHTML(buttonLabel)}</span></button></div></div></article>`;
  }

  function renderCatalog() {
    const host = document.querySelector('#kaiwa-catalog');
    if (!host) return;
    const search = document.querySelector('#kaiwa-search').value.trim().toLocaleLowerCase('id');
    const anime = document.querySelector('#kaiwa-filter-anime').value;
    const level = document.querySelector('#kaiwa-filter-level').value;
    const theme = document.querySelector('#kaiwa-filter-theme').value;
    const sort = document.querySelector('#kaiwa-sort').value;
    let filtered = episodes.filter(episode => {
      if (anime && episode.judul_anime !== anime) return false;
      if (level && episode.level !== level) return false;
      if (theme && !episode.tema.includes(theme)) return false;
      const searchText = [episode.judul_anime, episode.judul_episode, ...episode.tema,
        ...episode.adegan.flatMap(scene => [scene.judul, ...scene.frasa.flatMap(phrase => [phrase.ja, phrase.romaji, phrase.arti_id, phrase.konteks_id])])]
        .join(' ').toLocaleLowerCase('id');
      return !search || searchText.includes(search);
    });
    if (sort === 'shortest') filtered = filtered.sort((a, b) => a.durasi_detik - b.durasi_detik);
    else if (sort === 'phrases') filtered = filtered.sort((a, b) => phraseCount(b) - phraseCount(a));
    else filtered = filtered.sort((a, b) => String(b.published_at || b.id).localeCompare(String(a.published_at || a.id)));
    host.innerHTML = filtered.map(renderEpisodeCard).join('') || '<p class="loading-note">Belum ada episode terverifikasi yang cocok dengan filter ini. Draft tidak ditampilkan.</p>';
  }

  function phraseCount(episode) {
    return episode.adegan.reduce((count, scene) => count + scene.frasa.length, 0);
  }

  function dateStamp() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function dailyHash() {
    return Array.from(dateStamp()).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7);
  }

  function todaysEpisode() {
    return episodes.length ? episodes[dailyHash() % episodes.length] : null;
  }

  function todaysScene(episode) {
    return episode?.adegan.length ? episode.adegan[dailyHash() % episode.adegan.length] : null;
  }

  function updateModuleProgress() {
    const current = progress();
    const done = episodes.filter(episode => {
      const state = current.kaiwa[episode.id];
      return state && episode.adegan.length > 0 && episode.adegan.every(scene => state.adegan_selesai.includes(scene.id));
    }).length;
    current.moduleProgress.kaiwa = done;
    const module = api.modules?.find(item => item.key === 'kaiwa');
    if (module) module.total = Math.max(1, episodes.length);
    api.updateDashboard();
  }

  function videoFacadeMarkup(episode) {
    return `<button class="tiktok-facade-btn" type="button" data-kaiwa-load-video="${escapeHTML(episode.id)}"><span class="tiktok-play-mark" aria-hidden="true">▶</span><span class="tiktok-facade-title">Muat video TikTok — ${escapeHTML(episode.kreator.nama)} @${escapeHTML(episode.kreator.username)}</span><span class="tiktok-facade-hint">Setelah pemutar muncul, tekan Play di dalamnya untuk mulai.</span></button>`;
  }

  function renderScene(scene, episode) {
    const record = episodeProgress(episode.id);
    const done = record.adegan_selesai.includes(scene.id);
    const sceneIndex = episode.adegan.indexOf(scene) + 1;
    return `<article class="kaiwa-scene" id="kaiwa-scene-${escapeHTML(scene.id)}"><div class="kaiwa-scene-heading"><div><p class="eyebrow">ADEGAN ${sceneIndex} · ${escapeHTML(scene.rentang_visual || '')}</p><h3>${escapeHTML(scene.judul.replace(/^Adegan \d+ — /, ''))}</h3><p>${escapeHTML(scene.ringkasan_id)}</p></div></div><div class="kaiwa-phrase-list">${scene.frasa.map(phrase => phraseCard(phrase, scene, episode)).join('')}</div><div class="kaiwa-scene-actions"><button class="button button-secondary" type="button" data-kaiwa-listen-scene="${escapeHTML(scene.id)}">Dengarkan frasa adegan berurutan</button><button class="button ${done ? 'button-primary' : 'button-secondary'}" type="button" data-kaiwa-scene-done="${escapeHTML(scene.id)}" aria-pressed="${done}">${done ? 'Adegan selesai ✓' : 'Tandai adegan selesai'}</button><a href="#modul-9">Latihan shadowing di Modul 09 →</a></div></article>`;
  }

  function renderGrammar(episode) {
    return `<section class="kaiwa-grammar"><div class="section-heading"><p class="eyebrow">CATATAN POLA · CONTOH BARU</p><h3>Grammar singkat</h3><p>Catatan belajar mandiri bertema keseharian; pola-pola ini tidak diklaim sebagai kutipan atau transkrip video.</p></div><div class="kaiwa-grammar-grid">${episode.grammar.map((item, index) => `<article class="kaiwa-grammar-card"><p class="eyebrow">${escapeHTML(item.level)}</p><h4 class="jp">${escapeHTML(item.pola)}</h4><p>${escapeHTML(item.arti_id)}</p><p><strong>Nuansa:</strong> ${escapeHTML(item.register)}</p><p>${escapeHTML(item.catatan)}</p><p class="jp kaiwa-grammar-example"><ruby>${escapeHTML(item.contoh.ja)}<rt>${escapeHTML(item.contoh.furigana)}</rt></ruby></p><p class="romaji">${escapeHTML(item.contoh.romaji)}</p><p>${escapeHTML(item.contoh.arti_id)}</p>${item.versi_sopan ? `<p><strong>Versi lebih sopan:</strong> <span class="jp">${escapeHTML(item.versi_sopan)}</span></p>` : ''}<div class="phrase-actions"><button class="btn" type="button" data-speak="${escapeHTML(item.contoh.ja)}" aria-label="Dengarkan contoh pola ${escapeHTML(item.pola)}" aria-pressed="false"><span class="btn-icon" aria-hidden="true">♪</span><span class="btn-label">Dengarkan contoh</span></button></div>${index === 4 || index === 5 ? '<p class="kaiwa-warning">Pahami sebagai gaya fiksi; jangan ditiru untuk menyapa atau berbicara kepada orang nyata.</p>' : ''}</article>`).join('')}</div></section>`;
  }

  function renderEpisode(episode) {
    const host = document.querySelector('#kaiwa-episode-content');
    const state = episodeProgress(episode.id);
    currentEpisodeId = episode.id;
    state.terakhir_dibuka = new Date().toISOString();
    save();
    host.innerHTML = `<div class="kaiwa-detail-head"><div><p class="eyebrow">${escapeHTML(episode.judul_anime)} · ${escapeHTML(episode.level.replace('-', '–'))}</p><h3>${escapeHTML(episode.judul_episode)}</h3><p>${escapeHTML(formatDuration(episode.durasi_detik))} video · ±${escapeHTML(episode.durasi_belajar_menit)} menit belajar · ${phraseCount(episode)} frasa · ${episode.adegan.length} adegan</p></div><button class="text-button" type="button" data-kaiwa-close>Kembali ke katalog</button></div><div class="kaiwa-layout"><div class="kaiwa-media-column"><div class="tiktok-wrap" id="tiktok-wrap" data-video-id="${escapeHTML(episode.embed.video_id)}">${videoFacadeMarkup(episode)}</div><p class="kaiwa-player-status" id="kaiwa-player-status" role="status" aria-live="polite">Video dimuat hanya setelah kamu menekan tombol di atas.</p><p class="video-fallback">Video oleh <a href="https://www.tiktok.com/@${escapeHTML(episode.kreator.username)}" target="_blank" rel="noopener noreferrer">${escapeHTML(episode.kreator.nama)} @${escapeHTML(episode.kreator.username)}</a> di TikTok. Kalau video tidak muncul (diblokir, offline, atau dihapus kreator), kamu tetap bisa belajar dari frasa dan kuis di bawah — <a href="${escapeHTML(episode.kreator.url_asli)}" target="_blank" rel="noopener noreferrer">Buka di TikTok ↗</a>. TikTok menampilkan kontrolnya sendiri, termasuk fullscreen dan kemungkinan label konten promosi.</p><p class="kaiwa-video-meta">Durasi ${escapeHTML(formatDuration(episode.durasi_detik))} · Kreator ${escapeHTML(episode.kreator.nama)} @${escapeHTML(episode.kreator.username)} · ${escapeHTML(episode.kreator.platform)} · ${escapeHTML(episode.judul_note)}</p></div><div class="kaiwa-howto"><h4>Cara pakai episode ini</h4><ol><li>Tonton sekali tanpa teks jika pemutar tersedia.</li><li>Baca frasa contoh per adegan dan dengarkan TTS.</li><li>Kerjakan quiz listening; jawaban tidak berpindah otomatis.</li></ol><p class="kaiwa-verify-note">Klip diamati secara visual sampai 02:49, tetapi audio tidak dapat diverifikasi pada sesi pemeriksaan. Frasa di bawah adalah frasa umum atau contoh orisinal, bukan transkrip atau dialog yang dikutip.</p></div></div><div class="kaiwa-scenes">${episode.adegan.map(scene => renderScene(scene, episode)).join('')}</div>${renderGrammar(episode)}<section class="kaiwa-quiz-section"><div class="section-heading"><p class="eyebrow">LATIHAN LISTENING</p><h3>Latihan tiga cara</h3><p>Semua jawaban diperiksa manual; tekan Lanjut untuk berpindah soal.</p></div><div class="toggle-group kaiwa-quiz-modes" role="group" aria-label="Mode kuis Kaiwa"><button class="segmented" type="button" data-kaiwa-mode="listening">Dengar, tebak arti</button><button class="segmented" type="button" data-kaiwa-mode="dialogues">Susun percakapan</button><button class="segmented" type="button" data-kaiwa-mode="scenes">Dengar lalu pilih adegan</button></div><div class="kaiwa-quiz-mount" id="kaiwa-quiz-mount"><p>Pilih mode latihan untuk mulai.</p></div></section><div class="module-quick-links kaiwa-next-links"><a href="#modul-9">Lanjut ke shadowing di Modul 09 →</a><a href="#modul-12">Lanjut ke bank frasa Modul 12 →</a></div>`;
    quizState = null;
    renderCatalog();
  }

  function openEpisode(id, shouldScroll = true) {
    const episode = findEpisode(id);
    if (!episode) return;
    renderEpisode(episode);
    if (shouldScroll) document.querySelector('#kaiwa-episode-content').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateDailyCaption(episode) {
    const scene = todaysScene(episode);
    document.querySelector('#kaiwa-daily-caption').textContent = `Pilihan stabil untuk ${dateStamp()}: ${episode.judul_anime} · ${scene.judul.replace(/^Adegan \d+ — /, '')}.`;
  }

  function startQuiz(mode) {
    const episode = findEpisode(currentEpisodeId);
    if (!episode) return;
    const questions = episode.quiz[mode];
    if (!Array.isArray(questions) || !questions.length) return;
    quizState = { mode, questions, index: 0, selected: '', checked: false, correct: 0, order: null };
    document.querySelectorAll('[data-kaiwa-mode]').forEach(button => button.classList.toggle('active', button.dataset.kaiwaMode === mode));
    renderQuizQuestion();
    document.querySelector('#kaiwa-quiz-mount').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderQuizQuestion() {
    const episode = findEpisode(currentEpisodeId);
    const host = document.querySelector('#kaiwa-quiz-mount');
    if (!episode || !quizState) return;
    const question = quizState.questions[quizState.index];
    let prompt = '';
    let controls = '';
    if (quizState.mode === 'listening') {
      const found = findPhrase(episode, question.phrase_id);
      prompt = `<p>Dengarkan frasa, lalu pilih arti yang paling sesuai.</p><button class="button button-secondary" type="button" data-speak="${escapeHTML(found.phrase.ja)}" aria-pressed="false">Dengarkan frasa</button>`;
      controls = `<div class="anime-answer-options">${question.choices.map(choice => `<button class="kaiwa-answer" type="button" data-kaiwa-answer="${escapeHTML(choice)}" ${quizState.checked ? 'disabled' : ''}>${escapeHTML(choice)}</button>`).join('')}</div>`;
    } else if (quizState.mode === 'scenes') {
      const found = findPhrase(episode, question.phrase_id);
      prompt = `<p>Dengarkan frasa. Adegan tema mana yang paling cocok?</p><button class="button button-secondary" type="button" data-speak="${escapeHTML(found.phrase.ja)}" aria-pressed="false">Dengarkan frasa</button>`;
      controls = `<div class="anime-answer-options">${question.choices.map(choice => `<button class="kaiwa-answer" type="button" data-kaiwa-answer="${escapeHTML(choice.scene_id)}" ${quizState.checked ? 'disabled' : ''}>${escapeHTML(choice.label)}</button>`).join('')}</div>`;
    } else {
      if (!quizState.order) quizState.order = shuffle([...question.lines]);
      prompt = `<p>${escapeHTML(question.prompt)}</p><ol class="kaiwa-order-list">${quizState.order.map((line, index) => `<li class="kaiwa-order-line"><div><span class="jp"><ruby>${escapeHTML(line.ja)}<rt>${escapeHTML(line.furigana)}</rt></ruby></span><span class="romaji">${escapeHTML(line.romaji)}</span><span>${escapeHTML(line.arti_id)}</span></div><div class="kaiwa-order-actions"><button type="button" class="small-button" data-speak="${escapeHTML(line.ja)}" aria-label="Dengarkan baris ${index + 1}">♪</button><button type="button" class="small-button" data-kaiwa-move="up" data-line-id="${escapeHTML(line.id)}" aria-label="Pindah ke atas" ${index === 0 || quizState.checked ? 'disabled' : ''}>↑</button><button type="button" class="small-button" data-kaiwa-move="down" data-line-id="${escapeHTML(line.id)}" aria-label="Pindah ke bawah" ${index === quizState.order.length - 1 || quizState.checked ? 'disabled' : ''}>↓</button></div></li>`).join('')}</ol><p>Urutkan dengan panah. Setiap baris punya tombol TTS.</p>`;
    }
    host.innerHTML = `<article class="kaiwa-question"><p class="eyebrow">SOAL ${quizState.index + 1} DARI ${quizState.questions.length}</p>${prompt}${controls}<p class="kaiwa-question-feedback" role="status" aria-live="polite">${quizState.checked ? escapeHTML(question.explanation || question.reason || '') : 'Pilih jawaban atau susun baris, lalu periksa.'}</p><div class="kaiwa-question-actions"><button class="button button-primary" type="button" data-kaiwa-check ${quizState.checked ? 'hidden' : ''}>Periksa</button><button class="button button-secondary" type="button" data-kaiwa-next ${quizState.checked ? '' : 'hidden'}>${quizState.index + 1 === quizState.questions.length ? 'Selesai' : 'Lanjut'}</button></div></article>`;
    if (quizState.checked) {
      host.querySelectorAll('.kaiwa-answer').forEach(button => {
        const correct = button.dataset.kaiwaAnswer === quizState.correctAnswer;
        button.classList.toggle('correct', correct);
        button.classList.toggle('incorrect', button.dataset.kaiwaAnswer === quizState.selected && !correct);
      });
    }
  }

  function checkQuizAnswer() {
    if (!quizState || quizState.checked) return;
    const episode = findEpisode(currentEpisodeId);
    const question = quizState.questions[quizState.index];
    let correct = false;
    if (quizState.mode === 'dialogues') {
      if (!quizState.order) return;
      correct = quizState.order.map(line => line.id).every((id, index) => id === question.correct_order[index]);
      quizState.correctAnswer = '';
    } else {
      if (!quizState.selected) { api.showToast('Pilih jawaban terlebih dahulu.'); return; }
      quizState.correctAnswer = quizState.mode === 'listening' ? question.answer : question.answer;
      correct = quizState.selected === quizState.correctAnswer;
    }
    quizState.checked = true;
    if (correct) {
      quizState.correct += 1;
      const current = progress();
      api.touchStudy();
      current.correctAnswers = (Number(current.correctAnswers) || 0) + 1;
      current.xpToday = (Number(current.xpToday) || 0) + 5;
    }
    const host = document.querySelector('#kaiwa-quiz-mount');
    const feedback = quizState.mode === 'dialogues'
      ? `${correct ? 'Urutannya tepat.' : 'Urutannya belum tepat.'} ${question.explanation || 'Baca alur percakapan sekali lagi.'}`
      : `${correct ? 'Tepat.' : `Belum tepat. Jawaban: ${escapeHTML(quizState.correctAnswer)}.`} ${question.explanation || question.reason || ''}`;
    host.querySelector('.kaiwa-question-feedback').innerHTML = escapeHTML(feedback);
    host.querySelector('[data-kaiwa-check]').hidden = true;
    host.querySelector('[data-kaiwa-next]').hidden = false;
    host.querySelectorAll('.kaiwa-answer').forEach(button => {
      button.disabled = true;
      const answerValue = quizState.mode === 'listening' ? question.answer : question.answer;
      button.classList.toggle('correct', button.dataset.kaiwaAnswer === answerValue);
      button.classList.toggle('incorrect', button.dataset.kaiwaAnswer === quizState.selected && !correct);
    });
    host.querySelectorAll('[data-kaiwa-move]').forEach(button => { button.disabled = true; });
    save();
  }

  function finishQuiz() {
    const episode = findEpisode(currentEpisodeId);
    if (!episode || !quizState) return;
    const score = quizState.correct;
    const total = quizState.questions.length;
    const state = episodeProgress(episode.id);
    state.quiz_skor_terbaik = Math.max(Number(state.quiz_skor_terbaik) || 0, score);
    state.quiz_jumlah = Math.max(Number(state.quiz_jumlah) || 0, total);
    state.quiz_terakhir = { mode: quizState.mode, skor: score, total, tanggal: dateStamp() };
    quizState = null;
    save();
    renderCatalog();
    const mount = document.querySelector('#kaiwa-quiz-mount');
    mount.innerHTML = `<p>Latihan selesai: ${score} dari ${total} tepat. Skor terbaik tersimpan di perangkat ini.</p><div class="phrase-actions"><button class="btn" type="button" data-kaiwa-restart><span class="btn-icon" aria-hidden="true">↻</span><span class="btn-label">Coba mode ini lagi</span></button></div>`;
  }

  function markScene(sceneId) {
    const episode = findEpisode(currentEpisodeId);
    if (!episode) return;
    const state = episodeProgress(episode.id);
    const scene = episode.adegan.find(item => item.id === sceneId);
    if (!scene) return;
    if (!state.adegan_selesai.includes(sceneId)) state.adegan_selesai.push(sceneId);
    state.terakhir_dibuka = new Date().toISOString();
    updateModuleProgress();
    save();
    renderEpisode(episode);
  }

  function markPhrase(phraseId) {
    const episode = findEpisode(currentEpisodeId);
    const found = episode && findPhrase(episode, phraseId);
    if (!episode || !found) return;
    const state = episodeProgress(episode.id);
    if (!state.frasa_dipelajari.includes(phraseId)) state.frasa_dipelajari.push(phraseId);
    state.terakhir_dibuka = new Date().toISOString();
    save();
    renderEpisode(episode);
    document.querySelector(`#kaiwa-phrase-${CSS.escape(phraseId)}`)?.setAttribute('open', '');
  }

  function loadTikTokPlayer(episode) {
    const wrap = document.querySelector('#tiktok-wrap');
    const status = document.querySelector('#kaiwa-player-status');
    if (!wrap || !episode.embed?.player) {
      status.textContent = 'Pemutar belum tersedia; frasa dan quiz tetap dapat dipakai.';
      return;
    }
    if (!navigator.onLine) {
      status.textContent = 'Tidak ada koneksi. Frasa dan quiz tetap tersedia; coba tautan TikTok saat online.';
      return;
    }
    api.stopVideo?.();
    document.dispatchEvent(new CustomEvent('konnichi:tiktok-player-request'));
    wrap.innerHTML = '<p class="tiktok-loading" role="status">Menghubungkan ke pemutar TikTok…</p>';
    status.textContent = 'Menekan tombol ini memuat pemutar TikTok. Ketuk Play di dalam pemutar untuk memulai video.';
    const frame = document.createElement('iframe');
    frame.src = episode.embed.player;
    frame.width = '325';
    frame.height = '578';
    frame.setAttribute('frameborder', '0');
    frame.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share');
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('loading', 'lazy');
    frame.title = `Video TikTok oleh ${episode.kreator.nama} @${episode.kreator.username} — ${episode.judul_episode}`;
    const timer = setTimeout(() => {
      if (!frame.isConnected) return;
      status.textContent = 'Pemutar TikTok belum merespons. Gunakan tautan Buka di TikTok; frasa dan quiz tetap tersedia.';
    }, 18000);
    frame.addEventListener('load', () => {
      clearTimeout(timer);
      status.textContent = 'Pemutar siap jika TikTok dan jaringan mengizinkan. Tekan Play di dalam pemutar; layar penuh memakai kontrol TikTok.';
    }, { once: true });
    frame.addEventListener('error', () => {
      clearTimeout(timer);
      status.textContent = 'Pemutar TikTok gagal dimuat. Buka tautan TikTok atau lanjutkan dengan frasa dan quiz.';
      wrap.innerHTML = videoFacadeMarkup(episode);
    }, { once: true });
    wrap.replaceChildren(frame);
  }

  function stopTikTokForYouTube() {
    const episode = findEpisode(currentEpisodeId);
    const wrap = document.querySelector('#tiktok-wrap');
    if (!episode || !wrap?.querySelector('iframe')) return;
    wrap.innerHTML = videoFacadeMarkup(episode);
    const status = document.querySelector('#kaiwa-player-status');
    if (status) status.textContent = 'Pemutar TikTok ditutup agar hanya satu video berjalan pada satu waktu.';
  }

  function handleClick(event) {
    const openButton = event.target.closest('[data-kaiwa-open]');
    if (openButton) { openEpisode(openButton.dataset.kaiwaOpen); return; }
    if (event.target.closest('[data-kaiwa-close]')) {
      currentEpisodeId = '';
      quizState = null;
      document.querySelector('#kaiwa-episode-content').innerHTML = '<p>Pilih episode untuk membuka video, frasa per adegan, catatan pola, dan latihan.</p>';
      renderCatalog();
      return;
    }
    const loadButton = event.target.closest('[data-kaiwa-load-video]');
    if (loadButton) { loadTikTokPlayer(findEpisode(loadButton.dataset.kaiwaLoadVideo)); return; }
    const phraseButton = event.target.closest('[data-kaiwa-phrase]');
    if (phraseButton) { markPhrase(phraseButton.dataset.kaiwaPhrase); return; }
    const sceneButton = event.target.closest('[data-kaiwa-scene-done]');
    if (sceneButton) { markScene(sceneButton.dataset.kaiwaSceneDone); return; }
    const listenButton = event.target.closest('[data-kaiwa-listen-scene]');
    if (listenButton) {
      const episode = findEpisode(currentEpisodeId);
      const scene = episode?.adegan.find(item => item.id === listenButton.dataset.kaiwaListenScene);
      if (scene) api.speakSequence(scene.frasa.map(phrase => phrase.ja));
      return;
    }
    const modeButton = event.target.closest('[data-kaiwa-mode]');
    if (modeButton) { startQuiz(modeButton.dataset.kaiwaMode); return; }
    const answerButton = event.target.closest('[data-kaiwa-answer]');
    if (answerButton && quizState && !quizState.checked) {
      quizState.selected = answerButton.dataset.kaiwaAnswer;
      document.querySelectorAll('#kaiwa-quiz-mount .kaiwa-answer').forEach(button => button.classList.toggle('selected', button === answerButton));
      return;
    }
    const moveButton = event.target.closest('[data-kaiwa-move]');
    if (moveButton && quizState?.mode === 'dialogues' && !quizState.checked) {
      const index = quizState.order.findIndex(line => line.id === moveButton.dataset.lineId);
      const nextIndex = index + (moveButton.dataset.kaiwaMove === 'up' ? -1 : 1);
      if (index >= 0 && nextIndex >= 0 && nextIndex < quizState.order.length) {
        [quizState.order[index], quizState.order[nextIndex]] = [quizState.order[nextIndex], quizState.order[index]];
        renderQuizQuestion();
      }
      return;
    }
    if (event.target.closest('[data-kaiwa-check]')) { checkQuizAnswer(); return; }
    if (event.target.closest('[data-kaiwa-next]')) {
      if (!quizState) return;
      if (quizState.index + 1 >= quizState.questions.length) { finishQuiz(); return; }
      quizState.index += 1;
      quizState.selected = '';
      quizState.checked = false;
      quizState.correctAnswer = '';
      quizState.order = null;
      renderQuizQuestion();
      return;
    }
    if (event.target.closest('[data-kaiwa-restart]')) {
      const activeMode = document.querySelector('[data-kaiwa-mode].active')?.dataset.kaiwaMode || 'listening';
      startQuiz(activeMode);
    }
  }

  function handleSearchResult(event) {
    const link = event.target.closest('#home-search-results a[href^="#kaiwa-"]');
    if (!link) return;
    const anchor = link.getAttribute('href').slice(1);
    const episodeId = anchor.replace(/^kaiwa-episode-/, '').replace(/^kaiwa-phrase-.*$/, '');
    const phraseMatch = anchor.match(/^kaiwa-phrase-(.+)$/);
    const phraseId = phraseMatch?.[1];
    const targetEpisode = episodes.find(episode => episode.id === episodeId || episode.adegan.some(scene => scene.frasa.some(phrase => phrase.id === phraseId)));
    if (!targetEpisode) return;
    event.preventDefault();
    openEpisode(targetEpisode.id, false);
    requestAnimationFrame(() => {
      if (phraseId) document.querySelector(`#kaiwa-phrase-${CSS.escape(phraseId)}`)?.setAttribute('open', '');
      document.querySelector('#kaiwa-episode-content').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (phraseId) document.querySelector(`#kaiwa-phrase-${CSS.escape(phraseId)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  async function init() {
    if (window.__konnichiV4Initialized || !window.Konnichi) return;
    window.__konnichiV4Initialized = true;
    api = window.Konnichi;
    try {
      const source = await api.loadData('kaiwa_videos');
      episodes = Array.isArray(source.episodes) ? source.episodes.filter(episode => episode.status === 'terverifikasi' && episode.embed && episode.kreator && episode.adegan?.length) : [];
      const sceneButton = document.querySelector('#kaiwa-scene-today');
      const randomButton = document.querySelector('#kaiwa-random-episode');
      sceneButton.addEventListener('click', () => {
        const episode = todaysEpisode();
        const scene = todaysScene(episode);
        if (!episode || !scene) return;
        updateDailyCaption(episode);
        openEpisode(episode.id, false);
        requestAnimationFrame(() => document.querySelector(`#kaiwa-scene-${CSS.escape(scene.id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      });
      randomButton.addEventListener('click', () => {
        const alternatives = episodes.filter(episode => episode.id !== currentEpisodeId);
        if (!alternatives.length) { api.showToast('Saat ini baru ada satu episode terverifikasi; episode lain sedang dikurasi.'); return; }
        const episode = alternatives[Math.floor(Math.random() * alternatives.length)];
        openEpisode(episode.id);
      });
      ['#kaiwa-search', '#kaiwa-filter-anime', '#kaiwa-filter-level', '#kaiwa-filter-theme', '#kaiwa-sort'].forEach(selector => {
        document.querySelector(selector).addEventListener(selector === '#kaiwa-search' ? 'input' : 'change', renderCatalog);
      });
      document.querySelector('#kaiwa-episode-content').addEventListener('click', handleClick);
      document.querySelector('#kaiwa-catalog').addEventListener('click', handleClick);
      document.addEventListener('click', handleSearchResult);
      document.addEventListener('konnichi:youtube-play-request', stopTikTokForYouTube);
      document.addEventListener('konnichi:progress-imported', () => { renderCatalog(); if (currentEpisodeId) renderEpisode(findEpisode(currentEpisodeId)); });
      document.addEventListener('konnichi:progress-reset', () => { currentEpisodeId = ''; quizState = null; renderCatalog(); document.querySelector('#kaiwa-episode-content').innerHTML = '<p>Pilih episode untuk membuka video, frasa per adegan, catatan pola, dan latihan.</p>'; });
      if (episodes.length) {
        const daily = todaysEpisode();
        updateDailyCaption(daily);
      }
      renderCatalog();
      const module = api.modules?.find(item => item.key === 'kaiwa');
      if (module) module.total = Math.max(1, episodes.length);
      updateModuleProgress();
    } catch (error) {
      document.querySelector('#kaiwa-catalog').innerHTML = '<p class="loading-note">Katalog belum dapat dimuat. Materi lain di Konnichi tetap tersedia.</p>';
      api.showToast(error.message);
    }
  }

  document.addEventListener('konnichi:ready', init, { once: true });
  if (window.Konnichi) init();
})();
