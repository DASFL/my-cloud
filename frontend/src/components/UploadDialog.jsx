import { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { apiRequest } from '../api/client.js';
import { sessionAccepted } from '../store/authSlice.js';
import { formatFileSize } from '../utils/files.js';
import { uploadError, uploadLimit, validateUpload } from '../validation/upload.js';

export default function UploadDialog({ onClose, onUploaded }) {
  const dispatch = useDispatch();
  const dialog = useRef(null);
  const input = useRef(null);
  const busy = useRef(false);
  const request = useRef(null);
  const [file, setFile] = useState(null);
  const [comment, setComment] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element.showModal();
    input.current.focus();
    function beforeUnload(event) {
      if (busy.current) { event.preventDefault(); event.returnValue = ''; }
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      request.current?.abort();
      element.close();
      previous?.focus();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const validation = validateUpload(file);
    setError(validation);
    if (validation) { input.current.focus(); return; }
    busy.current = true;
    setPending(true);
    const controller = new AbortController();
    request.current = controller;
    const data = new FormData();
    data.append('file', file);
    data.append('comment', comment);
    try {
      await apiRequest('/api/files/', { method: 'POST', body: data, expectedStatus: 201, signal: controller.signal });
      if (!controller.signal.aborted) onUploaded();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure.status === 401 || (failure.status === 403 && failure.data?.detail !== 'Проверка CSRF не пройдена.')) {
        dispatch(sessionAccepted(null));
        return;
      }
      setError(uploadError(failure));
    } finally {
      if (!controller.signal.aborted) { busy.current = false; setPending(false); }
    }
  }

  return <dialog ref={dialog} className="upload-dialog" aria-labelledby="upload-title" onCancel={(event) => {
    event.preventDefault();
    if (!busy.current) onClose();
  }}>
    <h2 id="upload-title">Загрузить файл</h2>
    <p className="muted">Один файл любого типа, до {formatFileSize(uploadLimit)}.</p>
    <form onSubmit={submit} noValidate aria-busy={pending}>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <fieldset disabled={pending}>
        <legend className="visually-hidden">Файл и комментарий</legend>
        <div className="form-field">
          <label htmlFor="upload-file">Файл</label>
          <input ref={input} id="upload-file" name="file" type="file" required aria-describedby="upload-file-info" onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setError('');
          }} />
          <p id="upload-file-info" className="field-hint selected-file">{file ? `${file.name} · ${formatFileSize(file.size)}` : 'Файл не выбран.'}</p>
        </div>
        <div className="form-field">
          <label htmlFor="upload-comment">Комментарий <span className="muted">(необязательно)</span></label>
          <textarea id="upload-comment" name="comment" rows="3" value={comment} onChange={(event) => setComment(event.target.value)} />
        </div>
      </fieldset>
      {pending && <p role="status" className="form-progress">Загрузка файла…</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={pending} onClick={onClose}>Отмена</button>
        <button type="submit" disabled={pending}>{pending ? 'Загрузка…' : 'Загрузить'}</button>
      </div>
    </form>
  </dialog>;
}
