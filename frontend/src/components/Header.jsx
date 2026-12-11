import { useDispatch, useSelector } from 'react-redux';
import { NavLink, useNavigate } from 'react-router';
import { logoutSession } from '../store/authSlice.js';

export default function Header() {
  const { user, isAuthenticated, isAdmin, status, logoutStatus } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  async function signOut() {
    const result = await dispatch(logoutSession());
    if (logoutSession.fulfilled.match(result)) navigate('/login', { replace: true });
  }
  const guest = status === 'succeeded' && !isAuthenticated;
  return (
    <header className="site-header">
      <div className="container header-content">
        <NavLink className="brand" to="/">My Cloud</NavLink>
        <nav aria-label="Основная навигация">
          <NavLink to="/" end>Главная</NavLink>
          {guest && <><NavLink to="/login">Войти</NavLink><NavLink to="/register">Регистрация</NavLink></>}
          {isAuthenticated && <NavLink to="/files">Мои файлы</NavLink>}
          {isAdmin && <NavLink to="/admin">Администрирование</NavLink>}
        </nav>
        {isAuthenticated && <span className="user-name">{user.full_name || user.username}</span>}
        {isAuthenticated && <button type="button" className="logout-button" disabled={logoutStatus === 'loading'} onClick={signOut}>{logoutStatus === 'loading' ? 'Выходим…' : 'Выйти'}</button>}
      </div>
    </header>
  );
}
