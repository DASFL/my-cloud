import { fileType } from '../utils/files.js';

export default function FileName({ value }) {
  const name = typeof value === 'string' && value.trim() ? value : 'Без названия';
  const type = fileType(name);
  return <span className="file-label" tabIndex={0}>
    <svg className={`file-icon file-icon-${type}`} data-file-type={type} aria-hidden="true" width="26" height="30" viewBox="0 0 26 30" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M5 2h10l6 6v19H5z M15 2v6h6" strokeLinejoin="round" />
      {type === 'pdf' && <text x="13" y="21" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7" fontWeight="700">PDF</text>}
      {type === 'image' && <><circle cx="10" cy="13" r="1.5" /><path d="m7 23 4-6 3 3 2-3 3 6z" strokeLinejoin="round" /></>}
      {type === 'text' && <path d="M8 13h10 M8 17h10 M8 21h7" />}
    </svg>
    <span className="file-name-text">{name}</span>
    <span className="file-name-tooltip" role="tooltip">{name}</span>
  </span>;
}
