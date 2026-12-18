import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router';
import { apiRequest } from '../api/client.js';
import FilesPage from './FilesPage.jsx';
import UserActionDialog from '../components/UserActionDialog.jsx';
import { sessionAccepted } from '../store/authSlice.js';
import { formatFileSize, validSize } from '../utils/files.js';

const usersPath = '/api/admin/users/';

function validUser(user) {
  return Number.isSafeInteger(user?.id) && user.id > 0 && typeof user.is_staff === 'boolean'
    && typeof user.username === 'string' && typeof user.full_name === 'string'
    && typeof user.email === 'string' && validSize(user.files_count) && validSize(user.total_size_bytes);
}

function actionError(error, deleting) {
  if (error.status === 400 && error.data?.is_staff) {
    return 'В системе должен остаться хотя бы один действующий администратор.';
  }
  if (error.status === 400 && error.data?.detail === 'Нельзя удалить самого себя.') {
    return 'Нельзя удалить свой аккаунт.';
  }
  if (error.status === 403) return 'Не удалось проверить защиту запроса. Обновите страницу и повторите действие.';
  if (error.status === 404) return 'Пользователь не найден. Обновите страницу.';
  return deleting
    ? 'Не удалось подтвердить удаление. Обновите страницу, чтобы проверить список.'
    : 'Не удалось подтвердить изменение прав. Обновите страницу, чтобы проверить роль.';
}

