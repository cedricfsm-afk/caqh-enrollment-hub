/** First Tab stop on the page: jumps past the top bar and the provider list. A button, because the address is used for Back and Forward. */
export function SkipLink() {
  const skip = () => {
    const main = document.querySelector<HTMLElement>('main:not([hidden])');
    if (!main) return;
    main.tabIndex = -1;
    main.focus();
  };
  return <button type="button" className="skip-link" onClick={skip}>Skip to content</button>;
}
