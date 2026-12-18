import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { apiRequest } from '../api/client.js';
import { sessionAccepted } from '../store/authSlice.js';
import { fileStatistics, formatFileDate, formatFileSize } from '../utils/files.js';
import FileName from '../components/FileName.jsx';
import UploadDialog from '../components/UploadDialog.jsx';
import FileActions from '../components/FileActions.jsx';
import FileActionDialog from '../components/FileActionDialog.jsx';
import { downloadName, fileActionError, publicFileURL, saveDownload } from '../utils/fileActions.js';

function FileList({ owner, onAccessDenied }) {
  const filesPath = owner ? `/api/admin/users/${owner.id}/files/` : '/api/files/';
  const [attempt, setAttempt] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [action, setAction] = useState(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [link, setLink] = useState('');
  const busy = useRef(false);
  const operation = useRef(null);
  const focusAfterReload = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);
  function chooseAction(type, file) {
    if (busy.current) return;
    setUploaded(false); setNotice(''); setActionError(''); setFieldErrors({}); setLink('');
    if (type !== 'download') setAction({ type, file });
    if (type === 'download' || type === 'share') perform(type, file);
  }
  async function perform(type, file, changes) {
    if (busy.current) return;
    if (type === 'edit' && !Object.keys(changes).length) { setAction(null); return; }
    busy.current = true; setPending(true); setActionError(''); setFieldErrors({});
    const controller = new AbortController();
    operation.current = controller;
    const path = `${filesPath}${encodeURIComponent(file.id)}/`;
    try {
      if (type === 'download') {
        const result = await apiRequest(path + 'download/', { responseType: 'blob', expectedStatus: 200, signal: controller.signal });
        if (controller.signal.aborted) return;
        saveDownload(result.blob, downloadName(result.disposition, file.original_name));
        setNotice('Скачивание началось.');
      } else if (type === 'share') {
        const data = await apiRequest(path + 'share/', { method: 'POST', expectedStatus: 200, signal: controller.signal });
        if (controller.signal.aborted) return;
        const url = publicFileURL(data);
        try { await navigator.clipboard.writeText(url); }
        catch {
          if (!controller.signal.aborted) setLink(url);
          return;
        }
        if (controller.signal.aborted) return;
        setNotice('Ссылка скопирована.');
      } else {
        await apiRequest(path, {
          method: type === 'edit' ? 'PATCH' : 'DELETE', body: changes,
          expectedStatus: type === 'edit' ? 200 : 204, signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setNotice(type === 'edit' ? 'Изменения сохранены.' : 'Файл удалён.');
      }
      focusAfterReload.current = file.id;
      setAction(null);
      setAttempt((value) => value + 1);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 401 || (error.status === 403 && error.data?.detail !== 'Проверка CSRF не пройдена.')) {
        onAccessDenied(); return;
      }
      if (owner && error.status === 404) {
        // Удалить могли как файл, так и владельца. Проверяем само хранилище.
        setAction(null);
        setActionError(fileActionError(error, type));
        setAttempt(value => value + 1);
        return;
      }
      if (type === 'edit' && error.status === 400) {
        const fields = {};
        if (error.data?.original_name) fields.original_name = 'Проверьте название: до 255 символов, без разделителей путей и управляющих символов.';
        if (error.data?.comment) fields.comment = 'Сервер отклонил комментарий. Проверьте текст.';
        setFieldErrors(fields);
        if (Object.keys(fields).length) return;
      }
      setActionError(fileActionError(error, type));
    } finally {
      if (!controller.signal.aborted) { busy.current = false; setPending(false); }
    }
  }
  const [result, setResult] = useState({ status: 'loading', files: [], error: '' });
  function missingOwner() {
    setUploadOpen(false);
    setActionError('');
    setNotice('');
    setUploaded(false);
    setResult({ status: 'failed', files: [], error: 'Пользователь не найден. Возможно, аккаунт удалён.' });
  }
  useEffect(() => {
    const controller = new AbortController();
    setResult({ status: 'loading', files: [], error: '' });
    async function load() {
      try {
        const files = await apiRequest(filesPath, { expectedStatus: 200, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!Array.isArray(files) || files.some((file) => !file || typeof file.id !== 'string')) {
          throw new Error('Некорректный список файлов.');
        }
        setResult({ status: 'succeeded', files, error: '' });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error.status === 401 || error.status === 403) {
          onAccessDenied();
          return;
        }
        if (owner && error.status === 404) {
          missingOwner();
          return;
        }
        setResult({ status: 'failed', files: [], error: 'Не удалось загрузить список файлов. Проверьте соединение и повторите запрос.' });
      }
    }
    queueMicrotask(() => {
      if (!controller.signal.aborted) load();
    });
    return () => controller.abort();
  }, [attempt, filesPath]);

  const { status, files, error } = result;
  useEffect(() => {
    const id = focusAfterReload.current;
    if (!id || status === 'loading') return;
    focusAfterReload.current = null;
    if (document.activeElement !== document.body) return;
    const trigger = document.querySelector(`[data-file-id="${CSS.escape(id)}"] summary`);
    (trigger ?? document.querySelector('.files-heading button'))?.focus();
  }, [result]);

  const stats = fileStatistics(files);
  return (
    <section className="panel files-panel" aria-labelledby="files-title" aria-busy={status === 'loading'} data-file-operation={pending ? 'pending' : undefined}>
      {owner && <p><Link to="/admin">← К списку пользователей</Link></p>}
      <div className="files-heading">
        <h1 id="files-title">{owner ? <>Файлы пользователя <span className="storage-owner">{owner.username}</span></> : 'Мои файлы'}</h1>
        <button type="button" disabled={pending || (owner && status !== 'succeeded')} onClick={() => {
          setUploaded(false);
          setNotice('');
          setActionError('');
          setUploadOpen(true);
        }}>Загрузить файл</button>
      </div>
      {!owner && <p className="muted">Файлы вашего личного хранилища.</p>}
      {uploaded && <p className="notice" role="status">Файл загружен.</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {pending && !action && <p className="notice" role="status">Готовим скачивание…</p>}
      {actionError && !action && <p className="notice notice-error" role="alert">{actionError}</p>}
      {action && <FileActionDialog owner={owner} action={action} pending={pending} error={actionError} fieldErrors={fieldErrors} link={link}
        onClose={() => { if (!busy.current) { setAction(null); setActionError(''); setLink(''); } }}
        onSubmit={(changes) => perform(action.type, action.file, changes)} />}
      {uploadOpen && <UploadDialog filesPath={filesPath} owner={owner} onAccessDenied={onAccessDenied}
        onMissing={missingOwner} onClose={() => setUploadOpen(false)} onUploaded={() => {
        setUploadOpen(false);
        setUploaded(true);
        setAttempt((value) => value + 1);
      }} />}
      {status === 'loading' && <p className="notice" role="status">Загружаем список файлов…</p>}
      {status === 'failed' && <div className="notice notice-error" role="alert">
        <p>{error}</p>
        <button type="button" onClick={() => setAttempt((value) => value + 1)}>Повторить запрос</button>
      </div>}
      {status === 'succeeded' && <>
        <dl className="files-summary" aria-label="Статистика хранилища">
          <div><dt>Файлов</dt><dd>{stats.count}</dd></div>
          <div><dt>Общий размер</dt><dd>{formatFileSize(stats.totalBytes)}{stats.unknownSizes && ' + неизвестный размер'}</dd></div>
        </dl>
        {files.length === 0 ? <div className="files-empty" role="status">
          <h2>В хранилище пока нет файлов</h2>
          {!owner && <p className="muted">Здесь будут отображаться ваши файлы и сведения о них.</p>}
        </div> : <table className="files-table" role="table">
          <caption className="visually-hidden">{owner ? `Файлы пользователя ${owner.username}` : 'Файлы личного хранилища'}</caption>
          <thead role="rowgroup"><tr role="row">
            <th scope="col" role="columnheader">Название</th><th scope="col" role="columnheader">Комментарий</th>
            <th scope="col" role="columnheader">Размер</th><th scope="col" role="columnheader">Загружен</th>
            <th scope="col" role="columnheader">Последнее скачивание</th>
            <th scope="col" role="columnheader" className="actions-heading"><span className="visually-hidden">Действия</span></th>
          </tr></thead>
          <tbody role="rowgroup">{files.map((file) => <tr key={file.id} data-file-id={file.id} role="row">
            <th scope="row" role="rowheader" className="file-name" data-label="Название"><FileName value={file.original_name} /></th>
            <td role="cell" className="file-comment" data-label="Комментарий">{typeof file.comment === 'string' && file.comment.trim() ? file.comment : <span className="muted">Без комментария</span>}</td>
            <td role="cell" data-label="Размер">{formatFileSize(file.size_bytes)}</td>
            <td role="cell" data-label="Загружен">{formatFileDate(file.created_at)}</td>
            <td role="cell" data-label="Последнее скачивание">{file.last_downloaded_at == null ? 'Ещё не скачивали' : formatFileDate(file.last_downloaded_at)}</td>
            <td role="cell" className="actions-cell"><FileActions owner={owner} file={file} disabled={pending} onAction={chooseAction} /></td>
          </tr>)}</tbody>
        </table>}
      </>}
    </section>
  );
}

export default function FilesPage({ owner, onAccessDenied }) {
  const dispatch = useDispatch();
  const userId = useSelector((state) => state.auth.user?.id);
  return <FileList key={`${userId}:${owner?.id ?? 'self'}`} owner={owner}
    onAccessDenied={onAccessDenied ?? (() => dispatch(sessionAccepted(null)))} />;
}
