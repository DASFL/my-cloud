import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileStatistics, fileType, formatFileDate, formatFileSize } from '../src/utils/files.js';

test('file icons distinguish PDF, images, documents and unknown extensions', () => {
  for (const [name, type] of [['Отчёт.PDF', 'pdf'], ['Фото.JPEG', 'image'], ['picture.webp', 'image'], ['Заметки.txt', 'text'], ['Документ.docx', 'text'], ['archive.zip', 'file'], ['Без расширения', 'file'], ['pdf', 'file'], [null, 'file']]) {
    assert.equal(fileType(name), type);
  }
});

test('file sizes include empty files and readable binary units', () => {
  for (const [bytes, expected] of [[0, '0 Б'], [31, '31 Б'], [1024, '1 КиБ'], [1572864, '1,5 МиБ'], [2 ** 40, '1 ТиБ']]) {
    assert.equal(formatFileSize(bytes), expected);
  }
});

test('missing or invalid file sizes are not represented as zero', () => {
  for (const value of [undefined, null, '', '1024', -1, 1.5, NaN, Infinity]) assert.equal(formatFileSize(value), 'Нет данных');
});

test('statistics count files and sum byte sizes without hiding missing sizes', () => {
  assert.deepEqual(fileStatistics([]), { count: 0, totalBytes: 0, unknownSizes: false });
  assert.deepEqual(fileStatistics([{ size_bytes: 0 }, { size_bytes: 1024 }, { size_bytes: 512 }]), { count: 3, totalBytes: 1536, unknownSizes: false });
  assert.deepEqual(fileStatistics([{ size_bytes: 512 }, {}]), { count: 2, totalBytes: 512, unknownSizes: true });
});

test('file dates are localized and tolerate absent or invalid metadata', () => {
  const iso = '2026-12-12T03:15:00Z';
  const expected = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
  assert.equal(formatFileDate(iso), expected);
  for (const value of [null, undefined, '', 'not a date', 0]) assert.equal(formatFileDate(value), 'Нет данных');
});
