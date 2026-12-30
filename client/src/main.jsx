import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './styles/index.css';

// Wake the Render server as soon as the site opens
const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
fetch(apiUrl.replace(/\/api\/?$/, '/health')).catch(() => {});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
