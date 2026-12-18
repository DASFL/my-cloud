export class ApiError extends Error {
  constructor(status, data, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest(path, options = {}) {
  const { expectedStatus, responseType = 'json', ...requestOptions } = options;
  if (!path.startsWith('/api/')) {
    throw new Error('Используйте относительный адрес /api/.');
  }
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  let body = options.body;
  if (body !== null && typeof body === 'object' && !(body instanceof FormData)) {
    body = JSON.stringify(body);
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = await apiRequest('/api/auth/csrf/', { signal: options.signal });
    if (typeof csrf?.csrf_token !== 'string' || !csrf.csrf_token) {
      throw new ApiError(0, null, 'Не удалось подготовить защищённый запрос.');
    }
    headers.set('X-CSRFToken', csrf.csrf_token);
  }

  let response;
  try {
    response = await fetch(path, { ...requestOptions, method, headers, body, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, null, 'Нет связи с сервером. Попробуйте ещё раз.');
  }
  if (responseType === 'blob' && response.ok) {
    if ((expectedStatus !== undefined && response.status !== expectedStatus)
      || !response.headers.get('Content-Disposition')?.toLowerCase().startsWith('attachment')) {
      throw new ApiError(response.status, null, 'Сервер не вернул файл для скачивания.');
    }
    return { blob: await response.blob(), disposition: response.headers.get('Content-Disposition') };
  }
  let data = null;
  if (response.status !== 204 && method !== 'HEAD') {
    if (response.headers.get('Content-Type')?.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        throw new ApiError(response.status, null, 'Сервер вернул некорректный JSON.');
      }
    } else if (response.ok) {
      throw new ApiError(response.status, null, 'Сервер вернул ответ в неожиданном формате.');
    }
  }
  if (!response.ok) {
    // SessionAuthentication в DRF возвращает отказ CSRF отдельно от Django CSRF_FAILURE_VIEW.
    if (response.status === 403 && typeof data?.detail === 'string' && data.detail.startsWith('CSRF Failed:')) {
      data = { detail: 'Проверка CSRF не пройдена.' };
    }
    const message = typeof data?.detail === 'string'
      ? data.detail : `Запрос не выполнен (HTTP ${response.status}).`;
    throw new ApiError(response.status, data, message);
  }
  if (expectedStatus !== undefined && response.status !== expectedStatus) {
    throw new ApiError(response.status, null, 'Сервер вернул неожиданный статус ответа.');
  }
  return data;
}
