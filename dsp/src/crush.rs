//! The bit crusher: each sample held for as long as a lower sample rate
//! would hold it, and rounded to fewer bits. Both may move every sample,
//! and both may be fractional, so a modulated crush sweeps smoothly.

/// One channel
#[derive(Clone, Copy, Debug)]
pub struct Crush {
    sample_rate: f64,
    phase: f64,
    held: f64,
}

/// Round `x` to `bits` (1..16; fractional bits round to fractional steps)
#[inline]
pub fn quantize(x: f64, bits: f64) -> f64 {
    let bits = if bits.is_finite() { bits.clamp(1.0, 24.0) } else { 16.0 };
    let steps = 2f64.powf(bits - 1.0);
    (x * steps).round() / steps
}

impl Crush {
    pub fn new(sample_rate: f64) -> Crush {
        Crush { sample_rate: sample_rate.max(1.0), phase: 1.0, held: 0.0 }
    }

    /// One sample: `rate` is the held sample rate in Hz
    #[inline]
    pub fn tick(&mut self, x: f64, bits: f64, rate: f64) -> f64 {
        let rate = if rate.is_finite() { rate.clamp(1.0, self.sample_rate) } else { self.sample_rate };
        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
            self.held = if x.is_finite() { quantize(x, bits) } else { 0.0 };
        }
        self.phase += rate / self.sample_rate;
        self.held
    }

    /// A block; `bits` and `rate` one value each, or one per sample
    pub fn process(&mut self, input: &[f32], output: &mut [f32], bits: &[f32], rate: &[f32]) {
        for (i, (y, x)) in output.iter_mut().zip(input).enumerate() {
            let b = bits[if bits.len() > 1 { i } else { 0 }] as f64;
            let r = rate[if rate.len() > 1 { i } else { 0 }] as f64;
            *y = self.tick(*x as f64, b, r) as f32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_to_its_bits_and_holds_at_its_rate() {
        assert_eq!(quantize(0.3, 1.0), 0.0);
        assert_eq!(quantize(0.3, 2.0), 0.5);
        assert!((quantize(0.3, 16.0) - 0.3).abs() < 1e-4);
        let mut c = Crush::new(48000.0);
        let input: Vec<f32> = (0..480).map(|i| (i as f32 / 480.0)).collect();
        let mut out = vec![0.0; 480];
        c.process(&input, &mut out, &[16.0], &[6000.0]);
        // Held eight samples at a time
        for chunk in out.chunks(8) {
            assert!(chunk.iter().all(|v| *v == chunk[0]));
        }
        assert!(out.iter().all(|v| v.is_finite()));
    }

    #[test]
    fn nonsense_in_is_silence_or_clean_out() {
        let mut c = Crush::new(48000.0);
        assert_eq!(c.tick(f64::NAN, 8.0, 48000.0), 0.0);
        assert!(c.tick(0.5, f64::NAN, f64::NAN).is_finite());
    }
}
