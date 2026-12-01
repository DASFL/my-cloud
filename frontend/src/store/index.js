import { configureStore } from '@reduxjs/toolkit';
import authReducer from './authSlice.js';

export const createAppStore = (preloadedState) => configureStore({
  reducer: { auth: authReducer },
  preloadedState,
});
