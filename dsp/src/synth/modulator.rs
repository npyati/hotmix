//! The moving parts every voice owns: envelopes, lfo shapes, smooth noise

/// An lfo's shape at `phase` (cycles), as modulation.js lfoShape draws it
#[inline]
pub fn lfo_shape(wave: u32, phase: f64) -> f64 {
    let p = phase - phase.floor();
    match wave {
        1 => {
            if p < 0.5 {
                1.0
            } else {
                -1.0
            }
        }
        2 => {
            let q = p + 0.5;
            2.0 * (q - q.floor()) - 1.0
        }
        3 => {
            let q = p + 0.25;
            1.0 - 4.0 * ((q - q.floor()) - 0.5).abs()
        }
        // down: a falling ramp
        4 => {
            let q = p + 0.5;
            1.0 - 2.0 * (q - q.floor())
        }
        _ => (2.0 * std::f64::consts::PI * p).sin(),
    }
}

/// A repeatable random 0..1 for a whole number, as modulation.js hash01
/// draws it, so a held random value is the same in the synth and the page
#[inline]
pub fn hash01(n: f64) -> f64 {
    let x = (n * 12.9898 + 78.233).sin() * 43758.5453;
    x - x.floor()
}

/// How far along a stage is (0..1), bent by `curve` (-100..100), as
/// envelopes.js `bend`: 0 straight, above 0 fast first, below slow first
#[inline]
pub fn bend(u: f64, curve: f64) -> f64 {
    let k = curve / 100.0 * 5.0;
    if k.abs() < 1e-6 {
        return u;
    }
    (1.0 - (-k * u).exp()) / (1.0 - (-k).exp())
}

