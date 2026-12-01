import { useDispatch, useSelector } from 'react-redux';
import { loadSession } from '../store/authSlice.js';

export default function SessionNotice() {
  const { status, error } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  if (status === 'idle' || status === 'loading') {
    return <p className="notice" role="status">Проверяем сессию…</p>;
  }
  if (status !== 'failed') return null;
  return (
    <div className="notice notice-error" role="alert">
      <p>Не удалось проверить сессию. {error}</p>
      <button type="button" onClick={() => dispatch(loadSession())}>Повторить проверку</button>
    </div>
  );
}
