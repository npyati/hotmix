//! The native engine: the synth and the master chain, rendered by a native
//! app's audio callback (AVAudioSourceNode on iPhone) instead of a browser.
//!
//! Two threads touch it. The app's main thread pushes commands (patches,
//! notes, master settings) and reads back ended notes and the clock; the
//! audio thread renders. They meet only through lock-free single-producer,
//! single-consumer queues and atomics, so the audio thread never waits on a
//! lock, and render() never allocates or frees memory: a replaced patch is
//! handed back to the main thread to free.

use crate::drive::Drive;
use crate::filter::{Mode, SvFilter};
use crate::reverb::FdnReverb;
use crate::synth::patch::Patch;
use crate::synth::{Overrides, Synth};
use std::cell::UnsafeCell;
use std::mem::MaybeUninit;
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicUsize, Ordering};

// ---------------------------------------------------------------------------
// A lock-free single-producer, single-consumer queue
// ---------------------------------------------------------------------------

/// A bounded queue for one writer thread and one reader thread. Push and
/// pop never block and never allocate.
pub struct Spsc<T> {
    slots: Box<[UnsafeCell<MaybeUninit<T>>]>,
    mask: usize,
    head: AtomicUsize, // next to read (the reader's)
    tail: AtomicUsize, // next to write (the writer's)
}

unsafe impl<T: Send> Send for Spsc<T> {}
unsafe impl<T: Send> Sync for Spsc<T> {}

impl<T> Spsc<T> {
    /// Room for `capacity` items (rounded up to a power of two)
    pub fn new(capacity: usize) -> Spsc<T> {
        let capacity = capacity.next_power_of_two().max(2);
        let slots = (0..capacity).map(|_| UnsafeCell::new(MaybeUninit::uninit())).collect();
        Spsc { slots, mask: capacity - 1, head: AtomicUsize::new(0), tail: AtomicUsize::new(0) }
    }

    /// Add an item (writer thread only); gives it back when full
    pub fn push(&self, value: T) -> Result<(), T> {
        let tail = self.tail.load(Ordering::Relaxed);
        let head = self.head.load(Ordering::Acquire);
        if tail.wrapping_sub(head) > self.mask {
            return Err(value);
        }
        unsafe { (*self.slots[tail & self.mask].get()).write(value) };
        self.tail.store(tail.wrapping_add(1), Ordering::Release);
        Ok(())
    }

    /// Take the oldest item (reader thread only)
    pub fn pop(&self) -> Option<T> {
        let head = self.head.load(Ordering::Relaxed);
        let tail = self.tail.load(Ordering::Acquire);
        if head == tail {
            return None;
        }
        let value = unsafe { (*self.slots[head & self.mask].get()).assume_init_read() };
        self.head.store(head.wrapping_add(1), Ordering::Release);
        Some(value)
    }

