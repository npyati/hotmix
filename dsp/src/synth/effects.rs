//! An oscillator's own effects, for one note (osc-effects.js): after its
//! envelope, before its volume, in the order written. Each sounds as the
//! browser's nodes make it (src/engine/component-factory.js), which is
//! where the numbers here come from; test/synth-own-effects.test.js holds
//! them to what a browser renders.
//!
//! A chorus, flanger, tape, shift or compressor holds the sound for a
//! moment. That memory is given to the voices by `Synth::reserve_effects`,
//! never while rendering, and only as much as the patches so far need.

use super::modulator::Rng;
use super::patch::{FxKind, FxPatch, OscPatch};
use super::voice::CONTROL;
use super::Live;
use crate::compressor::{Compressor, Settings};
use crate::crush::Crush;
use crate::drive::Drive as Shaper;
use crate::filter::{Mode, SvFilter};
use crate::shift::Heads;
use std::f64::consts::{FRAC_PI_2, PI, SQRT_2, TAU};

/// Effects of their own one note's oscillators hold, together (the host
/// leaves a note with more to the browser's nodes)
pub const VOICE_FX: usize = 4;
/// An effect's last sound fades over this once its oscillator is silent
pub const FADE: f64 = 0.005;

// Chorus and flanger: seconds of delay, seconds it swings either way at
// depth 100, how far to each side the two copies are heard
const CHORUS: (f64, f64, f64) = (0.014, 0.008, 0.7);
const FLANGER: (f64, f64, f64) = (0.003, 0.0027, 0.4);
/// How much of a flanger's delay goes round again
const FLANGER_BACK: f64 = 0.55;
/// How much later it does: browsers run a loop of nodes a block at a time
const LOOP_BLOCK: usize = 128;
/// Phaser: its stages, their Q, cents they sweep either way at depth 100
const STAGES: [f64; 4] = [500.0, 700.0, 900.0, 1100.0];
const STAGE_Q: f64 = 0.6;
const PHASER_SWING: f64 = 2400.0;
/// Tape: seconds of delay, and what 1 of each setting is worth (seconds
/// of swing, seconds of swing, level, drive)
const TAPE_DELAY: f64 = 0.008;
const WOBBLE: (f64, f64) = (0.6, 0.003 / 100.0);
const FLUTTER: (f64, f64) = (6.5, 0.00012 / 100.0);
const HISS: f64 = 0.05 / 100.0;
const SATURATION: f64 = 0.05;
/// The peak tape's level is evened at
const EVEN: f64 = 0.35;

/// What tape's curve is turned by, so it changes the colour and not the
/// volume (component-factory.js tapeLevel is the same)
fn tape_level(saturation: f64) -> f64 {
    EVEN / (EVEN * (1.0 + SATURATION * saturation.max(0.0))).tanh()
}

/// How long an effect goes on sounding after its input stops (seconds)
fn tail(kind: FxKind) -> f64 {
    match kind {
        FxKind::Chorus => CHORUS.0 + CHORUS.1,
        FxKind::Flanger => 0.05,
        FxKind::Phaser | FxKind::Eq => 0.02,
        FxKind::Tape => 0.013,
        FxKind::Shift => 0.06,
        FxKind::Compressor => crate::compressor::LOOKAHEAD,
        FxKind::Distortion | FxKind::Pan | FxKind::Filter | FxKind::Crush => 0.0,
    }
}

/// How long an oscillator's effects go on together, in samples, the fade
/// included; 0 when none of them does
pub fn tails(p: &OscPatch, sample_rate: f64) -> usize {
    let seconds: f64 = p.fx.iter().take(p.fx_n).map(|e| tail(e.kind)).sum();
    if seconds > 0.0 { ((seconds + FADE) * sample_rate) as usize } else { 0 }
}

