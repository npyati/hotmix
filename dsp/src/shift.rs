//! Pitch shift: two read heads move along a short delay line at the new
//! speed, each fading in and out (a raised cosine) half a window apart, so
//! one is always heard while the other jumps back. Up to four octaves
//! either way; the window is 60 ms.

use std::f64::consts::PI;

const WINDOW_MS: f64 = 60.0;

/// The read heads, over a delay line their owner keeps (`line_len` samples,
/// silent to begin with, the same one each tick)
#[derive(Clone, Copy, Debug)]
pub struct Heads {
    write: usize,
    window: f64, // samples
    phase: f64,  // 0..1, the first head's place in its window
    /// What the ratio was worked out from
    cents: f64,
    ratio: f64,
}

impl Heads {
    pub fn new(sample_rate: f64) -> Heads {
        let window = (WINDOW_MS * sample_rate.max(1.0) / 1000.0).round().max(16.0);
        Heads { write: 0, window, phase: 0.0, cents: 0.0, ratio: 1.0 }
    }

    /// How long a line they need
    pub fn line_len(sample_rate: f64) -> usize {
        Heads::new(sample_rate).window as usize + 8
    }

    #[inline]
    fn read(&self, line: &[f32], delay: f64) -> f64 {
        let size = line.len();
        let mut pos = self.write as f64 - 1.0 - delay;
        while pos < 0.0 {
            pos += size as f64;
        }
        let i = pos as usize % size;
        let frac = pos - pos.floor();
        let a = line[i] as f64;
        let b = line[if i + 1 == size { 0 } else { i + 1 }] as f64;
        a + (b - a) * frac
    }

    /// One sample, shifted by `cents`
    #[inline]
    pub fn tick(&mut self, line: &mut [f32], x: f64, cents: f64) -> f64 {
        let cents = if cents.is_finite() { cents.clamp(-4800.0, 4800.0) } else { 0.0 };
        if cents != self.cents {
            self.cents = cents;
            self.ratio = 2f64.powf(cents / 1200.0);
        }
        line[self.write] = if x.is_finite() { x as f32 } else { 0.0 };
        self.write = if self.write + 1 == line.len() { 0 } else { self.write + 1 };
        // The delay shrinks (higher) or grows (lower) by 1 - ratio a sample
        self.phase += (1.0 - self.ratio) / self.window;
        self.phase -= self.phase.floor();
        let mut out = 0.0;
        for head in 0..2 {
            let p = (self.phase + head as f64 * 0.5).fract();
            let gain = 0.5 - 0.5 * (2.0 * PI * p).cos();
            out += self.read(line, p * (self.window - 1.0)) * gain;
        }
        out
    }
}

/// One channel, with a line of its own
pub struct Shift {
    line: Vec<f32>,
    heads: Heads,
}

impl Shift {
    pub fn new(sample_rate: f64) -> Shift {
        Shift { line: vec![0.0; Heads::line_len(sample_rate)], heads: Heads::new(sample_rate) }
    }

    /// One sample, shifted by `cents`
    #[inline]
    pub fn tick(&mut self, x: f64, cents: f64) -> f64 {
        self.heads.tick(&mut self.line, x, cents)
    }

    pub fn process(&mut self, input: &[f32], output: &mut [f32], cents: &[f32]) {
        for (i, (y, x)) in output.iter_mut().zip(input).enumerate() {
            let c = cents[if cents.len() > 1 { i } else { 0 }] as f64;
            *y = self.tick(*x as f64, c) as f32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The strongest frequency of a block, by trying each candidate
    fn strongest(signal: &[f32], rate: f64, candidates: &[f64]) -> f64 {
        let mut best = (0.0, 0.0);
        for &f in candidates {
            let (mut re, mut im) = (0.0, 0.0);
            for (i, s) in signal.iter().enumerate() {
                let w = 2.0 * PI * f * i as f64 / rate;
                re += *s as f64 * w.cos();
                im += *s as f64 * w.sin();
            }
            let m = (re * re + im * im).sqrt();
            if m > best.1 {
                best = (f, m);
            }
        }
        best.0
    }

    #[test]
    fn an_octave_up_doubles_the_frequency() {
        let rate = 48000.0;
        let mut s = Shift::new(rate);
        let input: Vec<f32> = (0..48000).map(|i| (2.0 * PI * 220.0 * i as f64 / rate).sin() as f32).collect();
        let mut out = vec![0.0; input.len()];
        s.process(&input, &mut out, &[1200.0]);
        assert!(out.iter().all(|v| v.is_finite() && v.abs() < 1.5));
        let f = strongest(&out[9600..], rate, &[220.0, 330.0, 440.0, 660.0]);
        assert_eq!(f, 440.0);
        let mut down = Shift::new(rate);
        down.process(&input, &mut out, &[-1200.0]);
        let f = strongest(&out[9600..], rate, &[110.0, 220.0, 440.0]);
        assert_eq!(f, 110.0);
    }

    #[test]
    fn no_shift_is_the_sound_delayed() {
        let mut s = Shift::new(48000.0);
        let mut last = 0.0;
        for i in 0..20000 {
            let y = s.tick(0.5, 0.0);
            if i > 5000 {
                assert!((y - 0.5).abs() < 1e-6, "{y}");
            }
            last = y;
        }
        assert!(last.is_finite());
    }
}
