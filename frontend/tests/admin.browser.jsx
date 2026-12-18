import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import App from '../src/App.jsx';
import { createAppStore } from '../src/store/index.js';
import { sessionAccepted } from '../src/store/authSlice.js';

const host = document.getElementById('application');
const originalFetch = window.fetch;
const admin = { id: 1, username: 'Admin7', full_name: 'Анна Смирнова', email: 'anna@example.com', is_staff: true };
const member = { id: 2, username: 'User7', full_name: 'Иван Петров', email: 'ivan@example.com', is_staff: false };
const path = '/api/admin/users/';
const cases = [];
const test = (name, run) => cases.push({ name, run });
const assert = condition => { if (!condition) throw new Error('Проверка не пройдена'); };
const json = (data, status = 200) => ({
  status, ok: status >= 200 && status < 300,
  headers: new Headers({ 'Content-Type': 'application/json' }),
  json: async () => structuredClone(data),
});
const find = selector => host.querySelector(selector);
const rows = () => [...host.querySelectorAll('tbody tr')];
const totals = () => [...host.querySelectorAll('dd')].map(cell => cell.textContent).join(',');
const click = async element => act(async () => element.click());
const confirm = () => click(find('dialog [type="submit"]'));
const cancel = () => click(find('dialog .secondary-button'));
const change = (index = 1) => click(rows()[index].querySelector('button'));
const remove = () => click(find('.remove-user'));
let root, store, current, records, requests;
const mutations = () => requests.filter(({ options }) => ['PATCH', 'DELETE'].includes(options.method));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mount(reply, user = admin) {
  if (root) await act(async () => root.unmount());
  requests = [];
  current = user;
  records = [
    { ...admin, files_count: 1, total_size_bytes: 200 },
    { ...member, files_count: 3, total_size_bytes: 2048, password: 'hidden-value', storage_relpath: 'hidden-path', share_token: 'hidden-token' },
  ];
  window.fetch = async (url, options) => {
    requests.push({ url, options });
    const custom = await reply?.(url, options);
    if (custom !== undefined) return custom;
    if (url === '/api/auth/me/') return current ? json(current) : json({}, 403);
    if (url === '/api/auth/csrf/') return json({ csrf_token: 'csrf-' + requests.length });
    if (url === '/api/auth/logout/') { current = null; return json({}); }
    if (url === '/api/files/') return json([]);
    if (url === path) return json(records);
    const target = records.find(record => url === path + record.id + '/');
    if (target && options.method === 'PATCH') {
      target.is_staff = JSON.parse(options.body).is_staff;
      if (target.id === current.id) current = { ...current, is_staff: target.is_staff };
      return json(target);
    }
    if (target && options.method === 'DELETE') {
      records = records.filter(record => record !== target);
      return json(null, 204);
    }
    throw new Error('Неожиданный запрос');
  };
  store = createAppStore();
  store.dispatch(sessionAccepted(user));
  root = createRoot(host);
  await act(async () => root.render(<StrictMode><Provider store={store}>
    <MemoryRouter initialEntries={['/admin']}><App /></MemoryRouter>
  </Provider></StrictMode>));
}

test('Загрузка без ложных нулей, разрешённые поля и статистика', async () => {
  let resolve;
  const response = new Promise(done => { resolve = done; });
  await mount(url => url === path ? response : undefined);
  assert(find('[role="status"]').textContent.includes('Загружаем') && !find('dd'));
  assert(requests.filter(({ url }) => url === path).length === 1);
  await act(async () => resolve(json(records)));
  assert(rows().length === 2 && totals() === '2,4');
  for (const text of ['User7', 'Иван Петров', 'ivan@example.com', 'Пользователь', '2 КиБ']) {
    assert(rows()[1].textContent.includes(text));
  }
  assert(rows()[0].textContent.includes('Администратор') && !rows()[0].querySelector('.remove-user'));
  assert(!host.innerHTML.includes('hidden-') && !JSON.stringify(store.getState()).includes(member.email));
});

test('Пустой список показывает нули и пояснение', async () => {
  await mount(url => url === path ? json([]) : undefined);
  assert(totals() === '0,0' && find('.files-empty') && !find('table'));
});

