import { useEffect } from 'react';
import { useDispatch, useStore } from 'react-redux';
import { useLocation } from 'react-router';
import { apiRequest } from '../api/client.js';
import { loadSession, sessionAccepted } from '../store/authSlice.js';

export default function SessionSync() {
  const dispatch = useDispatch();
  const store = useStore();
  const { pathname } = useLocation();
  useEffect(() => {
    let check;
    async function checkFileAccess(user) {
      // При прежних правах сохраняем открытое меню и введённые данные.
      check?.abort();
      const controller = new AbortController();
      check = controller;
      const { signal } = controller;
      try {
        const current = await apiRequest('/api/auth/me/', { expectedStatus: 200, signal });
        if (!signal.aborted && store.getState().auth.user === user && (current.id !== user.id || !current.is_staff)) {
          dispatch(sessionAccepted(current));
        }
      } catch (error) {
        if (signal.aborted || store.getState().auth.user !== user) return;
        if (error.status === 401 || error.status === 403) dispatch(sessionAccepted(null));
        else dispatch(loadSession());
      }
    }
    function refresh() {
      if (document.querySelector('[data-file-operation="pending"], dialog[open] [aria-busy="true"]')) return;
      const auth = store.getState().auth;
      if (!auth.isAuthenticated || auth.logoutStatus === 'loading') return;
      if (pathname.startsWith('/admin/') && document.querySelector('dialog[open], .file-actions[open]')) {
        checkFileAccess(auth.user);
        return;
      }
      if (pathname !== '/admin' && document.querySelector('dialog[open]')) return;
      check?.abort();
      dispatch(loadSession());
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
      check?.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('popstate', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [dispatch, store, pathname]);
  return null;
}
