import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiRequest } from '../api/client.js';

export const loadSession = createAsyncThunk('auth/loadSession', async (_, { rejectWithValue }) => {
  try {
    return await apiRequest('/api/auth/me/', { expectedStatus: 200 });
  } catch (error) {
    if (error.status === 401 || error.status === 403) return null;
    return rejectWithValue('Не удалось проверить сессию. Проверьте соединение и повторите попытку.');
  }
}, { condition: (_, { getState }) => getState().auth.status !== 'loading' && getState().auth.logoutStatus !== 'loading' });

export const logoutSession = createAsyncThunk('auth/logoutSession', async (_, { rejectWithValue }) => {
  try {
    await apiRequest('/api/auth/logout/', { method: 'POST', expectedStatus: 200 });
  } catch {
    return rejectWithValue('Не удалось выйти из аккаунта. Повторите действие кнопкой «Выйти».');
  }
}, { condition: (_, { getState }) => getState().auth.isAuthenticated && getState().auth.logoutStatus !== 'loading' });

function setUser(state, user) {
  state.user = user;
  state.isAuthenticated = Boolean(user);
  state.isAdmin = Boolean(user?.is_staff);
  state.status = 'succeeded';
  state.error = null;
  state.requestId = null;
  state.logoutStatus = 'idle';
  state.logoutError = null;
}

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: null, isAuthenticated: false, isAdmin: false, status: 'idle', error: null,
    requestId: null, logoutStatus: 'idle', logoutError: null,
  },
  reducers: {
    sessionAccepted(state, action) { setUser(state, action.payload); },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadSession.pending, (state, action) => {
        state.status = 'loading';
        state.error = null;
        state.user = null;
        state.isAuthenticated = false;
        state.isAdmin = false;
        state.requestId = action.meta.requestId;
      })
      .addCase(loadSession.fulfilled, (state, action) => {
        if (state.requestId === action.meta.requestId) setUser(state, action.payload);
      })
      .addCase(loadSession.rejected, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.status = 'failed';
        state.error = action.payload || 'Не удалось проверить сессию.';
        state.requestId = null;
      })
      .addCase(logoutSession.pending, (state) => {
        state.logoutStatus = 'loading';
        state.logoutError = null;
        state.requestId = null;
      })
      .addCase(logoutSession.fulfilled, (state) => { setUser(state, null); })
      .addCase(logoutSession.rejected, (state, action) => {
        state.logoutStatus = 'failed';
        state.logoutError = action.payload || 'Не удалось выйти из аккаунта.';
      });
  },
});

export const { sessionAccepted } = authSlice.actions;
export default authSlice.reducer;
