import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router';
import FilesPage from '../src/pages/FilesPage.jsx';
import LoginPage from '../src/pages/LoginPage.jsx';
import ProtectedRoute from '../src/components/ProtectedRoute.jsx';
import { createAppStore } from '../src/store/index.js';
import { sessionAccepted } from '../src/store/authSlice.js';

const host = document.getElementById('application');
const originalFetch = window.fetch;
const user = { id: 2, username: 'Alice7', is_staff: false };
const files = [
  { id: 'one', original_name: 'Отчёт за декабрь.pdf', comment: 'Итоги месяца', size_bytes: 1024, created_at: '2026-12-12T03:00:00Z', last_downloaded_at: null },
  { id: 'two', original_name: '<img src=x onerror=alert(1)>.txt', comment: '<script>private()</script>', size_bytes: 512, created_at: '2026-12-11T03:00:00Z', last_downloaded_at: '2026-12-12T04:00:00Z', relative_path: 'secret-path', share_token: 'secret-token' },
];
const json = (data, status = 200) => ({ status, ok: status >= 200 && status < 300, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => data });
const assert = (condition) => { if (!condition) throw new Error('Проверка не пройдена'); };
const cases = [];
const test = (name, run) => cases.push({ name, run });
let root;
let store;
let calls;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mount(reply = () => json(files), authenticated = user) {
  if (root) await act(async () => root.unmount());
  calls = [];
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    assert(url === '/api/files/');
    return reply(url, options);
  };
  store = createAppStore();
  store.dispatch(sessionAccepted(authenticated));
  root = createRoot(host);
  await act(async () => root.render(<Provider store={store}><MemoryRouter initialEntries={['/files']}><Routes>
    <Route path="/files" element={<ProtectedRoute><FilesPage /></ProtectedRoute>} />
    <Route path="/login" element={<LoginPage />} />
  </Routes></MemoryRouter></Provider>));
}

const rows = () => host.querySelectorAll('tbody tr');
const summary = () => [...host.querySelectorAll('.files-summary dd')].map((node) => node.textContent);

test('Загрузка показывает состояние ожидания без нулевой статистики', async () => {
  let resolve;
  await mount(() => new Promise((done) => { resolve = done; }));
  assert(host.querySelector('[role="status"]').textContent.includes('Загружаем'));
  assert(host.querySelector('section').getAttribute('aria-busy') === 'true');
  assert(!host.querySelector('table') && !host.querySelector('.files-summary'));
  await act(async () => resolve(json(files)));
  assert(rows().length === 2);
});

test('Список: метаданные, статистика, порядок API и безопасный текст', async () => {
  await mount();
  assert(calls.length === 1 && calls[0].options.method === 'GET' && calls[0].options.credentials === 'same-origin');
  assert(rows().length === 2 && rows()[0].textContent.includes(files[0].original_name));
  assert(host.querySelectorAll('thead th').length === 6);
  assert(host.textContent.includes('Итоги месяца') && host.textContent.includes('Ещё не скачивали'));
  assert(host.textContent.includes('12.12.') && host.querySelector('[data-label="Последнее скачивание"]'));
  assert(summary()[0] === '2' && summary()[1] === '1,5 КиБ');
  assert(!host.querySelector('img, script') && host.textContent.includes('<script>private()</script>'));
  assert(!host.textContent.includes('secret-path') && !host.textContent.includes('secret-token'));
  assert(!host.querySelector('a, input') && host.querySelector('.files-heading button').textContent === 'Загрузить файл');
});

test('Пустое хранилище: нулевая статистика и понятное сообщение', async () => {
  await mount(() => json([]));
  assert(summary()[0] === '0' && summary()[1] === '0 Б');
  assert(host.querySelector('[role="status"]').textContent.includes('пока нет файлов'));
  assert(!host.querySelector('table') && host.querySelector('button').textContent === 'Загрузить файл');
});

test('Пропуски метаданных и длинные имена не ломают список', async () => {
  const longName = 'ОченьДлинноеИмя'.repeat(15) + '.pdf';
  await mount(() => json([{ id: 'one', original_name: longName, size_bytes: 0 }, { id: 'two', created_at: 'invalid', last_downloaded_at: 'invalid' }]));
  assert(rows().length === 2 && rows()[0].textContent.includes(longName));
  assert(host.textContent.includes('Без названия') && host.textContent.includes('Без комментария'));
  assert(host.textContent.includes('Нет данных') && rows()[0].textContent.includes('0 Б'));
  assert(summary()[1] === '0 Б + неизвестный размер');
});

