import { useEffect, useRef } from 'react';

export default function FileActions({ owner, file, disabled, onAction }) {
  const details = useRef(null);
  useEffect(() => {
    function outside(event) {
      if (details.current && !details.current.contains(event.target)) details.current.open = false;
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  function choose(type) {
    details.current.querySelector('summary').focus();
    details.current.open = false;
    onAction(type, file);
  }
  return <details ref={details} className="file-actions" onToggle={(event) => {
    const current = event.currentTarget;
    if (!current.open) return;
    document.querySelectorAll('.file-actions[open]').forEach((item) => {
      if (item !== current) item.open = false;
    });
    const menu = current.querySelector('.file-actions-list');
    const { top, bottom } = current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - bottom;
    current.classList.toggle('opens-up', spaceBelow < menu.offsetHeight + 6 && top > spaceBelow);
  }} onKeyDown={(event) => {
    if (event.key === 'Escape') {
      event.preventDefault(); details.current.open = false; details.current.querySelector('summary').focus();
    }
  }} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }}>
    <summary aria-label={`Действия с файлом ${file.original_name || 'Без названия'}`}>⋯</summary>
    <div className="file-actions-list" role="group" aria-label="Действия с файлом">
      {owner && <div className="menu-owner">Хранилище <strong className="storage-owner">{owner.username}</strong></div>}
      <button type="button" disabled={disabled} onClick={() => choose('download')}>Скачать</button>
      <button type="button" disabled={disabled} onClick={() => choose('edit')}>Редактировать</button>
      <button type="button" disabled={disabled} onClick={() => choose('share')}>Скопировать ссылку</button>
      <button type="button" className="danger-text" disabled={disabled} onClick={() => choose('delete')}>Удалить</button>
    </div>
  </details>;
}
