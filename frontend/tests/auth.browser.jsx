import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import App from '../src/App.jsx';
import { createAppStore } from '../src/store/index.js';
import { loadSession, sessionAccepted } from '../src/store/authSlice.js';

const host = document.getElementById('application');
const originalFetch = window.fetch;
const password = 'Example7!';
const user = { id: 2, username: 'Alice7', full_name: 'Тестовый Пользователь', email: 'alice@example.invalid', is_staff: false };
const admin = { ...user, id: 3, username: 'Admin7', full_name: 'Тестовый Администратор', is_staff: true };
const json = (data, status = 200) => ({ status, ok: status >= 200 && status < 300, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => data });
const assert = (condition) => { if (!condition) throw new Error('Проверка не пройдена'); };
const cases = [];
const test = (name, run) => cases.push({ name, run });
let root;
let store;
let calls;
let currentUser;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mount({ authenticated = null, path = '/login', reply, bootstrap = false } = {}) {
  if (root) await act(async () => root.unmount());
  calls = [];
  currentUser = authenticated;
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    const custom = await reply?.(url, options);
    if (custom !== undefined) {
      if (url.endsWith('/login/') && custom.status === 200) currentUser = await custom.json();
      return custom;
    }
    if (url.endsWith('/csrf/')) return json({ csrf_token: `csrf-${calls.length}` });
    if (url.endsWith('/me/')) return currentUser ? json(currentUser) : json({ detail: 'Нет сессии' }, 403);
    if (url === '/api/files/' || url === '/api/admin/users/') return json([]);
    if (url.endsWith('/login/')) {
      const body = JSON.parse(options.body);
      if (body.password !== password || !['Alice7', 'Admin7'].includes(body.username)) return json({ detail: 'Неверный логин или пароль.' }, 403);
      currentUser = body.username === 'Admin7' ? admin : user;
      return json(currentUser);
    }
    if (url.endsWith('/logout/')) { currentUser = null; return json({ detail: 'Вы вышли из аккаунта.' }); }
    throw new Error('Неожиданный маршрут');
  };
  store = createAppStore();
  if (!bootstrap) store.dispatch(sessionAccepted(authenticated));
  root = createRoot(host);
  await act(async () => {
    if (bootstrap) store.dispatch(loadSession());
    root.render(<Provider store={store}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></Provider>);
  });
}