/// An effect's delay lines: how many, and how long each is
fn lines(kind: FxKind, sample_rate: f64) -> (usize, usize) {
    let room = |seconds: f64| (seconds * sample_rate).ceil() as usize + 4;
    match kind {
        FxKind::Chorus => (2, room(CHORUS.0 + CHORUS.1)),
        // (each copy's own, left and right, and what each last played)
        FxKind::Flanger => (8, room(FLANGER.0 + FLANGER.1).max(LOOP_BLOCK + 4)),
        FxKind::Tape => (2, room(TAPE_DELAY + 100.0 * (WOBBLE.1 + FLUTTER.1))),
        FxKind::Shift => (2, Heads::line_len(sample_rate)),
        FxKind::Compressor => (2, Compressor::latency(sample_rate) + 4),
        _ => (0, 0),
    }
}

/// How much memory an effect needs
pub fn memory(kind: FxKind, sample_rate: f64) -> usize {
    let (count, size) = lines(kind, sample_rate);
    count * size
}

/// The most any effect needs
pub fn most_memory(sample_rate: f64) -> usize {
    let kinds = [FxKind::Chorus, FxKind::Flanger, FxKind::Tape, FxKind::Shift, FxKind::Compressor];
    kinds.iter().map(|k| memory(*k, sample_rate)).max().unwrap_or(0)
}

/// The sound `delay` samples ago in a ring whose newest is at `at`
#[inline]
fn read(ring: &[f32], at: usize, delay: f64) -> f64 {
    let size = ring.len();
    let delay = delay.clamp(0.0, (size - 2) as f64);
    let whole = delay as usize;
    let frac = delay - whole as f64;
    let i = if at >= whole { at - whole } else { at + size - whole };
    let a = ring[i] as f64;
    let b = ring[if i == 0 { size - 1 } else { i - 1 }] as f64;
    a + (b - a) * frac
}

/// An effect's own sine, from 0 as the note starts: set to its exact place
/// each control step, turned a sample at a time between
#[derive(Clone, Copy, Default)]
struct Sweep {
    phase: f64, // cycles, at the next control step
    turn: f64,  // cycles a sample
    sin: f64,
    cos: f64,
    turn_sin: f64,
    turn_cos: f64,
}

impl Sweep {
    fn control(&mut self, rate: f64, sample_rate: f64) {
        let turn = rate.max(0.001) / sample_rate;
        if turn != self.turn {
            self.turn = turn;
            (self.turn_sin, self.turn_cos) = (TAU * turn).sin_cos();
        }
        (self.sin, self.cos) = (TAU * self.phase).sin_cos();
        self.phase += CONTROL as f64 * turn;
        self.phase -= self.phase.floor();
    }
    #[inline]
    fn tick(&mut self) -> f64 {
        let now = self.sin;
        self.sin = now * self.turn_cos + self.cos * self.turn_sin;
        self.cos = self.cos * self.turn_cos - now * self.turn_sin;
        now
    }
}

/// A second-order filter as BiquadFilterNode reckons it (a0 divided out)
#[derive(Clone, Copy, Default, PartialEq)]
struct Coefs {
    b: [f64; 3],
    a: [f64; 2],
}

