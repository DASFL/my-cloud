export function validateLogin({ username, password }) {
  const errors = {};
  if (!username.trim()) errors.username = 'Укажите логин.';
  if (!password) errors.password = 'Укажите пароль.';
  return errors;
}

export function loginErrors(error) {
  if (error.status === 400) {
    const fields = {};
    if (error.data?.username) fields.username = 'Проверьте логин.';
    if (error.data?.password) fields.password = 'Укажите пароль.';
    if (Object.keys(fields).length) return { fields, message: '' };
  }
  let message = 'Не удалось войти. Попробуйте ещё раз.';
  if (error.status === 403) message = error.data?.detail === 'Проверка CSRF не пройдена.'
    ? 'Не удалось отправить защищённый запрос. Обновите страницу и повторите попытку.'
    : 'Неверный логин или пароль.';
  else if (error.status === 0) message = 'Нет связи с сервером. Проверьте соединение и повторите попытку.';
  else if (error.status >= 500) message = 'Вход временно недоступен. Попробуйте позже.';
  return { fields: {}, message };
}
