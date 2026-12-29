//! One note: its oscillators (with unison copies), their filters and
//! envelopes, and its own modulators, rendered a control step at a time.

use super::audio::{drive_for, white, Drive, Pink, Signal};
use super::modulator::{hash01, lfo_shape, Envelope, Rng, SmoothNoise};
use super::patch::{
    delta_for, FxKind, ModKind, ModParam, OscParam, OscPatch, Patch, SampleSource, Target, CONTROLS, MAX_MODS, MAX_OSCS,
    MAX_UNISON, SAMPLE_ROOT_HZ,
};
use crate::crush::Crush;
use crate::drive::Drive as Shaper;
use super::{Live, Overrides, SampleBuf};
use crate::filter::{Mode, SvFilter};
use crate::oscillator::{Oscillator, Wave};
use std::f64::consts::FRAC_PI_2;

/// Samples between control updates (modulators, cutoff, pitch)
pub const CONTROL: usize = 8;
/// A stolen or stopped note fades out over this long (voice.js STEAL_FADE)
pub const STOP_FADE: f64 = 0.008;

pub struct VoiceOsc {
    pub wave: Wave,
    pub octave_ratio: f64,
    pub unison: usize,
    pub filter: Option<Mode>,
    pub drift: f64,
    copies: Vec<Oscillator>,
    /// A sample oscillator's recording, and where each copy is in it (in
    /// the recording's own samples)
    pub sample: Option<SampleSource>,
    positions: [f64; MAX_UNISON],
    filters: [SvFilter; 2],
    pub envelope: Envelope,
    // per control step
    ratios: [f64; MAX_UNISON],
    pans: [(f64, f64); MAX_UNISON],
    /// What ratios and pans were worked out from (detune, spread, width,
    /// copies): the same again needs no exp2, cos or sin
    tuned: (f64, f64, f64, usize),
    /// Each copy's step, cycles a sample, at the pitch `inc_freq`
    incs: [f64; MAX_UNISON],
    inc_freq: f64,
    tremolo_from: f64,
    tremolo_to: f64,
    /// `wave noise`: each copy's own noise, and pink's filters
    noise: Rng,
    pink: [Pink; MAX_UNISON],
    /// Where its own effects' state starts in the voice's `fx`
    fx_at: usize,
}

/// Effects of their own one note's oscillators hold, together (the host
/// leaves a note with more to the browser's nodes)
pub const VOICE_FX: usize = 4;

/// One effect of an oscillator's own, for one note: whichever of these its
/// kind uses
struct FxState {
    shapers: [Shaper; 2],
    filters: [SvFilter; 2],
    crush: [Crush; 2],
}

impl FxState {
    fn new(sample_rate: f64) -> FxState {
        FxState {
            shapers: [Shaper::new(), Shaper::new()],
            filters: [SvFilter::new(sample_rate, Mode::Lowpass), SvFilter::new(sample_rate, Mode::Lowpass)],
            crush: [Crush::new(sample_rate), Crush::new(sample_rate)],
        }
    }
}

/// Equal-power gains for a position 0..1 (StereoPannerNode's)
#[inline]
fn pan_gains(x: f64) -> (f64, f64) {
    ((x * FRAC_PI_2).cos(), (x * FRAC_PI_2).sin())
}