async function fill(username = 'Alice7', value = password) {
  await act(async () => {
    for (const [name, text] of [['username', username], ['password', value]]) {
      const input = host.querySelector(`[name="${name}"]`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}
async function submit() { await act(async () => host.querySelector('form').requestSubmit()); }
async function logout() { await act(async () => host.querySelector('.logout-button').click()); }
async function refresh() { await act(async () => window.dispatchEvent(new Event('focus'))); }
const heading = () => host.querySelector('h1')?.textContent;

test('Форма входа: подписи, обязательные поля и фокус', async () => {
  await mount();
  assert(host.querySelector('label[for="login-username"]') && host.querySelector('label[for="login-password"]'));
  await submit();
  assert(host.querySelectorAll('.field-error').length === 2);
  assert(document.activeElement.name === 'username');
  assert(calls.length === 0);
});

test('Вход пользователя: Redux, CSRF, раздел files и навигация', async () => {
  await mount();
  await fill();
  await submit();
  assert(heading() === 'Мои файлы');
  assert(store.getState().auth.user.id === user.id && !store.getState().auth.isAdmin);
  assert(host.querySelector('.user-name').textContent === user.full_name && host.querySelector('.logout-button'));
  const login = calls.find(({ url }) => url.endsWith('/login/'));
  assert(login.options.headers.get('X-CSRFToken') === 'csrf-1');
  assert(calls.every(({ options }) => options.credentials === 'same-origin'));
  for (const secret of [password, 'csrf-1']) {
    assert(!JSON.stringify(store.getState()).includes(secret));
    assert(!Object.values(localStorage).some((value) => value.includes(secret)));
    assert(!Object.values(sessionStorage).some((value) => value.includes(secret)));
  }
});

test('Вход администратора открывает admin; гостевые формы закрываются по роли', async () => {
  await mount();
  await fill('Admin7');
  await submit();
  assert(heading() === 'Администрирование' && store.getState().auth.isAdmin);
  for (const authenticated of [user, admin]) {
    for (const path of ['/login', '/register']) {
      await mount({ authenticated, path });
      assert(heading() === (authenticated.is_staff ? 'Администрирование' : 'Мои файлы'));
      assert(!host.querySelector('form'));
    }
  }
});

test('Неверные данные: одинаковая ошибка, логин сохранён, пароль очищен', async () => {
  let message;
  for (const name of ['Alice7', 'Nobody7']) {
    await mount();
    await fill(name, 'WrongPassword7!');
    await submit();
    const text = host.querySelector('[role="alert"]').textContent;
    if (message) assert(text === message);
    message = text;
    assert(host.querySelector('[name="username"]').value === name);
    assert(host.querySelector('[name="password"]').value === '');
    assert(!store.getState().auth.isAuthenticated);
  }
});

test('Во время входа повторная отправка заблокирована', async () => {
  let resolve;
  await mount({ reply: (url) => url.endsWith('/login/') ? new Promise((done) => { resolve = done; }) : undefined });
  await fill();
  await submit();
  assert(host.querySelector('fieldset').disabled && host.querySelector('button[type="submit"]').disabled);
  await submit();
  assert(calls.filter(({ url }) => url.endsWith('/login/')).length === 1);
  await act(async () => resolve(json(user)));
  assert(heading() === 'Мои файлы');
});

test('Сетевая ошибка входа не раскрывает детали и сохраняет логин', async () => {
  await mount({ reply: (url) => { if (url.endsWith('/login/')) throw new TypeError('private details'); } });
  await fill();
  await submit();
  assert(host.querySelector('[role="alert"]').textContent.includes('Нет связи'));
  assert(!host.textContent.includes('private details'));
  assert(host.querySelector('[name="username"]').value === 'Alice7');
  assert(host.querySelector('[name="password"]').value === '');
});

test('Ошибка выхода сохраняет сессию, повторный выход очищает Redux и меню', async () => {
  let attempts = 0;
  await mount({ authenticated: user, path: '/files', reply: (url) => url.endsWith('/logout/') && ++attempts === 1 ? json({ detail: 'private details' }, 503) : undefined });
  await logout();
  assert(heading() === 'Мои файлы' && store.getState().auth.isAuthenticated);
  assert(host.querySelector('[role="alert"]').textContent.includes('Не удалось выйти'));
  assert(!host.textContent.includes('private details'));
  await logout();
  assert(heading() === 'Вход' && !store.getState().auth.isAuthenticated);
  assert(!host.querySelector('.logout-button') && !host.querySelector('.user-name'));
  const mutations = calls.filter(({ url }) => url.endsWith('/logout/'));
  assert(mutations.length === 2 && mutations.every(({ options }) => options.headers.has('X-CSRFToken')));
});

test('Истечение сессии и снятие is_staff учитываются после обновления с сервера', async () => {
  await mount({ authenticated: user, path: '/files' });
  currentUser = null;
  await refresh();
  assert(heading() === 'Вход' && !store.getState().auth.isAuthenticated);
  await mount({ authenticated: admin, path: '/admin' });
  currentUser = { ...admin, is_staff: false };
  await refresh();
  assert(heading() === 'Доступ запрещён');
  assert(store.getState().auth.isAuthenticated && !store.getState().auth.isAdmin);
  assert(!host.querySelector('nav a[href="/admin"]'));
});

test('Восстановление сессии ждёт сервер и не показывает преждевременный редирект', async () => {
  let resolve;
  await mount({ authenticated: user, path: '/files', bootstrap: true, reply: (url) => url.endsWith('/me/') ? new Promise((done) => { resolve = done; }) : undefined });
  assert(host.querySelector('[role="status"]').textContent.includes('Проверяем сессию'));
  assert(!host.querySelector('h1'));
  await act(async () => resolve(json(user)));
  assert(heading() === 'Мои файлы');
});

let passed = 0;
for (const { name, run } of cases) {
  const item = document.createElement('li');
  try { await run(); item.textContent = `PASS: ${name}`; passed += 1; }
  catch (error) { item.textContent = `FAIL: ${name} (${error.stack?.split('\n')[2]?.trim()})`; }
  document.getElementById('results').append(item);
}
if (root) await act(async () => root.unmount());
window.fetch = originalFetch;
delete globalThis.IS_REACT_ACT_ENVIRONMENT;
document.getElementById('result').textContent = `Браузерные тесты: ${passed} из ${cases.length}`;
