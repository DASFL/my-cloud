import { Route, Routes, useLocation } from 'react-router';
import Header from './components/Header.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import SessionNotice from './components/SessionNotice.jsx';
import HomePage from './pages/HomePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PlaceholderPage from './pages/PlaceholderPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';

export default function App() {
  const location = useLocation();
  return (
    <>
      <a className="skip-link" href="#main-content">К содержимому</a>
      <Header />
      <main id="main-content" className="container main-content">
        <SessionNotice />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<>
            {location.state?.registrationComplete && <p className="notice" role="status">Аккаунт создан. Теперь можно войти.</p>}
            <PlaceholderPage title="Вход" description="Вход в существующий аккаунт My Cloud." />
          </>} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/files" element={<ProtectedRoute><PlaceholderPage title="Мои файлы" description="Ваше личное файловое хранилище." /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute adminOnly><PlaceholderPage title="Администрирование" description="Управление пользователями и их хранилищами." /></ProtectedRoute>} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