    pub fn len(&self) -> usize {
        self.tail.load(Ordering::Acquire).wrapping_sub(self.head.load(Ordering::Acquire))
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl<T> Drop for Spsc<T> {
    fn drop(&mut self) {
        while self.pop().is_some() {}
    }
}

// ---------------------------------------------------------------------------
// Master settings and the master chain
// ---------------------------------------------------------------------------

/// No master filter
pub const FILTER_NONE: u32 = 99;
/// The master effect
pub const EFFECT_NONE: u32 = 0;
pub const EFFECT_REVERB: u32 = 1;
pub const EFFECT_DISTORTION: u32 = 2;
pub const EFFECT_DELAY: u32 = 3;

/// The web app's new-engine reverb level (component-factory.js
/// NEW_REVERB_LEVEL), so the room is as loud on both
const REVERB_LEVEL: f64 = 0.43;
/// The limiter: as component-factory.js createLimiter (-2 dB, 20:1, hard
/// knee, 2 ms attack, 100 ms release, no makeup gain)
const LIMIT_THRESHOLD_DB: f64 = -2.0;
const LIMIT_RATIO: f64 = 20.0;
const LIMIT_ATTACK: f64 = 0.002;
const LIMIT_RELEASE: f64 = 0.1;
const MAX_DELAY_SECONDS: f64 = 2.0;
/// Master values glide over this (as the web's smoothSet)
const GLIDE_SECONDS: f64 = 0.02;

/// What master holds, in the units the audio uses (C layout, for hosts)
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MasterSettings {
    /// 0..1
    pub volume: f64,
    /// 1 on, 0 off
    pub limiter: u32,
    /// A filter mode 0..3 (lowpass, highpass, bandpass, notch), or FILTER_NONE
    pub filter_mode: u32,
    /// Hz
    pub filter_frequency: f64,
    /// The language's resonance
    pub filter_resonance: f64,
    /// EFFECT_*
    pub effect: u32,
    /// 0..1, the effect's wet share
    pub mix: f64,
    /// Reverb: seconds to fall 60 dB
    pub decay: f64,
    /// Distortion: 0..100
    pub amount: f64,
    /// Delay: seconds
    pub time: f64,
    /// Delay: 0..0.95
    pub feedback: f64,
}

impl Default for MasterSettings {
    fn default() -> Self {
        MasterSettings {
            volume: 0.8,
            limiter: 0,
            filter_mode: FILTER_NONE,
            filter_frequency: 20000.0,
            filter_resonance: 0.0,
            effect: EFFECT_NONE,
            mix: 0.0,
            decay: 1.5,
            amount: 25.0,
            time: 0.25,
            feedback: 0.3,
        }
    }
}

/// A value that glides toward its target, a block at a time
#[derive(Clone, Copy)]
struct Glide {
    value: f64,
    target: f64,
}

impl Glide {
    fn new(v: f64) -> Glide {
        Glide { value: v, target: v }
    }
    fn step(&mut self, k: f64) -> f64 {
        self.value += (self.target - self.value) * k;
        if (self.target - self.value).abs() < 1e-9 {
            self.value = self.target;
        }
        self.value
    }
}

/// A plain delay line for the master delay
struct Line {
    buffer: Vec<f32>,
    write: usize,
}

impl Line {
    fn new(n: usize) -> Line {
        Line { buffer: vec![0.0; n.max(4)], write: 0 }
    }
    fn read(&self, delay: f64) -> f64 {
        let size = self.buffer.len();
        let d = delay.clamp(1.0, (size - 2) as f64);
        let mut pos = self.write as f64 - d;
        if pos < 0.0 {
            pos += size as f64;
        }
        let i = pos as usize % size;
        let frac = pos - pos.floor();
        let a = self.buffer[i] as f64;
        let b = self.buffer[(i + 1) % size] as f64;
        a + (b - a) * frac
    }
    fn push(&mut self, x: f64) {
        self.buffer[self.write] = x as f32;
        self.write = (self.write + 1) % self.buffer.len();
    }
}

/// Master: filter, then effect, then limiter, then volume, as the web
/// engine's chain (busIn -> filter -> effect -> limiter -> masterGain)
pub struct Master {
    sample_rate: f64,
    settings: MasterSettings,
    filters: [SvFilter; 2],
    filter_frequency: Glide,
    filter_resonance: Glide,
    reverb: FdnReverb,
    drives: [Drive; 2],
    lines: [Line; 2],
    darken: [SvFilter; 2],
    mix: Glide,
    decay: Glide,
    amount: Glide,
    time: Glide,
    feedback: Glide,
    volume: Glide,
    envelope: f64, // the limiter's level follower, linear
}

impl Master {
    pub fn new(sample_rate: f64) -> Master {
        let s = MasterSettings::default();
        let line = || Line::new((MAX_DELAY_SECONDS * sample_rate) as usize + 8);
        let mut darken = [SvFilter::new(sample_rate, Mode::Lowpass), SvFilter::new(sample_rate, Mode::Lowpass)];
        for d in darken.iter_mut() {
            // As the web engine's delay: repeats darken through a lowpass
            // at 5.2 kHz with no peak (resonance -3)
            d.tune(5200.0, -3.0);
        }
        Master {
            sample_rate,
            settings: s,
            filters: [SvFilter::new(sample_rate, Mode::Lowpass), SvFilter::new(sample_rate, Mode::Lowpass)],
            filter_frequency: Glide::new(s.filter_frequency),
            filter_resonance: Glide::new(s.filter_resonance),
            reverb: FdnReverb::new(sample_rate),
            drives: [Drive::new(), Drive::new()],
            lines: [line(), line()],
            darken,
            mix: Glide::new(s.mix),
            decay: Glide::new(s.decay),
            amount: Glide::new(s.amount),
            time: Glide::new(s.time),
            feedback: Glide::new(s.feedback),
            volume: Glide::new(s.volume),
            envelope: 0.0,
        }
    }

    pub fn settings(&self) -> MasterSettings {
        self.settings
    }

    pub fn set(&mut self, s: MasterSettings) {
        let was = self.settings;
        self.settings = s;
        if s.filter_mode != FILTER_NONE {
            for f in self.filters.iter_mut() {
                f.set_mode(Mode::from_u32(s.filter_mode));
            }
            if was.filter_mode == FILTER_NONE {
                // A filter just added starts where it is set, not from a glide
                self.filter_frequency = Glide::new(s.filter_frequency);
                self.filter_resonance = Glide::new(s.filter_resonance);
                for f in self.filters.iter_mut() {
                    f.reset();
                }
            }
        }
        if s.effect != was.effect {
            // A new effect starts from its own settings
            self.mix = Glide::new(0.0);
            self.decay = Glide::new(s.decay);
            self.amount = Glide::new(s.amount);
            self.time = Glide::new(s.time);
            self.feedback = Glide::new(s.feedback);
        }
        self.filter_frequency.target = s.filter_frequency;
        self.filter_resonance.target = s.filter_resonance;
        self.mix.target = s.mix.clamp(0.0, 1.0);
        self.decay.target = s.decay.max(0.05);
        self.amount.target = s.amount;
        self.time.target = s.time.clamp(0.001, MAX_DELAY_SECONDS);
        self.feedback.target = s.feedback.clamp(0.0, 0.95);
        self.volume.target = s.volume.clamp(0.0, 1.0);
    }

    /// Process a stereo block in place
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32]) {
        let n = left.len().min(right.len());
        if n == 0 {
            return;
        }
        let sr = self.sample_rate;
        let k = 1.0 - (-(n as f64) / (GLIDE_SECONDS * sr)).exp();
        let s = self.settings;

        if s.filter_mode != FILTER_NONE {
            let f = self.filter_frequency.step(k);
            let r = self.filter_resonance.step(k);
            for flt in self.filters.iter_mut() {
                flt.tune(f, r);
            }
            for i in 0..n {
                left[i] = self.filters[0].tick(left[i] as f64) as f32;
                right[i] = self.filters[1].tick(right[i] as f64) as f32;
            }
        }

        let mix = self.mix.step(k);
        match s.effect {
            EFFECT_REVERB => {
                let decay = self.decay.step(k);
                self.reverb.set_decay(decay);
                for i in 0..n {
                    let (l, r) = (left[i] as f64, right[i] as f64);
                    let (wl, wr) = self.reverb.tick(l, r);
                    left[i] = (l * (1.0 - mix) + wl * REVERB_LEVEL * mix) as f32;
                    right[i] = (r * (1.0 - mix) + wr * REVERB_LEVEL * mix) as f32;
                }
            }
            EFFECT_DISTORTION => {
                let amount = self.amount.step(k);
                for i in 0..n {
                    let (l, r) = (left[i] as f64, right[i] as f64);
                    let wl = self.drives[0].tick(l, amount);
                    let wr = self.drives[1].tick(r, amount);
                    left[i] = (l * (1.0 - mix) + wl * mix) as f32;
                    right[i] = (r * (1.0 - mix) + wr * mix) as f32;
                }
            }
            EFFECT_DELAY => {
                let time = self.time.step(k) * sr;
                let feedback = self.feedback.step(k);
                for i in 0..n {
                    let x = [left[i] as f64, right[i] as f64];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let d = self.lines[c].read(time);
                        let back = self.darken[c].tick(d) * feedback;
                        self.lines[c].push(x[c] + back);
                        out[c] = x[c] * (1.0 - mix) + d * mix;
                    }
                    left[i] = out[0] as f32;
                    right[i] = out[1] as f32;
                }
            }
            _ => {}
        }

