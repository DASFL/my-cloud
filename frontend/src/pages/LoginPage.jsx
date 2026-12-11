import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { apiRequest } from '../api/client.js';
import { sessionAccepted } from '../store/authSlice.js';
import { loginErrors, validateLogin } from '../validation/login.js';

export default function LoginPage() {
  const { status, isAuthenticated, isAdmin } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const controller = useRef(null);
  const form = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!pending) {
      const first = ['username', 'password'].find((name) => errors[name]);
      if (first) form.current?.elements.namedItem(first)?.focus();
    }
  }, [errors, pending]);

  if (status !== 'succeeded') return null;
  if (isAuthenticated) return <Navigate to={isAdmin ? '/admin' : '/files'} replace />;

  async function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const validation = validateLogin({ username, password });
    setErrors(validation);
    setMessage('');
    if (Object.keys(validation).length) return;
    busy.current = true;
    setPending(true);
    const request = new AbortController();
    controller.current = request;
    try {
      const user = await apiRequest('/api/auth/login/', {
        method: 'POST', body: { username, password }, expectedStatus: 200, signal: request.signal,
      });
      if (request.signal.aborted) return;
      setPassword('');
      dispatch(sessionAccepted(user));
      navigate(user.is_staff ? '/admin' : '/files', { replace: true });
    } catch (error) {
      if (request.signal.aborted) return;
      setPassword('');
      const result = loginErrors(error);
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
      <h1>Вход</h1>
      {location.state?.registrationComplete && <p className="notice" role="status">Аккаунт создан. Теперь можно войти.</p>}
      <p>Войдите в аккаунт My Cloud.</p>
      <form ref={form} onSubmit={submit} noValidate aria-busy={pending}>
        {message && <p className="notice notice-error" role="alert">{message}</p>}
        <fieldset disabled={pending}>
          <legend className="visually-hidden">Данные для входа</legend>
          <div className="form-field">
            <label htmlFor="login-username">Логин</label>
            <input id="login-username" name="username" autoComplete="username" required value={username}
              aria-invalid={Boolean(errors.username)} aria-describedby={errors.username ? 'login-username-error' : undefined}
              onChange={(event) => setUsername(event.target.value)} />
            {errors.username && <p className="field-error" id="login-username-error" role="alert">{errors.username}</p>}
          </div>
          <div className="form-field">
            <label htmlFor="login-password">Пароль</label>
            <input id="login-password" name="password" type="password" autoComplete="current-password" required value={password}
              aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'login-password-error' : undefined}
              onChange={(event) => setPassword(event.target.value)} />
            {errors.password && <p className="field-error" id="login-password-error" role="alert">{errors.password}</p>}
          </div>
          <button className="registration-submit" type="submit" disabled={pending}>{pending ? 'Входим…' : 'Войти'}</button>
        </fieldset>
        {pending && <p className="form-progress" role="status">Проверяем данные…</p>}
      </form>
      <p className="registration-login">Нет аккаунта? <Link to="/register">Зарегистрироваться</Link></p>
    </section>
  );
}
