import { describe, it, expect } from 'vitest';
import { createSteadyNote, soundShape, STEADY_ID, STEADY_NOTE } from '../src/steady-note.js';

function rig() {
  const sounding = new Map();
  const log = [];
  let time = 0;
  let loud = 0.5;
  // As the apps use it: a key press goes through press(), a lift through release()
  const press = (id, midi) => { steady.press(id, midi); sounding.set(id, midi); log.push(`on ${midi}`); };
  const lift = (id) => { if (!steady.release(id)) sounding.delete(id); };
  const steady = createSteadyNote({
    start: press,
    stop: (id) => sounding.delete(id),
    again: (ids) => log.push(`again ${ids.map(id => sounding.get(id)).join(' ')}`),
    held: () => [...sounding.keys()],
    level: () => loud,
    now: () => time,
  });
  const wait = (ms) => { for (const end = time + ms; time < end;) { time += 50; steady.tick(); } };
  return { steady, sounding, log, press, lift, wait, setLoud: (v) => { loud = v; } };
}
const notes = (r) => [...r.sounding.values()];

describe('the steady note', () => {
  it('sounds c3 when nothing has been played, else the last note, and goes off again', () => {
    const r = rig();
    r.steady.toggle();
    expect(notes(r)).toEqual([STEADY_NOTE]);
    r.steady.toggle();
    expect(notes(r)).toEqual([]);
    r.press('kb-a', 58); r.lift('kb-a');
    r.steady.toggle();
    expect(r.sounding.get(STEADY_ID)).toBe(58);
  });

  it('keeps what is held as it is switched on', () => {
    const r = rig();
    r.press('a', 60); r.press('b', 64);
    r.steady.toggle();
    r.lift('a'); r.lift('b');
    expect(notes(r)).toEqual([60, 64]);
  });

  it('moves to the next key; keys pressed together stay together', () => {
    const r = rig();
    r.steady.toggle();
    r.press('a', 60); r.lift('a');
    expect(notes(r)).toEqual([60]);
    r.press('b', 64); r.press('c', 67); r.lift('b'); r.lift('c');
    expect(notes(r)).toEqual([64, 67]);
    r.press('a', 60); r.lift('a');
    expect(notes(r)).toEqual([60]);
  });

  it('switched off, a key still held sounds until it is lifted', () => {
    const r = rig();
    r.steady.toggle();
    r.press('a', 60);
    r.steady.toggle();
    expect(notes(r)).toEqual([60]);
    r.lift('a');
    expect(notes(r)).toEqual([]);
  });

  it('is struck again once a change it cannot follow has settled, not for a live number', () => {
    const r = rig();
    r.steady.edited('oscillator a\n  wave sine\n  volume 50');
    r.steady.toggle();
    r.log.length = 0;
    r.steady.edited('oscillator a\n  wave sine\n  volume 80');
    r.wait(1000);
    expect(r.log).toEqual([]);
    r.steady.edited('oscillator a\n  wave saw\n  volume 80');
    r.wait(200);
    expect(r.log).toEqual([]);
    r.wait(400);
    expect(r.log).toEqual([`again ${STEADY_NOTE}`]);
  });

  it('waits out a half-typed line', () => {
    const r = rig();
    r.steady.edited('oscillator a\n  wave sine');
    r.steady.toggle();
    r.log.length = 0;
    r.steady.edited('oscillator a\n  wave sq', 1);
    r.wait(1000);
    expect(r.log).toEqual([]);
    r.steady.edited('oscillator a\n  wave square', 0);
    r.wait(1000);
    expect(r.log).toHaveLength(1);
  });

  it('is struck again when a pluck has died away, but not when it was never heard', () => {
    const r = rig();
    r.steady.toggle();
    r.log.length = 0;
    r.setLoud(0);
    r.wait(3000);
    expect(r.log).toEqual([]);
    r.setLoud(0.3); r.wait(100);
    r.setLoud(0); r.wait(600);
    expect(r.log).toHaveLength(1);
  });

  it('carries on, chord and all, on the next instrument', () => {
    const r = rig();
    r.steady.toggle();
    r.press('a', 60); r.press('b', 64); r.lift('a'); r.lift('b');
    const midi = r.steady.notes().map(id => r.sounding.get(id));
    r.steady.clear(); r.sounding.clear();
    r.steady.carry(midi);
    expect(notes(r)).toEqual([60, 64]);
    r.press('c', 50); r.lift('c');
    expect(notes(r)).toEqual([50]);
  });

  it('goes off when everything is stopped', () => {
    const r = rig();
    r.steady.toggle();
    r.steady.clear();
    expect(r.steady.on).toBe(false);
    expect(r.steady.release(STEADY_ID)).toBe(false);
  });
});

describe('what a sounding note cannot follow', () => {
  const same = (a, b) => soundShape(a) === soundShape(b);
  it('ignores live numbers, comments, colours and the score', () => {
    expect(same('master\n  volume 5', 'master\n  volume -6.5 # louder')).toBe(true);
    expect(same('oscillator a\n  color red', 'oscillator a')).toBe(true);
    expect(same('pattern p\n  spread c4 3 times', 'pattern p\n  spread c4 5 times\n  reverse')).toBe(true);
    expect(same('loop x\n  note c4', 'loop x\n  note d#4\n  note e4')).toBe(true);
  });
  it('sees new lines, words and the numbers read as a note starts', () => {
    expect(same('master\n  volume 5', 'master\n  volume 5\n  reverb 3s')).toBe(false);
    expect(same('master\n  attack 5', 'master\n  attack 50')).toBe(false);
    expect(same('filter f\n  type lowpass', 'filter f\n  type highpass')).toBe(false);
  });
});
