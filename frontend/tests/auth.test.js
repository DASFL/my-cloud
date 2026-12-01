import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createAppStore } from '../src/store/index.js';
import { loadSession } from '../src/store/authSlice.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => mock.restoreAll());

test('Redux starts without a user or stored credentials', () => {
  assert.deepEqual(createAppStore().getState().auth, {
    user: null, isAuthenticated: false, isAdmin: false, status: 'idle', error: null,
  });
});

test('session bootstrap loads a user and their staff role', async () => {
  for (const is_staff of [false, true]) {
    const user = { id: 3, username: 'Alice7', full_name: 'Алиса', is_staff };
    mock.method(globalThis, 'fetch', async () => json(user));
    const store = createAppStore();
    await store.dispatch(loadSession());
    assert.deepEqual(store.getState().auth, { user, isAuthenticated: true, isAdmin: is_staff, status: 'succeeded', error: null });
    mock.restoreAll();
  }
});

test('401 and 403 represent a normal guest, not an application failure', async () => {
  for (const status of [401, 403]) {
    mock.method(globalThis, 'fetch', async () => json({ detail: 'Нет сессии' }, status));
    const store = createAppStore();
    await store.dispatch(loadSession());
    assert.deepEqual(store.getState().auth, { user: null, isAuthenticated: false, isAdmin: false, status: 'succeeded', error: null });
    mock.restoreAll();
  }
});

test('a server failure stays distinguishable from guest status and can be retried', async () => {
  let attempts = 0;
  mock.method(globalThis, 'fetch', async () => ++attempts === 1 ? json({ detail: 'Недоступно' }, 503) : json({ detail: 'Нет сессии' }, 403));
  const store = createAppStore();
  await store.dispatch(loadSession());
  assert.equal(store.getState().auth.status, 'failed');
  assert.equal(store.getState().auth.error, 'Недоступно');
  await store.dispatch(loadSession());
  assert.equal(store.getState().auth.status, 'succeeded');
  assert.equal(store.getState().auth.error, null);
});

test('loading is visible and duplicate pending requests are suppressed', async () => {
  let resolve;
  const fetch = mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done; }));
  const store = createAppStore();
  const first = store.dispatch(loadSession());
  assert.equal(store.getState().auth.status, 'loading');
  await store.dispatch(loadSession());
  assert.equal(fetch.mock.callCount(), 1);
  resolve(json({ detail: 'Нет сессии' }, 403));
  await first;
});

test('checking an expired session removes stale user and admin access', async () => {
  const store = createAppStore();
  store.dispatch(loadSession.fulfilled({ id: 4, is_staff: true }, 'initial'));
  mock.method(globalThis, 'fetch', async () => json({ detail: 'Нет сессии' }, 403));
  await store.dispatch(loadSession());
  assert.equal(store.getState().auth.user, null);
  assert.equal(store.getState().auth.isAdmin, false);
  assert.equal(store.getState().auth.isAuthenticated, false);
});