impl Coefs {
    fn new(b: [f64; 3], a: [f64; 3]) -> Coefs {
        Coefs { b: [b[0] / a[0], b[1] / a[0], b[2] / a[0]], a: [a[1] / a[0], a[2] / a[0]] }
    }
    /// sin and cos of a frequency's angle
    fn angle(hz: f64, sample_rate: f64) -> (f64, f64) {
        (TAU * (hz / sample_rate).min(0.4999)).sin_cos()
    }
    fn allpass(hz: f64, sample_rate: f64, q: f64) -> Coefs {
        let (s, c) = Coefs::angle(hz, sample_rate);
        let alpha = s / (2.0 * q);
        Coefs::new([1.0 - alpha, -2.0 * c, 1.0 + alpha], [1.0 + alpha, -2.0 * c, 1.0 - alpha])
    }
    /// (a highpass's Q is in decibels)
    fn highpass(hz: f64, sample_rate: f64, q: f64) -> Coefs {
        let (s, c) = Coefs::angle(hz, sample_rate);
        let alpha = s / (2.0 * 10f64.powf(q / 20.0));
        Coefs::new([(1.0 + c) / 2.0, -(1.0 + c), (1.0 + c) / 2.0], [1.0 + alpha, -2.0 * c, 1.0 - alpha])
    }
    fn peaking(hz: f64, sample_rate: f64, q: f64, gain: f64) -> Coefs {
        let (s, c) = Coefs::angle(hz, sample_rate);
        let g = 10f64.powf(gain / 40.0);
        let alpha = s / (2.0 * q);
        Coefs::new([1.0 + alpha * g, -2.0 * c, 1.0 - alpha * g], [1.0 + alpha / g, -2.0 * c, 1.0 - alpha / g])
    }
    /// A shelf below `hz` (`side` -1) or above it (1)
    fn shelf(side: f64, hz: f64, sample_rate: f64, gain: f64) -> Coefs {
        let (s, c) = Coefs::angle(hz, sample_rate);
        let g = 10f64.powf(gain / 40.0);
        let bend = s * SQRT_2 * g.sqrt();
        let (up, down, turn) = (g + 1.0, g - 1.0, side * c);
        Coefs::new(
            [g * (up + down * turn + bend), -side * 2.0 * g * (down + up * turn), g * (up + down * turn - bend)],
            [up - down * turn + bend, side * 2.0 * (down - up * turn), up - down * turn - bend],
        )
    }
}

#[derive(Clone, Copy, Default)]
struct Biquad {
    x: [f64; 2],
    y: [f64; 2],
}

impl Biquad {
    #[inline]
    fn tick(&mut self, k: &Coefs, x: f64) -> f64 {
        let y = k.b[0] * x + k.b[1] * self.x[0] + k.b[2] * self.x[1] - k.a[0] * self.y[0] - k.a[1] * self.y[1];
        self.x = [x, self.x[0]];
        self.y = [y, self.y[0]];
        y
    }
}

const TAPS: usize = 64;

/// Every second tap of a half-band lowpass (the rest are 0, but for the
/// middle one): a Blackman-windowed sinc, to fill in or take out the
/// samples between samples
fn half_band() -> [f64; TAPS] {
    let mut taps = [0.0; TAPS];
    let mut sum = 0.0;
    for (i, tap) in taps.iter_mut().enumerate() {
        let t = i as f64 - (TAPS as f64 - 1.0) / 2.0;
        let turn = PI * (t / (TAPS as f64 / 2.0));
        *tap = (PI * t).sin() / (PI * t) * (0.42 + 0.5 * turn.cos() + 0.08 * (2.0 * turn).cos());
        sum += *tap;
    }
    for tap in taps.iter_mut() {
        *tap /= sum;
    }
    taps
}

/// The last `TAPS` samples, newest first from `at`, kept twice over so
/// that they are always in one piece
#[derive(Clone, Copy)]
struct Recent {
    data: [f64; TAPS * 2],
    at: usize,
}

impl Recent {
    const NEW: Recent = Recent { data: [0.0; TAPS * 2], at: 0 };
    #[inline]
    fn push(&mut self, x: f64) {
        self.at = if self.at == 0 { TAPS - 1 } else { self.at - 1 };
        self.data[self.at] = x;
        self.data[self.at + TAPS] = x;
    }
    #[inline]
    fn window(&self) -> &[f64] {
        &self.data[self.at..self.at + TAPS]
    }
    #[inline]
    fn through(&self, taps: &[f64; TAPS]) -> f64 {
        // Four sums side by side: one alone waits on itself at every step
        let mut sums = [0.0; 4];
        for (x, t) in self.window().chunks_exact(4).zip(taps.chunks_exact(4)) {
            for k in 0..4 {
                sums[k] += x[k] * t[k];
            }
        }
        sums.iter().sum()
    }
}

