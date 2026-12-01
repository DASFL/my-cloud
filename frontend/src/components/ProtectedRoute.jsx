import { useSelector } from 'react-redux';
import { Link, Navigate, useLocation } from 'react-router';

export default function ProtectedRoute({ adminOnly = false, children }) {
  const { status, isAuthenticated, isAdmin } = useSelector((state) => state.auth);
  const location = useLocation();
  if (status !== 'succeeded') return null;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (adminOnly && !isAdmin) {
    return <section className="panel"><h1>Доступ запрещён</h1><p>Для этого раздела нужны права администратора.</p><Link to="/files">Перейти к своим файлам</Link></section>;
  }
  return children;
}
