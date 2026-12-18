import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { createAppStore } from '../src/store/index.js';
import { loadSession, sessionAccepted } from '../src/store/authSlice.js';

let server;
let App;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
  App = (await server.ssrLoadModule('/src/App.jsx')).default;
});
after(async () => { await server?.close(); });

function render(path, user = null, status = 'succeeded') {
  const store = createAppStore();
  if (status === 'succeeded') store.dispatch(sessionAccepted(user));
  if (status === 'loading') store.dispatch(loadSession.pending('test'));
  if (status === 'failed') { store.dispatch(loadSession.pending('test')); store.dispatch(loadSession.rejected(null, 'test', undefined, 'Нет связи')); }
  return renderToString(createElement(Provider, { store },
    createElement(MemoryRouter, { initialEntries: [path] }, createElement(App))));
}

const user = { id: 2, full_name: 'Алиса', is_staff: false };
const admin = { ...user, is_staff: true };

test('public routes show their pages and the guest navigation', () => {
  for (const [path, title] of [['/', 'Ваши файлы в My Cloud'], ['/login', 'Вход'], ['/register', 'Регистрация']]) {
    const html = render(path);
    assert.ok(html.includes(`<h1>${title}</h1>`));
    assert.ok(html.includes('href="/login"'));
    assert.ok(html.includes('href="/register"'));
    assert.ok(!html.includes('href="/admin"'));
  }
});

test('an unknown address displays the not-found page', () => {
  assert.ok(render('/does-not-exist').includes('<h1>Страница не найдена</h1>'));
});

test('guest routes never render private content', () => {
  assert.ok(!render('/files').includes('>Мои файлы</h1>'));
  assert.ok(!render('/admin').includes('<h1>Администрирование</h1>'));
});

test('regular user can open files but cannot open administration', () => {
  const files = render('/files', user);
  assert.ok(files.includes('>Мои файлы</h1>'));
  assert.ok(!files.includes('href="/login"'));
  assert.ok(!files.includes('href="/admin"'));
  assert.ok(render('/admin', user).includes('<h1>Доступ запрещён</h1>'));
});

test('admin sees both private sections and their navigation', () => {
  const html = render('/admin', admin);
  assert.ok(html.includes('<h1>Администрирование</h1>'));
  assert.ok(html.includes('href="/files"'));
  assert.ok(html.includes('href="/admin"'));
  assert.ok(render('/files', admin).includes('>Мои файлы</h1>'));
});

test('selected storage is protected before any files or controls render', () => {
  const path = '/admin/users/7/files';
  assert.ok(!render(path).includes('Загружаем список пользователей'));
  assert.ok(render(path, user).includes('Доступ запрещён'));
  assert.ok(render(path, admin).includes('Загружаем список пользователей'));
  assert.ok(!render(path, admin, 'loading').includes('Загрузить файл'));
});

test('loading does not flash a login page or render protected content', () => {
  const html = render('/admin', null, 'loading');
  assert.ok(html.includes('Проверяем сессию'));
  assert.ok(!html.includes('<h1>Администрирование</h1>'));
  assert.ok(!html.includes('href="/login"'));
});

test('session errors offer a real retry and keep protected pages closed', () => {
  const html = render('/files', null, 'failed');
  assert.ok(html.includes('role="alert"'));
  assert.ok(html.includes('Повторить проверку'));
  assert.ok(!html.includes('>Мои файлы</h1>'));
});

test('registration markup contains labelled fields, hints and a password input', () => {
  const html = render('/register');
  for (const name of ['username', 'full_name', 'email', 'password']) {
    assert.ok(html.includes(`for="register-${name}"`));
    assert.ok(html.includes(`name="${name}"`));
    assert.ok(html.includes(`id="${name}-hint"`));
  }
  assert.ok(html.includes('type="password"'));
  assert.ok(html.includes('autoComplete="new-password"'));
  assert.ok(html.includes('Зарегистрироваться'));
  assert.ok(html.includes('Перейти ко входу'));
});

test('login page displays registration success without authorizing the guest', () => {
  const html = render({ pathname: '/login', state: { registrationComplete: true } });
  assert.ok(html.includes('Аккаунт создан. Теперь можно войти.'));
  assert.ok(html.includes('href="/register"'));
  assert.ok(!html.includes('href="/files"'));
});

test('login has accessible fields and navigation changes with the session', () => {
  const guest = render('/login');
  assert.ok(guest.includes('for="login-username"') && guest.includes('for="login-password"'));
  assert.ok(guest.includes('autoComplete="current-password"'));
  assert.ok(guest.includes('>Войти</button>') && guest.includes('href="/register"'));
  const authenticated = render('/files', user);
  assert.ok(authenticated.includes('>Выйти</button>'));
  assert.ok(!guest.includes('>Выйти</button>'));
});
