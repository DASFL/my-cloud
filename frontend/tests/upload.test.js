import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uploadError, uploadLimit, validateUpload } from '../src/validation/upload.js';

test('upload requires one file and accepts zero bytes and the size boundary', () => {
  assert.ok(validateUpload(null));
  assert.equal(validateUpload({ size: 0 }), '');
  assert.equal(validateUpload({ size: uploadLimit }), '');
  assert.ok(validateUpload({ size: uploadLimit + 1 }).includes('превышает'));
});

test('server size limits are reported without leaking arbitrary field errors', () => {
  assert.ok(uploadError({ status: 400, data: { file: ['Размер файла превышает 1024 байт.'] } }).includes('1 КиБ'));
  assert.ok(uploadError({ status: 413 }).includes('слишком большой'));
  assert.ok(!uploadError({ status: 400, data: { file: ['private path'] } }).includes('private path'));
});

test('unknown outcomes do not claim the file was not uploaded', () => {
  for (const status of [0, 500, 503, 200]) {
    const message = uploadError({ status, data: { detail: 'private details' } });
    assert.ok(message.includes('Файл мог загрузиться') && !message.includes('private details'));
  }
});

test('Nginx JSON 413 keeps the upload size message', () => {
  const message = uploadError({ status: 413, data: { detail: 'Размер запроса превышает допустимый лимит.' } });
  assert.ok(message.includes('слишком большой'));
  assert.ok(!message.includes('Файл мог загрузиться'));
});
