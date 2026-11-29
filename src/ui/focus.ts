/**
 * Gives focus back after a dialog or sheet closes. If the element that had it
 * is gone (the screen behind changed while the dialog was open), focus goes to
 * the main content instead of being lost: otherwise the next Tab would start
 * from where the dialog was, at the end of the page, and leave it.
 */
export function restoreFocus(previous: Element | null): void {
  if (previous instanceof HTMLElement && previous.isConnected && previous !== document.body) {
    previous.focus({ preventScroll: true });
    return;
  }
  document.getElementById('main')?.focus({ preventScroll: true });
}
