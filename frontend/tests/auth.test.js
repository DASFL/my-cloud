import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createAppStore } from '../src/store/index.js';
import { loadSession, sessionAccepted } from '../src/store/authSlice.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => mock.restoreAll());

test('Redux starts without a user or stored credentials', () => {
  assert.deepEqual(createAppStore().getState().auth, {
    user: null, isAuthenticated: false, isAdmin: false, status: 'idle', error: null, requestId: null, logoutStatus: 'idle', logoutError: null,
  });
});

test('session bootstrap loads a user and their staff role', async () => {
  for (const is_staff of [false, true]) {
    const user = { id: 3, username: 'Alice7', full_name: 'Алиса', is_staff };
    mock.method(globalThis, 'fetch', async () => json(user));
    const store = createAppStore();
    await store.dispatch(loadSession());
    assert.deepEqual(store.getState().auth, { user, isAuthenticated: true, isAdmin: is_staff, status: 'succeeded', error: null, requestId: null, logoutStatus: 'idle', logoutError: null });
    mock.restoreAll();
  }
});

test('401 and 403 represent a normal guest, not an application failure', async () => {
  for (const status of [401, 403]) {
    mock.method(globalThis, 'fetch', async () => json({ detail: 'Нет сессии' }, status));
    const store = createAppStore();
    await store.dispatch(loadSession());
    assert.deepEqual(store.getState().auth, { user: null, isAuthenticated: false, isAdmin: false, status: 'succeeded', error: null, requestId: null, logoutStatus: 'idle', logoutError: null });
    mock.restoreAll();
  }
});

test('a server failure stays distinguishable from guest status and can be retried', async () => {
  let attempts = 0;
  mock.method(globalThis, 'fetch', async () => ++attempts === 1 ? json({ detail: 'Недоступно' }, 503) : json({ detail: 'Нет сессии' }, 403));
  const store = createAppStore();
  await store.dispatch(loadSession());
  assert.equal(store.getState().auth.status, 'failed');
  assert.ok(store.getState().auth.error.includes('Не удалось проверить сессию'));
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
  store.dispatch(sessionAccepted({ id: 4, is_staff: true }));
  mock.method(globalThis, 'fetch', async () => json({ detail: 'Нет сессии' }, 403));
  await store.dispatch(loadSession());
  assert.equal(store.getState().auth.user, null);
  assert.equal(store.getState().auth.isAdmin, false);
  assert.equal(store.getState().auth.isAuthenticated, false);
});

test('logout clears the current user only after server confirmation', async () => {
  const { logoutSession, sessionAccepted } = await import('../src/store/authSlice.js');
  const store = createAppStore();
  store.dispatch(sessionAccepted({ id: 5, is_staff: true }));
  let resolve;
  mock.method(globalThis, 'fetch', async (path) => path.endsWith('/csrf/') ? json({ csrf_token: 'token' }) : new Promise((done) => { resolve = done; }));
  const request = store.dispatch(logoutSession());
  while (!resolve) await new Promise((done) => setTimeout(done, 0));
  assert.equal(store.getState().auth.isAuthenticated, true);
  assert.equal(store.getState().auth.logoutStatus, 'loading');
  resolve(json({ detail: 'OK' }));
  await request;
  assert.equal(store.getState().auth.user, null);
  assert.equal(store.getState().auth.isAdmin, false);
  assert.equal(store.getState().auth.status, 'succeeded');
});

test('logout error preserves the user and permits retry', async () => {
  const { logoutSession, sessionAccepted } = await import('../src/store/authSlice.js');
  const store = createAppStore();
  const user = { id: 5, is_staff: false };
  store.dispatch(sessionAccepted(user));
  let attempts = 0;
  mock.method(globalThis, 'fetch', async (path) => path.endsWith('/csrf/') ? json({ csrf_token: 'token' }) : ++attempts === 1 ? json({ detail: 'private details' }, 503) : json({ detail: 'OK' }));
  await store.dispatch(logoutSession());
  assert.deepEqual(store.getState().auth.user, user);
  assert.equal(store.getState().auth.logoutStatus, 'failed');
  assert.ok(!store.getState().auth.logoutError.includes('private details'));
  await store.dispatch(logoutSession());
  assert.equal(store.getState().auth.isAuthenticated, false);
});

test('duplicate logout requests are suppressed', async () => {
  const { logoutSession, sessionAccepted } = await import('../src/store/authSlice.js');
  const store = createAppStore();
  store.dispatch(sessionAccepted({ id: 5, is_staff: false }));
  let resolve;
  let posts = 0;
  mock.method(globalThis, 'fetch', async (path) => {
    if (path.endsWith('/csrf/')) return json({ csrf_token: 'token' });
    posts += 1;
    return new Promise((done) => { resolve = done; });
  });
  const request = store.dispatch(logoutSession());
  await store.dispatch(logoutSession());
  while (!resolve) await new Promise((done) => setTimeout(done, 0));
  assert.equal(posts, 1);
  resolve(json({ detail: 'OK' }));
  await request;
});

test('an old session response cannot restore an account after logout', async () => {
  const { logoutSession, sessionAccepted } = await import('../src/store/authSlice.js');
  const store = createAppStore();
  store.dispatch(sessionAccepted({ id: 5, is_staff: true }));
  let resolve;
  mock.method(globalThis, 'fetch', async () => new Promise((done) => { resolve = done; }));
  const pending = store.dispatch(loadSession());
  store.dispatch(logoutSession.pending('logout'));
  store.dispatch(logoutSession.fulfilled(undefined, 'logout'));
  resolve(json({ id: 5, is_staff: true }));
  await pending;
  assert.equal(store.getState().auth.user, null);
  assert.equal(store.getState().auth.isAuthenticated, false);
});

test('accepting another account invalidates old responses and replaces its role', async () => {
  const store = createAppStore();
  store.dispatch(sessionAccepted({ id: 1, full_name: 'Старое имя', is_staff: true }));
  let resolve;
  mock.method(globalThis, 'fetch', async () => new Promise((done) => { resolve = done; }));
  const pending = store.dispatch(loadSession());
  store.dispatch(sessionAccepted({ id: 2, full_name: 'Новое имя', is_staff: false }));
  resolve(json({ id: 1, full_name: 'Старое имя', is_staff: true }));
  await pending;
  assert.equal(store.getState().auth.user.id, 2);
  assert.equal(store.getState().auth.isAdmin, false);
});

test('session revalidation removes a revoked admin role', async () => {
  const store = createAppStore();
  store.dispatch(sessionAccepted({ id: 1, is_staff: true }));
  mock.method(globalThis, 'fetch', async () => json({ id: 1, is_staff: false }));
  await store.dispatch(loadSession());
  assert.equal(store.getState().auth.isAuthenticated, true);
  assert.equal(store.getState().auth.isAdmin, false);
});
