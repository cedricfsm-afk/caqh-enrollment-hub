import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './app/ErrorScreen';
import { watchErrors } from './app/problem-report';
import { PwaUpdate } from './app/PwaUpdate';
import { backupNow } from './backup/save-now';
import './styles.css';

watchErrors();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary backup={backupNow}><App /></ErrorBoundary>
    <PwaUpdate />
  </StrictMode>,
);
