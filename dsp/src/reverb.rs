//! The reverb: input diffusion, then eight delay lines mixed through a
//! Hadamard matrix, each damped and decaying so the whole tail falls 60 dB
//! in `decay` seconds, with the high end dying sooner, as in a real room.

use std::f64::consts::PI;

/// A delay line with fractional reads
struct DelayLine {
    buffer: Vec<f32>,
    write: usize,
}

impl DelayLine {
    fn new(max_samples: usize) -> DelayLine {
        DelayLine { buffer: vec![0.0; max_samples + 2], write: 0 }
    }

    #[inline]
    fn push(&mut self, x: f64) {
        self.buffer[self.write] = x as f32;
        self.write += 1;
        if self.write == self.buffer.len() {
            self.write = 0;
        }
    }

    /// The sample written `delay` samples ago (fractional)
    #[inline]
    fn read(&self, delay: f64) -> f64 {
        let size = self.buffer.len();
        let mut pos = self.write as f64 - 1.0 - delay;
        while pos < 0.0 {
            pos += size as f64;
        }
        let i = pos as usize;
        let frac = pos - i as f64;
        let a = self.buffer[i] as f64;
        let b = self.buffer[if i + 1 == size { 0 } else { i + 1 }] as f64;
        a + (b - a) * frac
    }
}

/// A Schroeder allpass: spreads a transient into a dense cloud
struct Allpass {
    line: DelayLine,
    delay: f64,
    gain: f64,
}

impl Allpass {
    fn new(samples: usize, gain: f64) -> Allpass {
        Allpass { line: DelayLine::new(samples), delay: samples as f64, gain }
    }

    #[inline]
    fn tick(&mut self, x: f64) -> f64 {
        let delayed = self.line.read(self.delay - 1.0);
        let v = x + self.gain * delayed;
        self.line.push(v);
        delayed - self.gain * v
    }
}

/// In-place fast Walsh-Hadamard transform of 8 values, energy-preserving
#[inline]
fn hadamard8(v: &mut [f64; 8]) {
    let mut h = 1;
    while h < 8 {
        let mut i = 0;
        while i < 8 {
            for j in i..i + h {
                let a = v[j];
                let b = v[j + h];
                v[j] = a + b;
                v[j + h] = a - b;
            }
            i += h << 1;
        }
        h <<= 1;
    }
    let s = 1.0 / 8f64.sqrt();
    for x in v.iter_mut() {
        *x *= s;
    }
}

// Mutually prime-ish line lengths (ms): no two share an echo
const LINES_MS: [f64; 8] = [31.7, 37.3, 41.9, 47.3, 53.3, 59.9, 67.1, 73.7];
// Six short allpasses a side turn a transient into a dense cloud within a
// few milliseconds; the two sides differ so the room is wide from the start
const DIFFUSER_MS: [[f64; 6]; 2] = [
    [1.13, 1.77, 2.91, 4.53, 7.13, 11.3],
    [1.27, 1.93, 3.17, 4.87, 6.71, 10.9],
];
const DIFFUSION: f64 = 0.6;
const PREDELAY_MS: f64 = 3.0;
// The diffused input is heard directly as the early reflections, so the
// room answers at once instead of after the first trip round the lines
const EARLY_LEVEL: f64 = 0.45;
const LINE_INPUT: f64 = 0.35;

pub struct FdnReverb {
    sample_rate: f64,
    lengths: [f64; 8],
    lines: Vec<DelayLine>,
    damp: [f64; 8],
    gains: [f64; 8],
    damp_coef: f64,
    diffusers: [Vec<Allpass>; 2],
    predelay: [DelayLine; 2],
    predelay_samples: f64,
    phase: f64,
    mod_rate: f64,
    mod_depth: f64,
    decay: f64,
    /// Freeze: 1 holds the tail as it is and takes nothing new; glides
    /// (`freeze_now`) toward `freeze` so turning it on or off never clicks
    freeze: f64,
    freeze_now: f64,
    freeze_step: f64,
}

impl FdnReverb {
    pub fn new(sample_rate: f64) -> FdnReverb {
        let ms = |m: f64| (m * sample_rate / 1000.0).round() as usize;
        let mut lengths = [0.0; 8];
        for (i, m) in LINES_MS.iter().enumerate() {
            lengths[i] = ms(*m) as f64;
        }
        let side = |s: usize| DIFFUSER_MS[s].iter().map(|m| Allpass::new(ms(*m), DIFFUSION)).collect::<Vec<_>>();
        let pre = ms(PREDELAY_MS);
        let mut r = FdnReverb {
            sample_rate,
            lengths,
            lines: lengths.iter().map(|n| DelayLine::new(*n as usize + 64)).collect(),
            damp: [0.0; 8],
            gains: [0.0; 8],
            damp_coef: 0.3,
            diffusers: [side(0), side(1)],
            predelay: [DelayLine::new(pre + 2), DelayLine::new(pre + 2)],
            predelay_samples: pre as f64,
            phase: 0.0,
            mod_rate: (2.0 * PI * 0.31) / sample_rate,
            mod_depth: sample_rate * 0.0006, // +-0.6 ms
            decay: -1.0,
            freeze: 0.0,
            freeze_now: 0.0,
            freeze_step: 1.0 / (0.05 * sample_rate), // 50 ms from one to the other
        };
        r.set_decay(1.5);
        r
    }

