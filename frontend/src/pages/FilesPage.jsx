import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { apiRequest } from '../api/client.js';
import { sessionAccepted } from '../store/authSlice.js';
import { fileStatistics, formatFileDate, formatFileSize } from '../utils/files.js';
import FileName from '../components/FileName.jsx';
import UploadDialog from '../components/UploadDialog.jsx';

function FileList() {
  const dispatch = useDispatch();
  const [attempt, setAttempt] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [result, setResult] = useState({ status: 'loading', files: [], error: '' });
  useEffect(() => {
    const controller = new AbortController();
    setResult({ status: 'loading', files: [], error: '' });
    async function load() {
      try {
        const files = await apiRequest('/api/files/', { expectedStatus: 200, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!Array.isArray(files) || files.some((file) => !file || typeof file.id !== 'string')) {
          throw new Error('Некорректный список файлов.');
        }
        setResult({ status: 'succeeded', files, error: '' });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error.status === 401 || error.status === 403) {
          dispatch(sessionAccepted(null));
          return;
        }
        setResult({ status: 'failed', files: [], error: 'Не удалось загрузить список файлов. Проверьте соединение и повторите запрос.' });
      }
    }
    load();
    return () => controller.abort();
  }, [attempt, dispatch]);

  const { status, files, error } = result;
  const stats = fileStatistics(files);
  return (
    <section className="panel files-panel" aria-labelledby="files-title" aria-busy={status === 'loading'}>
      <div className="files-heading">
        <h1 id="files-title">Мои файлы</h1>
        <button type="button" onClick={() => { setUploaded(false); setUploadOpen(true); }}>Загрузить файл</button>
      </div>
      <p className="muted">Файлы вашего личного хранилища.</p>
      {uploaded && <p className="notice" role="status">Файл загружен.</p>}
      {uploadOpen && <UploadDialog onClose={() => setUploadOpen(false)} onUploaded={() => {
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
          <p className="muted">Здесь будут отображаться ваши файлы и сведения о них.</p>
        </div> : <table className="files-table" role="table">
          <caption className="visually-hidden">Файлы личного хранилища</caption>
          <thead role="rowgroup"><tr role="row">
            <th scope="col" role="columnheader">Название</th><th scope="col" role="columnheader">Комментарий</th>
            <th scope="col" role="columnheader">Размер</th><th scope="col" role="columnheader">Загружен</th>
            <th scope="col" role="columnheader">Последнее скачивание</th>
          </tr></thead>
          <tbody role="rowgroup">{files.map((file) => <tr key={file.id} role="row">
            <th scope="row" role="rowheader" className="file-name" data-label="Название"><FileName value={file.original_name} /></th>
            <td role="cell" className="file-comment" data-label="Комментарий">{typeof file.comment === 'string' && file.comment.trim() ? file.comment : <span className="muted">Без комментария</span>}</td>
            <td role="cell" data-label="Размер">{formatFileSize(file.size_bytes)}</td>
            <td role="cell" data-label="Загружен">{formatFileDate(file.created_at)}</td>
            <td role="cell" data-label="Последнее скачивание">{file.last_downloaded_at == null ? 'Ещё не скачивали' : formatFileDate(file.last_downloaded_at)}</td>
          </tr>)}</tbody>
        </table>}
      </>}
    </section>
  );
}

export default function FilesPage() {
  const userId = useSelector((state) => state.auth.user?.id);
  return <FileList key={userId} />;
}
