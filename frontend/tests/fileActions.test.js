import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { apiRequest } from '../src/api/client.js';
import { downloadName, fileActionError, publicFileURL, validateFileEdit } from '../src/utils/fileActions.js';

afterEach(() => mock.restoreAll());

test('rename follows server constraints and accepts Cyrillic, spaces and Unicode', () => {
  for (const name of ['', ' ', '.', '..', '../file', 'dir\\file', 'bad\nname', 'bad\u200fname', 'a'.repeat(256)]) assert.ok(validateFileEdit(name));
  for (const name of ['Отчёт за декабрь.pdf', 'a'.repeat(255), '😀'.repeat(255)]) assert.equal(validateFileEdit(name), '');
});

test('download filename uses UTF-8 or quoted Content-Disposition and a safe fallback', () => {
  assert.equal(downloadName("attachment; filename*=utf-8''%D0%A4%D0%B0%D0%B9%D0%BB%20%231.txt", 'other'), 'Файл #1.txt');
  assert.equal(downloadName('attachment; filename="file \\"quote\\".txt"', 'other'), 'file "quote".txt');
  assert.equal(downloadName("attachment; filename*=utf-8''%ZZ", 'fallback'), 'fallback');
  assert.equal(downloadName(null, 'fallback'), 'fallback');
});

test('binary API request returns the original bytes and attachment header with session cookies', async () => {
  const data = new Uint8Array([0, 1, 255, 37]);
  const fetch = mock.method(globalThis, 'fetch', async () => new Response(data, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="binary.bin"' } }));
  const result = await apiRequest('/api/files/id/download/', { responseType: 'blob', expectedStatus: 200 });
  assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()), data);
  assert.equal(fetch.mock.calls[0].arguments[1].credentials, 'same-origin');
  assert.equal(result.disposition, 'attachment; filename="binary.bin"');
});

test('JSON files can be downloaded while JSON errors remain API errors', async () => {
  mock.method(globalThis, 'fetch', async () => new Response('{"test":1}', { headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="data.json"' } }));
  assert.equal(await (await apiRequest('/api/files/id/download/', { responseType: 'blob' })).blob.text(), '{"test":1}');
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async () => new Response('{"detail":"Недоступен"}', { status: 404, headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(apiRequest('/api/files/id/download/', { responseType: 'blob' }), (error) => error.status === 404);
});

test('download rejects an unexpected successful JSON page without an attachment', async () => {
  mock.method(globalThis, 'fetch', async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(apiRequest('/api/files/id/download/', { responseType: 'blob' }));
});

test('public URLs only accept HTTP file links and never executable or internal addresses', () => {
  const url = 'https://cloud.example/api/shared/' + 'a'.repeat(43) + '/download/';
  assert.equal(publicFileURL({ url }), url);
  for (const value of ['javascript:alert(1)', 'file:///private/secret', url.replace('cloud.example', 'user:pass@cloud.example'),
    url.replace('/download/', '/'), url.replace('/shared/', '/files/'), url + '?extra=1', null]) {
    assert.throws(() => publicFileURL({ url: value }));
  }
});

test('file action errors do not expose server details or claim successful deletion', () => {
  for (const action of ['download', 'edit', 'delete', 'share']) {
    const message = fileActionError({ status: 500, data: { detail: '/private/path and secret' } }, action);
    assert.ok(message && !message.includes('/private') && !message.includes('secret'));
  }
  assert.ok(fileActionError({ status: 404 }, 'download').includes('Файл недоступен'));
  assert.ok(fileActionError({ status: 0 }, 'delete').includes('Обновите список'));
});