/// Tape's soft curve (tanh), at twice the sample rate as the browser's is
#[derive(Clone, Copy)]
struct Saturator {
    input: Recent,
    on: Recent,      // shaped, on the samples
    between: Recent, // shaped, between them
}

impl Saturator {
    const NEW: Saturator = Saturator { input: Recent::NEW, on: Recent::NEW, between: Recent::NEW };
    #[inline]
    fn tick(&mut self, taps: &[f64; TAPS], x: f64) -> f64 {
        const MIDDLE: usize = TAPS / 2;
        self.input.push(x);
        self.on.push(self.input.window()[MIDDLE].tanh());
        self.between.push(self.input.through(taps).tanh());
        0.5 * (self.on.window()[MIDDLE - 1] + self.between.through(taps))
    }
}

/// Where a StereoPannerNode puts a sound: `pan` -1..1
#[derive(Clone, Copy, Default)]
struct Place {
    pan: f64,
    mono: (f64, f64),
    stereo: (f64, f64),
}

/// Equal-power gains for a position 0..1
#[inline]
pub fn pan_gains(x: f64) -> (f64, f64) {
    ((x * FRAC_PI_2).cos(), (x * FRAC_PI_2).sin())
}

impl Place {
    fn new(pan: f64) -> Place {
        Place { pan, mono: pan_gains((pan + 1.0) / 2.0), stereo: pan_gains(if pan <= 0.0 { pan + 1.0 } else { pan }) }
    }
    #[inline]
    fn put(&self, l: f64, r: f64, mono: bool) -> (f64, f64) {
        if mono {
            return (l * self.mono.0, l * self.mono.1);
        }
        let (gl, gr) = self.stereo;
        if self.pan <= 0.0 { (l + r * gl, r * gr) } else { (l * gl, r + l * gr) }
    }
}

/// One effect of an oscillator's own, for one note: whichever of these its
/// kind uses
pub struct FxState {
    kind: Option<FxKind>,
    sample_rate: f64,
    shapers: [Shaper; 2],
    filters: [SvFilter; 2],
    crush: [Crush; 2],
    /// Its delay lines, one after another, each `size` long; they turn together
    memory: Vec<f32>,
    size: usize,
    at: usize,
    sweeps: [Sweep; 2],
    /// Filters in a row (a phaser's stages, an eq's bands, tape's hiss):
    /// each one's numbers, how they move a sample, what they were worked
    /// out from, and each side's state
    coefs: [Coefs; 5],
    moves: [(f64, f64); STAGES.len()],
    tuned: [f64; 4],
    biquads: [[Biquad; 2]; 5],
    heads: [Heads; 2],
    compressor: Compressor,
    saturators: [Saturator; 2],
    /// Tape's level for its saturation
    evened: f64,
    taps: [f64; TAPS],
    noise: Rng,
    /// The two copies' places (chorus, flanger); a pan's own is the first
    places: [Place; 2],
}

impl FxState {
    pub fn new(sample_rate: f64) -> FxState {
        FxState {
            kind: None,
            sample_rate,
            shapers: [Shaper::new(), Shaper::new()],
            filters: [SvFilter::new(sample_rate, Mode::Lowpass), SvFilter::new(sample_rate, Mode::Lowpass)],
            crush: [Crush::new(sample_rate), Crush::new(sample_rate)],
            memory: Vec::new(),
            size: 0,
            at: 0,
            sweeps: [Sweep::default(); 2],
            coefs: [Coefs::default(); 5],
            moves: [(0.0, 0.0); STAGES.len()],
            tuned: [f64::NAN; 4],
            biquads: [[Biquad::default(); 2]; 5],
            heads: [Heads::new(sample_rate); 2],
            compressor: Compressor::new(sample_rate),
            saturators: [Saturator::NEW; 2],
            evened: 1.0,
            taps: half_band(),
            noise: Rng::new(1),
            places: [Place::default(); 2],
        }
    }