/// xorshift64*: cheap, repeatable randomness that never allocates
#[derive(Clone, Copy, Debug)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Rng {
        Rng(seed.max(1))
    }
    /// 0..1
    #[inline]
    pub fn next(&mut self) -> f64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        (x.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64 / (1u64 << 53) as f64
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Stage {
    Idle,
    Delay,
    Attack,
    Hold,
    Decay,
    Sustain,
    Release,
    Done,
}

/// Linear attack, decay and release, as envelopes.js schedules them: each
/// stage at least 3 ms, release from wherever the envelope is
#[derive(Clone, Copy, Debug)]
pub struct Envelope {
    pub stage: Stage,
    value: f64,
    pos: f64,
    attack: f64, // samples
    decay: f64,
    sustain: f64,
    release: f64,
    from: f64,
    // The envelope modulator's extra shape (envelopes.js scheduleEnvelope):
    // a wait before the attack, a hold at the top, a curve on every stage,
    // and going round again from the sustain level while held
    delay: f64, // samples
    hold: f64,  // samples
    curve: f64, // -100..100
    repeat: bool,
    attack_from: f64,
    /// No delay, hold, curve or repeat: tick takes the straight path
    plain: bool,
}

const MIN_STAGE: f64 = 0.003;

impl Envelope {
    pub fn idle() -> Envelope {
        Envelope {
            stage: Stage::Idle,
            value: 0.0,
            pos: 0.0,
            attack: 1.0,
            decay: 1.0,
            sustain: 0.0,
            release: 1.0,
            from: 0.0,
            delay: 0.0,
            hold: 0.0,
            curve: 0.0,
            repeat: false,
            attack_from: 0.0,
            plain: true,
        }
    }

    /// Start with the whole shape: `delay` and `hold` in seconds, `curve`
    /// -100..100, `repeat` going round while held
    #[allow(clippy::too_many_arguments)]
    pub fn start_shaped(
        &mut self,
        sample_rate: f64,
        attack: f64,
        decay: f64,
        sustain: f64,
        release: f64,
        delay: f64,
        hold: f64,
        curve: f64,
        repeat: bool,
    ) {
        self.start(sample_rate, attack, decay, sustain, release);
        self.delay = delay.max(0.0) * sample_rate;
        self.hold = hold.max(0.0) * sample_rate;
        self.curve = if curve.is_finite() { curve.clamp(-100.0, 100.0) } else { 0.0 };
        self.repeat = repeat;
        self.plain = self.delay == 0.0 && self.hold == 0.0 && self.curve == 0.0 && !repeat;
        if self.delay > 0.0 {
            self.stage = Stage::Delay;
        }
    }

    pub fn start(&mut self, sample_rate: f64, attack: f64, decay: f64, sustain: f64, release: f64) {
        self.attack = attack.max(MIN_STAGE) * sample_rate;
        self.decay = decay.max(MIN_STAGE) * sample_rate;
        self.sustain = sustain;
        self.release = release.max(MIN_STAGE) * sample_rate;
        self.stage = Stage::Attack;
        self.pos = 0.0;
        self.value = 0.0;
        self.delay = 0.0;
        self.hold = 0.0;
        self.curve = 0.0;
        self.repeat = false;
        self.attack_from = 0.0;
        self.plain = true;
    }

    /// Let go: ramp from the value now to zero over the release time
    pub fn release(&mut self) {
        if matches!(self.stage, Stage::Idle | Stage::Done | Stage::Release) {
            return;
        }
        self.from = self.value;
        self.stage = Stage::Release;
        self.pos = 0.0;
    }

    /// Let go, taking no longer than `max_samples` (arpeggio tails when
    /// voices run short; voice.js release's maxRelease)
    pub fn release_within(&mut self, max_samples: f64) {
        if max_samples.is_finite() {
            self.release = self.release.min(max_samples.max(1.0));
        }
        self.release();
    }

    pub fn finished(&self) -> bool {
        matches!(self.stage, Stage::Done | Stage::Idle)
    }

    /// Silent from here on, whatever happens until the note ends: finished,
    /// holding a sustain of zero, or releasing from zero. A note never
    /// climbs out of these (only a new start does), so an oscillator under
    /// such an envelope can stop computing its sound and still end on time.
    #[inline]
    pub fn silent_for_good(&self) -> bool {
        self.value == 0.0 && match self.stage {
            Stage::Done | Stage::Idle => true,
            Stage::Sustain => self.sustain == 0.0 && !self.repeat,
            Stage::Release => self.from == 0.0,
            _ => false,
        }
    }

    pub fn value(&self) -> f64 {
        self.value
    }

    /// The value at this sample, then one sample on
    #[inline]
    pub fn tick(&mut self) -> f64 {
        if self.plain {
            return self.tick_plain();
        }
        let c = self.curve;
        self.value = match self.stage {
            Stage::Idle | Stage::Done | Stage::Delay => 0.0,
            Stage::Attack => self.attack_from + (1.0 - self.attack_from) * bend(self.pos / self.attack, c),
            Stage::Hold => 1.0,
            Stage::Decay => 1.0 + (self.sustain - 1.0) * bend(self.pos / self.decay, c),
            Stage::Sustain => self.sustain,
            Stage::Release => self.from * (1.0 - bend(self.pos / self.release, c)),
        };
        self.pos += 1.0;
        match self.stage {
            Stage::Delay if self.pos >= self.delay => {
                self.stage = Stage::Attack;
                self.pos -= self.delay;
            }
            Stage::Attack if self.pos >= self.attack => {
                self.stage = if self.hold > 0.0 { Stage::Hold } else { Stage::Decay };
                self.pos -= self.attack;
            }
            Stage::Hold if self.pos >= self.hold => {
                self.stage = Stage::Decay;
                self.pos -= self.hold;
            }
            Stage::Decay if self.pos >= self.decay => {
                if self.repeat {
                    // Round again, from the sustain level up to the top
                    self.stage = Stage::Attack;
                    self.attack_from = self.sustain;
                    self.pos -= self.decay;
                } else {
                    self.stage = Stage::Sustain;
                }
            }
            Stage::Release if self.pos >= self.release => {
                self.stage = Stage::Done;
            }
            _ => {}
        }
        self.value
    }

    /// tick for the plain shape (every oscillator's envelope, and an
    /// envelope modulator with no delay, hold, curve or repeat): straight
    /// stages, as before those were added
    #[inline(always)]
    pub fn tick_plain(&mut self) -> f64 {
        self.value = match self.stage {
            Stage::Idle | Stage::Done | Stage::Delay => 0.0,
            Stage::Attack => self.pos / self.attack,
            Stage::Hold => 1.0,
            Stage::Decay => 1.0 + (self.sustain - 1.0) * (self.pos / self.decay),
            Stage::Sustain => self.sustain,
            Stage::Release => self.from * (1.0 - self.pos / self.release),
        };
        self.pos += 1.0;
        match self.stage {
            Stage::Attack if self.pos >= self.attack => {
                self.stage = Stage::Decay;
                self.pos -= self.attack;
            }
            Stage::Decay if self.pos >= self.decay => {
                self.stage = Stage::Sustain;
            }
            Stage::Release if self.pos >= self.release => {
                self.stage = Stage::Done;
            }
            _ => {}
        }
        self.value
    }

    /// `n` samples on; the value at the last
    pub fn advance(&mut self, n: usize) -> f64 {
        // Holding still (sustaining, or not sounding): every tick gives the
        // same value and moves nothing that is read again before a release
        // or a new start resets the stage's position
        if n > 0 && !self.repeat {
            match self.stage {
                Stage::Sustain => {
                    self.value = self.sustain;
                    return self.value;
                }
                Stage::Idle | Stage::Done => {
                    self.value = 0.0;
                    return self.value;
                }
                _ => {}
            }
        }
        for _ in 0..n {
            self.tick();
        }
        self.value
    }
}

/// Smooth random -1..1: a random point four times a cycle of `rate`,
/// glided between with a smoothstep, as noise.js draws its buffer
#[derive(Clone, Copy, Debug)]
pub struct SmoothNoise {
    pos: f64,
    a: f64,
    b: f64,
}

impl SmoothNoise {
    pub fn new(rng: &mut Rng) -> SmoothNoise {
        SmoothNoise { pos: rng.next(), a: rng.next() * 2.0 - 1.0, b: rng.next() * 2.0 - 1.0 }
    }

    /// Move on `seconds` at `rate` Hz; the value there
    pub fn advance(&mut self, rate: f64, seconds: f64, rng: &mut Rng) -> f64 {
        self.pos += rate.max(0.01) * 4.0 * seconds;
        while self.pos >= 1.0 {
            self.pos -= 1.0;
            self.a = self.b;
            self.b = rng.next() * 2.0 - 1.0;
        }
        let t = self.pos;
        let s = t * t * (3.0 - 2.0 * t);
        self.a + (self.b - self.a) * s
    }
}
