//! Oscillators driving oscillators (synth/audio.rs), through the whole synth

use super::audio::{evaluation_order, Link, LinkKind};
use super::patch::*;
use super::{Overrides, Synth};
use crate::oscillator::Wave;
use std::f64::consts::TAU;

const SR: f64 = 48000.0;

fn osc(wave: Wave, volume: f64) -> OscPatch {
    OscPatch {
        wave,
        octave: 0,
        detune: 0.0,
        volume,
        unison: 1,
        spread: 20.0,
        width: 100.0,
        filter: None,
        cutoff: 20000.0,
        resonance: 0.0,
        envelope: Adsr { attack: 0.0, decay: 0.0, sustain: 1.0, release: 0.05 },
        duty: 50.0,
        sample: None,
        fx_n: 0,
        fx: [FxPatch::NONE; MAX_FX],
    }
}

fn linked(oscs: Vec<OscPatch>, links: Vec<Link>) -> Patch {
    let order = evaluation_order(oscs.len(), &links);
    Patch { oscs, links, order, ..Default::default() }
}

fn play(p: Patch, freq: f64, n: usize) -> Vec<f32> {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, p);
    s.note_on(1, 0, freq, 1.0, 100.0, 60.0, 0, Overrides::none());
    let mut l = vec![0.0; n];
    let mut r = vec![0.0; n];
    for k in (0..n).step_by(128) {
        let e = (k + 128).min(n);
        s.render(&mut l[k..e], &mut r[k..e]);
    }
    l
}

fn link(source: usize, target: usize, kind: LinkKind, amount: f64) -> Link {
    Link { source, target, kind, amount }
}

#[test]
fn fm_is_phase_modulation_with_the_amount_as_its_index() {
    // A silent modulator (volume 0) at the carrier's pitch, index 2; the
    // carrier is written first, so the order puts the modulator before it
    let p = linked(vec![osc(Wave::Sine, 100.0), osc(Wave::Sine, 0.0)], vec![link(1, 0, LinkKind::Fm, 2.0)]);
    let f = 220.0;
    let y = play(p, f, 9600);
    for n in 2000..9600 {
        let ph = (n as f64 * f / SR).fract();
        let want = (TAU * ph + 2.0 * (TAU * ph).sin()).sin();
        assert!((y[n] as f64 - want).abs() < 1e-3, "sample {}: {} vs {}", n, y[n], want);
    }
}

#[test]
fn ring_at_one_is_the_two_multiplied() {
    let mut m = osc(Wave::Sine, 0.0);
    m.detune = 1200.0; // an octave up
    let p = linked(vec![osc(Wave::Sine, 100.0), m], vec![link(1, 0, LinkKind::Ring, 1.0)]);
    let f = 300.0;
    let y = play(p, f, 4800);
    for n in 2000..4800 {
        let ph = n as f64 * f / SR;
        let want = (TAU * ph).sin() * (TAU * 2.0 * ph).sin();
        assert!((y[n] as f64 - want).abs() < 2e-3, "sample {}: {} vs {}", n, y[n], want);
    }
}

#[test]
fn hard_sync_repeats_at_the_sources_pitch() {
    // The slave nearly a fifth and an octave up from a silent 100 Hz master
    let mut slave = osc(Wave::Sawtooth, 100.0);
    slave.detune = 1850.0;
    let p = linked(vec![slave, osc(Wave::Sine, 0.0)], vec![link(1, 0, LinkKind::Sync, 1.0)]);
    let y = play(p, 100.0, 9600);
    // Every 480 samples (100 Hz) the same again
    let mut diff = 0.0;
    let mut level = 0.0;
    for n in 4000..8000 {
        diff += (y[n] - y[n + 480]).abs() as f64;
        level += y[n].abs() as f64;
    }
    assert!(diff / level < 0.05, "{}", diff / level);
    // ...which the free-running slave doesn't
    let mut slave = osc(Wave::Sawtooth, 100.0);
    slave.detune = 1850.0;
    let y = play(linked(vec![slave], vec![]), 100.0, 9600);
    let diff: f64 = (4000..8000).map(|n| (y[n] - y[n + 480]).abs() as f64).sum();
    assert!(diff / level > 0.3);
}

#[test]
fn feedback_brightens_a_sine_and_stays_in_bounds() {
    let p = linked(vec![osc(Wave::Sine, 100.0)], vec![link(0, 0, LinkKind::Fm, 1.5)]);
    let y = play(p, 220.0, 9600);
    assert!(y.iter().all(|v| v.abs() <= 1.0001));
    // Not a sine any more: the second harmonic is there
    let bin = |h: f64| {
        let (mut re, mut im) = (0.0, 0.0);
        for (n, v) in y[2400..9600].iter().enumerate() {
            let w = TAU * h * 220.0 * n as f64 / SR;
            re += *v as f64 * w.cos();
            im += *v as f64 * w.sin();
        }
        (re * re + im * im).sqrt()
    };
    assert!(bin(2.0) > bin(1.0) * 0.2, "{} {}", bin(2.0), bin(1.0));
}

