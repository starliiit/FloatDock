import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/letter-mark.css';
import '../styles/dock-themes.css';
import './overlay.css';
import { OverlayApp } from './OverlayApp';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <OverlayApp />
  </StrictMode>
);