test('Ошибка API скрывает детали; повторный запрос загружает данные', async () => {
  let attempts = 0;
  await mount(() => ++attempts === 1 ? json({ detail: 'private server trace' }, 503) : json(files));
  assert(host.querySelector('[role="alert"]').textContent.includes('Не удалось загрузить'));
  assert(!host.textContent.includes('private server trace') && !host.querySelector('.files-summary'));
  await act(async () => host.querySelector('[role="alert"] button').click());
  assert(rows().length === 2 && calls.length === 2);
});

test('Название ограничено двумя строками, полное доступно при фокусе, иконки различаются', async () => {
  const name = 'ОченьДлинноеНазваниеБезПробелов'.repeat(7) + '.PDF';
  await mount(() => json([
    { ...files[0], original_name: name },
    { ...files[0], id: 'image', original_name: 'Фото.png' },
    { ...files[0], id: 'text', original_name: 'Заметки.txt' },
    { ...files[0], id: 'file', original_name: 'Архив.zip' },
  ]));
  const label = host.querySelector('.file-label');
  const text = label.querySelector('.file-name-text');
  const style = getComputedStyle(text);
  assert(style.webkitLineClamp === '2' && style.overflow === 'hidden');
  assert(text.getBoundingClientRect().height <= parseFloat(style.lineHeight) * 2 + 1);
  label.focus();
  const tooltip = label.querySelector('[role="tooltip"]');
  assert(tooltip.textContent === name && getComputedStyle(tooltip).display !== 'none');
  assert([...host.querySelectorAll('[data-file-type]')].map((icon) => icon.dataset.fileType).join(',') === 'pdf,image,text,file');
  assert(host.querySelector('.files-summary').children.length === 2);
});

test('Сетевая ошибка и неверный формат не становятся пустым хранилищем', async () => {
  for (const reply of [() => { throw new TypeError('private network trace'); }, () => json({ results: files }), () => json([null])]) {
    await mount(reply);
    assert(host.querySelector('[role="alert"]') && !host.querySelector('table, .files-summary, .files-empty'));
    assert(!host.textContent.includes('private network trace'));
  }
});

test('Гость не запрашивает список; истёкшая сессия закрывает страницу', async () => {
  await mount(undefined, null);
  assert(host.querySelector('h1').textContent === 'Вход' && calls.length === 0);
  for (const status of [401, 403]) {
    await mount(() => json({ detail: 'Нет сессии' }, status));
    assert(host.querySelector('h1').textContent === 'Вход' && !store.getState().auth.isAuthenticated);
    assert(!host.querySelector('table'));
  }
});

test('Смена аккаунта сразу убирает старые файлы и отменяет старый запрос', async () => {
  let resolve;
  let requests = 0;
  await mount(() => ++requests === 1 ? new Promise((done) => { resolve = done; }) : json([{ ...files[0], original_name: 'Файл Боба.txt' }]));
  const oldSignal = calls[0].options.signal;
  await act(async () => store.dispatch(sessionAccepted({ ...user, id: 3, username: 'Bob7' })));
  assert(oldSignal.aborted && host.textContent.includes('Файл Боба.txt'));
  await act(async () => resolve(json(files)));
  assert(!host.textContent.includes(files[0].original_name) && host.textContent.includes('Файл Боба.txt'));
  await act(async () => store.dispatch(sessionAccepted(null)));
  assert(!host.querySelector('table') && !host.textContent.includes('Файл Боба.txt'));
});

test('Выход отменяет загрузку; запоздавший ответ не показывает файлы', async () => {
  let resolve;
  await mount(() => new Promise((done) => { resolve = done; }));
  const signal = calls[0].options.signal;
  await act(async () => store.dispatch(sessionAccepted(null)));
  assert(signal.aborted && host.querySelector('h1').textContent === 'Вход');
  await act(async () => resolve(json(files)));
  assert(!host.querySelector('table') && !host.textContent.includes(files[0].original_name));
});

test('Запоздавший отказ API не сбрасывает новый аккаунт', async () => {
  let resolve;
  let requests = 0;
  await mount(() => ++requests === 1 ? new Promise((done) => { resolve = done; }) : json([]));
  await act(async () => store.dispatch(sessionAccepted({ ...user, id: 4, username: 'Carol7' })));
  await act(async () => resolve(json({ detail: 'Нет сессии' }, 403)));
  assert(store.getState().auth.user.id === 4 && host.querySelector('.files-empty'));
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