        if s.limiter == 1 {
            let threshold = 10f64.powf(LIMIT_THRESHOLD_DB / 20.0);
            let attack = (-1.0 / (LIMIT_ATTACK * sr)).exp();
            let release = (-1.0 / (LIMIT_RELEASE * sr)).exp();
            for i in 0..n {
                let level = (left[i].abs().max(right[i].abs())) as f64;
                let coef = if level > self.envelope { attack } else { release };
                self.envelope = level + (self.envelope - level) * coef;
                if self.envelope > threshold {
                    // Above the threshold, 20:1: what's over shrinks to a twentieth
                    let over_db = 20.0 * (self.envelope / threshold).log10();
                    let gain = 10f64.powf(-over_db * (1.0 - 1.0 / LIMIT_RATIO) / 20.0);
                    left[i] = (left[i] as f64 * gain) as f32;
                    right[i] = (right[i] as f64 * gain) as f32;
                }
            }
        }

        let v0 = self.volume.value;
        let v1 = self.volume.step(k);
        for i in 0..n {
            let v = v0 + (v1 - v0) * (i as f64 + 1.0) / n as f64;
            left[i] = (left[i] as f64 * v) as f32;
            right[i] = (right[i] as f64 * v) as f32;
        }
    }
}

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

/// What the main thread asks of the audio thread
pub enum Command {
    Patch { slot: u32, patch: Box<Patch> },
    On { id: u32, slot: u32, freq: f64, gain: f64, velocity: f64, midi: f64, frame: u64, overrides: Overrides },
    Off { id: u32, frame: u64, max_release: f64 },
    Stop { id: u32, frame: u64 },
    Glide { id: u32, freq: f64, frame: u64, seconds: f64 },
    Unschedule { id: u32, mask: u32 },
    Bend(f64),
    Pressure(f64),
    NotePressure { id: u32, value: f64 },
    Control { index: u32, value: f64 },
    Master(MasterSettings),
}

