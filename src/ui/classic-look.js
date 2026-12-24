/**
 * The one-bit look: an easter egg (Nick, Dec 24: "Bring it back").
 *
 * A line "hot mix classic" (or "clarity classic") on its own at the margin
 * of the document puts the app in black and white with pixel fonts, for as
 * long as the line is there. It is listed nowhere on purpose. It is Ruled
 * with every colour taken out: the same panes and rules, pure white paper
 * and black ink, dither where a colour was. The fonts and src/ui/classic.css
 * load only the first time it is turned on.
 */

let loaded = null;

function load() {
  loaded ??= Promise.all([
    import('@fontsource/pixelify-sans/400.css'),
    import('@fontsource/pixelify-sans/600.css'),
    import('@fontsource/silkscreen/400.css'),
    import('./classic.css'),
  ]).catch(() => { /* offline before first use: plain one-bit in the system font */ });
  return loaded;
}

/** Turn the one-bit look on or off; nothing happens when it is already so */
export function setClassicLook(on, root = document.documentElement) {
  const isOn = root.dataset.egg === 'classic';
  if (!!on === isOn) return false;
  if (on) {
    load();
    root.dataset.egg = 'classic';
  } else {
    delete root.dataset.egg;
  }
  window.dispatchEvent(new Event('resize')); // canvases redraw in the new ink
  return true;
}
