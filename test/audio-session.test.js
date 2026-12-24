import { describe, it, expect, vi } from 'vitest';
import { playThroughSpeaker, silentWavUri, isAppleTouch } from '../src/audio-session.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

function fakeDoc() {
  const listeners = {};
  const played = [];
  return {
    played,
    listeners,
    visibilityState: 'visible',
    addEventListener: (t, fn) => { (listeners[t] ||= new Set()).add(fn); },
    removeEventListener: (t, fn) => { listeners[t]?.delete(fn); },
    fire(t) { for (const fn of [...(listeners[t] || [])]) fn(); },
    createElement: () => {
      const el = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, play: vi.fn(() => { played.push(el); return Promise.resolve(); }), pause: vi.fn() };
      return el;
    },
  };
}

describe('sound through the phone speaker', () => {
  it('asks the audio session for playback where Safari has one', () => {
    const nav = { audioSession: { type: 'auto' }, userAgent: IPHONE };
    const doc = fakeDoc();
    expect(playThroughSpeaker({ nav, doc })).toBe('session');
    expect(nav.audioSession.type).toBe('playback');
    expect(doc.listeners.touchend).toBeUndefined();
  });

  it('on an older iPhone, starts a silent looping audio on the first touch, once', () => {
    const doc = fakeDoc();
    expect(playThroughSpeaker({ nav: { userAgent: IPHONE }, doc })).toBe('element');
    expect(doc.played).toHaveLength(0);
    doc.fire('touchend');
    doc.fire('touchend');
    expect(doc.played).toHaveLength(1);
    const audio = doc.played[0];
    expect(audio.loop).toBe(true);
    expect(audio.src.startsWith('data:audio/wav;base64,')).toBe(true);
  });

  it('pauses the silent audio when the page goes out of sight, and starts again on return', () => {
    const doc = fakeDoc();
    playThroughSpeaker({ nav: { userAgent: IPHONE }, doc });
    doc.fire('touchend');
    doc.visibilityState = 'hidden';
    doc.fire('visibilitychange');
    expect(doc.played[0].pause).toHaveBeenCalled();
    doc.visibilityState = 'visible';
    doc.fire('pointerup');
    expect(doc.played).toHaveLength(2);
  });

  it('does nothing on a desktop without an audio session', () => {
    const doc = fakeDoc();
    expect(playThroughSpeaker({ nav: { userAgent: MAC, maxTouchPoints: 0 }, doc })).toBeNull();
    expect(doc.listeners.touchend).toBeUndefined();
  });

  it('knows an iPad that says Macintosh by its touch points', () => {
    expect(isAppleTouch({ userAgent: MAC, maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouch({ userAgent: MAC, maxTouchPoints: 0 })).toBe(false);
  });

  it('makes a valid silent WAV', () => {
    const bytes = Uint8Array.from(atob(silentWavUri(10).split(',')[1]), c => c.charCodeAt(0));
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(bytes.length).toBe(54);
    expect([...bytes.slice(44)].every(b => b === 128)).toBe(true);
  });
});