/// What only the audio thread touches
struct Audio {
    synth: Synth,
    master: Master,
    ended: [u32; 128],
}

pub struct NativeEngine {
    sample_rate: f64,
    commands: Spsc<Command>,
    ended: Spsc<u32>,
    garbage: Spsc<Box<Patch>>,
    frame: AtomicU64,
    active: AtomicU32,
    peak: AtomicU32, // f32 bits: the loudest sample since last read
    dropped: AtomicU32, // commands the full queue refused
    audio: UnsafeCell<Audio>,
}

unsafe impl Sync for NativeEngine {}
unsafe impl Send for NativeEngine {}

impl NativeEngine {
    pub fn new(sample_rate: f64, seed: u64) -> NativeEngine {
        let mut synth = Synth::new(sample_rate, seed);
        synth.reserve_effects();
        NativeEngine {
            sample_rate,
            commands: Spsc::new(4096),
            ended: Spsc::new(1024),
            garbage: Spsc::new(256),
            frame: AtomicU64::new(0),
            active: AtomicU32::new(0),
            peak: AtomicU32::new(0),
            dropped: AtomicU32::new(0),
            audio: UnsafeCell::new(Audio { synth, master: Master::new(sample_rate), ended: [0; 128] }),
        }
    }

    pub fn sample_rate(&self) -> f64 {
        self.sample_rate
    }