/// An oscillator's own effects on one sample, in order (osc-effects.js,
/// as the browser's nodes run them). `mono`: the sound is one channel (no
/// unison copies spread it), as a browser node chain carries it until a
/// pan makes it two.
#[inline]
fn run_fx(fx: &mut [FxState], p: &OscPatch, live: &Live, i: usize, mut l: f64, mut r: f64, mut mono: bool) -> (f64, f64) {
    for k in 0..p.fx_n.min(fx.len()) {
        let v = |j: usize| live.fx(i, k, j);
        let st = &mut fx[k];
        match p.fx[k].kind {
            FxKind::Distortion => {
                let amount = v(0);
                let mix = (v(1) / 100.0).clamp(0.0, 1.0);
                let wl = st.shapers[0].tick(l, amount);
                let wr = if mono { wl } else { st.shapers[1].tick(r, amount) };
                l = l * (1.0 - mix) + wl * mix;
                r = if mono { l } else { r * (1.0 - mix) + wr * mix };
            }
            FxKind::Pan => {
                let pan = (v(0) / 100.0).clamp(-1.0, 1.0);
                if mono {
                    let (gl, gr) = pan_gains((pan + 1.0) / 2.0);
                    let m = l;
                    l = m * gl;
                    r = m * gr;
                    mono = false;
                } else if pan <= 0.0 {
                    let (gl, gr) = pan_gains(pan + 1.0);
                    let (il, ir) = (l, r);
                    l = il + ir * gl;
                    r = ir * gr;
                } else {
                    let (gl, gr) = pan_gains(pan);
                    let (il, ir) = (l, r);
                    l = il * gl;
                    r = ir + il * gr;
                }
            }
            FxKind::Filter => {
                l = st.filters[0].tick(l);
                r = if mono { l } else { st.filters[1].tick(r) };
            }
            FxKind::Crush => {
                let (bits, rate) = (v(0), v(1));
                let mix = (v(2) / 100.0).clamp(0.0, 1.0);
                let wl = st.crush[0].tick(l, bits, rate);
                let wr = if mono { wl } else { st.crush[1].tick(r, bits, rate) };
                l = l * (1.0 - mix) + wl * mix;
                r = if mono { l } else { r * (1.0 - mix) + wr * mix };
            }
        }
    }
    (l, r)
}

#[derive(Clone, Copy)]
pub struct ModState {
    phase: f64,
    noise: SmoothNoise,
    pub envelope: Envelope,
    /// Its value now: shape x depth (the source value modulation.js calls v)
    pub value: f64,
    /// Where its held random values come from (random, an lfo's random wave)
    seed: f64,
    /// The value its slew is gliding from
    smoothed: f64,
}

pub struct Voice {
    pub id: u32,
    pub slot: usize, // which of the synth's patches it plays
    pub active: bool,
    pub released: bool,
    pub started_at: u64,
    pub(super) start_order: u64,
    pub freq: f64,
    glide: Option<(f64, f64, f64, f64)>, // from, to, samples done, samples
    pub gain: f64,
    pub velocity: f64, // 0..127
    pub midi: f64,
    pub pressure: f64,
    fade: f64, // 1 while playing; falls to 0 when stopped
    fade_step: f64,
    pub osc_count: usize,
    pub oscs: Vec<VoiceOsc>,
    pub mod_count: usize,
    pub mods: [ModState; MAX_MODS],
    control_left: usize,
    rng: Rng,
    /// Each oscillator's last samples, for the ones it drives (synth/audio.rs)
    signals: [Signal; MAX_OSCS],
    /// Its oscillators' own effects (each oscillator's from its `fx_at`)
    fx: Vec<FxState>,
}

impl Voice {
    pub fn new(sample_rate: f64, seed: u64) -> Voice {
        let mut rng = Rng::new(seed);
        let oscs = (0..MAX_OSCS)
            .map(|_| VoiceOsc {
                wave: Wave::Sine,
                octave_ratio: 1.0,
                unison: 1,
                filter: None,
                drift: 0.0,
                copies: (0..MAX_UNISON).map(|_| Oscillator::new(sample_rate, Wave::Sine)).collect(),
                sample: None,
                positions: [0.0; MAX_UNISON],
                filters: [SvFilter::new(sample_rate, Mode::Lowpass), SvFilter::new(sample_rate, Mode::Lowpass)],
                envelope: Envelope::idle(),
                ratios: [1.0; MAX_UNISON],
                pans: [(1.0, 1.0); MAX_UNISON],
                tuned: (f64::NAN, f64::NAN, f64::NAN, 0),
                incs: [0.0; MAX_UNISON],
                inc_freq: f64::NAN,
                tremolo_from: 1.0,
                tremolo_to: 1.0,
                noise: Rng::new(1),
                pink: [Pink::default(); MAX_UNISON],
                fx_at: 0,
            })
            .collect();
        let noise = SmoothNoise::new(&mut rng);
        Voice {
            id: 0,
            slot: 0,
            active: false,
            released: false,
            started_at: 0,
            start_order: 0,
            freq: 440.0,
            glide: None,
            gain: 1.0,
            velocity: 0.0,
            midi: 60.0,
            pressure: 0.0,
            fade: 1.0,
            fade_step: 0.0,
            osc_count: 0,
            oscs,
            mod_count: 0,
            mods: [ModState { phase: 0.0, noise, envelope: Envelope::idle(), value: 0.0, seed: 0.0, smoothed: 0.0 }; MAX_MODS],
            control_left: 0,
            rng,
            signals: [Signal::default(); MAX_OSCS],
            fx: (0..VOICE_FX).map(|_| FxState::new(sample_rate)).collect(),
        }
    }