test('Сбой API и неверный ответ не раскрывают детали, повтор загружает список', async () => {
  let failed = true;
  await mount(url => url === path && failed ? json({ detail: '/private/storage' }, 500) : undefined);
  assert(find('[role="alert"]') && !host.textContent.includes('/private') && !find('table'));
  failed = false;
  await click(find('[role="alert"] button'));
  assert(rows().length === 2 && !find('[role="alert"]'));
  await mount(url => url === path ? json([{ ...member, files_count: -1 }]) : undefined);
  assert(find('[role="alert"]') && !find('table'));
});

test('Назначение и снятие роли требуют подтверждения, PATCH передаёт только is_staff', async () => {
  await mount();
  for (const role of [true, false]) {
    await change();
    assert(find('dialog').textContent.includes(member.username) && records[1].is_staff !== role);
    await confirm();
    const { url, options } = mutations().at(-1);
    assert(url === path + '2/' && options.method === 'PATCH' && options.body === JSON.stringify({ is_staff: role }));
    assert(rows()[1].textContent.includes(role ? 'Администратор' : 'Пользователь'));
    assert(!find('dialog') && totals() === '2,4');
  }
  assert(mutations().length === 2);
});

test('Защита последнего администратора при снятии прав и удалении', async () => {
  await mount((url, options) => {
    if (url === path) return json([records[0], { ...records[1], is_staff: true }]);
    if (['PATCH', 'DELETE'].includes(options.method)) return json({ is_staff: ['Запрещено'] }, 400);
  });
  await change(0);
  await confirm();
  assert(find('dialog [role="alert"]').textContent.includes('действующий администратор'));
  assert(store.getState().auth.isAdmin && rows()[0].textContent.includes('Администратор'));
  await cancel();
  await remove();
  await confirm();
  assert(find('dialog [role="alert"]').textContent.includes('действующий администратор') && rows().length === 2);
});

test('Снятие собственных прав обновляет сессию и открывает свои файлы', async () => {
  await mount();
  await change();
  await confirm();
  await change(0);
  assert(find('dialog').textContent.includes('потеряете доступ'));
  await confirm();
  assert(find('h1').textContent === 'Мои файлы' && !find('nav a[href="/admin"]'));
  assert(store.getState().auth.isAuthenticated && !store.getState().auth.isAdmin && !host.textContent.includes(member.email));
});

test('Отмена удаления и Escape не отправляют запрос, фокус возвращается', async () => {
  await mount();
  find('.remove-user').focus();
  await remove();
  assert(find('dialog').textContent.includes(member.username) && find('dialog').textContent.includes('файлы'));
  assert(document.activeElement === find('dialog .secondary-button'));
  await cancel();
  assert(document.activeElement === find('.remove-user'));
  await change();
  await act(async () => find('dialog').dispatchEvent(new Event('cancel', { cancelable: true })));
  assert(!find('dialog') && mutations().length === 0 && totals() === '2,4');
});

test('Удаление после 204 пересчитывает статистику, обе операции защищены CSRF', async () => {
  await mount();
  await change();
  await confirm();
  await remove();
  await confirm();
  assert(rows().length === 1 && totals() === '1,1' && !host.textContent.includes(member.email));
  const [patch, deletion] = mutations();
  assert(deletion.url === path + '2/' && deletion.options.body === undefined);
  assert([patch, deletion].every(({ options }) => options.credentials === 'same-origin' && options.headers.has('X-CSRFToken')));
  assert(patch.options.headers.get('X-CSRFToken') !== deletion.options.headers.get('X-CSRFToken'));
});

test('Ошибки удаления и CSRF сохраняют строку, статистику и сессию', async () => {
  for (const status of [403, 404, 500, 200]) {
    await mount((url, options) => options.method === 'DELETE'
      ? json({ detail: status === 403 ? 'Проверка CSRF не пройдена.' : '/private/storage' }, status) : undefined);
    await remove();
    await confirm();
    assert(find('dialog [role="alert"]') && rows().length === 2 && totals() === '2,4');
    assert(!host.textContent.includes('/private') && !find('[role="status"]') && store.getState().auth.isAdmin);
  }
});

