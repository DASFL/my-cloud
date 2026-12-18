import { formatFileSize } from '../utils/files.js';

const configuredLimit = Number(import.meta.env?.VITE_FILE_UPLOAD_MAX_BYTES ?? 26214400);
export const uploadLimit = Number.isSafeInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : 26214400;

export function validateUpload(file) {
  if (!file) return 'Выберите файл.';
  if (file.size > uploadLimit) return `Размер файла превышает ${formatFileSize(uploadLimit)}.`;
  return '';
}

export function uploadError(error) {
  if (error.status === 403) return 'Не удалось проверить защиту запроса. Повторите загрузку.';
  if (error.status === 413) return 'Файл слишком большой. Проверьте допустимый размер загрузки.';
  if (error.status === 400) {
    const size = error.data?.file?.find?.((text) => /^Размер файла превышает \d+ байт\.$/.test(text));
    if (size) return `Размер файла превышает ${formatFileSize(Number(size.match(/\d+/)[0]))}.`;
    return 'Сервер отклонил файл или комментарий. Проверьте данные и повторите попытку.';
  }
  if (error.status === 403) return 'Не удалось проверить защиту запроса. Повторите отправку или обновите страницу.';
  return 'Не удалось получить подтверждение загрузки. Файл мог загрузиться. Проверьте хранилище перед повторной отправкой, чтобы не создать копию.';
}