    /// Start a note on this voice, reading the patch's note-time values
    #[allow(clippy::too_many_arguments)]
    pub fn start(
        &mut self,
        patch: &Patch,
        slot: usize,
        sample_rate: f64,
        id: u32,
        freq: f64,
        gain: f64,
        velocity: f64,
        midi: f64,
        frame: u64,
        overrides: &Overrides,
    ) {
        self.id = id;
        self.slot = slot;
        self.active = true;
        self.released = false;
        self.started_at = frame;
        self.freq = freq;
        self.glide = None;
        self.gain = gain;
        self.velocity = velocity;
        self.midi = midi;
        self.pressure = 0.0;
        self.fade = 1.0;
        self.fade_step = 0.0;
        self.control_left = 0;
        self.osc_count = patch.oscs.len();
        let mut fx_at = 0;
        let fx = &mut self.fx;
        for ((o, p), own) in self.oscs.iter_mut().zip(patch.oscs.iter()).zip(overrides.0.iter()) {
            let or = |field: usize, patch_value: f64| {
                let v = own[field];
                if v.is_nan() { patch_value } else { v as f64 }
            };
            o.wave = p.wave;
            o.octave_ratio = 2f64.powi(or(0, p.octave as f64).round() as i32);
            o.unison = (or(5, p.unison as f64).round() as usize).clamp(1, MAX_UNISON);
            o.filter = p.filter;
            o.sample = p.sample;
            o.positions = [0.0; MAX_UNISON];
            o.drift = (self.rng.next() * 2.0 - 1.0) * patch.drift;
            o.noise = Rng::new((self.rng.next() * u64::MAX as f64) as u64 | 1);
            for p in o.pink.iter_mut() {
                p.reset();
            }
            for c in o.copies.iter_mut() {
                c.set_wave(p.wave);
                c.reset();
            }
            for f in o.filters.iter_mut() {
                f.set_mode(p.filter.unwrap_or(Mode::Lowpass));
                f.reset();
            }
            o.fx_at = fx_at;
            for e in p.fx.iter().take(p.fx_n) {
                // (past what the voice holds, the effect isn't run: the host never sends that)
                let Some(st) = fx.get_mut(fx_at) else { break };
                fx_at += 1;
                st.shapers = [Shaper::new(), Shaper::new()];
                for f in st.filters.iter_mut() {
                    f.set_mode(e.mode);
                    f.reset();
                }
                st.crush = [Crush::new(sample_rate), Crush::new(sample_rate)];
            }
            let e = p.envelope;
            o.envelope.start(sample_rate, or(1, e.attack), or(2, e.decay), or(3, e.sustain), or(4, e.release));
            o.tremolo_from = 1.0;
            o.tremolo_to = 1.0;
            o.tuned = (f64::NAN, f64::NAN, f64::NAN, 0);
            o.inc_freq = f64::NAN;
        }
        self.signals = [Signal::default(); MAX_OSCS];
        self.mod_count = patch.mods.len();
        for (m, p) in self.mods.iter_mut().zip(patch.mods.iter()) {
            let x = p.ext;
            // An lfo starts at its phase; free-running, where its cycle has
            // got to since the synth's clock started
            m.phase = x.phase + if x.free { p.rate.max(0.0) * frame as f64 / sample_rate } else { 0.0 };
            m.noise = SmoothNoise::new(&mut self.rng);
            m.value = 0.0;
            m.smoothed = 0.0;
            // A free-running random lfo is the same for every note
            m.seed = if x.free { 0.0 } else { (self.rng.next() * 1000.0).floor() };
            if p.kind == ModKind::Envelope {
                let e = p.envelope;
                m.envelope.start_shaped(sample_rate, e.attack, e.decay, e.sustain, e.release, x.delay, x.hold, x.curve, x.repeat);
            } else {
                m.envelope = Envelope::idle();
            }
        }
    }

