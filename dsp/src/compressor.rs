//! The compressor, as the browsers' DynamicsCompressorNode works: a soft
//! knee, 6 ms of lookahead, a release that is quicker the harder it is
//! compressing, and makeup gain. `Compressor::tick` gives the gain; the
//! caller holds the sound back by `latency()` samples.
//!
//! The method and its constants are those of the implementation Chromium,
//! WebKit and Firefox share, so a compressor here sounds as it does there:
//!
//!   Copyright (C) 2011 Google Inc. All rights reserved.
//!
//!   Redistribution and use in source and binary forms, with or without
//!   modification, are permitted provided that the following conditions
//!   are met:
//!
//!   1.  Redistributions of source code must retain the above copyright
//!       notice, this list of conditions and the following disclaimer.
//!   2.  Redistributions in binary form must reproduce the above copyright
//!       notice, this list of conditions and the following disclaimer in the
//!       documentation and/or other materials provided with the distribution.
//!   3.  Neither the name of Apple Computer, Inc. ("Apple") nor the names of
//!       its contributors may be used to endorse or promote products derived
//!       from this software without specific prior written permission.
//!
//!   THIS SOFTWARE IS PROVIDED BY APPLE AND ITS CONTRIBUTORS "AS IS" AND ANY
//!   EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
//!   WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
//!   DISCLAIMED. IN NO EVENT SHALL APPLE OR ITS CONTRIBUTORS BE LIABLE FOR ANY
//!   DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
//!   (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
//!   LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
//!   ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
//!   (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
//!   THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

use std::f64::consts::FRAC_PI_2;

/// How far ahead it looks, and so how late the sound is (seconds)
pub const LOOKAHEAD: f64 = 0.006;
/// The detector lets go of a peak over this long (seconds)
const DETECTOR_RELEASE: f64 = 0.0025;
/// The gain is aimed again every this many samples
const DIVISION: usize = 32;

#[inline]
fn db(x: f64) -> f64 {
    20.0 * x.log10()
}
#[inline]
fn linear(db: f64) -> f64 {
    10f64.powf(db / 20.0)
}

/// What is written: dB, a ratio, dB, seconds, seconds
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Settings {
    pub threshold: f64,
    pub ratio: f64,
    pub knee: f64,
    pub attack: f64,
    pub release: f64,
}

/// The level out for a level in: straight up to the threshold, an
/// exponential knee, then a line of the ratio's slope
#[derive(Clone, Copy, Debug)]
struct Curve {
    threshold: f64, // linear
    k: f64,
    knee_end: f64, // linear
    knee_end_db: f64,
    knee_end_out_db: f64,
    slope: f64,
}

fn knee(x: f64, threshold: f64, k: f64) -> f64 {
    if x < threshold {
        x
    } else {
        threshold + (1.0 - (-k * (x - threshold)).exp()) / k
    }
}

impl Curve {
    fn new(s: &Settings) -> Curve {
        let threshold = linear(s.threshold);
        let slope = 1.0 / s.ratio;
        let knee_end_db = s.threshold + s.knee;
        let knee_end = linear(knee_end_db);
        // The knee's bend, so that it ends at the ratio's slope
        let slope_at = |k: f64| {
            if knee_end < threshold {
                return 1.0;
            }
            let above = knee_end * 1.001;
            (db(knee(above, threshold, k)) - db(knee(knee_end, threshold, k))) / (db(above) - db(knee_end))
        };
        let (mut low, mut high, mut k) = (0.1f64, 10000.0f64, 5.0f64);
        for _ in 0..15 {
            if slope_at(k) < slope {
                high = k;
            } else {
                low = k;
            }
            k = (low * high).sqrt();
        }
        Curve { threshold, k, knee_end, knee_end_db, knee_end_out_db: db(knee(knee_end, threshold, k)), slope }
    }

