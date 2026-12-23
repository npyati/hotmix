//! Oscillators that drive each other at audio rate, and noise you can hear.
//!
//! A route whose source is an oscillator (dsp/PATCH.md: route field 6 is
//! 1) is a link, read every sample rather than every control step:
//!  - into another oscillator's detune: FM, as phase modulation (as the
//!    DX7 and Dexed do it), the amount the index in radians
//!  - into its volume: ring modulation at amount 1 (the two multiplied);
//!    less keeps some of the carrier itself, which is AM
//!  - into its sync: hard sync, the target's cycle starting again each
//!    time the source's does
//!
//! The source's signal is its own sound (wave or recording, through its
//! filter, times its envelope and tremolo), without its volume: an
//! oscillator that only modulates is silent at `volume 0` and drives as
//! hard as ever. An oscillator may drive itself (DX7 feedback: the
//! average of its last two samples) or one that drives it (one sample
//! late); otherwise sources are played before the oscillators they drive.

use super::modulator::Rng;
use super::patch::MAX_OSCS;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum LinkKind {
    Fm,
    Ring,
    Sync,
}

/// One oscillator driving another (or itself) at audio rate
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Link {
    pub source: usize,
    pub target: usize,
    pub kind: LinkKind,
    pub amount: f64,
}

/// The order a voice plays its oscillators in: each source before what it
/// drives where it can be; a loop is played in the oscillators' own order
pub fn evaluation_order(n: usize, links: &[Link]) -> [usize; MAX_OSCS] {
    let mut order = [0; MAX_OSCS];
    let n = n.min(MAX_OSCS);
    let mut placed = [false; MAX_OSCS];
    let mut count = 0;
    while count < n {
        // The first oscillator whose sources are all placed (a self-link is
        // feedback, not a dependency); none: a loop, take the first left
        let ready = (0..n)
            .filter(|&i| !placed[i])
            .find(|&i| links.iter().all(|l| l.target != i || l.source == i || l.source >= n || placed[l.source]))
            .or_else(|| (0..n).find(|&i| !placed[i]));
        let Some(i) = ready else { break };
        placed[i] = true;
        order[count] = i;
        count += 1;
    }
    order
}

/// What an oscillator's audio-rate sources do to it this sample
#[derive(Clone, Copy, Debug)]
pub struct Drive {
    /// Phase offset, in cycles
    pub phase: f64,
    /// Its level's multiplier (1: untouched)
    pub ring: f64,
    /// Samples since a sync source started its cycle again, if it just did
    pub sync: Option<f64>,
}

impl Drive {
    pub const NONE: Drive = Drive { phase: 0.0, ring: 1.0, sync: None };
}

/// What one oscillator's last samples were, for those it drives
#[derive(Clone, Copy, Debug, Default)]
pub struct Signal {
    pub now: f64,
    pub before: f64,
    /// Samples since it started its cycle again (when it did this sample)
    pub wrapped: Option<f64>,
}

impl Signal {
    pub fn push(&mut self, value: f64) {
        self.before = self.now;
        self.now = value;
    }
}

/// The drive on oscillator `target` from its sources' signals; `amount(k)`
/// is link k's live amount
pub fn drive_for(target: usize, links: &[Link], signals: &[Signal], amount: impl Fn(usize) -> f64) -> Drive {
    let mut d = Drive::NONE;
    for (k, link) in links.iter().enumerate() {
        if link.target != target || link.source >= signals.len() {
            continue;
        }
        let a = amount(k);
        let s = &signals[link.source];
        match link.kind {
            LinkKind::Fm => {
                // Feedback reads the average of its last two samples, as the
                // DX7 does, which keeps it from hunting
                let x = if link.source == target { (s.now + s.before) * 0.5 } else { s.now };
                d.phase += a * x / std::f64::consts::TAU;
            }
            LinkKind::Ring => d.ring *= (1.0 - a) + a * s.now,
            LinkKind::Sync => {
                if link.source != target {
                    if let Some(ago) = s.wrapped {
                        d.sync = Some(ago);
                    }
                }
            }
        }
    }
    d
}