    /// A start that arrived `late` frames past its time: each oscillator's
    /// copies go to the phase they would have reached at the note's pitch
    /// (not its detune, a few cents, or its unison spread), so two synths
    /// sharing one note (synth-split.js) stay in phase however their
    /// messages land. The envelopes still start now.
    pub fn catch_up(&mut self, late: u64, sample_rate: f64) {
        if late == 0 || late > sample_rate as u64 {
            return;
        }
        for o in self.oscs.iter_mut().take(self.osc_count) {
            let phase = late as f64 * self.freq * o.octave_ratio / sample_rate;
            for c in o.copies.iter_mut() {
                c.set_phase(phase);
            }
        }
    }

    /// Let go; the oscillators' releases take at most `max_samples`
    /// (infinite: their own)
    pub fn release(&mut self, max_samples: f64) {
        if self.released {
            return;
        }
        self.released = true;
        for o in self.oscs.iter_mut().take(self.osc_count) {
            o.envelope.release_within(max_samples);
        }
        for m in self.mods.iter_mut().take(self.mod_count) {
            m.envelope.release();
        }
    }

    /// Fade out quickly and end (stolen, or stopped)
    pub fn stop(&mut self, sample_rate: f64) {
        self.released = true;
        if self.fade_step == 0.0 {
            self.fade_step = 1.0 / (STOP_FADE * sample_rate).max(1.0);
        }
    }

    pub fn glide_to(&mut self, freq: f64, samples: f64) {
        if !(freq > 0.0) {
            return;
        }
        if samples <= 0.0 {
            self.freq = freq;
            self.glide = None;
        } else {
            self.glide = Some((self.freq, freq, 0.0, samples));
        }
    }

    /// Whether the note has finished sounding
    fn done(&self) -> bool {
        if self.fade_step > 0.0 && self.fade <= 0.0 {
            return true;
        }
        self.released && self.oscs.iter().take(self.osc_count).all(|o| o.envelope.finished())
    }

