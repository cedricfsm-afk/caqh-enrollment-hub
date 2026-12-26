import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

afterEach(async () => {
  if (typeof document === 'undefined') return;
  (await import('@testing-library/react')).cleanup();
  // Each test starts in a new window: no trail, no remembered filters.
  window.history.replaceState(null, '');
  (await import('../src/ui/remember')).forgetScreens();
});

// jsdom has no modal dialogs.
if (typeof HTMLDialogElement !== 'undefined') HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
