import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import App from '../src/App.jsx';
import { createAppStore } from '../src/store/index.js';
import { sessionAccepted } from '../src/store/authSlice.js';

const host = document.getElementById('application');
const originalFetch = window.fetch;
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const originalClick = HTMLAnchorElement.prototype.click;
const originalURL = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
const user = { id: 2, username: 'Actions7', full_name: 'Тест действий', is_staff: false };
const publicURL = location.origin + '/api/shared/' + 'a'.repeat(43) + '/download/';
const json = (data, status = 200) => ({ status, ok: status >= 200 && status < 300, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => data });
const assert = (value) => { if (!value) throw new Error('Проверка не пройдена'); };
const cases = [];
const test = (name, run) => cases.push({ name, run });
let root, store, calls, records, currentUser, downloads, copied, revoked, blobs;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mount(reply, denyClipboard = false) {
  if (root) await act(async () => root.unmount());
  calls = []; downloads = []; copied = []; revoked = []; blobs = [];
  currentUser = user;
  records = [
    { id: 'one', original_name: 'Документ.txt', comment: 'Комментарий', size_bytes: 3, created_at: '2026-12-16T03:00:00Z', last_downloaded_at: null },
    { id: 'two', original_name: 'Сосед.txt', comment: '', size_bytes: 4, created_at: '2026-12-15T03:00:00Z', last_downloaded_at: null },
  ];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => {
    if (denyClipboard) throw new DOMException('Denied', 'NotAllowedError');
    copied.push(text);
  } } });
  HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, href: this.href }); };
  URL.createObjectURL = (blob) => { blobs.push(blob); return originalURL.call(URL, blob); };
  URL.revokeObjectURL = (url) => { revoked.push(url); originalRevoke.call(URL, url); };
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    const custom = await reply?.(url, options);
    if (custom !== undefined) return custom;
    if (url === '/api/auth/me/') return json(currentUser, currentUser ? 200 : 403);
    if (url === '/api/auth/csrf/') return json({ csrf_token: 'action-csrf-' + calls.length });
    if (url === '/api/files/') return json(currentUser?.id === user.id ? [...records] : []);
    if (url.endsWith('/download/')) {
      records[0].last_downloaded_at = new Date().toISOString();
      return { status: 200, ok: true, headers: new Headers({ 'Content-Disposition': "attachment; filename*=utf-8''%D0%A4%D0%B0%D0%B9%D0%BB%20%231.txt" }), blob: async () => new Blob(['abc']) };
    }
    if (url.endsWith('/share/')) return json({ url: publicURL });
    if (options.method === 'PATCH') { records[0] = { ...records[0], ...JSON.parse(options.body) }; return json(records[0]); }
    if (options.method === 'DELETE') { records.shift(); return { status: 204, ok: true, headers: new Headers() }; }
    throw new Error('Неожиданный endpoint');
  };
  store = createAppStore(); store.dispatch(sessionAccepted(user));
  root = createRoot(host);
  await act(async () => root.render(<Provider store={store}><MemoryRouter initialEntries={['/files']}><App /></MemoryRouter></Provider>));
}
async function menu() { await act(async () => host.querySelector('.file-actions summary').click()); }
async function choose(text) {
  await menu();
  await act(async () => [...host.querySelectorAll('.file-actions-list button')].find(button => button.textContent === text).click());
}
async function fill(id, value) {
  const field = host.querySelector('#' + id);
  await act(async () => {
    const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submit() { await act(async () => host.querySelector('dialog form').requestSubmit()); }
const mutations = () => calls.filter(({ options }) => ['POST', 'PATCH', 'DELETE'].includes(options.method));
const stats = () => [...host.querySelectorAll('.files-summary dd')].map(n => n.textContent).join(',');

test('Меню открывается, закрывается через Escape и по нажатию вне меню', async () => {
  await mount(); await menu();
  const details = host.querySelector('.file-actions');
  assert(details.open && details.querySelectorAll('button').length === 4);
  await act(async () => details.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert(!details.open && document.activeElement === details.querySelector('summary'));
  await menu();
  await act(async () => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  assert(!details.open);
});

test('Меню у нижнего края и окна редактирования и удаления помещаются в экран', async () => {
  await mount();
  const details = host.querySelector('.file-actions');
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth
      && rect.top >= 0 && rect.bottom <= innerHeight;
  };
  details.scrollIntoView({ block: 'end' });
  const opened = new Promise(resolve => details.addEventListener('toggle', resolve, { once: true }));
  await menu();
  await opened;
  assert([...details.querySelectorAll('button')].every(visible));
  await menu();
  for (const title of ['Редактировать', 'Удалить']) {
    await choose(title);
    assert(visible(host.querySelector('dialog')));
    await act(async () => host.querySelector('dialog .secondary-button').click());
  }
  assert(document.documentElement.scrollWidth <= innerWidth);
});

test('Скачивание сохраняет байты и актуальное имя; дата обновляется, URL освобождается', async () => {
  await mount(); await choose('Скачать');
  assert(downloads.length === 1 && downloads[0].name === 'Файл #1.txt');
  assert(await blobs[0].text() === 'abc' && records[0].last_downloaded_at !== null);
  assert(!host.querySelector('tbody tr').textContent.includes('Ещё не скачивали'));
  await new Promise(done => setTimeout(done, 1100));
  assert(revoked.includes(downloads[0].href));
});

test('Ошибка скачивания не создаёт download и не раскрывает пути', async () => {
  await mount((url) => url.endsWith('/download/') ? json({ detail: '/private/path' }, 404) : undefined);
  await choose('Скачать');
  assert(downloads.length === 0 && host.querySelector('[role="alert"]').textContent.includes('Файл недоступен'));
  assert(!host.textContent.includes('/private/path') && records[0].last_downloaded_at === null);
});

test('PATCH переименовывает только имя и сохраняет размер/комментарий', async () => {
  await mount(); await choose('Редактировать');
  assert(host.querySelector('#edit-name').value === 'Документ.txt' && host.querySelector('#edit-comment').value === 'Комментарий');
  await fill('edit-name', 'Новое имя.txt'); await submit();
  assert(!host.querySelector('dialog') && records[0].original_name === 'Новое имя.txt' && records[0].comment === 'Комментарий');
  assert(document.activeElement === host.querySelector('.file-actions summary'));
  assert(Object.keys(JSON.parse(mutations()[0].options.body)).join(',') === 'original_name' && stats() === '2,7 Б');
});

test('Комментарий меняется и очищается; допускается изменение обоих полей', async () => {
  await mount();
  for (const text of ['Новый комментарий', '']) {
    await choose('Редактировать'); await fill('edit-comment', text); await submit();
    assert(records[0].comment === text && records[0].original_name === 'Документ.txt');
  }
  await choose('Редактировать'); await fill('edit-name', 'Оба поля.txt'); await fill('edit-comment', 'Оба'); await submit();
  assert(records[0].original_name === 'Оба поля.txt' && records[0].comment === 'Оба');
});

test('Валидация клиента и сервера сохраняет форму и показывает безопасные ошибки поля', async () => {
  let attempts = 0;
  await mount((url, options) => options.method === 'PATCH' && ++attempts === 1 ? json({ original_name: ['private server detail'] }, 400) : undefined);
  await choose('Редактировать'); await fill('edit-name', '../name'); await submit();
  assert(host.querySelector('#edit-name-error') && mutations().length === 0);
  await fill('edit-name', 'Имя.txt'); await submit();
  assert(host.querySelector('dialog') && host.querySelector('#edit-name-error') && !host.textContent.includes('private server detail'));
  assert(host.querySelector('#edit-name').value === 'Имя.txt');
  await submit(); assert(!host.querySelector('dialog'));
});

test('Отмена удаления не отправляет DELETE; подтверждение 204 обновляет статистику', async () => {
  await mount(); await choose('Удалить');
  assert(host.querySelector('.delete-confirmation').textContent.includes('Документ.txt'));
  await act(async () => host.querySelector('dialog .secondary-button').click());
  assert(mutations().length === 0 && stats() === '2,7 Б');
  await choose('Удалить'); await submit();
  assert(!host.querySelector('dialog') && stats() === '1,4 Б' && host.querySelectorAll('tbody tr').length === 1);
  assert(records[0].original_name === 'Сосед.txt' && host.textContent.includes('Файл удалён.'));
  assert(document.activeElement === host.querySelector('.files-heading button'));
});

test('Сбой удаления не удаляет строку и не показывает ложный успех', async () => {
  await mount((url, options) => options.method === 'DELETE' ? json({ detail: '/private/path' }, 500) : undefined);
  await choose('Удалить'); await submit();
  assert(host.querySelector('dialog [role="alert"]') && records.length === 2 && stats() === '2,7 Б');
  assert(!host.textContent.includes('Файл удалён.') && !host.textContent.includes('/private/path'));
});

test('Ожидание блокирует повтор PATCH/DELETE и Escape', async () => {
  for (const type of ['Редактировать', 'Удалить']) {
    let resolve;
    await mount((url, options) => ['PATCH', 'DELETE'].includes(options.method) ? new Promise(done => { resolve = done; }) : undefined);
    await choose(type);
    if (type === 'Редактировать') await fill('edit-name', 'Новое.txt');
    await submit(); await submit();
    assert(mutations().length === 1 && [...host.querySelectorAll('dialog button')].every(button => button.disabled));
    await act(async () => host.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true })));
    assert(host.querySelector('dialog').open);
    await act(async () => resolve(type === 'Редактировать' ? json(records[0]) : { status: 204, ok: true, headers: new Headers() }));
    assert(!host.querySelector('dialog'));
  }
});

test('Создание и повторное копирование ссылки не меняют таблицу и не сохраняют токены', async () => {
  await mount(); await choose('Скопировать ссылку'); await choose('Скопировать ссылку');
  assert(copied.length === 2 && copied.every(url => url === publicURL));
  assert(mutations().filter(({ url }) => url.endsWith('/share/')).length === 2);
  assert(host.textContent.includes('Ссылка скопирована.') && !host.querySelector('table').textContent.includes('a'.repeat(43)));
  assert(!Object.values(localStorage).some(value => value.includes(publicURL)));
});

test('Отказ Clipboard API открывает доступное поле ручного копирования', async () => {
  await mount(undefined, true); await choose('Скопировать ссылку');
  assert(host.querySelector('dialog #share-url').readOnly && host.querySelector('#share-url').value === publicURL);
  assert(document.activeElement.id === 'share-url' && !host.textContent.includes('Ссылка скопирована.'));
});

test('Все изменения используют CSRF и cookie; скачивание остаётся GET', async () => {
  await mount(); await choose('Редактировать'); await fill('edit-comment', 'CSRF'); await submit();
  await choose('Скопировать ссылку'); await choose('Удалить'); await submit();
  assert(mutations().length === 3 && mutations().every(({ options }) => options.headers.get('X-CSRFToken')?.startsWith('action-csrf-') && options.credentials === 'same-origin'));
  assert(mutations().find(({ options }) => options.method === 'DELETE').options.body === undefined);
});

test('Истечение сессии закрывает операции и переводит на вход', async () => {
  for (const type of ['Скачать', 'Редактировать', 'Удалить', 'Скопировать ссылку']) {
    await mount((url, options) => /\/one\//.test(url) ? json({ detail: 'Нет сессии' }, 403) : undefined);
    await choose(type);
    if (type === 'Редактировать') { await fill('edit-comment', 'Expired'); await submit(); }
    if (type === 'Удалить') await submit();
    assert(host.querySelector('h1').textContent === 'Вход' && !host.querySelector('dialog'));
  }
});

test('Запоздавшие ответы не применяются после смены пользователя или выхода', async () => {
  for (const type of ['Скачать', 'Редактировать', 'Удалить', 'Скопировать ссылку']) {
    let resolve;
    await mount((url) => /\/one\//.test(url) ? new Promise(done => { resolve = done; }) : undefined);
    await choose(type);
    if (type === 'Редактировать') { await fill('edit-comment', 'Old'); await submit(); }
    if (type === 'Удалить') await submit();
    const signal = calls.find(({ url }) => /\/one\//.test(url)).options.signal;
    currentUser = { ...user, id: 3, full_name: 'Новый пользователь' };
    await act(async () => store.dispatch(sessionAccepted(currentUser)));
    assert(signal.aborted);
    await act(async () => resolve(json({ detail: 'Нет сессии' }, 403)));
    assert(store.getState().auth.user.id === 3 && !host.querySelector('dialog, tbody') && copied.length === 0 && downloads.length === 0);
    await act(async () => store.dispatch(sessionAccepted(null)));
    assert(host.querySelector('h1').textContent === 'Вход');
  }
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
HTMLAnchorElement.prototype.click = originalClick;
URL.createObjectURL = originalURL;
URL.revokeObjectURL = originalRevoke;
if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
else delete navigator.clipboard;
delete globalThis.IS_REACT_ACT_ENVIRONMENT;
document.getElementById('result').textContent = `Браузерные тесты: ${passed} из ${cases.length}`;
