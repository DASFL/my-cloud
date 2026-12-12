export function validSize(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function fileType(name) {
  const extension = typeof name === 'string' && name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (extension === 'pdf') return 'pdf';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp', 'tif', 'tiff', 'heic', 'ico'].includes(extension)) return 'image';
  if (['txt', 'md', 'csv', 'json', 'xml', 'log', 'yaml', 'yml', 'doc', 'docx', 'odt', 'rtf'].includes(extension)) return 'text';
  return 'file';
}

export function formatFileSize(bytes) {
  if (!validSize(bytes)) return 'Нет данных';
  const units = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ', 'ПиБ'];
  const index = bytes === 0 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: index === 0 ? 0 : 2 }).format(bytes / 1024 ** index)} ${units[index]}`;
}

export function formatFileDate(value) {
  if (typeof value !== 'string' || !value || Number.isNaN(Date.parse(value))) return 'Нет данных';
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

export function fileStatistics(files) {
  return {
    count: files.length,
    totalBytes: files.reduce((sum, file) => sum + (validSize(file.size_bytes) ? file.size_bytes : 0), 0),
    unknownSizes: files.some((file) => !validSize(file.size_bytes)),
  };
}
