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

// jsdom's own name is no browser the app supports. Tests that need another set it themselves.
if (typeof navigator !== 'undefined') Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36' });

// jsdom has no modal dialogs.
if (typeof HTMLDialogElement !== 'undefined') HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
