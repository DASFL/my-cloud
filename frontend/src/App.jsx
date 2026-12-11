import { Route, Routes } from 'react-router';
import Header from './components/Header.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import SessionNotice from './components/SessionNotice.jsx';
import HomePage from './pages/HomePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PlaceholderPage from './pages/PlaceholderPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import SessionSync from './components/SessionSync.jsx';

export default function App() {
  return (
    <>
      <a className="skip-link" href="#main-content">К содержимому</a>
      <SessionSync />
      <Header />
      <main id="main-content" className="container main-content">
        <SessionNotice />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/files" element={<ProtectedRoute><PlaceholderPage title="Мои файлы" description="Ваше личное файловое хранилище." /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute adminOnly><PlaceholderPage title="Администрирование" description="Управление пользователями и их хранилищами." /></ProtectedRoute>} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