function UserList({ currentUser, userId }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [users, setUsers] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [action, setAction] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const operation = useRef(null);
  const message = useRef(null);

  useEffect(() => () => operation.current?.abort(), []);

  // Django возвращает 403 и гостю, и пользователю, у которого сняли права.
  async function checkAccess(signal) {
    setAction(null);
    setUsers(null);
    setNotice('');
    try {
      const user = await apiRequest('/api/auth/me/', { expectedStatus: 200, signal });
      if (signal.aborted) return;
      dispatch(sessionAccepted(user));
      setLoadError(userId ? 'Нет доступа к хранилищу.' : 'Нет доступа к списку пользователей.');
    } catch (failure) {
      if (signal.aborted) return;
      if (failure.status === 401 || failure.status === 403) dispatch(sessionAccepted(null));
      else setLoadError('Не удалось проверить права доступа.');
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const result = await apiRequest(usersPath, { expectedStatus: 200, signal });
        if (signal.aborted) return;
        if (!Array.isArray(result) || !result.every(validUser)) throw new Error('Некорректный список пользователей');
        setUsers(result);
      } catch (failure) {
        if (signal.aborted) return;
        if (failure.status === 401 || failure.status === 403) await checkAccess(signal);
        else setLoadError('Не удалось загрузить список пользователей.');
      }
    }
    // При повторном монтировании в StrictMode первый запрос отменяется ещё до отправки.
    queueMicrotask(() => {
      if (!signal.aborted) load();
    });
    return () => controller.abort();
  }, [retry]);

  function openAction(user, deleting) {
    setError('');
    setNotice('');
    setAction({ user, deleting });
  }

  async function confirm() {
    if (operation.current) return;
    const { user, deleting } = action;
    const self = user.id === currentUser.id;
    if (self && deleting) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setPending(true);
    setError('');
    try {
      const updated = await apiRequest(`${usersPath}${user.id}/`, {
        method: deleting ? 'DELETE' : 'PATCH',
        body: deleting ? undefined : { is_staff: !user.is_staff },
        expectedStatus: deleting ? 204 : 200,
        signal,
      });
      if (signal.aborted) return;
      if (deleting) {
        setUsers(list => list.filter(item => item.id !== user.id));
        setNotice(`Пользователь ${user.username} удалён.`);
      } else {
        if (!validUser(updated) || updated.id !== user.id || updated.is_staff === user.is_staff) {
          throw new Error('Некорректный ответ при изменении прав');
        }
        if (self) {
          dispatch(sessionAccepted({ ...currentUser, is_staff: updated.is_staff }));
          navigate('/files', { replace: true });
          return;
        }
        setUsers(list => list.map(item => item.id === user.id ? updated : item));
        setNotice(`Права пользователя ${user.username} изменены.`);
      }
      setAction(null);
    } catch (failure) {
      if (signal.aborted) return;
      if ((failure.status === 401 || failure.status === 403)
        && failure.data?.detail !== 'Проверка CSRF не пройдена.') {
        await checkAccess(signal);
      } else {
        setError(actionError(failure, deleting));
      }
    } finally {
      operation.current = null;
      if (!signal.aborted) setPending(false);
    }
  }

  useEffect(() => {
    if (notice && document.activeElement === document.body) message.current?.focus();
  }, [notice]);

  if (userId && users) {
    const owner = users.find(user => String(user.id) === userId);
    if (owner) return <FilesPage owner={owner} onAccessDenied={() => {
      operation.current = new AbortController();
      checkAccess(operation.current.signal);
    }} />;
  }

  return (
    <section className="panel files-panel admin-panel" aria-busy={!users && !loadError}>
      {userId && <p><Link to="/admin">← К списку пользователей</Link></p>}
      <h1>Администрирование</h1>
      {notice && <p ref={message} tabIndex={-1} className="notice" role="status">{notice}</p>}
      {loadError ? <div className="notice notice-error" role="alert">
        <p>{loadError}</p>
        <button type="button" onClick={() => { setLoadError(''); setRetry(value => value + 1); }}>Повторить запрос</button>
      </div> : !users ? <p role="status">Загружаем список пользователей…</p> :
        userId ? <p className="notice notice-error" role="alert">Пользователь не найден. Возможно, аккаунт удалён.</p> : <>
        <dl className="files-summary" aria-label="Статистика">
          <div><dt>Пользователей</dt><dd>{users.length}</dd></div>
          <div><dt>Всего файлов</dt><dd>{users.reduce((sum, user) => sum + user.files_count, 0)}</dd></div>
        </dl>
        {users.length === 0 ? <p className="files-empty">Пользователей пока нет.</p> :
          <table className="files-table users-table" role="table">
            <caption className="visually-hidden">Пользователи и права доступа</caption>
            <thead role="rowgroup"><tr role="row">
              <th scope="col">Пользователь</th>
              <th scope="col">Email</th>
              <th scope="col">Роль</th>
              <th scope="col">Файлов</th>
              <th scope="col">Общий размер</th>
              <th scope="col">Действия</th>
            </tr></thead>
            <tbody role="rowgroup">{users.map(user => {
              const self = user.id === currentUser.id;
              return <tr key={user.id} role="row">
                <th scope="row">
                  {user.username}{self && <span className="current-user"> (вы)</span>}
                  <span className="user-full-name muted">{user.full_name}</span>
                  <Link className="view-files" to={`/admin/users/${user.id}/files`}
                    aria-label={`Просмотреть файлы — ${user.username}`}>Просмотреть файлы</Link>
                </th>
                <td data-label="Email">{user.email}</td>
                <td data-label="Роль"><span className={user.is_staff ? 'admin-role' : undefined}>
                  {user.is_staff ? 'Администратор' : 'Пользователь'}
                </span></td>
                <td data-label="Файлов">{user.files_count}</td>
                <td data-label="Общий размер">{formatFileSize(user.total_size_bytes)}</td>
                <td><div className="user-actions">
                  <button type="button" onClick={() => openAction(user, false)}
                    aria-label={`Изменить роль — ${user.username}`}>Изменить роль</button>
                  {!self && <button type="button" className="remove-user" onClick={() => openAction(user, true)}
                    aria-label={`Удалить пользователя ${user.username}`}>Удалить</button>}
                </div></td>
              </tr>;
            })}</tbody>
          </table>}
      </>}
      {action && <UserActionDialog user={action.user} deleting={action.deleting}
        self={action.user.id === currentUser.id} pending={pending} error={error}
        onClose={() => setAction(null)} onConfirm={confirm} />}
    </section>
  );
}

export default function AdminPage() {
  const user = useSelector(state => state.auth.user);
  const { userId } = useParams();
  return <UserList key={`${user.id}:${userId ?? ''}`} currentUser={user} userId={userId} />;
}
