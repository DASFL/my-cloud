export function validateRegistration(values) {
  const errors = {};
  if (!values.username) errors.username = 'Укажите логин.';
  else if (values.username.length < 4 || values.username.length > 20) errors.username = 'Логин должен содержать от 4 до 20 символов.';
  else if (!/^[A-Za-z]/.test(values.username)) errors.username = 'Первый символ логина должен быть латинской буквой.';
  else if (/[^A-Za-z0-9]/.test(values.username)) errors.username = 'Используйте в логине только латинские буквы и цифры.';

  if (!values.full_name.trim()) errors.full_name = 'Укажите полное имя.';
  const email = values.email.trim();
  if (!email) errors.email = 'Укажите email.';
  else if (!/^[^\s@]+@(?:localhost|[^\s@.]+(?:\.[^\s@.]+)+)$/.test(email)) errors.email = 'Укажите корректный email, например name@example.com.';

  const passwordErrors = [];
  if ([...values.password].length < 6) passwordErrors.push('Минимум 6 символов.');
  if (!/[A-Z]/.test(values.password)) passwordErrors.push('Добавьте заглавную латинскую букву.');
  if (!/[0-9]/.test(values.password)) passwordErrors.push('Добавьте цифру.');
  if (!/[^\p{L}\p{N}\s\p{C}]/u.test(values.password)) passwordErrors.push('Добавьте специальный символ, например !, @ или _.');
  if (passwordErrors.length) errors.password = passwordErrors.join(' ');
  return errors;
}

function fieldMessage(name, message) {
  if (name === 'username' && /already exists|уже занят/i.test(message)) return 'Этот логин уже занят.';
  const length = message.match(/no more than (\d+) characters/i);
  if (length) return `Не более ${length[1]} символов.`;
  if (/[А-Яа-яЁё]/.test(message)) return message;
  return { username: 'Проверьте логин.', full_name: 'Проверьте полное имя.', email: 'Укажите корректный email.', password: 'Проверьте требования к паролю.' }[name];
}

export function registrationErrors(error) {
  const fields = {};
  if (error.status === 400 && error.data && typeof error.data === 'object') {
    for (const name of ['username', 'full_name', 'email', 'password']) {
      const value = error.data[name];
      if (typeof value === 'string') fields[name] = fieldMessage(name, value);
      else if (Array.isArray(value)) fields[name] = value.filter((message) => typeof message === 'string').map((message) => fieldMessage(name, message)).join(' ');
    }
    if (Object.values(fields).some(Boolean)) return { fields, message: '' };
  }
  let message = 'Не удалось завершить регистрацию. Попробуйте ещё раз.';
  if (error.status === 0) message = 'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.';
  else if (error.status === 403) message = 'Не удалось отправить защищённый запрос. Обновите страницу и попробуйте ещё раз.';
  else if (error.status >= 500) message = 'Сервис регистрации временно недоступен. Попробуйте позже.';
  return { fields: {}, message };
}