    #[inline]
    fn out(&self, x: f64) -> f64 {
        if x < self.threshold {
            x
        } else if x < self.knee_end {
            knee(x, self.threshold, self.k)
        } else {
            linear(self.knee_end_out_db + self.slope * (db(x) - self.knee_end_db))
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Compressor {
    sample_rate: f64,
    settings: Settings,
    curve: Curve,
    makeup: f64,
    attack_frames: f64,
    /// Release frames against how hard it is compressing: a quartic's terms
    release: [f64; 5],
    detector: f64,
    gain: f64,
    deepest: f64, // dB, of the attack under way; below 0: none is
    wanted: f64,
    rate: f64,
    left: usize, // samples to the next aim
}

impl Compressor {
    pub fn new(sample_rate: f64) -> Compressor {
        let settings = Settings { threshold: -24.0, ratio: 12.0, knee: 30.0, attack: 0.003, release: 0.25 };
        let mut c = Compressor {
            sample_rate: sample_rate.max(1.0),
            settings,
            curve: Curve::new(&settings),
            makeup: 1.0,
            attack_frames: 1.0,
            release: [0.0; 5],
            detector: 0.0,
            gain: 1.0,
            deepest: -1.0,
            wanted: 1.0,
            rate: 1.0,
            left: 0,
        };
        c.work_out();
        c
    }

    /// How many samples late the sound should be
    pub fn latency(sample_rate: f64) -> usize {
        (LOOKAHEAD * sample_rate) as usize
    }

    pub fn reset(&mut self) {
        self.detector = 0.0;
        self.gain = 1.0;
        self.deepest = -1.0;
        self.rate = 1.0;
        self.left = 0;
    }

    /// New settings, held to the browser's ranges
    pub fn set(&mut self, s: Settings) {
        let within = |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        let s = Settings {
            threshold: within(s.threshold, -100.0, 0.0, -24.0),
            ratio: within(s.ratio, 1.0, 20.0, 12.0),
            knee: within(s.knee, 0.0, 40.0, 30.0),
            attack: within(s.attack, 0.0, 1.0, 0.003),
            release: within(s.release, 0.0, 1.0, 0.25),
        };
        if s != self.settings {
            self.settings = s;
            self.work_out();
        }
    }

    fn work_out(&mut self) {
        let s = self.settings;
        self.curve = Curve::new(&s);
        self.makeup = (1.0 / self.curve.out(1.0)).powf(0.6);
        self.attack_frames = s.attack.max(0.001) * self.sample_rate;
        // The release time's share at four depths of compression, and the
        // quartic through them
        let frames = s.release * self.sample_rate;
        let y = [0.09 * frames, 0.16 * frames, 0.42 * frames, 0.98 * frames];
        let through = |c: [f64; 4]| c[0] * y[0] + c[1] * y[1] + c[2] * y[2] + c[3] * y[3];
        self.release = [
            y[0],
            through([-1.5788320352845888, 2.3305837032074286, -0.9141194204840429, 0.1623677525612032]),
            through([0.5334142869106424, -1.272736789213631, 0.9258856042207512, -0.18656310191776226]),
            through([0.08783463138207234, -0.1694162967925622, 0.08588057951595272, -0.00429891410546283]),
            through([-0.042416883008123074, 0.1115693827987602, -0.09764676325265872, 0.028494263462021576]),
        ];
    }

    /// Where the gain is heading, and how fast
    fn aim(&mut self) {
        let wanted = self.detector.clamp(0.0, 1.0).asin() / FRAC_PI_2;
        let diff = db(self.gain / wanted);
        if wanted > self.gain {
            self.deepest = -1.0;
            let x = 0.25 * (if diff.is_finite() { diff } else { -1.0 }.clamp(-12.0, 0.0) + 12.0);
            let [a, b, c, d, e] = self.release;
            let frames = a + x * (b + x * (c + x * (d + x * e)));
            // 5 dB each `frames`
            self.rate = linear(5.0 / frames.max(1e-3));
        } else {
            let diff = if diff.is_finite() { diff } else { 1.0 };
            if self.deepest == -1.0 || self.deepest < diff {
                self.deepest = diff;
            }
            self.rate = 1.0 - (0.25 / self.deepest.max(0.5)).powf(1.0 / self.attack_frames);
        }
        self.wanted = wanted;
    }

    /// One sample's peak (the louder side) in, the gain for the sound
    /// `latency()` samples ago out
    #[inline]
    pub fn tick(&mut self, peak: f64) -> f64 {
        if self.left == 0 {
            self.aim();
            self.left = DIVISION;
        }
        self.left -= 1;
        let peak = if peak.is_finite() { peak } else { 0.0 };
        let attenuation = if peak <= 0.0001 { 1.0 } else { self.curve.out(peak) / peak };
        if attenuation > self.detector {
            let per_frame = (-db(attenuation)).max(2.0) / (DETECTOR_RELEASE * self.sample_rate);
            self.detector += (attenuation - self.detector) * (linear(per_frame) - 1.0);
        } else {
            self.detector = attenuation;
        }
        self.detector = self.detector.min(1.0);
        if self.rate < 1.0 {
            self.gain += (self.wanted - self.gain) * self.rate;
        } else {
            self.gain = (self.gain * self.rate).min(1.0);
        }
        self.makeup * (FRAC_PI_2 * self.gain).sin()
    }
}