#[test]
fn noise_is_heard_at_any_pitch_white_or_pink() {
    for wave in [Wave::Noise, Wave::PinkNoise] {
        let rms = |freq| {
            let y = play(linked(vec![osc(wave, 100.0)], vec![]), freq, 9600);
            (y[1000..].iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / 8600.0).sqrt()
        };
        let (low, high) = (rms(55.0), rms(1760.0));
        assert!(low > 0.2 && low < 0.8, "{:?} {}", wave, low);
        assert!((low / high - 1.0).abs() < 0.2, "{:?} {} {}", wave, low, high);
    }
}

#[test]
fn a_noise_modulator_roughens_a_carrier() {
    let p = linked(vec![osc(Wave::Sine, 100.0), osc(Wave::Noise, 0.0)], vec![link(1, 0, LinkKind::Fm, 1.0)]);
    let y = play(p, 220.0, 4800);
    let clean = play(linked(vec![osc(Wave::Sine, 100.0)], vec![]), 220.0, 4800);
    let diff: f64 = (2000..4800).map(|n| (y[n] - clean[n]).abs() as f64).sum();
    assert!(diff > 100.0);
}

#[test]
fn links_decode_from_routes_whose_source_is_an_oscillator() {
    // Two oscillators, one lfo, a route from it, then an FM link and a sync
    let mut data = vec![1.0, 2.0, 1.0, 3.0, 0.0, 0.0, 0.0, 0.0];
    for _ in 0..2 {
        data.extend_from_slice(&[0.0, 0.0, 0.0, 100.0, 1.0, 20.0, 100.0, -1.0, 20000.0, 0.0, 0.01, 0.1, 1.0, 0.1, 50.0, 0.0]);
    }
    data.extend_from_slice(&[0.0, 0.0, 5.0, 10.0, 0.0, 0.0, 0.0, 0.0]);
    data.extend_from_slice(&[0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0]);
    data.extend_from_slice(&[1.0, 0.0, 0.0, 0.0, 0.0, 3.0, 1.0, 0.0]);
    data.extend_from_slice(&[1.0, 0.0, 0.0, 7.0, 0.0, 1.0, 1.0, 0.0]);
    let p = Patch::decode(&data).unwrap();
    assert_eq!(p.routes.len(), 1);
    assert_eq!(p.links, vec![link(1, 0, LinkKind::Fm, 3.0), link(1, 0, LinkKind::Sync, 1.0)]);
    assert_eq!(&p.order[..2], &[1, 0]);
    // A link before a modulator's route is refused, and so is a link from
    // an oscillator that isn't there
    let mut early = data.clone();
    let route_at = 8 + 32 + 8;
    let (a, b) = (early[route_at..route_at + 8].to_vec(), early[route_at + 8..route_at + 16].to_vec());
    early[route_at..route_at + 8].copy_from_slice(&b);
    early[route_at + 8..route_at + 16].copy_from_slice(&a);
    assert!(Patch::decode(&early).is_none());
    let mut missing = data.clone();
    missing[route_at + 8] = 5.0;
    assert!(Patch::decode(&missing).is_none());
}

#[test]
fn a_patch_without_links_sounds_the_same_on_the_plain_path() {
    // Patches with no links and no noise take a loop of their own
    // (voice.rs render_plain); a zero-amount link sends the same patch
    // through the full one, which must make the very same samples
    let heavy = |links: Vec<Link>| {
        let mut a = osc(Wave::Sawtooth, 40.0);
        a.unison = 3;
        a.spread = 12.0;
        a.filter = Some(crate::filter::Mode::Lowpass);
        a.cutoff = 1200.0;
        a.resonance = 6.0;
        a.envelope = Adsr { attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.4 };
        let mut b = osc(Wave::Pulse, 25.0);
        b.unison = 3;
        b.duty = 30.0;
        let mut p = linked(vec![a, b], links);
        p.mods.push(ModPatch { kind: ModKind::Lfo, wave: 0, rate: 5.0, depth: 20.0, envelope: Adsr::default(), ext: ModExt::default() });
        p.mods.push(ModPatch {
            kind: ModKind::Envelope,
            wave: 0,
            rate: 0.0,
            depth: 80.0,
            envelope: Adsr { attack: 0.01, decay: 0.4, sustain: 0.2, release: 0.3 },
            ext: ModExt { curve: 40.0, ..ModExt::default() },
        });
        p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 1.0 });
        p.routes.push(Route { source: 1, target: Target::Osc(0, OscParam::Cutoff), unit: Unit::Frequency, amount: 1.0 });
        p.routes.push(Route { source: 0, target: Target::Osc(1, OscParam::Volume), unit: Unit::Percentage, amount: 0.5 });
        p
    };
    let plain = play(heavy(vec![]), 220.0, 24000);
    let full = play(heavy(vec![link(1, 0, LinkKind::Fm, 0.0)]), 220.0, 24000);
    assert!(plain.iter().any(|x| x.abs() > 0.01));
    assert_eq!(plain, full);
}