    /// Modulators and the controls they move, for the next CONTROL samples
    fn control(&mut self, patch: &Patch, live: &Live, globals: &Globals) {
        let sr = globals.sample_rate;
        let step = CONTROL as f64 / sr;
        // Glide moves the pitch (exponentially, as exponentialRamp does)
        if let Some((from, to, done, len)) = self.glide {
            let done = done + CONTROL as f64;
            if done >= len {
                self.freq = to;
                self.glide = None;
            } else {
                self.freq = from * (to / from).powf(done / len);
                self.glide = Some((from, to, done, len));
            }
        }
        // Each modulator's value; routes into a modulator's own rate or
        // depth read the values of the step before
        // A new route may refer to a source this note never started,
        // or one retired by an earlier edit. Its old value is stale.
        let n_mods = self.mod_count.min(patch.mods.len());
        for m in 0..n_mods {
            let p = &patch.mods[m];
            let mut rate = live.mod_rate(m);
            let mut depth = live.mod_depth(m);
            for &r in patch.index.into_mod(m) {
                let r = r as usize;
                let route = &patch.routes[r];
                if let Target::Mod(_, param) = route.target {
                    // A source this note never started, or one retired by an edit
                    if route.source >= n_mods {
                        continue;
                    }
                    let v = self.mods[route.source].value * live.amount(r);
                    match param {
                        ModParam::Rate => rate += delta_for(route.unit, v, live.mod_rate(m)),
                        ModParam::Depth => depth += delta_for(route.unit, v, live.mod_depth(m)),
                    }
                }
            }
            let state = &mut self.mods[m];
            let value = match p.kind {
                ModKind::Lfo if p.wave == 5 => {
                    // random: a new value each cycle, held
                    let v = (hash01(state.phase.floor() + state.seed * 1000.0) * 2.0 - 1.0) * depth;
                    state.phase += rate.max(0.01) * step;
                    v
                }
                ModKind::Random => {
                    let v = (hash01(state.phase.floor() + state.seed * 1000.0) * 2.0 - 1.0) * depth;
                    state.phase += rate.max(0.01) * step;
                    v
                }
                ModKind::Steps => {
                    let x = p.ext;
                    let at = if x.steps_len > 0 { x.steps_from + (state.phase.floor() as usize) % x.steps_len } else { usize::MAX };
                    let v = patch.steps.get(at).copied().unwrap_or(0.0) / 100.0 * depth;
                    state.phase += rate.max(0.0) * step;
                    if state.phase > 1e9 {
                        state.phase -= state.phase.floor();
                    }
                    v
                }
                ModKind::Control => globals.controls[(p.wave as usize).min(CONTROLS - 1)].clamp(0.0, 1.0) * 100.0,
                ModKind::Lfo => {
                    let v = lfo_shape(p.wave, state.phase) * depth;
                    state.phase += rate.max(0.01) * step;
                    if state.phase > 1e6 {
                        state.phase -= state.phase.floor();
                    }
                    v
                }
                ModKind::Noise => state.noise.advance(rate, step, &mut self.rng) * depth,
                ModKind::Envelope => {
                    let v = state.envelope.value() * depth;
                    state.envelope.advance(CONTROL);
                    v
                }
                ModKind::Velocity => self.velocity / 127.0 * 100.0,
                ModKind::Key => (self.midi - 60.0) / 12.0 * 100.0,
                ModKind::Bend => globals.bend * 100.0,
                ModKind::Pressure => (globals.pressure + self.pressure).clamp(0.0, 1.0) * 100.0,
            };
            // slew: glide to each new value, reaching it in about the slew time
            state.value = if p.ext.slew > 0.0 {
                let a = 1.0 - (-step * 3.0 / p.ext.slew).exp();
                state.smoothed += (value - state.smoothed) * a;
                state.smoothed
            } else {
                value
            };
        }

        let n_oscs = self.osc_count.min(patch.oscs.len());
        let sources = patch.links.iter().fold(0u32, |m, l| m | (1u32 << l.source.min(31)));
        for i in 0..n_oscs {
            // Silent for good (and driving nothing): its controls can't be heard
            if sources & (1 << i) == 0 && self.oscs[i].envelope.silent_for_good() {
                continue;
            }
            let mut detune = live.osc_detune(i) + self.oscs[i].drift + globals.bend * patch.bend_range;
            let mut tremolo = 1.0;
            let mut cutoff = live.osc_cutoff(i);
            let mut resonance = live.osc_resonance(i);
            let mut duty = live.osc_duty(i);
            for &r in patch.index.into_osc(i) {
                let r = r as usize;
                let route = &patch.routes[r];
                if let Target::Osc(_, param) = route.target {
                    // A source this note never started, or one retired by an edit
                    if route.source >= n_mods {
                        continue;
                    }
                    let v = self.mods[route.source].value * live.amount(r);
                    match param {
                        OscParam::Detune => detune += delta_for(route.unit, v, live.osc_detune(i)),
                        OscParam::Volume => tremolo += delta_for(route.unit, v, 1.0),
                        OscParam::Cutoff => cutoff += delta_for(route.unit, v, live.osc_cutoff(i)),
                        OscParam::Resonance => resonance += delta_for(route.unit, v, live.osc_resonance(i)),
                        OscParam::Duty => duty += delta_for(route.unit, v, live.osc_duty(i)),
                    }
                }
            }
            let o = &mut self.oscs[i];
            if o.wave == Wave::Pulse {
                for c in o.copies.iter_mut().take(o.unison) {
                    c.set_duty(duty / 100.0);
                }
            }
            let count = o.unison;
            let spread = live.osc_spread(i);
            let width = live.osc_width(i) / 100.0;
            let tuning = (detune, spread, width, count);
            let same = tuning.0 == o.tuned.0 && tuning.1 == o.tuned.1 && tuning.2 == o.tuned.2 && tuning.3 == o.tuned.3;
            if !same {
                o.tuned = tuning;
                o.inc_freq = f64::NAN;
            }
            for c in 0..if same { 0 } else { count } {
                // Evenly placed: -1 for the lowest (and leftmost), 1 for the highest
                let place = if count > 1 { (c as f64 / (count - 1) as f64) * 2.0 - 1.0 } else { 0.0 };
                let cents = detune + if count > 1 { place * spread / 2.0 } else { 0.0 };
                o.ratios[c] = o.octave_ratio * (cents / 1200.0).exp2();
                // An equal-power pan, as StereoPannerNode places a mono input
                let x = ((place * width).clamp(-1.0, 1.0) + 1.0) / 2.0;
                o.pans[c] = ((x * FRAC_PI_2).cos(), (x * FRAC_PI_2).sin());
            }
            o.tremolo_from = o.tremolo_to;
            o.tremolo_to = tremolo;
            if o.filter.is_some() {
                o.filters[0].tune(cutoff, resonance);
                o.filters[1].tune(cutoff, resonance);
            }
            let p = &patch.oscs[i];
            let at = o.fx_at;
            for k in 0..p.fx_n {
                if p.fx[k].kind == FxKind::Filter {
                    let (f, q) = (live.fx(i, k, 0), live.fx(i, k, 1));
                    if let Some(st) = self.fx.get_mut(at + k) {
                        st.filters[0].tune(f, q);
                        st.filters[1].tune(f, q);
                    }
                }
            }
        }
    }

