import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '../app/ErrorScreen';
import { watchErrors } from '../app/problem-report';
import { PwaUpdate } from '../app/PwaUpdate';
import { HqApp } from './HqApp';
import '../styles.css';

watchErrors();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><HqApp /></ErrorBoundary>
    <PwaUpdate />
  </StrictMode>,
);