    /// Room for `n` samples of memory. Allocates.
    pub fn reserve(&mut self, n: usize) {
        if n > self.memory.len() {
            self.memory.reserve_exact(n - self.memory.len());
            self.memory.resize(n, 0.0);
        }
    }

    /// A new note: whatever it was doing is over
    pub fn clear(&mut self) {
        self.kind = None;
    }

    /// Start as `e`, from silence
    fn begin(&mut self, e: &FxPatch, rng: &mut Rng) {
        let sr = self.sample_rate;
        self.kind = Some(e.kind);
        match e.kind {
            FxKind::Distortion => self.shapers = [Shaper::new(), Shaper::new()],
            FxKind::Filter => {
                for f in self.filters.iter_mut() {
                    f.set_mode(e.mode);
                    f.reset();
                }
            }
            FxKind::Crush => self.crush = [Crush::new(sr), Crush::new(sr)],
            FxKind::Pan => {}
            FxKind::Chorus => self.places = [Place::new(-CHORUS.2), Place::new(CHORUS.2)],
            FxKind::Flanger => self.places = [Place::new(-FLANGER.2), Place::new(FLANGER.2)],
            FxKind::Phaser | FxKind::Eq => {}
            FxKind::Tape => {
                self.saturators = [Saturator::NEW; 2];
                self.coefs[0] = Coefs::highpass(1500.0, sr, 1.0);
                self.noise = Rng::new((rng.next() * u64::MAX as f64) as u64 | 1);
            }
            FxKind::Shift => self.heads = [Heads::new(sr); 2],
            FxKind::Compressor => self.compressor.reset(),
        }
        self.sweeps = [Sweep::default(); 2];
        self.biquads = [[Biquad::default(); 2]; 5];
        self.tuned = [f64::NAN; 4];
        let (count, size) = lines(e.kind, sr);
        self.at = 0;
        // (memory it wasn't given: the sound goes by as it is)
        self.size = if count * size <= self.memory.len() { size } else { 0 };
        self.memory[..count * self.size].fill(0.0);
    }

    /// Its settings now, for the next CONTROL samples
    pub fn control(&mut self, e: &FxPatch, v: [f64; 5], rng: &mut Rng) {
        // (an effect changed for another under a sounding note starts afresh)
        if self.kind != Some(e.kind) {
            self.begin(e, rng);
        }
        let sr = self.sample_rate;
        match e.kind {
            FxKind::Filter => {
                self.filters[0].tune(v[0], v[1]);
                self.filters[1].tune(v[0], v[1]);
            }
            FxKind::Chorus | FxKind::Flanger => self.sweeps[0].control(v[0], sr),
            FxKind::Phaser => {
                // The stages' numbers run in a line from one step to the next
                let swing = PHASER_SWING / 1200.0 * (v[1] / 100.0).clamp(0.0, 1.0);
                let sweep = &mut self.sweeps[0];
                sweep.control(v[0], sr);
                let place = |phase: f64| (swing * (TAU * phase).sin()).exp2();
                let next = place(sweep.phase);
                let first = self.tuned[0].is_nan();
                let now = place(sweep.phase - CONTROL as f64 * sweep.turn);
                for (i, hz) in STAGES.iter().enumerate() {
                    if first {
                        self.coefs[i] = Coefs::allpass(hz * now, sr, STAGE_Q);
                    }
                    let (from, to) = (self.coefs[i], Coefs::allpass(hz * next, sr, STAGE_Q));
                    self.moves[i] = ((to.b[0] - from.b[0]) / CONTROL as f64, (to.b[1] - from.b[1]) / CONTROL as f64);
                }
                self.tuned[0] = 0.0;
            }
            FxKind::Eq => {
                let now = [v[0], v[1], v[2], v[3]];
                if now != self.tuned {
                    self.tuned = now;
                    self.coefs = [
                        Coefs::shelf(-1.0, 200.0, sr, v[0]),
                        Coefs::peaking(1000.0, sr, 0.7, v[1]),
                        Coefs::shelf(1.0, 4000.0, sr, v[2]),
                        Coefs::shelf(-1.0, 1000.0, sr, -v[3] / 2.0),
                        Coefs::shelf(1.0, 1000.0, sr, v[3] / 2.0),
                    ];
                }
            }
            FxKind::Tape => {
                self.sweeps[0].control(WOBBLE.0, sr);
                self.sweeps[1].control(FLUTTER.0, sr);
                self.evened = tape_level(v[3]);
            }
            FxKind::Compressor => self.compressor.set(Settings {
                threshold: v[0],
                ratio: v[1],
                knee: v[2],
                attack: v[3] / 1000.0,
                release: v[4] / 1000.0,
            }),
            FxKind::Distortion | FxKind::Pan | FxKind::Crush | FxKind::Shift => {}
        }
    }

