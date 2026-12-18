import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import App from '../src/App.jsx';
import { createAppStore } from '../src/store/index.js';
import { sessionAccepted } from '../src/store/authSlice.js';
import { uploadLimit } from '../src/validation/upload.js';

const host = document.getElementById('application');
const originalFetch = window.fetch;
const user = { id: 2, username: 'Upload7', full_name: 'Тест загрузки', is_staff: false };
const json = (data, status = 200) => ({ status, ok: status >= 200 && status < 300, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => data });
const assert = (value) => { if (!value) throw new Error('Проверка не пройдена'); };
const cases = [];
const test = (name, run) => cases.push({ name, run });
let root, store, calls, records, currentUser;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mount(reply, authenticated = user) {
  if (root) await act(async () => root.unmount());
  calls = []; records = []; currentUser = authenticated;
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/auth/me/') return json(currentUser, currentUser ? 200 : 403);
    if (url === '/api/auth/csrf/') return json({ csrf_token: 'upload-csrf' });
    if (url === '/api/files/' && options.method === 'GET') return json([...records]);
    if (url === '/api/files/' && options.method === 'POST') {
      if (reply) return reply(url, options);
      const file = options.body.get('file');
      const record = { id: String(records.length + 1), original_name: file.name, size_bytes: file.size, comment: options.body.get('comment'), created_at: new Date().toISOString(), last_downloaded_at: null };
      records.unshift(record);
      return json(record, 201);
    }
    throw new Error('Неожиданный endpoint');
  };
  store = createAppStore();
  store.dispatch(sessionAccepted(authenticated));
  root = createRoot(host);
  await act(async () => root.render(<Provider store={store}><MemoryRouter initialEntries={['/files']}><App /></MemoryRouter></Provider>));
}
async function open() { await act(async () => { const button = host.querySelector('.files-heading button'); button.focus(); button.click(); }); }
async function select(name = 'Отчёт.txt', bytes = 'data') {
  const file = new File([bytes], name, { type: 'application/octet-stream' });
  const input = host.querySelector('[type="file"]');
  const transfer = new DataTransfer(); transfer.items.add(file);
  await act(async () => { input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
  return file;
}
async function comment(value) {
  const field = host.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submit() { await act(async () => host.querySelector('dialog form').requestSubmit()); }
const posts = () => calls.filter(({ options }) => options.method === 'POST');

test('Окно открывается, фокус в выборе файла, Escape и Отмена возвращают фокус', async () => {
  await mount(); await open();
  assert(host.querySelector('dialog').open && document.activeElement.type === 'file');
  assert(!host.querySelector('[type="file"]').multiple && !host.querySelector('[type="file"]').accept);
  await act(async () => host.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true })));
  assert(!host.querySelector('dialog') && document.activeElement.textContent === 'Загрузить файл');
  await open();
  await act(async () => host.querySelector('.secondary-button').click());
  assert(!host.querySelector('dialog'));
});

test('Выбор и замена файла, комментарий, FormData/CSRF, 201 и обновление списка', async () => {
  await mount(); await open();
  await select('Первый.txt'); await select('Второй.txt', '12345678'); await comment('Комментарий');
  assert(host.querySelector('.selected-file').textContent.includes('Второй.txt · 8 Б'));
  await submit();
  assert(!host.querySelector('dialog') && host.textContent.includes('Файл загружен'));
  assert(host.querySelector('tbody').textContent.includes('Второй.txt') && host.querySelector('tbody').textContent.includes('Комментарий'));
  assert([...host.querySelectorAll('.files-summary dd')].map(n => n.textContent).join(',') === '1,8 Б');
  const request = posts()[0].options;
  assert(request.body instanceof FormData && [...request.body.keys()].join(',') === 'file,comment');
  assert(request.body.get('comment') === 'Комментарий' && request.credentials === 'same-origin');
  assert(request.headers.get('X-CSRFToken') === 'upload-csrf' && !request.headers.has('Content-Type'));
  await open(); assert(host.querySelector('textarea').value === '' && host.querySelector('[type="file"]').files.length === 0);
});

test('Нулевой файл, без комментария, одинаковые имена и новые сначала', async () => {
  await mount();
  for (const content of ['', 'abc']) { await open(); await select('Одинаковый.txt', content); await submit(); }
  assert(records.length === 2 && records[0].size_bytes === 3 && records[1].size_bytes === 0);
  assert(posts().every(({ options }) => options.body.get('comment') === ''));
  assert(host.querySelectorAll('tbody tr').length === 2 && host.querySelector('.files-summary dd').textContent === '2');
});

