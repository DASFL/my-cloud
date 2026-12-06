import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { ApiError, apiRequest } from '../src/api/client.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => mock.restoreAll());

test('GET uses a relative API URL, session cookies and JSON', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => json({ id: 2 }));
  assert.deepEqual(await apiRequest('/api/auth/me/'), { id: 2 });
  const [path, options] = fetch.mock.calls[0].arguments;
  assert.equal(path, '/api/auth/me/');
  assert.equal(options.credentials, 'same-origin');
  assert.equal(options.headers.get('Accept'), 'application/json');
  assert.equal(options.headers.has('X-CSRFToken'), false);
});

test('POST, PATCH and DELETE get a fresh CSRF token and preserve cookies', async () => {
  const calls = [];
  mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push({ path, options });
    return path.endsWith('/csrf/') ? json({ csrf_token: `fresh-${calls.length}` }) : new Response(null, { status: 204 });
  });
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    assert.equal(await apiRequest('/api/example/', { method, body: { comment: 'Текст' } }), null);
  }
  assert.equal(calls.length, 6);
  for (let index = 0; index < calls.length; index += 2) {
    assert.equal(calls[index].path, '/api/auth/csrf/');
    assert.equal(calls[index].options.credentials, 'same-origin');
    assert.equal(calls[index + 1].options.headers.get('X-CSRFToken'), `fresh-${index + 1}`);
    assert.equal(calls[index + 1].options.body, JSON.stringify({ comment: 'Текст' }));
  }
});

test('multipart does not manually set Content-Type', async () => {
  const fetch = mock.method(globalThis, 'fetch', async (path) => path.endsWith('/csrf/') ? json({ csrf_token: 'token' }) : json({ id: 'file' }));
  const body = new FormData();
  body.set('file', new Blob(['bytes']), 'example.txt');
  await apiRequest('/api/files/', { method: 'POST', body });
  assert.equal(fetch.mock.calls[1].arguments[1].headers.has('Content-Type'), false);
  assert.equal(fetch.mock.calls[1].arguments[1].body, body);
});

test('HTTP error preserves status and field errors', async () => {
  mock.method(globalThis, 'fetch', async () => json({ username: ['Занято'] }, 400));
  await assert.rejects(apiRequest('/api/example/'), (error) => error instanceof ApiError && error.status === 400 && error.data.username[0] === 'Занято');
});

test('invalid JSON and successful non-JSON responses are handled as errors', async () => {
  for (const response of [new Response('{', { headers: { 'Content-Type': 'application/json' } }), new Response('<html>')]) {
    mock.method(globalThis, 'fetch', async () => response);
    await assert.rejects(apiRequest('/api/example/'), ApiError);
    mock.restoreAll();
  }
});

test('HTML error responses do not enter the UI as markup', async () => {
  mock.method(globalThis, 'fetch', async () => new Response('<html>internal details</html>', { status: 502 }));
  await assert.rejects(apiRequest('/api/example/'), (error) => error.status === 502 && !error.message.includes('internal details'));
});

test('a failed CSRF bootstrap prevents the mutation', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => json({ detail: 'Unavailable' }, 503));
  await assert.rejects(apiRequest('/api/example/', { method: 'POST' }), ApiError);
  assert.equal(fetch.mock.callCount(), 1);
});

test('network errors and external URLs are rejected', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
  await assert.rejects(apiRequest('/api/auth/me/'), (error) => error.status === 0);
  await assert.rejects(apiRequest('https://example.com/api/'));
  assert.equal(fetch.mock.callCount(), 1);
});

test('registration requires the expected 201 response', async () => {
  for (const status of [201, 200]) {
    mock.method(globalThis, 'fetch', async () => json({ id: 1 }, status));
    if (status === 201) assert.deepEqual(await apiRequest('/api/example/', { expectedStatus: 201 }), { id: 1 });
    else await assert.rejects(apiRequest('/api/example/', { expectedStatus: 201 }), ApiError);
    mock.restoreAll();
  }
});

test('cancellation signal applies to both CSRF bootstrap and mutation', async () => {
  const controller = new AbortController();
  const fetch = mock.method(globalThis, 'fetch', async (path) => path.endsWith('/csrf/') ? json({ csrf_token: 'token' }) : json({ id: 1 }, 201));
  await apiRequest('/api/auth/register/', { method: 'POST', signal: controller.signal, expectedStatus: 201 });
  assert.ok(fetch.mock.calls.every(({ arguments: [, options] }) => options.signal === controller.signal));
  assert.ok(fetch.mock.calls.every(({ arguments: [, options] }) => !Object.hasOwn(options, 'expectedStatus')));
});