    /// Chorus and flanger: two copies, their delays swinging opposite ways
    #[inline]
    fn swept(&mut self, (base, swing, _): (f64, f64, f64), back: f64, depth: f64, l: f64, r: f64, mono: bool) -> (f64, f64) {
        let (size, at) = (self.size, self.at);
        let swing = swing * (depth / 100.0).clamp(0.0, 1.0) * self.sweeps[0].tick();
        let channels = if mono { 1 } else { 2 };
        let (mut wl, mut wr) = (0.0, 0.0);
        if back == 0.0 {
            self.memory[at] = l as f32;
            self.memory[size + at] = r as f32;
        }
        for (copy, side) in [-1.0, 1.0].into_iter().enumerate() {
            let delay = (base + side * swing) * self.sample_rate;
            let mut y = [0.0; 2];
            for (c, x) in [l, r].into_iter().enumerate().take(channels) {
                if back == 0.0 {
                    y[c] = read(&self.memory[c * size..(c + 1) * size], at, delay);
                    continue;
                }
                let line = copy * 2 + c;
                let played = 4 + line;
                let again = read(&self.memory[played * size..(played + 1) * size], if at == 0 { size - 1 } else { at - 1 }, (LOOP_BLOCK - 1) as f64);
                self.memory[line * size + at] = (x + again * back) as f32;
                y[c] = read(&self.memory[line * size..(line + 1) * size], at, delay);
                self.memory[played * size + at] = y[c] as f32;
            }
            let (pl, pr) = self.places[copy].put(y[0], y[1], mono);
            wl += pl;
            wr += pr;
        }
        (wl, wr)
    }

