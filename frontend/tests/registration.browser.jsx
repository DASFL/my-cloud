import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import App from '../src/App.jsx';
import { createAppStore } from '../src/store/index.js';
import { loadSession, sessionAccepted } from '../src/store/authSlice.js';

const host = document.getElementById('application');
const originalFetch = window.fetch;
const values = { username: 'Browser7', full_name: 'Тестовый Пользователь', email: 'browser@example.com', password: 'Example7!' };
const json = (data, status = 200) => ({ status, ok: status >= 200 && status < 300, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => data });
const assert = (condition) => { if (!condition) throw new Error('Проверка не пройдена'); };
const cases = [];
let root;
let store;
let calls;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mount(reply = () => json({ id: 2 }, 201), user = null) {
  if (root) await act(async () => root.unmount());
  calls = [];
  window.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path === '/api/files/' || path === '/api/admin/users/') return json([]);
    if (path === '/api/auth/me/') return json(user);
    if (path === '/api/auth/csrf/') return json({ csrf_token: 'browser-csrf-token' });
    return reply(path, options);
  };
  store = createAppStore();
  store.dispatch(sessionAccepted(user));
  root = createRoot(host);
  await act(async () => root.render(<Provider store={store}><MemoryRouter initialEntries={['/register']}><App /></MemoryRouter></Provider>));
}

async function fill(next = values) {
  await act(async () => {
    for (const [name, value] of Object.entries(next)) {
      const input = host.querySelector(`[name="${name}"]`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}

async function submit() {
  await act(async () => host.querySelector('form').requestSubmit());
}
const test = (name, run) => cases.push({ name, run });

test('Поля, подписи, подсказки и заполнение формы', async () => {
  await mount();
  await fill();
  for (const name of Object.keys(values)) {
    const input = host.querySelector(`[name="${name}"]`);
    assert(input.value === values[name]);
    assert(host.querySelector(`label[for="${input.id}"]`));
    assert(input.required && input.getAttribute('aria-describedby').includes(`${name}-hint`));
  }
  assert(host.querySelector('[name="password"]').type === 'password');
});

test('Ошибки валидации под полями, фокус и отсутствие запросов', async () => {
  await mount();
  await submit();
  assert(host.querySelectorAll('.field-error').length === 4);
  assert(document.activeElement.name === 'username');
  for (const [name, value] of [['username', '1bad'], ['email', 'wrong'], ['full_name', '   '], ['password', 'weak']]) {
    await fill({ ...values, [name]: value });
    await submit();
    assert(host.querySelector(`[name="${name}"]`).getAttribute('aria-invalid') === 'true');
    assert(host.querySelector(`#${name}-error`).textContent.length > 0);
  }
  assert(calls.length === 0);
});

test('POST с CSRF, 201, подтверждение и переход ко входу без авторизации', async () => {
  await mount();
  await fill();
  await submit();
  assert(calls.length === 2 && calls[0].path === '/api/auth/csrf/' && calls[1].path === '/api/auth/register/');
  assert(calls[1].options.headers.get('X-CSRFToken') === 'browser-csrf-token');
  assert(calls.every(({ options }) => options.credentials === 'same-origin'));
  assert(JSON.stringify(JSON.parse(calls[1].options.body)) === JSON.stringify(values));
  assert(host.querySelector('h1').textContent === 'Вход');
  assert(host.querySelector('[role="status"]').textContent.includes('Аккаунт создан'));
  assert(!store.getState().auth.isAuthenticated && store.getState().auth.user === null);
  assert(!JSON.stringify(store.getState()).includes(values.password));
  assert(!Object.values(localStorage).some((value) => value.includes(values.password)));
  assert(!Object.values(sessionStorage).some((value) => value.includes(values.password)));
  assert(host.querySelector('[name="password"]').value === '');
});

test('400: занятый логин, сохранение всех полей и успешное повторение', async () => {
  let attempts = 0;
  await mount(() => ++attempts === 1 ? json({ username: ['Этот логин уже занят.'] }, 400) : json({ id: 3 }, 201));
  await fill();
  await submit();
  assert(host.querySelector('#username-error').textContent === 'Этот логин уже занят.');
  assert(document.activeElement.name === 'username');
  for (const name of Object.keys(values)) assert(host.querySelector(`[name="${name}"]`).value === values[name]);
  await fill({ username: 'Another7' });
  await submit();
  assert(host.querySelector('h1').textContent === 'Вход');
});

test('Загрузка, блокировка двойной отправки и безопасная ошибка 503', async () => {
  let resolve;
  await mount(() => new Promise((done) => { resolve = done; }));
  await fill();
  await submit();
  assert(host.querySelector('fieldset').disabled && host.querySelector('button[type="submit"]').disabled);
  assert(host.querySelector('form').getAttribute('aria-busy') === 'true');
  assert(host.querySelector('[role="status"]').textContent.includes('Отправляем'));
  await submit();
  assert(calls.filter(({ path }) => path === '/api/auth/register/').length === 1);
  await act(async () => resolve(json({ detail: 'private database trace' }, 503)));
  assert(!host.querySelector('button[type="submit"]').disabled);
  assert(!host.textContent.includes('private database trace'));
  assert(host.querySelector('[role="alert"]').textContent.includes('временно недоступен'));
  assert(host.querySelector('[name="password"]').value === values.password);
});

test('Сетевая ошибка сохраняет форму и позволяет повторить запрос', async () => {
  await mount(() => { throw new TypeError('private network details'); });
  await fill();
  await submit();
  assert(host.querySelector('[role="alert"]').textContent.includes('связаться с сервером'));
  assert(host.querySelector('[name="email"]').value === values.email);
  assert(!host.querySelector('button[type="submit"]').disabled);
});

test('Авторизованные пользователь и администратор перенаправляются по роли', async () => {
  for (const is_staff of [false, true]) {
    await mount(undefined, { id: 5, full_name: 'Тестовый Пользователь', is_staff });
    assert(host.querySelector('h1').textContent === (is_staff ? 'Администрирование' : 'Мои файлы'));
    assert(!host.querySelector('form') && !calls.some(({ path }) => path === '/api/auth/register/'));
  }
});

test('Неожиданный 200 не считается успешной регистрацией', async () => {
  await mount(() => json({ id: 2 }, 200));
  await fill();
  await submit();
  assert(host.querySelector('h1').textContent === 'Регистрация');
  assert(host.querySelector('[role="alert"]').textContent.includes('Не удалось завершить'));
});

let passed = 0;
for (const { name, run } of cases) {
  const item = document.createElement('li');
  try {
    await run();
    item.textContent = `PASS: ${name}`;
    passed += 1;
  } catch (error) {
    item.textContent = `FAIL: ${name} (${error.stack?.split("\n")[2]?.trim()})`;
  }
  document.getElementById('results').append(item);
}
if (root) await act(async () => root.unmount());
window.fetch = originalFetch;
delete globalThis.IS_REACT_ACT_ENVIRONMENT;
document.getElementById('result').textContent = `Браузерные тесты: ${passed} из ${cases.length}`;
