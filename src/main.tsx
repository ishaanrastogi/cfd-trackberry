import { initAudioFocus } from './services/audioFocus';
import './polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
import { keepScreenOn } from './services/wakeLock';

// The screen stays on while the app is open (Live, Track, Tests, everywhere).
keepScreenOn();
initAudioFocus();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
