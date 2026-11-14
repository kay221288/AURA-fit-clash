// Sheets and dialogs: move focus in, keep it in, give it back on close.

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let opener = null;

// Call after a render that opened a dialog. `trigger` is what the person pressed.
function enterDialog(dialog, trigger) {
  if (!dialog || dialog.contains(document.activeElement)) return;
  opener = trigger && trigger !== document.body ? trigger : opener;
  const first = dialog.querySelector('[autofocus]') || dialog.querySelector(`input:not([type=hidden]), select, textarea`) || dialog.querySelector(FOCUSABLE);
  (first || dialog).focus({ preventScroll: true });
}

// Call after the dialog is gone; `fallback` finds the opener again if a re-render replaced it.
function leaveDialog(fallback) {
  const target = opener?.isConnected ? opener : fallback?.();
  opener = null;
  target?.focus({ preventScroll: true });
}

function trapTab(event, dialog) {
  if (event.key !== 'Tab' || !dialog) return;
  const nodes = [...dialog.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
  if (!nodes.length) return;
  const first = nodes[0]; const last = nodes[nodes.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  else if (!dialog.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
}

export { enterDialog, leaveDialog, trapTab };