test('Повторные подтверждения и закрытие во время операции заблокированы', async () => {
  for (const open of [change, remove]) {
    let resolve;
    await mount((url, options) => ['PATCH', 'DELETE'].includes(options.method) ? new Promise(done => { resolve = done; }) : undefined);
    await open();
    await confirm();
    await act(async () => {
      find('dialog form').requestSubmit();
      find('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    assert(find('dialog').open && !find('dialog button:enabled') && mutations().length === 1);
    await act(async () => resolve(json({}, 500)));
    assert(find('dialog [role="alert"]'));
  }
});

test('Гость и обычный пользователь не запрашивают административные данные', async () => {
  for (const user of [null, member]) {
    await mount(undefined, user);
    assert(find('h1').textContent === (user ? 'Доступ запрещён' : 'Вход'));
    assert(!requests.some(({ url }) => url.startsWith(path)) && !find('table'));
  }
});

test('Отказ при загрузке списка заново проверяет роль и скрывает данные', async () => {
  await mount(url => {
    if (url === path) {
      current = { ...admin, is_staff: false };
      return json({}, 403);
    }
  });
  assert(find('h1').textContent === 'Доступ запрещён' && !find('table, dd'));
  assert(store.getState().auth.isAuthenticated && !store.getState().auth.isAdmin);
});

test('403 от API отличает потерю прав от истечения сессии', async () => {
  for (const session of [null, { ...admin, is_staff: false }]) {
    await mount((url, options) => {
      if (options.method === 'PATCH') { current = session; return json({}, 403); }
    });
    await change();
    await confirm();
    assert(find('h1').textContent === (session ? 'Доступ запрещён' : 'Вход'));
    assert(!find('dialog, table, nav a[href="/admin"]') && !store.getState().auth.isAdmin);
  }
});

test('Потеря прав при возврате на вкладку закрывает подтверждение', async () => {
  await mount();
  await remove();
  current = { ...admin, is_staff: false };
  await act(async () => window.dispatchEvent(new Event('focus')));
  assert(!find('table, dialog') && find('h1').textContent === 'Доступ запрещён');
});

test('Выход и смена аккаунта отменяют старые запросы и очищают данные', async () => {
  await mount();
  await click(find('.logout-button'));
  assert(!find('table') && !host.textContent.includes(member.email));
  let resolve;
  await mount((url, options) => options.method === 'DELETE' ? new Promise(done => { resolve = done; }) : undefined);
  await remove();
  await confirm();
  current = member;
  await act(async () => store.dispatch(sessionAccepted(member)));
  assert(mutations()[0].options.signal.aborted);
  await act(async () => resolve(json({}, 403)));
  assert(store.getState().auth.user.id === member.id && !find('table, dialog'));
});

test('Таблица, длинные данные, кнопки и диалоги помещаются на экране', async () => {
  await mount(url => url === path ? json([records[0], {
    ...records[1], full_name: 'А'.repeat(150), email: 'm'.repeat(60) + '@example.com',
  }]) : undefined);
  const fits = element => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  };
  assert(document.documentElement.scrollWidth <= innerWidth && [...host.querySelectorAll('tbody button')].every(fits));
  if (innerWidth <= 760) assert(getComputedStyle(rows()[0]).display === 'block');
  for (const open of [change, remove]) {
    await open();
    assert(fits(find('dialog')) && find('dialog').scrollWidth <= find('dialog').clientWidth);
    await cancel();
  }
});

let passed = 0;
for (const { name, run } of cases) {
  const item = document.createElement('li');
  try { await run(); item.textContent = `PASS: ${name}`; passed += 1; }
  catch (error) { item.textContent = `FAIL: ${name} (${error.message}, ${error.stack?.split('\n')[2]?.trim()})`; }
  document.getElementById('results').append(item);
}
if (root) await act(async () => root.unmount());
window.fetch = originalFetch;
delete globalThis.IS_REACT_ACT_ENVIRONMENT;
document.getElementById('result').textContent = `Браузерные тесты: ${passed} из ${cases.length}`;
