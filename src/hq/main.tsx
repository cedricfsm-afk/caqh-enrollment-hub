import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PwaUpdate } from '../app/PwaUpdate';
import { HqApp } from './HqApp';
import '../styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HqApp />
    <PwaUpdate />
  </StrictMode>,
);
