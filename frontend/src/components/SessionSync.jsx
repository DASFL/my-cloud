import { useEffect } from 'react';
import { useDispatch, useStore } from 'react-redux';
import { useLocation } from 'react-router';
import { loadSession } from '../store/authSlice.js';

export default function SessionSync() {
  const dispatch = useDispatch();
  const store = useStore();
  const { pathname } = useLocation();
  useEffect(() => {
    function refresh() {
      if (document.querySelector('[data-file-operation="pending"], dialog[open] [aria-busy="true"]')) return;
      if (pathname !== '/admin' && document.querySelector('dialog[open]')) return;
      const auth = store.getState().auth;
      if (auth.isAuthenticated && auth.logoutStatus !== 'loading') dispatch(loadSession());
    }
    function visible() {
      if (document.visibilityState === 'visible') refresh();
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('popstate', refresh);
    document.addEventListener('visibilitychange', visible);
    const timer = window.setInterval(visible, 60000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('popstate', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [dispatch, store, pathname]);
  return null;
}
