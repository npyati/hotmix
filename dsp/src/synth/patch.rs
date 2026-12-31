//! A patch: one sound, every variable and inheritance already settled by
//! the host. It arrives as a flat list of numbers (see dsp/PATCH.md); the
//! host's own wrapper (src/engine/dsp/kernel.js) builds that list from a
//! plain object.

use super::audio::{evaluation_order, Link, LinkKind};
use crate::filter::Mode;
use crate::oscillator::Wave;

pub const MAX_OSCS: usize = 8;
pub const MAX_UNISON: usize = 8;
pub const MAX_MODS: usize = 16;
pub const MAX_ROUTES: usize = 32;
/// Effects an oscillator holds of its own (the effects extension)
pub const MAX_FX: usize = 3;
/// Fields for each: its kind, then its values. The first kinds have three
/// values, those from WIDE_FX on five
pub const FX_FIELDS: usize = 4;
pub const FX_WIDE_FIELDS: usize = 6;
const WIDE_FX: i32 = 4;
pub const FX_VALUES: usize = 5;
/// Recordings one synth holds at once
pub const MAX_SAMPLES: usize = 64;
/// A sample plays at its recorded speed when its oscillator sounds this (c4)
pub const SAMPLE_ROOT_HZ: f64 = 261.625_565_300_598_6;

pub const VERSION: f32 = 1.0;
pub const HEADER: usize = 8;
pub const OSC_FIELDS: usize = 16;
pub const MOD_FIELDS: usize = 8;
pub const ROUTE_FIELDS: usize = 8;
/// The modulator extension (header field 6 = 1): after the routes, this
/// many fields for each modulator, then each steps modulator's values
pub const MOD_EXT_FIELDS: usize = 8;
/// Values a steps modulator holds at most
pub const MAX_STEPS: usize = 64;
/// Controls a synth reads directly: cc 0..127, then pads 1..64, then
/// knobs 1..64, sliders 1..64 and the wheel (CL-69, patch-format.js)
pub const CONTROLS: usize = 323;
/// From here on, a phone's tilt and lean: -1..1, glided (synth/mod.rs)
pub const MOTION: usize = 321;

/// How a source value moves a control (modulation.js `deltaFor`)
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Unit {
    Absolute,
    Cents,
    Percentage,
    Frequency,
    Steps,
}

impl Unit {
    fn from_f32(v: f32) -> Unit {
        match v as i32 {
            1 => Unit::Cents,
            2 => Unit::Percentage,
            3 => Unit::Frequency,
            4 => Unit::Steps,
            _ => Unit::Absolute,
        }
    }
}

/// How much a source value `v` moves a control whose value is `base`
#[inline]
pub fn delta_for(unit: Unit, v: f64, base: f64) -> f64 {
    match unit {
        Unit::Percentage => (v / 100.0) * base.abs(),
        Unit::Frequency => (v / 100.0) * if base == 0.0 { 440.0 } else { base.abs() },
        Unit::Steps => v / 100.0,
        Unit::Absolute | Unit::Cents => v,
    }
}

/// Attack, decay and release in seconds; sustain 0..1
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Adsr {
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
}

/// An effect of an oscillator's own, heard per note after its envelope
/// (osc-effects.js): what kind, and its values
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FxKind {
    /// amount, mix (percent)
    Distortion,
    /// position (-100..100)
    Pan,
    /// cutoff (Hz), resonance; its mode in `mode`
    Filter,
    /// bits, rate (Hz), mix (percent)
    Crush,
    /// rate (Hz), depth, mix (percent)
    Chorus,
    /// rate (Hz), depth, mix (percent)
    Flanger,
    /// rate (Hz), depth, mix (percent)
    Phaser,
    /// low, mid, high, tilt (dB)
    Eq,
    /// wobble, flutter, hiss, saturation (percent)
    Tape,
    /// pitch (cents), mix (percent)
    Shift,
    /// threshold (dB), ratio, knee (dB), attack, release (ms)
    Compressor,
}

