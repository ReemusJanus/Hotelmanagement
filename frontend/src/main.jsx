import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import AnimatedUI from './AnimatedUI';
import './styles.css';
import './knockout.css';
import './theme.css';
import './responsive.css';
import './design-system.css';
import './thermal-receipt.css';
import {watchForUpdates} from './version-check.mjs';
createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AnimatedUI />
    <App />
  </React.StrictMode>,
);
watchForUpdates();
