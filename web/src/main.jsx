import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';

const tema = localStorage.getItem('nautilus:tema') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'scuro' : 'chiaro');
document.documentElement.dataset.tema = tema;
createRoot(document.getElementById('root')).render(<App />);
