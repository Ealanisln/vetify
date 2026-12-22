/**
 * Leave the current document for `url` with a full page load (not a
 * client-side route change), so nothing loaded in this document survives into
 * the next one. Its own module so tests can replace it: jsdom does not
 * implement navigation.
 */
export function hardNavigate(url: string): void {
  window.location.assign(url);
}