/// Pink noise from white: Paul Kellet's filter, -3 dB an octave from
/// about 10 Hz up
#[derive(Clone, Copy, Debug, Default)]
pub struct Pink {
    b: [f64; 7],
}

/// Pink's level, so it sounds about as loud as white
const PINK_GAIN: f64 = 0.2;

impl Pink {
    pub fn reset(&mut self) {
        self.b = [0.0; 7];
    }

    #[inline]
    pub fn tick(&mut self, white: f64) -> f64 {
        let b = &mut self.b;
        b[0] = 0.99886 * b[0] + white * 0.055_517_9;
        b[1] = 0.99332 * b[1] + white * 0.075_075_9;
        b[2] = 0.96900 * b[2] + white * 0.153_852;
        b[3] = 0.86650 * b[3] + white * 0.310_485_6;
        b[4] = 0.55000 * b[4] + white * 0.532_952_2;
        b[5] = -0.7616 * b[5] - white * 0.016_898;
        let y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362;
        b[6] = white * 0.115_926;
        y * PINK_GAIN
    }
}

/// One sample of white noise, -1..1
#[inline]
pub fn white(rng: &mut Rng) -> f64 {
    rng.next() * 2.0 - 1.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(source: usize, target: usize, kind: LinkKind) -> Link {
        Link { source, target, kind, amount: 1.0 }
    }

    #[test]
    fn sources_play_first_and_loops_keep_their_order() {
        let o = evaluation_order(3, &[link(2, 0, LinkKind::Fm), link(1, 2, LinkKind::Fm)]);
        assert_eq!(&o[..3], &[1, 2, 0]);
        // Feedback is no dependency
        let o = evaluation_order(2, &[link(1, 1, LinkKind::Fm), link(1, 0, LinkKind::Fm)]);
        assert_eq!(&o[..2], &[1, 0]);
        // A loop: every oscillator still plays once
        let o = evaluation_order(3, &[link(0, 1, LinkKind::Fm), link(1, 0, LinkKind::Fm)]);
        let mut seen = o[..3].to_vec();
        seen.sort();
        assert_eq!(seen, vec![0, 1, 2]);
    }

    #[test]
    fn ring_at_one_multiplies_and_less_keeps_the_carrier() {
        let signals = [Signal { now: 0.5, before: 0.0, wrapped: None }, Signal::default()];
        let d = drive_for(1, &[link(0, 1, LinkKind::Ring)], &signals, |_| 1.0);
        assert!((d.ring - 0.5).abs() < 1e-12);
        let d = drive_for(1, &[link(0, 1, LinkKind::Ring)], &signals, |_| 0.5);
        assert!((d.ring - 0.75).abs() < 1e-12);
    }

    #[test]
    fn pink_is_about_as_loud_as_white_and_darker() {
        let mut rng = Rng::new(7);
        let mut pink = Pink::default();
        let n = 48000;
        let (mut w2, mut p2, mut pd2, mut wd2) = (0.0, 0.0, 0.0, 0.0);
        let (mut lw, mut lp) = (0.0, 0.0);
        for _ in 0..n {
            let w = white(&mut rng);
            let p = pink.tick(w);
            w2 += w * w;
            p2 += p * p;
            // the difference from the last sample: how much high end
            wd2 += (w - lw) * (w - lw);
            pd2 += (p - lp) * (p - lp);
            lw = w;
            lp = p;
        }
        let (wr, pr) = ((w2 / n as f64).sqrt(), (p2 / n as f64).sqrt());
        assert!(pr / wr > 0.5 && pr / wr < 2.0, "pink {} white {}", pr, wr);
        assert!(pd2 / p2 < wd2 / w2 / 2.0, "pink is darker");
    }
}
