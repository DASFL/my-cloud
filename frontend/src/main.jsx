import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter } from 'react-router';
import App from './App.jsx';
import { createAppStore } from './store/index.js';
import { loadSession } from './store/authSlice.js';
import './styles.css';

const store = createAppStore();
store.dispatch(loadSession());

createRoot(document.getElementById('root')).render(
  <StrictMode><Provider store={store}><BrowserRouter><App /></BrowserRouter></Provider></StrictMode>,
);