    /// Add `out_l.len()` samples of this voice into the outputs
    #[allow(clippy::too_many_arguments)]
    pub fn render(
        &mut self,
        patch: &Patch,
        live: &Live,
        globals: &Globals,
        samples: &[Option<SampleBuf>],
        out_l: &mut [f32],
        out_r: &mut [f32],
        ended: &mut bool,
    ) {
        // Most patches have no oscillator driving another and no noise
        // oscillator: they take the loop without that work in it, which
        // runs about a fifth faster (test/synth-budget.test.js)
        let plain = patch.links.is_empty() && !patch.oscs.iter().any(|o| matches!(o.wave, Wave::Noise | Wave::PinkNoise));
        if plain {
            self.render_plain(patch, live, globals, samples, out_l, out_r, ended);
        } else {
            self.render_full(patch, live, globals, samples, out_l, out_r, ended);
        }
    }

    /// render with no links and no noise oscillators: the same sound as
    /// render_full makes for such a patch, without its per-sample checks
    #[allow(clippy::too_many_arguments)]
    fn render_plain(
        &mut self,
        patch: &Patch,
        live: &Live,
        globals: &Globals,
        samples: &[Option<SampleBuf>],
        out_l: &mut [f32],
        out_r: &mut [f32],
        ended: &mut bool,
    ) {
        let n = out_l.len();
        let n_oscs = self.osc_count.min(patch.oscs.len());
        let sr = globals.sample_rate;
        // A run of samples up to the next control step: each oscillator
        // renders the whole run into the sums, one after another, so the
        // sums add up in the same order as one sample at a time would
        let mut l_run = [0.0f64; CONTROL];
        let mut r_run = [0.0f64; CONTROL];
        let mut s = 0;
        while s < n {
            if self.control_left == 0 {
                self.control(patch, live, globals);
                self.control_left = CONTROL;
            }
            // (a glide moves the pitch only at a control step)
            let freq = self.freq;
            let left = self.control_left;
            let run = left.min(n - s);
            l_run[..run].fill(0.0);
            r_run[..run].fill(0.0);
            for i in 0..n_oscs {
                let o = &mut self.oscs[i];
                let level = live.osc_volume(i) / 100.0;
                let count = o.unison;
                let (tremolo_from, tremolo_to) = (o.tremolo_from, o.tremolo_to);
                // A sample oscillator reads its recording; a wave, its oscillator
                let recording = o.sample.and_then(|src| src.slot.and_then(|s| samples.get(s)?.as_ref()).map(|b| (b, src.looped)));
                let is_sample = o.sample.is_some();
                if !is_sample && o.inc_freq != freq {
                    for c in 0..count {
                        o.incs[c] = freq * o.ratios[c] / sr;
                    }
                    o.inc_freq = freq;
                }
                let filtered = o.filter.is_some();
                let own = &patch.oscs[i];
                let tick = |o: &mut VoiceOsc, c: usize| -> f64 {
                    if !is_sample {
                        return o.copies[c].tick_inc(o.incs[c]);
                    }
                    let Some((buf, looped)) = recording else { return 0.0 };
                    let x = read_sample(&buf.data, o.positions[c], looped);
                    o.positions[c] += freq * o.ratios[c] / SAMPLE_ROOT_HZ * buf.rate / sr;
                    if looped && !buf.data.is_empty() {
                        let len = buf.data.len() as f64;
                        if o.positions[c] >= len {
                            o.positions[c] %= len;
                        }
                    }
                    x
                };
                for k in 0..run {
                    // (an oscillator's envelope is always the plain shape: no delay,
                    // hold, curve or repeat)
                    let env = o.envelope.tick_plain();
                    // A layer that has decayed to silence for good adds nothing:
                    // its envelope keeps time (for the note's end), its sound isn't made
                    if o.envelope.silent_for_good() {
                        continue;
                    }
                    let t = 1.0 - (left - k) as f64 / CONTROL as f64;
                    let tremolo = tremolo_from + (tremolo_to - tremolo_from) * t;
                    let (mut xl, mut xr);
                    if count == 1 {
                        let x = tick(o, 0);
                        xl = x;
                        xr = x;
                        if filtered {
                            xl = o.filters[0].tick(xl);
                            xr = xl;
                        }
                    } else {
                        xl = 0.0;
                        xr = 0.0;
                        for c in 0..count {
                            let x = tick(o, c);
                            xl += x * o.pans[c].0;
                            xr += x * o.pans[c].1;
                        }
                        let norm = 1.0 / (count as f64).sqrt();
                        xl *= norm;
                        xr *= norm;
                        if filtered {
                            xl = o.filters[0].tick(xl);
                            xr = o.filters[1].tick(xr);
                        }
                    }
                    if own.fx_n > 0 {
                        // Its own effects come after its envelope, before its volume
                        let e = env * tremolo;
                        let (yl, yr) = run_fx(&mut self.fx[o.fx_at..], own, live, i, xl * e, xr * e, count == 1);
                        l_run[k] += yl * level;
                        r_run[k] += yr * level;
                        continue;
                    }
                    let g = env * tremolo * level;
                    l_run[k] += xl * g;
                    r_run[k] += xr * g;
                }
            }
            for k in 0..run {
                let g = self.gain * self.fade;
                if self.fade_step > 0.0 {
                    self.fade = (self.fade - self.fade_step).max(0.0);
                }
                out_l[s + k] += (l_run[k] * g) as f32;
                out_r[s + k] += (r_run[k] * g) as f32;
            }
            self.control_left -= run;
            s += run;
        }
        if self.done() {
            self.active = false;
            *ended = true;
        }
    }

