import { useEffect, useState } from 'react';
import ModalDialog from './ModalDialog.jsx';
import { validateFileEdit } from '../utils/fileActions.js';

export default function FileActionDialog({ owner, action, pending, error, fieldErrors, link, onClose, onSubmit }) {
  const [name, setName] = useState(action.file.original_name ?? '');
  const [comment, setComment] = useState(action.file.comment ?? '');
  const [validation, setValidation] = useState('');
  const title = action.type === 'edit' ? 'Редактировать файл' : action.type === 'delete' ? 'Удалить файл?' : 'Публичная ссылка';
  useEffect(() => {
    if (fieldErrors.original_name || fieldErrors.comment) document.getElementById(fieldErrors.original_name ? 'edit-name' : 'edit-comment')?.focus();
  }, [fieldErrors]);
  useEffect(() => { if (link) document.getElementById('share-url')?.focus(); }, [link]);
  function submit(event) {
    event.preventDefault();
    if (pending) return;
    if (action.type === 'edit') {
      const invalid = validateFileEdit(name);
      setValidation(invalid);
      if (invalid) { document.getElementById('edit-name').focus(); return; }
      const changes = {};
      if (name !== action.file.original_name) changes.original_name = name;
      if (comment !== (action.file.comment ?? '')) changes.comment = comment;
      onSubmit(changes);
    } else onSubmit();
  }
  return <ModalDialog title={title} busy={pending} onClose={onClose}>
    {owner && <p>Хранилище пользователя <strong className="storage-owner">{owner.username}</strong></p>}
    <form onSubmit={submit} noValidate aria-busy={pending}>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {action.type === 'edit' && <fieldset disabled={pending}>
        <legend className="visually-hidden">Название и комментарий</legend>
        <div className="form-field"><label htmlFor="edit-name">Название файла</label>
          <input id="edit-name" value={name} required aria-invalid={Boolean(validation || fieldErrors.original_name)} aria-describedby={validation || fieldErrors.original_name ? 'edit-name-error' : undefined} onChange={(event) => { setName(event.target.value); setValidation(''); }} />
          {(validation || fieldErrors.original_name) && <p id="edit-name-error" className="field-error" role="alert">{validation || fieldErrors.original_name}</p>}
        </div>
        <div className="form-field"><label htmlFor="edit-comment">Комментарий</label>
          <textarea id="edit-comment" rows="3" value={comment} aria-invalid={Boolean(fieldErrors.comment)} aria-describedby={fieldErrors.comment ? 'edit-comment-error' : undefined} onChange={(event) => setComment(event.target.value)} />
          {fieldErrors.comment && <p id="edit-comment-error" className="field-error" role="alert">{fieldErrors.comment}</p>}
        </div>
      </fieldset>}
      {action.type === 'delete' && <p className="delete-confirmation">Удалить «{action.file.original_name}»? Файл будет удалён из хранилища. Отменить удаление будет нельзя.</p>}
      {action.type === 'share' && link && <div className="form-field">
        <label htmlFor="share-url">Ссылка для ручного копирования</label>
        <p className="muted">Автоматическое копирование недоступно. Выделите ссылку и скопируйте её.</p>
        <input id="share-url" value={link} readOnly onFocus={(event) => event.target.select()} />
      </div>}
      {pending && <p role="status">{action.type === 'delete' ? 'Удаляем файл…' : action.type === 'edit' ? 'Сохраняем изменения…' : 'Готовим ссылку…'}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={pending} onClick={onClose}>{action.type === 'share' ? 'Закрыть' : 'Отмена'}</button>
        {action.type !== 'share' && <button type="submit" className={action.type === 'delete' ? 'danger-button' : undefined} disabled={pending}>{action.type === 'delete' ? 'Удалить' : 'Сохранить'}</button>}
        {action.type === 'share' && error && <button type="submit" disabled={pending}>Повторить</button>}
      </div>
    </form>
  </ModalDialog>;
}