    /// Decay time (seconds to fall 60 dB)
    pub fn set_decay(&mut self, seconds: f64) {
        if !seconds.is_finite() {
            return;
        }
        let t = seconds.max(0.05);
        if t == self.decay {
            return;
        }
        self.decay = t;
        for i in 0..8 {
            self.gains[i] = 10f64.powf((-3.0 * self.lengths[i]) / (t * self.sample_rate));
        }
        // Longer rooms are brighter; short ones swallow the top sooner
        let brightness = (0.35 + t / 6.0).min(1.0);
        self.damp_coef = 0.55 - 0.4 * brightness; // one-pole: 0 = open, 1 = shut
    }

    /// Freeze, 0..1: at 1 the room rings on as it is and nothing new goes in
    pub fn set_freeze(&mut self, amount: f64) {
        if amount.is_finite() {
            self.freeze = amount.clamp(0.0, 1.0);
        }
    }

    /// One stereo sample in, one stereo sample out
    #[inline]
    pub fn tick(&mut self, in_l: f64, in_r: f64) -> (f64, f64) {
        if self.freeze_now != self.freeze {
            let d = self.freeze - self.freeze_now;
            self.freeze_now += d.clamp(-self.freeze_step, self.freeze_step);
        }
        let f = self.freeze_now;
        let (in_l, in_r) = if f > 0.0 { (in_l * (1.0 - f), in_r * (1.0 - f)) } else { (in_l, in_r) };
        // Pre-delay, then each side through its own diffusion chain
        self.predelay[0].push(in_l);
        self.predelay[1].push(in_r);
        let mut dl = self.predelay[0].read(self.predelay_samples);
        let mut dr = self.predelay[1].read(self.predelay_samples);
        for ap in self.diffusers[0].iter_mut() {
            dl = ap.tick(dl);
        }
        for ap in self.diffusers[1].iter_mut() {
            dr = ap.tick(dr);
        }

        // Read the lines; two of them sway slightly, which keeps the tail
        // from settling into a metallic ring
        self.phase += self.mod_rate;
        if self.phase > 2.0 * PI {
            self.phase -= 2.0 * PI;
        }
        let sway = self.phase.sin() * self.mod_depth;
        let mut v = [0.0f64; 8];
        for i in 0..8 {
            let extra = match i {
                1 => sway,
                6 => -sway,
                _ => 0.0,
            };
            v[i] = self.lines[i].read(self.lengths[i] + extra - 1.0);
        }

        // The two outputs read alternate lines, with alternating signs, so
        // left and right are uncorrelated
        let out_l = (v[0] - v[2] + v[4] - v[6]) * 0.5 + dl * EARLY_LEVEL;
        let out_r = (v[1] - v[3] + v[5] - v[7]) * 0.5 + dr * EARLY_LEVEL;

        hadamard8(&mut v);
        // Frozen, the lines keep all they have, undamped
        let c = self.damp_coef * (1.0 - f);
        for i in 0..8 {
            // Damp (one-pole lowpass), decay, and feed the input back in
            self.damp[i] = v[i] * (1.0 - c) + self.damp[i] * c;
            let input = if i & 1 == 1 { dr } else { dl };
            let gain = self.gains[i] + (1.0 - self.gains[i]) * f;
            let x = self.damp[i] * gain + input * LINE_INPUT;
            self.lines[i].push(x);
        }
        (out_l, out_r)
    }

    /// A block; a missing input is silence, a missing right side copies
    /// the left. Returns the block's peak (|l| + |r|), so the caller can
    /// tell when the room has rung out.
    pub fn process(
        &mut self,
        in_l: Option<&[f32]>,
        in_r: Option<&[f32]>,
        out_l: &mut [f32],
        mut out_r: Option<&mut [f32]>,
        decay: f64,
    ) -> f32 {
        self.set_decay(decay);
        let in_r = in_r.or(in_l);
        let mut peak = 0.0f64;
        for i in 0..out_l.len() {
            let l = in_l.map_or(0.0, |b| b[i] as f64);
            let r = in_r.map_or(0.0, |b| b[i] as f64);
            let (ol, or) = self.tick(l, r);
            out_l[i] = ol as f32;
            if let Some(out) = out_r.as_deref_mut() {
                out[i] = or as f32;
            }
            let a = ol.abs() + or.abs();
            if a > peak {
                peak = a;
            }
        }
        peak as f32
    }
}

#[cfg(test)]
mod freeze_tests {
    use super::*;

    #[test]
    fn frozen_it_rings_on_and_takes_nothing_new() {
        let rate = 48000.0;
        let mut r = FdnReverb::new(rate);
        r.set_decay(0.5);
        let burst: Vec<f32> = (0..4800).map(|i| ((i * 7919) % 200) as f32 / 100.0 - 1.0).collect();
        let mut l = vec![0.0f32; 4800];
        let mut rr = vec![0.0f32; 4800];
        r.process(Some(&burst), None, &mut l, Some(&mut rr), 0.5);
        r.set_freeze(1.0);
        // Five seconds of loud input: frozen, it isn't heard, and the tail stays
        let loud = vec![1.0f32; 4800];
        let mut peaks = vec![];
        for _ in 0..50 {
            peaks.push(r.process(Some(&loud), None, &mut l, Some(&mut rr), 0.5));
            assert!(l.iter().chain(rr.iter()).all(|v| v.is_finite()));
        }
        let (early, late) = (peaks[5], peaks[49]);
        assert!(late > early * 0.5 && late < early * 1.5, "{early} {late}");
        // Thawed, it fades as before
        r.set_freeze(0.0);
        let mut last = 0.0;
        for _ in 0..30 {
            last = r.process(None, None, &mut l, Some(&mut rr), 0.5);
        }
        assert!(last < early * 0.01, "{last}");
    }
}
