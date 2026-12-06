import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link, Navigate, useNavigate } from 'react-router';
import { apiRequest } from '../api/client.js';
import { registrationErrors, validateRegistration } from '../validation/registration.js';

const emptyValues = { username: '', full_name: '', email: '', password: '' };
const fields = [
  { name: 'username', label: 'Логин', type: 'text', autoComplete: 'username', hint: 'От 4 до 20 латинских букв и цифр. Первый символ — буква.' },
  { name: 'full_name', label: 'Полное имя', type: 'text', autoComplete: 'name', hint: 'Укажите ваше полное имя.' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', hint: 'Например, name@example.com.' },
  { name: 'password', label: 'Пароль', type: 'password', autoComplete: 'new-password', hint: 'Минимум 6 символов, заглавная латинская буква, цифра и специальный символ.' },
];

export default function RegisterPage() {
  const { status, isAuthenticated, isAdmin } = useSelector((state) => state.auth);
  const navigate = useNavigate();
  const [values, setValues] = useState(emptyValues);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const controller = useRef(null);
  const form = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const first = fields.find(({ name }) => errors[name]);
    if (!pending && first) form.current?.elements.namedItem(first.name)?.focus();
  }, [errors, pending]);

  if (status !== 'succeeded') return null;
  if (isAuthenticated) return <Navigate to={isAdmin ? '/admin' : '/files'} replace />;

  async function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const validation = validateRegistration(values);
    setErrors(validation);
    setMessage('');
    if (Object.keys(validation).length) {
      return;
    }
    busy.current = true;
    setPending(true);
    const request = new AbortController();
    controller.current = request;
    try {
      await apiRequest('/api/auth/register/', {
        method: 'POST', expectedStatus: 201, signal: request.signal,
        body: { ...values, email: values.email.trim() },
      });
      if (request.signal.aborted) return;
      setValues(emptyValues);
      navigate('/login', { replace: true, state: { registrationComplete: true } });
    } catch (error) {
      if (request.signal.aborted) return;
      const result = registrationErrors(error);
      setErrors(result.fields);
      setMessage(result.message);
    } finally {
      if (!request.signal.aborted) {
        busy.current = false;
        setPending(false);
      }
    }
  }

  return (
    <section className="panel registration-panel">
      <h1>Регистрация</h1>
      <p>Создайте аккаунт My Cloud.</p>
      <form ref={form} onSubmit={submit} noValidate aria-busy={pending}>
        {message && <p className="notice notice-error" role="alert">{message}</p>}
        <fieldset disabled={pending}>
          <legend className="visually-hidden">Данные для регистрации</legend>
          {fields.map(({ name, label, type, autoComplete, hint }) => (
            <div className="form-field" key={name}>
              <label htmlFor={`register-${name}`}>{label}</label>
              <input id={`register-${name}`} name={name} type={type} autoComplete={autoComplete}
                required value={values[name]} aria-invalid={Boolean(errors[name])}
                aria-describedby={`${name}-hint${errors[name] ? ` ${name}-error` : ''}`}
                onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))} />
              <p className="field-hint" id={`${name}-hint`}>{hint}</p>
              {errors[name] && <p className="field-error" id={`${name}-error`} role="alert">{errors[name]}</p>}
            </div>
          ))}
          <button className="registration-submit" type="submit" disabled={pending}>
            {pending ? 'Регистрируем…' : 'Зарегистрироваться'}
          </button>
        </fieldset>
        {pending && <p className="form-progress" role="status">Отправляем данные…</p>}
      </form>
      <p className="registration-login">Уже есть аккаунт? <Link to="/login">Перейти ко входу</Link></p>
    </section>
  );
}
