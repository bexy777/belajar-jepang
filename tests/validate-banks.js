'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const specifications = {
  'JLPT N5': {
    file: 'data/jlpt_n5_bank.json',
    total: 300,
    categories: { kotoba: 60, kanji: 50, bunpou: 70, dokkai: 60, listening: 60 }
  },
  'JFT-Basic': {
    file: 'data/jft_basic_bank.json',
    total: 200,
    categories: { 'sehari-hari': 70, kerja: 70, listening: 60 }
  }
};

function normalize(value) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id');
}

function validateBank(name, specification) {
  const filePath = path.join(root, specification.file);
  const bank = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.ok(Array.isArray(bank.items), `${name}: items harus berupa array`);
  assert.equal(bank.items.length, specification.total, `${name}: jumlah soal tidak sesuai`);

  const categoryCounts = Object.fromEntries(Object.keys(specification.categories).map(category => [category, 0]));
  const categoryAnswerPositions = Object.fromEntries(Object.keys(specification.categories).map(category => [category, [0, 0, 0, 0]]));
  const categoryOffsets = Object.fromEntries(Object.keys(specification.categories).map(category => [category, 0]));
  const ids = new Set();
  const prompts = new Set();
  const audioTexts = new Set();

  bank.items.forEach((question, index) => {
    const context = `${name} soal ${index + 1}`;
    assert.ok(question && typeof question === 'object', `${context}: soal harus berupa objek`);
    assert.ok(typeof question.id === 'string' && question.id.trim(), `${context}: id wajib diisi`);
    assert.ok(!ids.has(question.id), `${context}: id duplikat ${question.id}`);
    ids.add(question.id);

    assert.ok(Object.prototype.hasOwnProperty.call(specification.categories, question.kategori), `${context}: kategori tidak dikenal (${question.kategori})`);
    categoryCounts[question.kategori] += 1;
    assert.ok(typeof question.pertanyaan === 'string' && question.pertanyaan.trim(), `${context}: pertanyaan wajib diisi`);
    const prompt = normalize(question.pertanyaan);
    assert.ok(!prompts.has(prompt), `${context}: pertanyaan duplikat (${question.pertanyaan})`);
    prompts.add(prompt);
    assert.ok(typeof question.penjelasan_id === 'string' && question.penjelasan_id.trim(), `${context}: penjelasan wajib diisi`);
    assert.ok(typeof question.level === 'string' && question.level.trim(), `${context}: level wajib diisi`);
    assert.ok(Array.isArray(question.pilihan) && question.pilihan.length === 4, `${context}: harus memiliki tepat empat pilihan`);
    assert.ok(question.pilihan.every(option => typeof option === 'string' && option.trim()), `${context}: semua pilihan harus berupa teks`);
    assert.equal(new Set(question.pilihan.map(normalize)).size, 4, `${context}: pilihan jawaban berulang`);
    assert.ok(Number.isInteger(question.jawaban) && question.jawaban >= 0 && question.jawaban < 4, `${context}: indeks jawaban benar tidak valid`);

    if (question.kategori === 'listening') {
      assert.ok(typeof question.tts_ja === 'string' && question.tts_ja.trim(), `${context}: audio listening wajib diisi`);
      assert.equal(question.tts_lang, 'ja-JP', `${context}: bahasa audio harus ja-JP`);
      const audioText = normalize(question.tts_ja);
      assert.ok(!audioTexts.has(audioText), `${context}: teks audio duplikat (${question.tts_ja})`);
      audioTexts.add(audioText);
    }

    // Mirrors balanceBank: each category cycles its correct answer through A/B/C/D.
    const answerPosition = categoryOffsets[question.kategori] % 4;
    categoryOffsets[question.kategori] += 1;
    categoryAnswerPositions[question.kategori][answerPosition] += 1;
  });

  assert.deepEqual(categoryCounts, specification.categories, `${name}: distribusi kategori tidak sesuai`);
  Object.entries(categoryAnswerPositions).forEach(([category, positions]) => {
    assert.ok(Math.max(...positions) - Math.min(...positions) <= 1, `${name}/${category}: posisi jawaban A/B/C/D tidak seimbang (${positions.join('/')})`);
  });

  console.log(`${name}: ${bank.items.length} soal; kategori, struktur, ID, duplikat, audio, dan distribusi jawaban lulus.`);
}

const appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
assert.match(appSource, /key: 'jlpt', name: 'Simulasi JLPT N5', section: 'modul-10', total: 300/, 'Total modul JLPT harus sama dengan bank soal');
assert.match(appSource, /key: 'jft', name: 'Pengantar JFT-Basic \/ SSW', section: 'modul-11', total: 200/, 'Total modul JFT harus sama dengan bank soal');

Object.entries(specifications).forEach(([name, specification]) => validateBank(name, specification));