    /// One sample through it. `mono`: the two are one channel, as a
    /// browser's nodes carry it until something makes it two.
    #[inline]
    pub fn tick(&mut self, kind: FxKind, v: [f64; 5], l: f64, r: f64, mono: &mut bool) -> (f64, f64) {
        let blend = |mix: f64, wl: f64, wr: f64, still_mono: bool| {
            let mix = (mix / 100.0).clamp(0.0, 1.0);
            let out = l * (1.0 - mix) + wl * mix;
            (out, if still_mono { out } else { r * (1.0 - mix) + wr * mix })
        };
        let out = match kind {
            FxKind::Distortion => {
                let wl = self.shapers[0].tick(l, v[0]);
                let wr = if *mono { wl } else { self.shapers[1].tick(r, v[0]) };
                blend(v[1], wl, wr, *mono)
            }
            FxKind::Pan => {
                let pan = (v[0] / 100.0).clamp(-1.0, 1.0);
                if pan != self.places[0].pan || self.places[0].mono == (0.0, 0.0) {
                    self.places[0] = Place::new(pan);
                }
                let out = self.places[0].put(l, r, *mono);
                *mono = false;
                out
            }
            FxKind::Filter => {
                let l = self.filters[0].tick(l);
                (l, if *mono { l } else { self.filters[1].tick(r) })
            }
            FxKind::Crush => {
                let wl = self.crush[0].tick(l, v[0], v[1]);
                let wr = if *mono { wl } else { self.crush[1].tick(r, v[0], v[1]) };
                blend(v[2], wl, wr, *mono)
            }
            FxKind::Phaser => {
                let (mut wl, mut wr) = (l, r);
                for i in 0..STAGES.len() {
                    let k = &mut self.coefs[i];
                    wl = self.biquads[i][0].tick(k, wl);
                    if !*mono {
                        wr = self.biquads[i][1].tick(k, wr);
                    }
                    let (b0, b1) = self.moves[i];
                    *k = Coefs { b: [k.b[0] + b0, k.b[1] + b1, k.b[2]], a: [k.a[0] + b1, k.a[1] + b0] };
                }
                blend(v[2], wl, wr, *mono)
            }
            FxKind::Eq => {
                let (mut l, mut r) = (l, r);
                for (k, state) in self.coefs.iter().zip(self.biquads.iter_mut()) {
                    l = state[0].tick(k, l);
                    if !*mono {
                        r = state[1].tick(k, r);
                    }
                }
                (l, if *mono { l } else { r })
            }
            // (the rest need the memory)
            _ if self.size == 0 => (l, r),
            FxKind::Chorus | FxKind::Flanger => {
                let (shape, back) = if kind == FxKind::Chorus { (CHORUS, 0.0) } else { (FLANGER, FLANGER_BACK) };
                let (wl, wr) = self.swept(shape, back, v[1], l, r, *mono);
                *mono = false;
                blend(v[2], wl, wr, false)
            }
            FxKind::Tape => {
                let drive = 1.0 + SATURATION * v[3].max(0.0);
                let delay = TAPE_DELAY + v[0] * WOBBLE.1 * self.sweeps[0].tick() + v[1] * FLUTTER.1 * self.sweeps[1].tick();
                let hiss = if v[2] > 0.0 {
                    self.biquads[0][0].tick(&self.coefs[0], self.noise.next() * 2.0 - 1.0) * v[2] * HISS
                } else {
                    0.0
                };
                let (size, at) = (self.size, self.at);
                let mut out = [0.0; 2];
                for (c, x) in [l, r].into_iter().enumerate().take(if *mono { 1 } else { 2 }) {
                    let ring = &mut self.memory[c * size..(c + 1) * size];
                    ring[at] = (self.saturators[c].tick(&self.taps, x * drive) * self.evened) as f32;
                    out[c] = read(ring, at, delay * self.sample_rate) + hiss;
                }
                (out[0], if *mono { out[0] } else { out[1] })
            }
            FxKind::Shift => {
                let (left, right) = self.memory.split_at_mut(self.size);
                let wl = self.heads[0].tick(left, l, v[0]);
                let wr = if *mono { wl } else { self.heads[1].tick(&mut right[..self.size], r, v[0]) };
                blend(v[1], wl, wr, *mono)
            }
            FxKind::Compressor => {
                let (size, at) = (self.size, self.at);
                let gain = self.compressor.tick(l.abs().max(r.abs()));
                self.memory[at] = l as f32;
                self.memory[size + at] = r as f32;
                let late = Compressor::latency(self.sample_rate) as f64;
                // (it always makes two channels)
                *mono = false;
                (read(&self.memory[..size], at, late) * gain, read(&self.memory[size..2 * size], at, late) * gain)
            }
        };
        self.at = if self.at + 1 >= self.size { 0 } else { self.at + 1 };
        out
    }
}

/// An oscillator's own effects on one sample, in order. `mono`: the sound
/// is one channel (no unison copies spread it).
#[inline]
pub fn run(fx: &mut [FxState], p: &OscPatch, live: &Live, i: usize, mut l: f64, mut r: f64, mut mono: bool) -> (f64, f64) {
    for (k, st) in fx.iter_mut().enumerate().take(p.fx_n) {
        (l, r) = st.tick(p.fx[k].kind, live.fx(i, k), l, r, &mut mono);
    }
    (l, r)
}