    // --- The main thread ----------------------------------------------------

    /// Queue a command; false (and counted) when the queue is full
    pub fn push(&self, command: Command) -> bool {
        match self.commands.push(command) {
            Ok(()) => true,
            Err(_) => {
                self.dropped.fetch_add(1, Ordering::Relaxed);
                false
            }
        }
    }

    /// Frames rendered so far: the engine's clock
    pub fn frame(&self) -> u64 {
        self.frame.load(Ordering::Acquire)
    }

    pub fn active(&self) -> u32 {
        self.active.load(Ordering::Relaxed)
    }

    pub fn dropped(&self) -> u32 {
        self.dropped.load(Ordering::Relaxed)
    }

    /// The loudest sample since the last call
    pub fn take_peak(&self) -> f32 {
        f32::from_bits(self.peak.swap(0, Ordering::AcqRel))
    }

    /// Notes that have ended since the last call, into `out`; also frees
    /// the patches the audio thread has replaced
    pub fn take_ended(&self, out: &mut [u32]) -> usize {
        while self.garbage.pop().is_some() {}
        let mut n = 0;
        while n < out.len() {
            match self.ended.pop() {
                Some(id) => {
                    out[n] = id;
                    n += 1;
                }
                None => break,
            }
        }
        n
    }

    // --- The audio thread ---------------------------------------------------

    /// Render a stereo block (audio thread only). Allocates nothing.
    pub fn render(&self, left: &mut [f32], right: &mut [f32]) {
        let audio = unsafe { &mut *self.audio.get() };
        while let Some(command) = self.commands.pop() {
            match command {
                Command::Patch { slot, mut patch } => {
                    audio.synth.swap_patch(slot as usize, &mut patch);
                    // The old patch goes back to be freed; if that queue is
                    // full, keep it rather than free memory here
                    if let Err(old) = self.garbage.push(patch) {
                        std::mem::forget(old);
                    }
                }
                Command::On { id, slot, freq, gain, velocity, midi, frame, overrides } => {
                    // A note the synth refuses never starts: report it ended,
                    // so the host doesn't wait for it
                    if !audio.synth.note_on(id, slot as usize, freq, gain, velocity, midi, frame, overrides) {
                        let _ = self.ended.push(id);
                    }
                }
                Command::Off { id, frame, max_release } => audio.synth.note_off(id, frame, max_release),
                Command::Stop { id, frame } => audio.synth.stop(id, frame),
                Command::Glide { id, freq, frame, seconds } => audio.synth.glide(id, freq, frame, seconds),
                Command::Unschedule { id, mask } => {
                    // A cancelled start is reported ended, as the worklet does
                    if audio.synth.unschedule(id, mask) {
                        let _ = self.ended.push(id);
                    }
                }
                Command::Bend(v) => audio.synth.set_bend(v),
                Command::Pressure(v) => audio.synth.set_pressure(v),
                Command::NotePressure { id, value } => audio.synth.set_note_pressure(id, value),
                Command::Control { index, value } => audio.synth.set_control(index as usize, value),
                Command::Master(s) => audio.master.set(s),
            }
        }
        let n = left.len().min(right.len());
        audio.synth.render(&mut left[..n], &mut right[..n]);
        audio.master.process(&mut left[..n], &mut right[..n]);

        let mut peak = f32::from_bits(self.peak.load(Ordering::Relaxed));
        for i in 0..n {
            let a = left[i].abs().max(right[i].abs());
            if a > peak {
                peak = a;
            }
        }
        self.peak.store(peak.to_bits(), Ordering::Relaxed);

        let count = audio.synth.take_ended(&mut audio.ended);
        for &id in &audio.ended[..count] {
            let _ = self.ended.push(id);
        }
        self.active.store(audio.synth.active_voices() as u32, Ordering::Relaxed);
        self.frame.store(audio.synth.frame(), Ordering::Release);
    }
}

#[cfg(test)]
mod tests;
