// Drag-to-close for bottom sheets (.sheet in .sheet-wrap, and the entry action menu).
// One delegated listener set, so it survives re-renders. The sheet follows the finger,
// closes past a distance or flick threshold, and springs back otherwise.
const SELECTOR = '.sheet, .kebab .menu';
const HANDLE_PX = 44;      // top strip of a sheet that always starts a drag
const ENGAGE_PX = 6;       // movement before we decide it is a drag
const CLOSE_FRACTION = 0.3;
const FLICK_PX_MS = 0.5;

function closeSheet(el) {
  const wrap = el.closest('.sheet-wrap');
  if (wrap) {
    const cancel = [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancel');
    if (cancel) { cancel.click(); return; }
    wrap.click();
    return;
  }
  const kebab = el.closest('details.kebab');
  if (kebab) { kebab.open = false; reset(el); }
}

function dimHost(el) { return el.closest('.sheet-wrap') || el.closest('details.kebab'); }

function reset(el) {
  el.style.transition = ''; el.style.transform = '';
  const host = dimHost(el); if (host) host.style.removeProperty('--dim');
}

export function initSheetDrag(doc = document) {
  let g = null;

  function begin(target, y, x) {
    const el = target.closest && target.closest(SELECTOR);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const inHandle = y - r.top <= HANDLE_PX;
    g = { el, startY: y, startX: x, lastY: y, lastT: performance.now(), v: 0, dy: 0, active: false, inHandle, h: r.height, canDrag: inHandle || el.scrollTop <= 0 };
  }

  function move(y, x, ev) {
    if (!g || !g.canDrag) return;
    const dy = y - g.startY;
    if (!g.active) {
      if (dy > ENGAGE_PX && dy > Math.abs(x - g.startX) && (g.inHandle || g.el.scrollTop <= 0)) {
        g.active = true; g.startY = y; g.el.style.transition = 'none';
      } else if (dy < -ENGAGE_PX) { g = null; return; }
      else return;
    }
    if (ev.cancelable) ev.preventDefault();
    g.dy = Math.max(0, y - g.startY);
    const now = performance.now();
    g.v = (y - g.lastY) / Math.max(1, now - g.lastT); g.lastY = y; g.lastT = now;
    g.el.style.transform = `translateY(${g.dy}px)`;
    const host = dimHost(g.el);
    if (host) host.style.setProperty('--dim', String(0.45 * (1 - Math.min(1, g.dy / g.h))));
  }

  function end() {
    if (!g) return;
    const { el, dy, v, h, active } = g; g = null;
    if (!active) return;
    el.style.transition = 'transform .2s ease';
    if (dy > h * CLOSE_FRACTION || v > FLICK_PX_MS) {
      el.style.transform = 'translateY(100%)';
      const host = dimHost(el); if (host) host.style.setProperty('--dim', '0');
      setTimeout(() => closeSheet(el), 190);
    } else {
      el.style.transform = 'translateY(0)';
      const host = dimHost(el); if (host) host.style.removeProperty('--dim');
      setTimeout(() => reset(el), 210);
    }
  }

  doc.addEventListener('touchstart', (e) => { if (e.touches.length === 1) begin(e.target, e.touches[0].clientY, e.touches[0].clientX); }, { passive: true });
  doc.addEventListener('touchmove', (e) => { if (e.touches.length === 1) move(e.touches[0].clientY, e.touches[0].clientX, e); }, { passive: false });
  doc.addEventListener('touchend', end);
  doc.addEventListener('touchcancel', end);

  // Mouse: drag from the handle strip only (desktop).
  let mouse = false;
  doc.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    begin(e.target, e.clientY, e.clientX);
    if (g && g.inHandle) mouse = true; else g = null;
  });
  doc.addEventListener('mousemove', (e) => { if (mouse) move(e.clientY, e.clientX, e); });
  doc.addEventListener('mouseup', () => { if (mouse) { mouse = false; end(); } });
}
