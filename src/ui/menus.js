/**
 * The top bar's menus: file, view and help (CL-124). A name opens its list;
 * choosing something, clicking elsewhere or Esc closes it. Down and Up move
 * through the list, Left and Right go to the next menu. On a phone the names
 * are hidden and every list shows in the one menu (style.css), so nothing
 * here runs there.
 */
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform ?? '');

export function initMenus(root = document) {
  const menus = [...root.querySelectorAll('.topbar-menu')].map((el) => ({
    el,
    name: el.querySelector('.topbar-menu-name'),
    items: [...el.querySelectorAll('.topbar-menu-list :is(button, a)')],
  }));
  if (!menus.length) return;
  for (const key of root.querySelectorAll('.topbar-menu-list kbd[data-key]')) {
    key.textContent = (isMac() ? '⌘' : 'Ctrl ') + key.dataset.key;
  }

  const current = () => menus.find((m) => m.el.classList.contains('open'));
  function show(menu) {
    for (const m of menus) {
      m.el.classList.toggle('open', m === menu);
      m.name.setAttribute('aria-expanded', String(m === menu));
    }
  }

  for (const menu of menus) {
    menu.name.addEventListener('click', () => show(current() === menu ? null : menu));
    // with one open, pointing at another name opens that one
    menu.name.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && current()) show(menu);
    });
    for (const item of menu.items) item.addEventListener('click', () => show(null));
    menu.el.addEventListener('keydown', (e) => {
      const at = menu.items.indexOf(root.activeElement);
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      const side = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) {
        show(menu);
        const n = menu.items.length;
        menu.items[at < 0 ? (step > 0 ? 0 : n - 1) : (at + step + n) % n].focus();
      } else if (side) {
        const next = menus[(menus.indexOf(menu) + side + menus.length) % menus.length];
        if (current()) show(next);
        next.name.focus();
      } else if (e.key === 'Escape' && current()) {
        show(null);
        menu.name.focus();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
    menu.el.addEventListener('focusout', (e) => {
      if (e.relatedTarget && !menu.el.contains(e.relatedTarget) && current() === menu) show(null);
    });
  }
  root.addEventListener('pointerdown', (e) => {
    if (current() && !e.target.closest('.topbar-menu')) show(null);
  });
}