    /// render for any patch: links, noise oscillators and all
    #[allow(clippy::too_many_arguments)]
    fn render_full(
        &mut self,
        patch: &Patch,
        live: &Live,
        globals: &Globals,
        samples: &[Option<SampleBuf>],
        out_l: &mut [f32],
        out_r: &mut [f32],
        ended: &mut bool,
    ) {
        let n = out_l.len();
        let n_oscs = self.osc_count.min(patch.oscs.len());
        // The oscillators another one listens to
        let sources = patch.links.iter().fold(0u32, |m, l| m | (1u32 << l.source.min(31)));
        for s in 0..n {
            if self.control_left == 0 {
                self.control(patch, live, globals);
                self.control_left = CONTROL;
            }
            let t = 1.0 - self.control_left as f64 / CONTROL as f64;
            self.control_left -= 1;
            let (mut l, mut r) = (0.0, 0.0);
            let links = !patch.links.is_empty();
            for k in 0..n_oscs {
                // With links, sources play before what they drive
                let i = if links { patch.order[k] } else { k };
                if i >= n_oscs {
                    continue;
                }
                let drive = if links {
                    drive_for(i, &patch.links, &self.signals[..n_oscs], |k| live.amount(patch.routes.len() + k))
                } else {
                    Drive::NONE
                };
                let o = &mut self.oscs[i];
                let env = o.envelope.tick();
                // Silent for good and driving nothing: keep its envelope's
                // time, skip its sound (one that drives another keeps going:
                // its phase and its cycle's starts still matter)
                if sources & (1 << i) == 0 && o.envelope.silent_for_good() {
                    continue;
                }
                let tremolo = o.tremolo_from + (o.tremolo_to - o.tremolo_from) * t;
                let level = live.osc_volume(i) / 100.0;
                let count = o.unison;
                let (mut xl, mut xr);
                let freq = self.freq;
                let sr = globals.sample_rate;
                // A sample oscillator reads its recording; a wave, its oscillator
                let recording = o.sample.and_then(|src| src.slot.and_then(|s| samples.get(s)?.as_ref()).map(|b| (b, src.looped)));
                let is_sample = o.sample.is_some();
                let noise = matches!(o.wave, Wave::Noise | Wave::PinkNoise);
                // Hard sync: the cycle starts again where the source's did
                if let Some(ago) = drive.sync {
                    if !is_sample && !noise {
                        for c in 0..o.unison {
                            o.copies[c].set_phase(ago * freq * o.ratios[c] / sr);
                        }
                    }
                }
                let before = o.copies[0].phase();
                if !is_sample && !noise && o.inc_freq != freq {
                    for c in 0..count {
                        o.incs[c] = freq * o.ratios[c] / sr;
                    }
                    o.inc_freq = freq;
                }
                let tick = |o: &mut VoiceOsc, c: usize| -> f64 {
                    if noise {
                        let w = white(&mut o.noise);
                        return if o.wave == Wave::PinkNoise { o.pink[c].tick(w) } else { w };
                    }
                    if !is_sample {
                        return o.copies[c].tick_offset_inc(o.incs[c], drive.phase);
                    }
                    let Some((buf, looped)) = recording else { return 0.0 };
                    let x = read_sample(&buf.data, o.positions[c], looped);
                    o.positions[c] += freq * o.ratios[c] / SAMPLE_ROOT_HZ * buf.rate / sr;
                    if looped && !buf.data.is_empty() {
                        let len = buf.data.len() as f64;
                        if o.positions[c] >= len {
                            o.positions[c] %= len;
                        }
                    }
                    x
                };
                if count == 1 {
                    let x = tick(o, 0);
                    xl = x;
                    xr = x;
                    if o.filter.is_some() {
                        xl = o.filters[0].tick(xl);
                        xr = xl;
                    }
                } else {
                    xl = 0.0;
                    xr = 0.0;
                    for c in 0..count {
                        let x = tick(o, c);
                        xl += x * o.pans[c].0;
                        xr += x * o.pans[c].1;
                    }
                    let norm = 1.0 / (count as f64).sqrt();
                    xl *= norm;
                    xr *= norm;
                    if o.filter.is_some() {
                        xl = o.filters[0].tick(xl);
                        xr = o.filters[1].tick(xr);
                    }
                }
                let shaped = env * tremolo * drive.ring;
                if links {
                    // Its own sound, without its volume, for what it drives;
                    // and whether its cycle started again (for sync)
                    let after = o.copies[0].phase();
                    let dt = freq * o.ratios[0] / sr;
                    let signal = &mut self.signals[i];
                    signal.push((xl + xr) * 0.5 * shaped);
                    signal.wrapped = if !is_sample && !noise && after < before && dt > 0.0 { Some(after / dt) } else { None };
                }
                let own = &patch.oscs[i];
                if own.fx_n > 0 {
                    let (yl, yr) = run_fx(&mut self.fx[o.fx_at..], own, live, i, xl * shaped, xr * shaped, count == 1);
                    l += yl * level;
                    r += yr * level;
                    continue;
                }
                let g = shaped * level;
                l += xl * g;
                r += xr * g;
            }
            let g = self.gain * self.fade;
            if self.fade_step > 0.0 {
                self.fade = (self.fade - self.fade_step).max(0.0);
            }
            out_l[s] += (l * g) as f32;
            out_r[s] += (r * g) as f32;
        }
        if self.done() {
            self.active = false;
            *ended = true;
        }
    }
}

/// The recording at a fractional position, read between its two nearest
/// samples; silence past the end (or, looped, the start again)
#[inline]
fn read_sample(data: &[f32], pos: f64, looped: bool) -> f64 {
    let len = data.len();
    if len == 0 || pos < 0.0 {
        return 0.0;
    }
    let i = pos as usize;
    if i >= len {
        return 0.0;
    }
    let frac = pos - i as f64;
    let a = data[i] as f64;
    let b = if i + 1 < len {
        data[i + 1] as f64
    } else if looped {
        data[0] as f64
    } else {
        0.0
    };
    a + (b - a) * frac
}

/// What every voice reads from the synth each step
pub struct Globals {
    pub sample_rate: f64,
    pub bend: f64,     // -1..1
    pub pressure: f64, // 0..1, the channel's
    /// Knobs and pads, 0..1 (cc 0..127, then pad n at 127 + n)
    pub controls: [f64; CONTROLS],
}