test('Нет файла и превышение лимита не отправляют POST', async () => {
  await mount(); await open(); await submit();
  assert(host.querySelector('dialog [role="alert"]').textContent.includes('Выберите файл') && posts().length === 0);
  await select('Большой.bin', new Uint8Array(uploadLimit + 1)); await submit();
  assert(host.querySelector('dialog [role="alert"]').textContent.includes('превышает') && posts().length === 0);
});

test('Ожидание блокирует повтор, Escape, Отмену и фоновое обновление сессии', async () => {
  let resolve;
  await mount(() => new Promise(done => { resolve = done; })); await open(); await select(); await submit();
  assert(host.querySelector('dialog').textContent.includes('Загрузка файла…'));
  assert([...host.querySelectorAll('dialog button')].every(button => button.disabled));
  await submit();
  await act(async () => {
    host.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
    window.dispatchEvent(new Event('focus'));
  });
  assert(host.querySelector('dialog').open && posts().length === 1);
  await act(async () => resolve(json({ id: 'new' }, 201)));
  assert(!host.querySelector('dialog'));
});

test('Серверный лимит и ошибка сохраняют файл/комментарий для повторной попытки', async () => {
  let attempts = 0;
  await mount(() => ++attempts === 1 ? json({ file: ['Размер файла превышает 1024 байт.'] }, 400) : json({ id: 'new' }, 201));
  await open(); await select(); await comment('Сохранить'); await submit();
  assert(host.querySelector('dialog [role="alert"]').textContent.includes('1 КиБ'));
  assert(host.querySelector('textarea').value === 'Сохранить' && host.querySelector('[type="file"]').files.length === 1);
  assert(host.querySelectorAll('tbody tr').length === 0);
  await submit(); assert(!host.querySelector('dialog') && posts().length === 2);
});

test('Сетевой сбой, 500 и неожиданный 200 не подтверждают успех и не раскрывают детали', async () => {
  for (const reply of [() => { throw new Error('private path'); }, () => json({ detail: 'private path' }, 500), () => json({ id: 'new' }, 200)]) {
    await mount(reply); await open(); await select(); await comment('Сохранить'); await submit();
    const message = host.querySelector('dialog [role="alert"]').textContent;
    assert(message.includes('Файл мог загрузиться') && !message.includes('private path'));
    assert(host.querySelector('textarea').value === 'Сохранить' && !host.querySelector('tbody'));
  }
});

test('Отказ CSRF от DRF оставляет сессию и выбранный файл для повтора', async () => {
  let attempts = 0;
  await mount(() => ++attempts === 1
    ? json({ detail: 'CSRF Failed: CSRF cookie not set.' }, 403)
    : json({ id: 'new' }, 201));
  await open(); await select(); await submit();
  assert(store.getState().auth.isAuthenticated && host.querySelector('dialog [role="alert"]').textContent.includes('защиту'));
  assert(host.querySelector('[type="file"]').files.length === 1);
  await submit();
  assert(!host.querySelector('dialog') && posts().length === 2);
});

test('Истёкшая сессия закрывает окно и возвращает к входу, гость не видит загрузку', async () => {
  await mount(() => json({ detail: 'Нет сессии' }, 403)); await open(); await select(); await submit();
  assert(host.querySelector('h1').textContent === 'Вход' && !host.querySelector('dialog'));
  await mount(undefined, null);
  assert(!host.querySelector('.files-heading') && host.querySelector('h1').textContent === 'Вход');
});

test('После смены аккаунта или выхода старый ответ не обновляет новую страницу', async () => {
  for (const next of [{ ...user, id: 3, full_name: 'Другой пользователь' }, null]) {
    let resolve;
    await mount(() => new Promise(done => { resolve = done; })); await open(); await select(); await submit();
    const signal = posts()[0].options.signal;
    currentUser = next;
    await act(async () => store.dispatch(sessionAccepted(next)));
    assert(signal.aborted && !host.querySelector('dialog'));
    await act(async () => resolve(json({ id: 'new' }, 201)));
    assert(!host.textContent.includes('Файл загружен') && !host.querySelector('tbody'));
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
delete globalThis.IS_REACT_ACT_ENVIRONMENT;
document.getElementById('result').textContent = `Браузерные тесты: ${passed} из ${cases.length}`;
