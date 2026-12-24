// The homepage's one line works like a line in the instrument: drag the bar
// under the value (or use the arrow keys) and the number in the text moves.
for (const el of document.querySelectorAll('.slide')) {
  const min = +el.dataset.min, max = +el.dataset.max;
  const val = el.querySelector('.val');
  let value = +val.textContent;

  const set = (v) => {
    value = Math.round(Math.min(max, Math.max(min, v)));
    val.textContent = value;
    el.setAttribute('aria-valuenow', value);
    el.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
  };
  const fromX = (x) => {
    const r = el.getBoundingClientRect();
    set(min + ((x - r.left) / r.width) * (max - min));
  };

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    el.classList.add('is-dragging');
    fromX(e.clientX);
  });
  el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) fromX(e.clientX); });
  const end = () => el.classList.remove('is-dragging');
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);

  el.addEventListener('keydown', (e) => {
    const step = (max - min) / 100 * (e.shiftKey ? 10 : 1);
    const keys = {
      ArrowRight: value + step, ArrowUp: value + step,
      ArrowLeft: value - step, ArrowDown: value - step,
      PageUp: value + step * 10, PageDown: value - step * 10,
      Home: min, End: max,
    };
    if (e.key in keys) { e.preventDefault(); set(keys[e.key]); }
  });

  set(value);
}
