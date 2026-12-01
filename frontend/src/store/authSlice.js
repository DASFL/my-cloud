import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiRequest } from '../api/client.js';

export const loadSession = createAsyncThunk('auth/loadSession', async (_, { rejectWithValue }) => {
  try {
    return await apiRequest('/api/auth/me/');
  } catch (error) {
    if (error.status === 401 || error.status === 403) return null;
    return rejectWithValue(error.message || 'Не удалось проверить сессию.');
  }
}, { condition: (_, { getState }) => getState().auth.status !== 'loading' });

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: null,
    isAuthenticated: false,
    isAdmin: false,
    status: 'idle',
    error: null,
  },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadSession.pending, (state) => {
        state.status = 'loading';
        state.error = null;
        state.user = null;
        state.isAuthenticated = false;
        state.isAdmin = false;
      })
      .addCase(loadSession.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.user = action.payload;
        state.isAuthenticated = Boolean(action.payload);
        state.isAdmin = Boolean(action.payload?.is_staff);
      })
      .addCase(loadSession.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || 'Не удалось проверить сессию.';
      });
  },
});

export default authSlice.reducer;
