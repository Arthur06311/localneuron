import { setText, t } from './i18n.js';

/** Slack already used before the chat follows a streaming reply. */
export const CHAT_BOTTOM_SLACK = 90;

export function isAtBottom(scroller, slack = CHAT_BOTTOM_SLACK) {
  if (!scroller) return true;
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < slack;
}

export function jumpToLatest(scroller) {
  if (!scroller) return false;
  const top = Number(scroller.scrollHeight) || 0;
  if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top });
  scroller.scrollTop = top;
  return true;
}

/** Hides the control while the reader is already on the latest message. */
export function syncJumpButton(button, scroller) {
  const atBottom = isAtBottom(scroller);
  if (!button) return atBottom;
  button.hidden = atBottom;
  const label = t('chat.jump');
  if (button.textContent !== label) setText(button, 'chat.jump');
  if (typeof button.setAttribute === 'function' && button.getAttribute?.('aria-label') !== label)
    button.setAttribute('aria-label', label);
  return atBottom;
}

export function onJumpClick(event, scroller, doc) {
  const page = doc === undefined ? globalThis.document : doc;
  const target = event?.target;
  const button = typeof target?.closest === 'function' ? target.closest('button') : null;
  if (!button?.hasAttribute?.('data-chat-jump')) return false;
  event.preventDefault?.();
  const keepFocus = page?.activeElement === button;
  jumpToLatest(scroller);
  syncJumpButton(button, scroller);
  if (keepFocus && typeof scroller?.focus === 'function') scroller.focus({ preventScroll: true });
  return true;
}
