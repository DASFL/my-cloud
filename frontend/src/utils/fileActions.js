export function validateFileEdit(name) {
  if (!name.trim()) return 'Укажите название файла.';
  if ([...name].length > 255) return 'Название не должно превышать 255 символов.';
  if (['.', '..'].includes(name.trim()) || /[\/\\\p{Cc}\p{Cf}]/u.test(name)) {
    return 'Название не должно быть путём или содержать управляющие символы.';
  }
  return '';
}

export function downloadName(disposition, fallback) {
  const encoded = disposition?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (encoded) {
    try { return decodeURIComponent(encoded[1].trim()); } catch { return fallback; }
  }
  const quoted = disposition?.match(/filename\s*=\s*"((?:\\.|[^"])*)"/i);
  return quoted ? quoted[1].replace(/\\(.)/g, '$1') : fallback;
}

export function saveDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url; link.download = name;
    document.body.append(link); link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function publicFileURL(data) {
  const url = new URL(data?.url);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || !/^\/api\/shared\/[A-Za-z0-9_-]{43}\/download\/$/.test(url.pathname) || url.search || url.hash) {
    throw new Error('Некорректная публичная ссылка.');
  }
  return data.url;
}

export function fileActionError(error, action) {
  if (error.status === 404) return 'Файл недоступен. Возможно, он уже удалён.';
  if (error.status === 403) return 'Не удалось проверить защиту запроса. Повторите действие или обновите страницу.';
  if (action === 'delete') return 'Не удалось подтвердить удаление. Обновите список перед повторной попыткой.';
  if (action === 'edit') return 'Не удалось подтвердить сохранение. Данные остались в форме. Обновите список перед повтором.';
  if (action === 'share') return 'Не удалось получить публичную ссылку. Повторите попытку.';
  return 'Не удалось скачать файл. Проверьте соединение и повторите попытку.';
}
