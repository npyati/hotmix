/**
 * Sound through the phone's speaker (Nick, Dec 24: "On mobile web, sound
 * plays over earphones but not through phone speaker").
 *
 * An iPhone treats Web Audio as "ambient" sound, which the silent switch
 * mutes on the speaker but not in earphones. Asking for "playback", the
 * category music apps use, plays it whatever the switch says. Safari 16.4
 * and later take the ask through navigator.audioSession. Older ones are
 * moved into the same category by a media element that is playing, so
 * there the first touch starts a silent, looping <audio>.
 */

/** A short silent WAV (8 kHz, 8-bit mono, 0.1 s) as a data URI */
export function silentWavUri(samples = 800) {
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit silence sits at the middle
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/** An iPhone, iPad or iPod (an iPad says Macintosh but has touch points) */
export function isAppleTouch(nav = globalThis.navigator) {
  const ua = nav?.userAgent || '';
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1);
}

/**
 * Ask to play as media. Returns 'session' where navigator.audioSession took
 * it, 'element' where a silent <audio> will start on the first touch, or
 * null where neither is possible.
 */
export function playThroughSpeaker({ nav = globalThis.navigator, doc = globalThis.document } = {}) {
  const session = nav?.audioSession;
  if (session && 'type' in session) {
    try {
      session.type = 'playback';
      return 'session';
    } catch { /* refused: try the element */ }
  }
  // Only an iPhone or iPad has the switch; elsewhere a playing element
  // would only put a needless media control on screen
  if (!doc?.createElement || !isAppleTouch(nav)) return null;
  let started = false;
  let audio = null;
  const start = () => {
    if (started) return;
    audio = audio || doc.createElement('audio');
    if (typeof audio.play !== 'function') return;
    audio.src = silentWavUri();
    audio.loop = true;
    audio.setAttribute('playsinline', '');
    audio.setAttribute('aria-hidden', 'true');
    const playing = audio.play();
    started = true;
    for (const type of ['touchend', 'pointerup', 'keydown']) doc.removeEventListener(type, start, true);
    // Refused (no gesture after all): try again on the next touch
    playing?.catch?.(() => {
      started = false;
      for (const type of ['touchend', 'pointerup', 'keydown']) doc.addEventListener(type, start, true);
    });
  };
  for (const type of ['touchend', 'pointerup', 'keydown']) doc.addEventListener(type, start, true);
  // Out of sight it stops, so the lock screen control can go away; the
  // next touch back starts it again
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState !== 'hidden' || !audio || !started) return;
    audio.pause?.();
    started = false;
    for (const type of ['touchend', 'pointerup', 'keydown']) doc.addEventListener(type, start, true);
  });
  return 'element';
}