#[derive(Clone, Copy, Debug)]
pub struct FxPatch {
    pub kind: FxKind,
    pub mode: Mode,
    pub values: [f64; FX_VALUES],
}

impl FxPatch {
    pub const NONE: FxPatch = FxPatch { kind: FxKind::Pan, mode: Mode::Lowpass, values: [0.0; FX_VALUES] };
}

#[derive(Clone, Copy, Debug)]
pub struct OscPatch {
    pub wave: Wave,
    pub octave: i32,
    pub detune: f64, // cents (detune + pitch, as the voice adds them)
    pub volume: f64, // percent
    pub unison: usize,
    pub spread: f64, // cents, lowest copy to highest
    pub width: f64,  // percent
    pub filter: Option<Mode>,
    pub cutoff: f64,
    pub resonance: f64,
    pub envelope: Adsr,
    pub duty: f64, // a pulse's width, percent
    /// A sample oscillator plays a recording (one of the synth's sample
    /// slots) instead of a wave; None is a sample not loaded (silence)
    pub sample: Option<SampleSource>,
    /// Its own effects, in order (the first `fx_n`)
    pub fx_n: usize,
    pub fx: [FxPatch; MAX_FX],
}

/// A recording an oscillator plays, sped up or slowed down for pitch
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SampleSource {
    /// Which of the synth's sample slots; None while it isn't loaded
    pub slot: Option<usize>,
    /// Go round from the end to the start while the note is held
    pub looped: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ModKind {
    Lfo,
    Noise,
    Envelope,
    Velocity,
    Key,
    Bend,
    Pressure,
    /// A new random value each step of its rate, held
    Random,
    /// A row of values, one each step (its rate in steps a second)
    Steps,
    /// A controller's knob or pad, read directly (its index in `wave`)
    Control,
}

#[derive(Clone, Copy, Debug)]
pub struct ModPatch {
    pub kind: ModKind,
    /// lfo: 0 sine, 1 square, 2 sawtooth, 3 triangle, 4 down, 5 random;
    /// control: which (cc 0..127, pad n at 127 + n)
    pub wave: u32,
    pub rate: f64, // Hz (lfo, noise, random); steps a second (steps)
    pub depth: f64,
    pub envelope: Adsr, // envelope
    pub ext: ModExt,
}

/// What the modulator extension adds (all zero when it isn't sent)
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ModExt {
    /// Seconds to reach a new value
    pub slew: f64,
    /// An lfo's starting phase, in cycles
    pub phase: f64,
    /// An lfo that runs freely: each note joins its cycle where it is
    pub free: bool,
    /// An envelope's wait before the attack and hold at the top (seconds),
    /// its curve (-100..100) and whether it goes round while held
    pub delay: f64,
    pub hold: f64,
    pub curve: f64,
    pub repeat: bool,
    /// A steps modulator's values: where they start in `Patch::steps`, how many
    pub steps_from: usize,
    pub steps_len: usize,
}

/// What a route moves
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Target {
    /// An oscillator's detune (cents), volume (its tremolo, base 1),
    /// filter cutoff, filter resonance or pulse width (percent)
    Osc(usize, OscParam),
    /// A modulator's rate or depth
    Mod(usize, ModParam),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum OscParam {
    Detune,
    Volume,
    Cutoff,
    Resonance,
    Duty,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ModParam {
    Rate,
    Depth,
}

#[derive(Clone, Copy, Debug)]
pub struct Route {
    pub source: usize,
    pub target: Target,
    pub unit: Unit,
    pub amount: f64,
}

#[derive(Clone, Debug, Default)]
pub struct Patch {
    pub oscs: Vec<OscPatch>,
    pub mods: Vec<ModPatch>,
    pub routes: Vec<Route>,
    /// Each oscillator of each note is tuned up to this many cents apart
    pub drift: f64,
    /// Cents the bend wheel moves every oscillator at full throw
    pub bend_range: f64,
    /// Oscillators driving oscillators at audio rate (synth/audio.rs): the
    /// routes whose source is an oscillator. They come after `routes` in
    /// the flat form, and their live amounts after the routes' own
    pub links: Vec<Link>,
    /// The order the oscillators play in when there are links
    pub order: [usize; MAX_OSCS],
    /// Every steps modulator's values, one after another
    pub steps: Vec<f64>,
    /// The routes into each oscillator and each modulator, in route order
    /// (Synth::set_patch fills it), so a control step reads only its own
    pub index: RouteIndex,
}

#[derive(Clone, Debug, Default)]
pub struct RouteIndex {
    pub osc: [[u8; MAX_ROUTES]; MAX_OSCS],
    pub osc_n: [u8; MAX_OSCS],
    pub mods: [[u8; MAX_ROUTES]; MAX_MODS],
    pub mods_n: [u8; MAX_MODS],
}

impl RouteIndex {
    #[inline]
    pub fn into_osc(&self, i: usize) -> &[u8] {
        &self.osc[i][..self.osc_n[i] as usize]
    }
    #[inline]
    pub fn into_mod(&self, m: usize) -> &[u8] {
        &self.mods[m][..self.mods_n[m] as usize]
    }
}

fn adsr(f: &[f32]) -> Adsr {
    Adsr {
        attack: f[0].max(0.0) as f64,
        decay: f[1].max(0.0) as f64,
        sustain: (f[2] as f64).clamp(0.0, 1.0),
        release: f[3].max(0.0) as f64,
    }
}

impl Patch {
    /// The patch from its flat form; None if it is malformed
    pub fn decode(data: &[f32]) -> Option<Patch> {
        if data.len() < HEADER || data[0] != VERSION {
            return None;
        }
        let (n_osc, n_mod, n_route) = (data[1] as usize, data[2] as usize, data[3] as usize);
        if n_osc > MAX_OSCS || n_mod > MAX_MODS || n_route > MAX_ROUTES {
            return None;
        }
        if data.len() < HEADER + n_osc * OSC_FIELDS + n_mod * MOD_FIELDS + n_route * ROUTE_FIELDS {
            return None;
        }
        let mut at = HEADER;
        let mut oscs = Vec::with_capacity(n_osc);
        for _ in 0..n_osc {
            let f = &data[at..at + OSC_FIELDS];
            at += OSC_FIELDS;
            let mode = f[7] as i32;
            oscs.push(OscPatch {
                wave: Wave::from_u32(f[0] as u32),
                octave: f[1] as i32,
                detune: f[2] as f64,
                volume: f[3] as f64,
                unison: (f[4] as usize).clamp(1, MAX_UNISON),
                spread: f[5] as f64,
                width: f[6] as f64,
                filter: if (0..=3).contains(&mode) { Some(Mode::from_u32(mode as u32)) } else { None },
                cutoff: f[8] as f64,
                resonance: f[9] as f64,
                envelope: adsr(&f[10..14]),
                // f[15]: 1 a sample, +2 looped. f[14] is then the sample
                // slot + 1 (0 none); otherwise a pulse's duty (0 reads as 50)
                duty: if (f[15] as i32) & 1 == 0 && f[14] > 0.0 { f[14] as f64 } else { 50.0 },
                sample: if (f[15] as i32) & 1 == 1 {
                    let slot = f[14] as i32;
                    Some(SampleSource {
                        slot: if slot >= 1 && (slot as usize) <= MAX_SAMPLES { Some(slot as usize - 1) } else { None },
                        looped: (f[15] as i32) & 2 == 2,
                    })
                } else {
                    None
                },
                fx_n: 0,
                fx: [FxPatch::NONE; MAX_FX],
            });
        }
        let mut mods = Vec::with_capacity(n_mod);
        for _ in 0..n_mod {
            let f = &data[at..at + MOD_FIELDS];
            at += MOD_FIELDS;
            let kind = match f[0] as i32 {
                0 => ModKind::Lfo,
                1 => ModKind::Noise,
                2 => ModKind::Envelope,
                3 => ModKind::Velocity,
                4 => ModKind::Key,
                5 => ModKind::Bend,
                6 => ModKind::Pressure,
                7 => ModKind::Random,
                8 => ModKind::Steps,
                9 if (f[1] as usize) < CONTROLS => ModKind::Control,
                _ => return None,
            };
            mods.push(ModPatch {
                kind,
                wave: f[1] as u32,
                rate: f[2] as f64,
                depth: f[3] as f64,
                envelope: adsr(&f[4..8]),
                ext: ModExt::default(),
            });
        }
        let mut routes = Vec::with_capacity(n_route);
        let mut links = Vec::new();
        for _ in 0..n_route {
            let f = &data[at..at + ROUTE_FIELDS];
            at += ROUTE_FIELDS;
            let source = f[0] as usize;
            let index = f[2] as usize;
            // Field 6: 1 when the source is an oscillator (an audio-rate
            // link: its target an oscillator's detune, volume or sync, param 7)
            if f[6] as i32 == 1 {
                let kind = match (f[1] as i32, f[3] as i32) {
                    (0, 0) => LinkKind::Fm,
                    (0, 1) => LinkKind::Ring,
                    (0, 7) => LinkKind::Sync,
                    _ => return None,
                };
                if source >= n_osc || index >= n_osc {
                    return None;
                }
                links.push(Link { source, target: index, kind, amount: f[5] as f64 });
                continue;
            }
            // (links come last, so a route's live amount keeps its index)
            if !links.is_empty() {
                return None;
            }
            let target = match (f[1] as i32, f[3] as i32) {
                (0, p) if index < n_osc => Target::Osc(
                    index,
                    match p {
                        0 => OscParam::Detune,
                        1 => OscParam::Volume,
                        2 => OscParam::Cutoff,
                        6 => OscParam::Duty,
                        _ => OscParam::Resonance,
                    },
                ),
                (1, p) if index < n_mod => Target::Mod(index, if p == 0 { ModParam::Rate } else { ModParam::Depth }),
                _ => return None,
            };
            if source >= n_mod {
                return None;
            }
            routes.push(Route { source, target, unit: Unit::from_f32(f[4]), amount: f[5] as f64 });
        }
        let mut steps = Vec::new();
        if data[6] == 1.0 {
            at = Self::decode_mod_ext(data, at, &mut mods, &mut steps)?;
        } else if mods.iter().any(|m| m.kind == ModKind::Steps) {
            return None; // a steps modulator needs its values
        }
        if data[7] == 1.0 {
            Self::decode_fx(data, at, &mut oscs)?;
        }
        let order = evaluation_order(n_osc, &links);
        Some(Patch { oscs, mods, routes, drift: data[4] as f64, bend_range: data[5] as f64, links, order, steps, index: RouteIndex::default() })
    }

    /// The modulator extension, from `at` (just after the routes): each
    /// modulator's [slew, phase, retrigger (0 free-running), delay, hold,
    /// curve, repeat, steps], then the steps modulators' values in order
    fn decode_mod_ext(data: &[f32], mut at: usize, mods: &mut [ModPatch], steps: &mut Vec<f64>) -> Option<usize> {
        if data.len() < at + mods.len() * MOD_EXT_FIELDS {
            return None;
        }
        let mut lens = [0usize; MAX_MODS];
        for (i, m) in mods.iter_mut().enumerate() {
            let f = &data[at..at + MOD_EXT_FIELDS];
            at += MOD_EXT_FIELDS;
            let n = if m.kind == ModKind::Steps { f[7] as usize } else { 0 };
            if m.kind == ModKind::Steps && !(1..=MAX_STEPS).contains(&n) {
                return None;
            }
            lens[i] = n;
            let finite = |v: f32| if v.is_finite() { v as f64 } else { 0.0 };
            m.ext = ModExt {
                slew: finite(f[0]).max(0.0),
                phase: finite(f[1]),
                free: f[2] == 0.0,
                delay: finite(f[3]).max(0.0),
                hold: finite(f[4]).max(0.0),
                curve: finite(f[5]).clamp(-100.0, 100.0),
                repeat: f[6] == 1.0,
                steps_from: 0,
                steps_len: 0,
            };
        }
        let total: usize = lens.iter().sum();
        if data.len() < at + total {
            return None;
        }
        steps.reserve_exact(total);
        for (i, m) in mods.iter_mut().enumerate() {
            if lens[i] == 0 {
                continue;
            }
            m.ext.steps_from = steps.len();
            m.ext.steps_len = lens[i];
            steps.extend(data[at..at + lens[i]].iter().map(|v| if v.is_finite() { *v as f64 } else { 0.0 }));
            at += lens[i];
        }
        Some(at)
    }

    /// The effects extension, from `at`: for each oscillator, how many
    /// effects, then each one's [kind, three values, or five]
    fn decode_fx(data: &[f32], mut at: usize, oscs: &mut [OscPatch]) -> Option<()> {
        for o in oscs.iter_mut() {
            let n = *data.get(at)? as usize;
            at += 1;
            if n > MAX_FX {
                return None;
            }
            for k in 0..n {
                let fields = if *data.get(at)? as i32 >= WIDE_FX { FX_WIDE_FIELDS } else { FX_FIELDS };
                let f = data.get(at..at + fields)?;
                at += fields;
                let finite = |v: f32| if v.is_finite() { v as f64 } else { 0.0 };
                let kind = match f[0] as i32 {
                    0 => FxKind::Distortion,
                    1 => FxKind::Pan,
                    2 => FxKind::Filter,
                    3 => FxKind::Crush,
                    4 => FxKind::Chorus,
                    5 => FxKind::Flanger,
                    6 => FxKind::Phaser,
                    7 => FxKind::Eq,
                    8 => FxKind::Tape,
                    9 => FxKind::Shift,
                    10 => FxKind::Compressor,
                    _ => return None,
                };
                let mode = if kind == FxKind::Filter {
                    let m = f[1] as i32;
                    if !(0..=3).contains(&m) {
                        return None;
                    }
                    Mode::from_u32(m as u32)
                } else {
                    Mode::Lowpass
                };
                let mut values = [0.0; FX_VALUES];
                let from = if kind == FxKind::Filter { 2 } else { 1 };
                for (value, v) in values.iter_mut().zip(&f[from..]) {
                    *value = finite(*v);
                }
                o.fx[k] = FxPatch { kind, mode, values };
            }
            o.fx_n = n;
        }
        Some(())
    }

    /// Fill `index` from `routes`
    pub fn index_routes(&mut self) {
        let mut index = RouteIndex::default();
        for (r, route) in self.routes.iter().enumerate().take(MAX_ROUTES) {
            match route.target {
                Target::Osc(o, _) if o < MAX_OSCS => {
                    index.osc[o][index.osc_n[o] as usize] = r as u8;
                    index.osc_n[o] += 1;
                }
                Target::Mod(m, _) if m < MAX_MODS => {
                    index.mods[m][index.mods_n[m] as usize] = r as u8;
                    index.mods_n[m] += 1;
                }
                _ => {}
            }
        }
        self.index = index;
    }

    /// Whether `other` has the same parts, so a change between them can
    /// glide (a typed number) rather than start over
    pub fn same_shape(&self, other: &Patch) -> bool {
        self.oscs.len() == other.oscs.len()
            && self.mods.len() == other.mods.len()
            && self.routes.len() == other.routes.len()
            && self.links.len() == other.links.len()
            && self.oscs.iter().zip(other.oscs.iter()).all(|(a, b)| {
                a.fx_n == b.fx_n && a.fx.iter().zip(b.fx.iter()).take(a.fx_n).all(|(x, y)| x.kind == y.kind && x.mode == y.mode)
            })
    }
}
