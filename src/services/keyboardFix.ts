/**
 * iOS 26 can leave the whole page pushed up after the keyboard closes (WebKit bug 297779): the header is
 * cut off and an empty band shows under the tab bar. A tiny scroll makes the browser put it back.
 */
const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

function settle() {
  const vv = window.visualViewport;
  // Zoomed in on purpose, or already on to the next field: leave the page alone.
  if (!vv || vv.scale > 1.01 || isTyping() || vv.offsetTop < 1) return;
  const y = window.scrollY;
  window.scrollTo(0, y > 0 ? y - 1 : 1);
  requestAnimationFrame(() => window.scrollTo(0, y));
}

export function fixPageAfterKeyboard() {
  if (!window.visualViewport) return;
  document.addEventListener('focusout', () => {
    // The keyboard takes about a third of a second to slide away.
    window.setTimeout(settle, 100);
    window.setTimeout(settle, 450);
  });
}
