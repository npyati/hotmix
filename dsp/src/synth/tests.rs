//! The synth against what the JS engine does (voice.js, envelopes.js,
//! modulation.js, component-factory.js)

use super::patch::*;
use super::{Overrides, Synth};
use crate::filter::Mode;
use crate::oscillator::Wave;

const SR: f64 = 48000.0;

fn osc(wave: Wave) -> OscPatch {
    OscPatch {
        wave,
        octave: 0,
        detune: 0.0,
        volume: 100.0,
        unison: 1,
        spread: 20.0,
        width: 100.0,
        filter: None,
        cutoff: 20000.0,
        resonance: 0.0,
        envelope: Adsr { attack: 0.01, decay: 0.1, sustain: 0.5, release: 0.05 },
        duty: 50.0,
        sample: None,
        fx_n: 0,
        fx: [FxPatch::NONE; MAX_FX],
    }
}

fn patch(oscs: Vec<OscPatch>) -> Patch {
    Patch { oscs, ..Default::default() }
}

fn render(s: &mut Synth, n: usize) -> (Vec<f32>, Vec<f32>) {
    let (mut l, mut r) = (vec![0.0; n], vec![0.0; n]);
    for k in (0..n).step_by(128) {
        let e = (k + 128).min(n);
        s.render(&mut l[k..e], &mut r[k..e]);
    }
    (l, r)
}

fn peak(x: &[f32]) -> f32 {
    x.iter().fold(0.0, |m, v| m.max(v.abs()))
}

/// Zero crossings per second (rising), for pitch
fn pitch(x: &[f32]) -> f64 {
    let mut ups = Vec::new();
    for i in 1..x.len() {
        if x[i - 1] <= 0.0 && x[i] > 0.0 {
            // interpolate
            let f = x[i - 1] as f64 / (x[i - 1] as f64 - x[i] as f64);
            ups.push(i as f64 - 1.0 + f);
        }
    }
    (ups.len() - 1) as f64 / ((ups[ups.len() - 1] - ups[0]) / SR)
}

#[test]
fn envelope_ramps_as_scheduled_and_release_ends_the_note() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Square);
    p.envelope = Adsr { attack: 0.1, decay: 0.1, sustain: 0.5, release: 0.1 };
    s.set_patch(0, patch(vec![p]));
    s.note_on(7, 0, 100.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 48000);
    let sq = 1.0 / 1.179; // the square's level, matched to the browser's
    // Half way up the attack: half level
    assert!((peak(&l[2300..2500]) as f64 - 0.5 * sq).abs() < 0.03, "{}", peak(&l[2300..2500]));
    // Top of the attack
    assert!((peak(&l[4700..4900]) as f64 - sq).abs() < 0.03);
    // Sustain
    assert!((peak(&l[20000..21000]) as f64 - 0.5 * sq).abs() < 0.02);
    s.note_off(7, 48000, f64::INFINITY);
    assert_eq!(s.active_voices(), 1);
    let (l, _) = render(&mut s, 2400);
    // Half way down the release (from 0.5): a quarter
    assert!((peak(&l[2300..2400]) as f64 - 0.25 * sq).abs() < 0.03);
    render(&mut s, 2600);
    assert_eq!(s.active_voices(), 0);
    let mut ended = [0u32; 4];
    assert_eq!(s.take_ended(&mut ended), 1);
    assert_eq!(ended[0], 7);
}

#[test]
fn stages_are_at_least_3_ms() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Square);
    p.envelope = Adsr { attack: 0.0, decay: 0.0, sustain: 1.0, release: 0.0 };
    s.set_patch(0, patch(vec![p]));
    s.note_on(1, 0, 100.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 400);
    // 3 ms = 144 samples: at sample 72 half way
    assert!((l[72].abs() as f64 - 0.5 / 1.179).abs() < 0.02, "{}", l[72]);
}

#[test]
fn notes_start_on_their_sample_and_stop_fades_in_8_ms() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Square);
    p.envelope = Adsr { attack: 0.0, decay: 0.0, sustain: 1.0, release: 1.0 };
    s.set_patch(0, patch(vec![p]));
    s.note_on(1, 0, 100.0, 1.0, 100.0, 60.0, 300, Overrides::none());
    let (l, _) = render(&mut s, 1000);
    assert!(l[..300].iter().all(|v| *v == 0.0));
    assert!(l[302] != 0.0);
    s.stop(1, 1000);
    let (l, _) = render(&mut s, 1000);
    assert!(l[200].abs() < l[10].abs());
    assert!(l[400..].iter().all(|v| *v == 0.0));
    assert_eq!(s.active_voices(), 0);
}

#[test]
fn an_lfo_on_detune_is_cents_and_on_volume_a_percentage() {
    // vibrato: lfo depth 100 (cents), square, so the pitch sits a semitone
    // up for the first half cycle
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(ModPatch { kind: ModKind::Lfo, wave: 1, rate: 1.0, depth: 100.0, envelope: Adsr::default(), ext: ModExt::default() });
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 1.0 });
    s.set_patch(0, p);
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 24000);
    let f = pitch(&l[4800..19200]);
    assert!((f - 440.0 * 2f64.powf(100.0 / 1200.0)).abs() < 1.0, "{}", f);

    // tremolo: depth 50 on volume (percentage of 1): gain 1.5 then 0.5
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(ModPatch { kind: ModKind::Lfo, wave: 1, rate: 1.0, depth: 50.0, envelope: Adsr::default(), ext: ModExt::default() });
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Volume), unit: Unit::Percentage, amount: 1.0 });
    s.set_patch(0, p);
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 48000);
    assert!((peak(&l[4800..20000]) - 1.5).abs() < 0.02);
    assert!((peak(&l[28800..44000]) - 0.5).abs() < 0.02);
}

#[test]
fn frequency_unit_scales_with_the_cutoff_and_velocity_counts_as_depth_100() {
    // velocity 127 (v = 100) moving the cutoff by `frequency`, amount 1:
    // cutoff + 100% of cutoff = twice the cutoff
    let mut a = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Sawtooth)]);
    p.oscs[0].filter = Some(Mode::Lowpass);
    p.oscs[0].cutoff = 500.0;
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(ModPatch { kind: ModKind::Velocity, wave: 0, rate: 0.0, depth: 100.0, envelope: Adsr::default(), ext: ModExt::default() });
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Cutoff), unit: Unit::Frequency, amount: 1.0 });
    a.set_patch(0, p.clone());
    a.note_on(1, 0, 110.0, 1.0, 127.0, 60.0, 0, Overrides::none());
    let (la, _) = render(&mut a, 9600);

    let mut b = Synth::new(SR, 1);
    let mut q = patch(vec![p.oscs[0]]);
    q.oscs[0].cutoff = 1000.0;
    b.set_patch(0, q);
    b.note_on(1, 0, 110.0, 1.0, 127.0, 60.0, 0, Overrides::none());
    let (lb, _) = render(&mut b, 9600);
    for i in 4800..9600 {
        assert!((la[i] - lb[i]).abs() < 1e-3);
    }
}

#[test]
fn an_envelope_modulator_and_steps_and_key() {
    assert_eq!(delta_for(Unit::Steps, 50.0, 3.0), 0.5);
    assert_eq!(delta_for(Unit::Percentage, 50.0, -4.0), 2.0);
    assert_eq!(delta_for(Unit::Frequency, 100.0, 0.0), 440.0);
    // key: an octave above middle C is v = 100; at amount 12, +1200 cents
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(ModPatch { kind: ModKind::Key, wave: 0, rate: 0.0, depth: 100.0, envelope: Adsr::default(), ext: ModExt::default() });
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 12.0 });
    s.set_patch(0, p);
    s.note_on(1, 0, 220.0, 1.0, 100.0, 72.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 9600);
    assert!((pitch(&l[2000..9600]) - 440.0).abs() < 1.0);
}

#[test]
fn unison_spreads_pitch_and_places_copies_across_the_field() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Sine);
    p.unison = 2;
    p.spread = 1200.0; // an octave from lowest to highest: -600 and +600 cents
    p.width = 100.0;
    p.envelope.sustain = 1.0;
    s.set_patch(0, patch(vec![p]));
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, r) = render(&mut s, 24000);
    // The lowest copy is hard left, the highest hard right
    assert!((pitch(&l[4800..24000]) - 440.0 * 2f64.powf(-0.5)).abs() < 1.0);
    assert!((pitch(&r[4800..24000]) - 440.0 * 2f64.powf(0.5)).abs() < 1.0);
    // ... each at 1/sqrt(2)
    assert!((peak(&l[4800..24000]) as f64 - 1.0 / 2f64.sqrt()).abs() < 0.01);
}

#[test]
fn typed_edits_glide_while_notes_sound() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Square);
    p.envelope.sustain = 1.0;
    p.volume = 50.0;
    s.set_patch(0, patch(vec![p]));
    s.note_on(1, 0, 100.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    render(&mut s, 4800);
    p.volume = 100.0;
    s.set_patch(0, patch(vec![p]));
    let (l, _) = render(&mut s, 9600);
    let sq = 1.0 / 1.179;
    assert!(peak(&l[0..100]) < 0.6 * sq as f32);
    assert!((peak(&l[8000..9600]) as f64 - sq).abs() < 0.02);
}

#[test]
fn glide_moves_the_pitch() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Sine);
    p.envelope.sustain = 1.0;
    s.set_patch(0, patch(vec![p]));
    s.note_on(1, 0, 220.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    s.glide(1, 440.0, 4800, 0.1);
    let (l, _) = render(&mut s, 24000);
    assert!((pitch(&l[1000..4800]) - 220.0).abs() < 1.0);
    assert!((pitch(&l[12000..24000]) - 440.0).abs() < 1.0);
}

#[test]
fn a_full_pool_steals_the_oldest() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    for id in 0..(super::MAX_VOICES as u32 + 1) {
        s.note_on(id, 0, 220.0, 0.1, 100.0, 60.0, id as u64, Overrides::none());
    }
    render(&mut s, 256);
    let mut ended = [0u32; 4];
    assert_eq!(s.take_ended(&mut ended), 1);
    assert_eq!(ended[0], 0);
    assert_eq!(s.active_voices(), super::MAX_VOICES);
}

#[test]
fn malformed_patches_are_refused() {
    assert!(Patch::decode(&[1.0, 9.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]).is_none());
    assert!(Patch::decode(&[2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]).is_none());
    assert!(Patch::decode(&[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]).is_some());
}


#[test]
fn notes_play_the_patch_of_their_slot() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    let mut quiet = osc(Wave::Sine);
    quiet.volume = 0.0;
    s.set_patch(1, patch(vec![quiet]));
    s.note_on(1, 1, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 2400);
    assert!(peak(&l[1200..]) < 1e-6, "slot 1 is silent");
    s.note_on(2, 0, 440.0, 1.0, 100.0, 60.0, 2400, Overrides::none());
    let (l, _) = render(&mut s, 2400);
    assert!(peak(&l[1200..]) > 0.1, "slot 0 sounds");
}

#[test]
fn a_note_brings_its_own_octave_and_envelope() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    let mut own = Overrides::none();
    own.0[0][0] = 1.0; // an octave up
    own.0[0][1] = 0.2; // a 200 ms attack
    s.note_on(1, 0, 220.0, 1.0, 100.0, 60.0, 0, own);
    let (l, _) = render(&mut s, 9600);
    // Still rising at 100 ms, near full by 200 ms
    let early = peak(&l[4700..4900]);
    let later = peak(&l[9400..9600]);
    assert!(early < later * 0.7, "attack {} {}", early, later);
    // 440 Hz: count rising zero crossings over the last 100 ms
    let crossings = l[4800..9600].windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count();
    assert!((42..=46).contains(&crossings), "{} crossings", crossings);
}

#[test]
fn the_clock_can_follow_the_host() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Square)]));
    s.set_frame(48_000);
    s.note_on(1, 0, 220.0, 1.0, 100.0, 60.0, 48_064, Overrides::none());
    let (l, _) = render(&mut s, 128);
    assert_eq!(peak(&l[..64]), 0.0);
    assert!(peak(&l[64..]) > 0.0);
}


#[test]
fn a_release_can_be_shortened_and_a_queued_start_taken_back() {
    let mut s = Synth::new(SR, 1);
    let mut p = osc(Wave::Sine);
    p.envelope = Adsr { attack: 0.001, decay: 0.001, sustain: 1.0, release: 1.0 };
    s.set_patch(0, patch(vec![p]));
    s.note_on(1, 0, 220.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    s.note_off(1, 480, 0.01); // 10 ms, not its own second
    render(&mut s, 2400);
    let mut ended = [0u32; 4];
    assert_eq!(s.take_ended(&mut ended), 1);
    s.note_on(2, 0, 220.0, 1.0, 100.0, 60.0, 4800, Overrides::none());
    assert!(!s.unschedule(2, 2)); // release only
    assert!(!s.unschedule(3, 15)); // another note
    assert!(s.unschedule(2, 1));
    assert!(!s.unschedule(2, 1)); // already cancelled
    let (l, _) = render(&mut s, 4800);
    assert_eq!(peak(&l), 0.0);
}

#[test]
fn drift_differs_from_one_seed_to_the_next() {
    let play = |seed: u64| {
        let mut s = Synth::new(SR, seed);
        let mut p = patch(vec![osc(Wave::Sawtooth)]);
        p.drift = 3.0;
        s.set_patch(0, p);
        s.note_on(1, 0, 220.0, 1.0, 127.0, 57.0, 0, Overrides::none());
        render(&mut s, 48000).0
    };
    let (a, b, a2) = (play(11), play(12345), play(11));
    assert_eq!(a, a2, "the same seed plays the same");
    let differs = a.iter().zip(&b).any(|(x, y)| (x - y).abs() > 1e-3);
    assert!(differs, "a different seed drifts differently");
}

/// Share of positive samples
fn high_share(x: &[f32]) -> f64 {
    x.iter().filter(|&&v| v > 0.0).count() as f64 / x.len() as f64
}

#[test]
fn a_pulse_plays_its_width_and_an_lfo_moves_it() {
    // duty 25: high a quarter of each cycle
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Pulse)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.oscs[0].duty = 25.0;
    s.set_patch(0, p);
    s.note_on(1, 0, 100.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 24000);
    assert!((high_share(&l[4800..24000]) - 0.25).abs() < 0.02, "{}", high_share(&l[4800..24000]));

    // a square lfo, depth 30, on duty 50 (absolute): 80 for half a second, then 20
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Pulse)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(ModPatch { kind: ModKind::Lfo, wave: 1, rate: 1.0, depth: 30.0, envelope: Adsr::default(), ext: ModExt::default() });
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Duty), unit: Unit::Absolute, amount: 1.0 });
    s.set_patch(0, p);
    s.note_on(1, 0, 100.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 48000);
    assert!((high_share(&l[4800..19200]) - 0.8).abs() < 0.03, "{}", high_share(&l[4800..19200]));
    assert!((high_share(&l[28800..43200]) - 0.2).abs() < 0.03, "{}", high_share(&l[28800..43200]));
}

#[test]
fn a_pulse_width_comes_through_the_flat_form() {
    let mut data = vec![1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0];
    data.extend_from_slice(&[4.0, 0.0, 0.0, 100.0, 1.0, 20.0, 100.0, -1.0, 20000.0, 0.0, 0.01, 0.1, 1.0, 0.05, 30.0, 0.0]);
    data.extend_from_slice(&[0.0, 1.0, 1.0, 20.0, 0.0, 0.0, 0.0, 0.0]);
    data.extend_from_slice(&[0.0, 0.0, 0.0, 6.0, 0.0, 1.0, 0.0, 0.0]);
    let p = Patch::decode(&data).unwrap();
    assert_eq!(p.oscs[0].wave, Wave::Pulse);
    assert_eq!(p.oscs[0].duty, 30.0);
    assert_eq!(p.routes[0].target, Target::Osc(0, OscParam::Duty));
}

/// A recording of a sine at `hz`, `seconds` long, at `rate`
fn sine_recording(hz: f64, seconds: f64, rate: f64) -> Vec<f32> {
    (0..(seconds * rate) as usize).map(|i| (2.0 * std::f64::consts::PI * hz * i as f64 / rate).sin() as f32).collect()
}

fn sample_osc(slot: Option<usize>, looped: bool) -> OscPatch {
    let mut p = osc(Wave::Sine);
    p.envelope = Adsr { attack: 0.0, decay: 0.0, sustain: 1.0, release: 0.01 };
    p.sample = Some(SampleSource { slot, looped });
    p
}

#[test]
fn a_sample_plays_at_its_recorded_pitch_on_c4_and_an_octave_up_on_c5() {
    let mut s = Synth::new(SR, 1);
    // Recorded at 44.1 kHz: the synth reads it at its own rate
    assert!(s.set_sample(3, &sine_recording(300.0, 2.0, 44100.0), 44100.0));
    s.set_patch(0, patch(vec![sample_osc(Some(3), false)]));
    s.note_on(1, 0, SAMPLE_ROOT_HZ, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 24000);
    assert!((pitch(&l[1000..20000]) - 300.0).abs() < 1.0, "{}", pitch(&l[1000..20000]));
    let mut s = Synth::new(SR, 1);
    s.set_sample(3, &sine_recording(300.0, 2.0, 44100.0), 44100.0);
    s.set_patch(0, patch(vec![sample_osc(Some(3), false)]));
    s.note_on(1, 0, SAMPLE_ROOT_HZ * 2.0, 1.0, 100.0, 72.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 24000);
    assert!((pitch(&l[1000..20000]) - 600.0).abs() < 2.0, "{}", pitch(&l[1000..20000]));
}

#[test]
fn a_sample_ends_when_its_recording_does_unless_it_loops() {
    let rec = sine_recording(300.0, 0.1, SR);
    let mut s = Synth::new(SR, 1);
    s.set_sample(0, &rec, SR);
    s.set_patch(0, patch(vec![sample_osc(Some(0), false)]));
    s.note_on(1, 0, SAMPLE_ROOT_HZ, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 24000);
    assert!(peak(&l[0..4000]) > 0.5);
    assert_eq!(peak(&l[5000..24000]), 0.0);

    let mut s = Synth::new(SR, 1);
    s.set_sample(0, &rec, SR);
    s.set_patch(0, patch(vec![sample_osc(Some(0), true)]));
    s.note_on(1, 0, SAMPLE_ROOT_HZ, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 24000);
    assert!(peak(&l[20000..24000]) > 0.5);
}

#[test]
fn a_sample_not_loaded_is_silent_not_a_sine() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![sample_osc(None, false)]));
    s.note_on(1, 0, 440.0, 1.0, 100.0, 69.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 4800);
    assert_eq!(peak(&l), 0.0);
    // An empty slot named by the patch: silent too
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![sample_osc(Some(5), false)]));
    s.note_on(1, 0, 440.0, 1.0, 100.0, 69.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 4800);
    assert_eq!(peak(&l), 0.0);
}

#[test]
fn the_flat_form_carries_a_sample_slot_and_loop() {
    let mut data = vec![0.0f32; HEADER + OSC_FIELDS];
    data[0] = VERSION;
    data[1] = 1.0;
    data[HEADER + 14] = 4.0; // slot 3
    data[HEADER + 15] = 3.0; // a sample, looped
    let p = Patch::decode(&data).unwrap();
    assert_eq!(p.oscs[0].sample, Some(SampleSource { slot: Some(3), looped: true }));
    data[HEADER + 15] = 0.0;
    assert_eq!(Patch::decode(&data).unwrap().oscs[0].sample, None);
}

// --- More modulation (CL-59): the modulator extension ----------------------

fn modp(kind: ModKind, wave: u32, rate: f64, depth: f64) -> ModPatch {
    ModPatch { kind, wave, rate, depth, envelope: Adsr::default(), ext: ModExt::default() }
}

/// A sine whose detune a modulator moves; the pitch over each window, in cents from 440
fn detune_track(m: ModPatch, steps: Vec<f64>, windows: &[(usize, usize)], seconds: f64) -> Vec<f64> {
    let mut s = Synth::new(SR, 3);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(m);
    p.steps = steps;
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 1.0 });
    s.set_patch(0, p);
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, (seconds * SR) as usize);
    assert!(l.iter().all(|v| v.is_finite()));
    windows.iter().map(|&(a, b)| 1200.0 * (pitch(&l[a..b]) / 440.0).log2()).collect()
}

#[test]
fn steps_play_their_row_in_order() {
    let mut m = modp(ModKind::Steps, 0, 4.0, 100.0); // four steps a second
    m.ext.steps_len = 3;
    let cents = detune_track(m, vec![0.0, 700.0, 1200.0], &[(1000, 11000), (13000, 23000), (25000, 35000), (37000, 47000)], 1.0);
    for (got, want) in cents.iter().zip([0.0, 700.0, 1200.0, 0.0]) {
        assert!((got - want).abs() < 5.0, "{cents:?}");
    }
}

#[test]
fn random_holds_a_value_each_step_and_slew_glides_to_it() {
    let m = modp(ModKind::Random, 0, 2.0, 300.0);
    let cents = detune_track(m, vec![], &[(1000, 11000), (13000, 23000), (25000, 35000), (37000, 47000)], 1.0);
    // Held through each half second, within the depth
    assert!((cents[0] - cents[1]).abs() < 3.0, "{cents:?}");
    assert!((cents[2] - cents[3]).abs() < 3.0, "{cents:?}");
    assert!(cents.iter().all(|c| c.abs() <= 301.0));
    // With a slew, the step is a glide: no sudden jump in the pitch
    let mut m = modp(ModKind::Steps, 0, 2.0, 100.0);
    m.ext.steps_len = 2;
    m.ext.slew = 0.2;
    let glide = detune_track(m, vec![0.0, 1200.0], &[(24000, 26400), (26400, 28800), (28800, 31200), (40000, 47000)], 1.0);
    assert!(glide[0] < glide[1] && glide[1] < glide[2], "{glide:?}");
    assert!((glide[3] - 1200.0).abs() < 10.0, "{glide:?}");
}

#[test]
fn an_lfo_falls_starts_at_its_phase_and_runs_freely() {
    // `down`, a sawtooth turned over: from 0 it falls, and after the jump
    // half way it is near the top, falling again
    let m = modp(ModKind::Lfo, 4, 1.0, 100.0);
    let c = detune_track(m, vec![], &[(480, 4800), (26000, 30000)], 1.0);
    assert!(c[0] < -5.0 && c[1] > 70.0, "{c:?}");
    // A sine started at 90 degrees starts at its top
    let mut m = modp(ModKind::Lfo, 0, 0.5, 100.0);
    m.ext.phase = 0.25;
    let c = detune_track(m, vec![], &[(0, 2400)], 0.1);
    assert!(c[0] > 95.0, "{c:?}");
    // Free-running: a note started half a cycle in joins the cycle there
    let mut s = Synth::new(SR, 3);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    let mut m = modp(ModKind::Lfo, 1, 1.0, 100.0);
    m.ext.free = true;
    p.mods.push(m);
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 1.0 });
    s.set_patch(0, p);
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 24000, Overrides::none());
    let (l, _) = render(&mut s, 24000 + 12000);
    let f = pitch(&l[24000 + 1000..24000 + 11000]);
    // A square in its second half: down a semitone
    assert!((f - 440.0 * 2f64.powf(-100.0 / 1200.0)).abs() < 1.5, "{f}");
}

#[test]
fn an_envelope_waits_holds_curves_and_repeats() {
    let mut e = super::modulator::Envelope::idle();
    // delay 10 ms, attack 10, hold 10, decay 10, sustain 0.5, repeating
    e.start_shaped(1000.0, 0.01, 0.01, 0.5, 0.01, 0.01, 0.01, 0.0, true);
    let v: Vec<f64> = (0..60).map(|_| e.tick()).collect();
    assert_eq!(v[5], 0.0); // waiting
    assert!((v[15] - 0.5).abs() < 1e-9); // half way up
    assert_eq!(v[25], 1.0); // held
    assert!((v[35] - 0.75).abs() < 1e-9); // half way down
    assert!((v[45] - 0.75).abs() < 1e-9); // round again, from the sustain up
    // A curve above 0 moves fast first
    let mut c = super::modulator::Envelope::idle();
    c.start_shaped(1000.0, 0.1, 0.1, 0.0, 0.1, 0.0, 0.0, 60.0, false);
    let v: Vec<f64> = (0..51).map(|_| c.tick()).collect();
    assert!(v[50] > 0.6 && v[50] < 1.0, "{}", v[50]);
}

#[test]
fn a_knob_read_directly_moves_every_note() {
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(modp(ModKind::Control, 74, 0.0, 100.0));
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 12.0 });
    s.set_patch(0, p);
    s.set_control(74, 1.0);
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 12000);
    assert!((pitch(&l[2000..12000]) - 880.0).abs() < 2.0);
}

#[test]
fn a_phones_tilt_goes_both_ways_and_glides() {
    let mut s = Synth::new(SR, 1);
    let mut p = patch(vec![osc(Wave::Sine)]);
    p.oscs[0].envelope.sustain = 1.0;
    p.mods.push(modp(ModKind::Control, MOTION as u32, 0.0, 100.0));
    p.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Detune), unit: Unit::Cents, amount: 12.0 });
    s.set_patch(0, p);
    // Set before a note, it's there from the note's start
    s.set_control(MOTION, -1.0);
    s.note_on(1, 0, 440.0, 1.0, 100.0, 60.0, 0, Overrides::none());
    let (l, _) = render(&mut s, 12000);
    assert!((pitch(&l[2000..12000]) - 220.0).abs() < 2.0);
    // Moved under it, it travels there: no jump in one block
    s.set_control(MOTION, 1.0);
    let (mut a, mut b) = ([0.0f32; 128], [0.0f32; 128]);
    s.render(&mut a, &mut b);
    assert!(s.controls[MOTION] > -1.0 && s.controls[MOTION] < -0.7, "{}", s.controls[MOTION]);
    let (l, _) = render(&mut s, 24000);
    assert!((pitch(&l[14000..24000]) - 880.0).abs() < 2.0);
    // A knob still stops at 0
    s.set_control(74, -1.0);
    assert_eq!(s.controls[74], 0.0);
}

#[test]
fn the_extension_decodes_and_a_steps_row_must_be_there() {
    // header, no oscs, one steps modulator, no routes, then the extension
    let mut data = vec![1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
    data.extend([8.0, 0.0, 4.0, 100.0, 0.0, 0.0, 0.0, 0.0]);
    data.extend([0.05, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 3.0]);
    data.extend([0.0, 50.0, 100.0]);
    let p = Patch::decode(&data).expect("decodes");
    assert_eq!(p.steps, vec![0.0, 50.0, 100.0]);
    assert_eq!(p.mods[0].ext.steps_len, 3);
    assert_eq!(p.mods[0].ext.slew as f32, 0.05);
    assert!(Patch::decode(&data[..data.len() - 1]).is_none());
    // A steps modulator without the extension is refused
    let mut bare = data[..16].to_vec();
    bare[6] = 0.0;
    assert!(Patch::decode(&bare).is_none());
}

#[test]
fn pressure_waits_for_the_right_strike_and_leaves_with_a_cancelled_one() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    for id in 1..=3 {
        s.note_on(id, 0, 440.0, 1.0, 100.0, 69.0, 257, Overrides::none());
    }
    s.set_note_pressure(1, 0.9);
    s.set_note_pressure(1, 0.6);
    s.set_note_pressure(2, 1.0);
    s.unschedule(2, 1);
    s.note_on(2, 0, 440.0, 1.0, 100.0, 69.0, 257, Overrides::none());
    assert_eq!(peak(&render(&mut s, 257).0), 0.0);
    render(&mut s, 1);
    let pressure = |s: &Synth, id| s.voices.iter().find(|v| v.active && v.id == id).unwrap().pressure;
    assert_eq!(pressure(&s, 1), 0.6);
    assert_eq!(pressure(&s, 2), 0.0);
    assert_eq!(pressure(&s, 3), 0.0);
    s.set_note_pressure(1, 2.0);
    assert_eq!(pressure(&s, 1), 1.0);
}

#[test]
fn a_smaller_patch_keeps_the_remaining_envelope_and_ends_once() {
    // Remove one oscillator during sustain, then repeat during release.
    for edit_at in [6600, 7500] {
        let mut s = Synth::new(SR, 1);
        s.set_patch(0, patch(vec![osc(Wave::Sine), osc(Wave::Square)]));
        s.note_on(7, 0, 440.0, 1.0, 100.0, 69.0, 0, Overrides::none());
        s.note_off(7, 7200, f64::INFINITY);
        render(&mut s, edit_at);
        s.set_patch(0, patch(vec![osc(Wave::Sine)]));
        let (tail, _) = render(&mut s, 8400 - edit_at);
        assert!(peak(&tail) > 0.1);
        assert_eq!(s.active_voices(), 1);
        let (end, _) = render(&mut s, 2400);
        assert_eq!(peak(&end[1300..]), 0.0);
        assert_eq!(s.active_voices(), 0);
        let mut ended = [0; 2];
        assert_eq!(s.take_ended(&mut ended), 1);
        assert_eq!(ended[0], 7);
    }
}

#[test]
fn restoring_removed_parts_only_affects_new_notes() {
    let mut s = Synth::new(SR, 1);
    let mut tone = osc(Wave::Sine);
    tone.envelope.sustain = 1.0;
    let mut rich = patch(vec![tone, tone]);
    rich.mods.push(ModPatch { kind: ModKind::Velocity, wave: 0, rate: 0.0, depth: 100.0, envelope: Adsr::default(), ext: ModExt::default() });
    rich.routes.push(Route { source: 0, target: Target::Osc(0, OscParam::Volume), unit: Unit::Percentage, amount: 1.0 });
    s.set_patch(0, rich.clone());
    s.note_on(1, 0, 100.0, 1.0, 127.0, 60.0, 0, Overrides::none());
    render(&mut s, 9600);
    // Remove and restore between render calls. The old velocity route
    // and second oscillator must not resume on the surviving note.
    s.set_patch(0, patch(vec![tone]));
    s.set_patch(0, rich);
    let (held, _) = render(&mut s, 960);
    assert!((peak(&held[128..]) - 1.0).abs() < 0.01);
    s.note_off(1, s.frame(), f64::INFINITY);
    render(&mut s, 3600);
    s.note_on(2, 0, 100.0, 1.0, 127.0, 60.0, s.frame(), Overrides::none());
    let (new, _) = render(&mut s, 9600);
    assert!((peak(&new[6000..]) - 3.0).abs() < 0.01);
}

#[test]
fn a_burst_returns_every_completion_without_growing_the_buffer() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    let capacity = s.ended.capacity();
    for id in 1..=512 {
        s.note_on(id, 0, 220.0, 0.001, 100.0, 60.0, 0, Overrides::none());
    }
    render(&mut s, 128);
    for id in 1..=512 {
        s.stop(id, 128);
    }
    render(&mut s, 512);
    assert_eq!(s.active_voices(), 0);
    assert_eq!(s.ended.capacity(), capacity);
    let mut ended = [0; 512];
    assert_eq!(s.take_ended(&mut ended), 512);
    ended.sort_unstable();
    assert_eq!(ended[..], (1..=512).collect::<Vec<_>>());
}

#[test]
fn full_pool_tracks_start_order_even_with_equal_frames_and_descending_ids() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    let pool = super::MAX_VOICES as u32;
    for id in (1..=pool + 3).rev() {
        s.note_on(id, 0, 220.0, 0.01, 100.0, 60.0, 0, Overrides::none());
    }
    render(&mut s, 128);
    let mut ended = [0; 4];
    assert_eq!(s.take_ended(&mut ended), 3);
    assert_eq!(ended[..3], [pool + 3, pool + 2, pool + 1]);
}

#[test]
fn overflow_reclaims_fading_voices_before_held_notes() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    // The host stops one old note on each start beyond its 64-note limit.
    // Keep the very first note held to exercise the priority over age.
    for id in 1..=96 {
        if id > 64 {
            s.stop(id - 63, 0);
        }
        s.note_on(id, 0, 220.0, 0.01, 100.0, 60.0, 0, Overrides::none());
    }
    render(&mut s, 512);
    assert_eq!(s.active_voices(), 64);
    let mut ended = [0; 96];
    let n = s.take_ended(&mut ended);
    ended[..n].sort_unstable();
    assert_eq!(ended[..n], (2..=33).collect::<Vec<_>>());
}

#[test]
fn full_queue_keeps_off_and_stop_after_the_start() {
    for hard in [false, true] {
        let mut s = Synth::new(SR, 1);
        s.set_patch(0, patch(vec![osc(Wave::Sine)]));
        s.note_on(1, 0, 220.0, 0.1, 100.0, 60.0, 0, Overrides::none());
        render(&mut s, 128);
        s.note_on(2, 0, 220.0, 0.1, 100.0, 60.0, 512, Overrides::none());
        for i in 1..super::MAX_EVENTS {
            s.glide(1, 330.0, 640 + i as u64, 0.1);
        }
        s.note_off(1, 1800, f64::INFINITY);
        if hard {
            s.stop(2, 1801);
        } else {
            s.note_off(2, 1801, f64::INFINITY);
        }
        render(&mut s, 1800 - 128);
        assert_eq!(s.active_voices(), 2);
        assert!(s.voices.iter().filter(|v| v.active).all(|v| !v.released));
        render(&mut s, 4096);
        assert_eq!(s.active_voices(), 0);
        let mut ended = [0; 3];
        assert_eq!(s.take_ended(&mut ended), 2);
        assert!(ended.contains(&1) && ended.contains(&2));
    }
}

#[test]
fn full_queue_keeps_the_pitch_of_a_start_with_glide() {
    // SynthVoice starts at the previous pitch, then glides to the played
    // note. Either command can be the one that fills the last slot.
    for room in [1, 2] {
        let mut s = Synth::new(SR, 1);
        s.set_patch(0, patch(vec![osc(Wave::Sine)]));
        s.note_on(1, 0, 330.0, 0.1, 100.0, 64.0, 0, Overrides::none());
        render(&mut s, 128);
        for i in room..super::MAX_EVENTS {
            s.stop(3 + i as u32, 64000);
        }
        s.note_on(2, 0, 220.0, 0.1, 100.0, 69.0, 256, Overrides::none());
        s.glide(2, 440.0, 256, 0.05);
        s.note_off(1, 512, f64::INFINITY);
        let (l, _) = render(&mut s, 12000);
        assert_eq!(s.active_voices(), 1);
        assert!((pitch(&l[6000..]) - 440.0).abs() < 0.1);
    }
}

#[test]
fn full_queue_keeps_the_last_pitch_of_a_legato_line() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    s.note_on(1, 0, 220.0, 0.1, 100.0, 57.0, 0, Overrides::none());
    render(&mut s, 128);
    for i in 2..super::MAX_EVENTS {
        s.stop(3 + i as u32, 64000);
    }
    s.glide(1, 330.0, 256, 0.01);
    s.glide(1, 440.0, 512, 0.01);
    s.note_off(1, 12000, f64::INFINITY);
    let (l, _) = render(&mut s, 11000);
    assert!((pitch(&l[6000..]) - 440.0).abs() < 0.1);
    render(&mut s, 4096);
    assert_eq!(s.active_voices(), 0);
}

#[test]
fn full_queue_without_glides_cancels_only_the_target_start() {
    let mut s = Synth::new(SR, 1);
    s.set_patch(0, patch(vec![osc(Wave::Sine)]));
    s.note_on(1, 0, 220.0, 0.1, 100.0, 60.0, 0, Overrides::none());
    render(&mut s, 128);
    s.note_on(2, 0, 220.0, 0.1, 100.0, 60.0, 512, Overrides::none());
    // Fill the remaining slots with unrelated, non-replaceable events.
    for id in 3..(super::MAX_EVENTS as u32 + 2) {
        s.stop(id, 9000);
    }
    s.note_off(2, 1800, f64::INFINITY);
    render(&mut s, 4096);
    let mut ended = [0; 2];
    assert_eq!(s.take_ended(&mut ended), 1);
    assert_eq!(ended[0], 2);
    assert_eq!(s.active_voices(), 1);
    s.stop(1, s.frame());
    render(&mut s, 1024);
    assert_eq!(s.active_voices(), 0);
    assert_eq!(s.take_ended(&mut ended), 1);
    assert_eq!(ended[0], 1);
}

#[test]
fn silent_layers_keep_their_last_samples_and_finish_on_time() {
    for duration in [288, 289, 400] {
        let mut s = Synth::new(SR, 1);
        let mut layer = osc(Wave::Square);
        layer.envelope = Adsr { attack: 0.003, decay: 0.003, sustain: 0.0, release: 0.003 };
        s.set_patch(0, patch(vec![layer]));
        s.note_on(1, 0, 100.0, 1.0, 100.0, 60.0, 0, Overrides::none());
        let (l, _) = render(&mut s, duration);
        assert_ne!(l[287], 0.0);
        assert!(l[288..].iter().all(|&x| x == 0.0));
        s.note_off(1, duration as u64, f64::INFINITY);
        let (tail, _) = render(&mut s, 143);
        assert_eq!(s.active_voices(), 1);
        let (last, _) = render(&mut s, 1);
        assert_eq!(s.active_voices(), 0);
        assert_eq!(peak(&tail) > 0.0, duration == 288);
        assert_eq!(last[0] != 0.0, duration == 288);
        let mut ids = [0; 2];
        assert_eq!(s.take_ended(&mut ids), 1);
        assert_eq!(ids[0], 1);
        s.note_on(2, 0, 100.0, 1.0, 100.0, 60.0, s.frame(), Overrides::none());
        assert!(peak(&render(&mut s, 144).0) > 0.5);
    }
}

#[test]
fn a_muted_layer_keeps_its_phase_and_filter_for_when_it_comes_back() {
    let run = |muted| {
        let mut s = Synth::new(SR, 1);
        let mut layer = osc(Wave::Sawtooth);
        layer.filter = Some(Mode::Lowpass);
        layer.volume = if muted { 0.0 } else { 100.0 };
        s.set_patch(0, patch(vec![layer]));
        s.note_on(1, 0, 373.0, 1.0, 100.0, 60.0, 0, Overrides::none());
        render(&mut s, 813);
        s.set_param(0, 0, 0, super::OSC_VOLUME, 100.0);
        render(&mut s, 32000);
        render(&mut s, 256)
    };
    let unmuted = run(true);
    assert!(peak(&unmuted.0) > 0.1);
    assert_eq!(unmuted, run(false));
}

// --- An oscillator's own effects (CL-46) ---

fn with_fx(mut o: OscPatch, fx: &[FxPatch]) -> OscPatch {
    o.fx_n = fx.len();
    for (k, e) in fx.iter().enumerate() {
        o.fx[k] = *e;
    }
    o
}

fn fx<const N: usize>(kind: FxKind, some: [f64; N]) -> FxPatch {
    let mut values = [0.0; FX_VALUES];
    values[..N].copy_from_slice(&some);
    FxPatch { kind, mode: Mode::Lowpass, values }
}

fn held(o: OscPatch, n: usize) -> (Vec<f32>, Vec<f32>) {
    let mut s = Synth::new(SR, 1);
    let mut o = o;
    o.envelope = Adsr { attack: 0.0, decay: 0.0, sustain: 1.0, release: 0.05 };
    s.set_patch(0, Patch { oscs: vec![o], drift: 0.0, ..Default::default() });
    s.note_on(1, 0, 220.0, 1.0, 100.0, 57.0, 0, Overrides::none());
    render(&mut s, n)
}

#[test]
fn an_oscillators_own_distortion_shapes_each_note_after_its_envelope_before_its_volume() {
    let mut o = osc(Wave::Sine);
    o.volume = 50.0;
    let (dry, _) = held(o, 4800);
    let (wet, _) = held(with_fx(o, &[fx(FxKind::Distortion, [60.0, 100.0, 0.0])]), 4800);
    // The same note through the drive on its own: at full level, then halved by its volume
    let mut shaper = crate::drive::Drive::new();
    let (clean, _) = held(with_fx(osc(Wave::Sine), &[]), 4800);
    for i in 0..4800 {
        let want = shaper.tick(clean[i] as f64, 60.0) * 0.5;
        assert!((wet[i] as f64 - want).abs() < 1e-5, "sample {i}: {} against {want}", wet[i]);
    }
    assert!((peak(&wet) - peak(&dry)).abs() > 0.01, "the shape changes the note");
}

#[test]
fn half_mix_is_half_dry_half_shaped() {
    let o = osc(Wave::Sine);
    let (dry, _) = held(o, 2400);
    let (full, _) = held(with_fx(o, &[fx(FxKind::Distortion, [40.0, 100.0, 0.0])]), 2400);
    let (half, _) = held(with_fx(o, &[fx(FxKind::Distortion, [40.0, 50.0, 0.0])]), 2400);
    for i in 0..2400 {
        let want = 0.5 * dry[i] + 0.5 * full[i];
        assert!((half[i] - want).abs() < 1e-5);
    }
}

#[test]
fn a_pan_of_its_own_places_a_single_oscillator_as_a_stereo_panner_places_a_mono_sound() {
    let o = osc(Wave::Sine);
    let (centre, _) = held(o, 2400);
    let (l, r) = held(with_fx(o, &[fx(FxKind::Pan, [-50.0, 0.0, 0.0])]), 2400);
    let x = 0.25 * std::f64::consts::FRAC_PI_2; // (-0.5 + 1) / 2
    for i in 0..2400 {
        assert!((l[i] as f64 - centre[i] as f64 * x.cos()).abs() < 1e-5);
        assert!((r[i] as f64 - centre[i] as f64 * x.sin()).abs() < 1e-5);
    }
}

#[test]
fn a_pan_of_its_own_moves_a_spread_unison_sound_as_a_stereo_panner_moves_stereo() {
    let mut o = osc(Wave::Sawtooth);
    o.unison = 3;
    let (sl, sr) = held(o, 2400);
    let (l, r) = held(with_fx(o, &[fx(FxKind::Pan, [100.0, 0.0, 0.0])]), 2400);
    // Hard right: the left channel joins the right
    for i in 0..2400 {
        assert!(l[i].abs() < 1e-5);
        assert!((r[i] - (sr[i] + sl[i])).abs() < 1e-4);
    }
}

#[test]
fn a_filter_of_its_own_runs_after_the_envelope_and_crush_holds_samples() {
    let o = osc(Wave::Sawtooth);
    let (open, _) = held(o, 9600);
    let mut low = fx(FxKind::Filter, [300.0, 0.7, 0.0]);
    low.mode = Mode::Lowpass;
    let (dark, _) = held(with_fx(o, &[low]), 9600);
    let energy = |x: &[f32]| x.iter().map(|v| (*v as f64).powi(2)).sum::<f64>();
    let diff = |x: &[f32]| x.windows(2).map(|w| ((w[1] - w[0]) as f64).powi(2)).sum::<f64>();
    assert!(diff(&dark[4800..]) / energy(&dark[4800..]) < 0.2 * diff(&open[4800..]) / energy(&open[4800..]));
    let (crushed, _) = held(with_fx(o, &[fx(FxKind::Crush, [4.0, 6000.0, 100.0])]), 4800);
    // Held for eight samples at a time (48000 / 6000), on 4 bits
    let steps = crushed[1000..4800].windows(2).filter(|w| w[0] != w[1]).count();
    assert!(steps <= (3800 / 8) + 2, "{steps} changes");
    for v in &crushed[1000..4800] {
        let q = (*v as f64) * 8.0;
        assert!((q - q.round()).abs() < 1e-3, "{v} is on a 4-bit step");
    }
}

#[test]
fn effects_decode_from_the_flat_form_and_a_changed_kind_starts_over() {
    // One sine, no modulators or routes; then the effects extension
    let mut data = vec![1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0];
    data.extend([0.0, 0.0, 0.0, 100.0, 1.0, 20.0, 100.0, -1.0, 20000.0, 0.0, 0.0, 0.0, 1.0, 0.05, 50.0, 0.0]);
    data.extend([2.0, 0.0, 30.0, 80.0, 0.0, 2.0, 2.0, 500.0, 3.0]);
    let p = Patch::decode(&data).unwrap();
    assert_eq!(p.oscs[0].fx_n, 2);
    assert_eq!(p.oscs[0].fx[0].kind, FxKind::Distortion);
    assert_eq!(p.oscs[0].fx[0].values[..2], [30.0, 80.0]);
    assert_eq!(p.oscs[0].fx[1].kind, FxKind::Filter);
    assert_eq!(p.oscs[0].fx[1].mode, Mode::Bandpass);
    assert_eq!(p.oscs[0].fx[1].values[..2], [500.0, 3.0]);
    let mut other = data.clone();
    other[25] = 1.0; // the first effect a pan
    assert!(!p.same_shape(&Patch::decode(&other).unwrap()));
    // Too many, or a kind it doesn't know: refused
    let mut bad = data.clone();
    bad[24] = 9.0;
    assert!(Patch::decode(&bad).is_none());
    let mut short = data.clone();
    short.truncate(30);
    assert!(Patch::decode(&short).is_none());
}

const HELD_FX: [(FxKind, [f64; FX_VALUES]); 7] = [
    (FxKind::Chorus, [10.0, 100.0, 100.0, 0.0, 0.0]),
    (FxKind::Flanger, [100.0, 100.0, 100.0, 0.0, 0.0]),
    (FxKind::Phaser, [100.0, 100.0, 50.0, 0.0, 0.0]),
    (FxKind::Eq, [24.0, 24.0, 24.0, 12.0, 0.0]),
    (FxKind::Tape, [100.0, 100.0, 100.0, 100.0, 0.0]),
    (FxKind::Shift, [4800.0, 100.0, 0.0, 0.0, 0.0]),
    (FxKind::Compressor, [-100.0, 20.0, 0.0, 0.0, 0.0]),
];

#[test]
fn effects_that_hold_the_sound_stay_finite_at_their_furthest_and_end() {
    for rate in [22050.0, 44100.0, 48000.0, 96000.0, 192000.0] {
        for (a, first) in HELD_FX.iter().enumerate() {
            let second = HELD_FX[(a + 3) % HELD_FX.len()];
            for unison in [1, 3] {
                let mut o = with_fx(osc(Wave::Sawtooth), &[fx(first.0, first.1), fx(second.0, second.1)]);
                o.unison = unison;
                o.envelope = Adsr { attack: 0.0, decay: 0.0, sustain: 1.0, release: 0.0 };
                let mut s = Synth::new(rate, 1);
                s.set_patch(0, patch(vec![o]));
                s.note_on(1, 0, 110.0, 1.0, 100.0, 45.0, 0, Overrides::none());
                let n = (rate * 0.2) as usize;
                s.note_off(1, n as u64, f64::INFINITY);
                let (l, r) = render(&mut s, n);
                assert!(l.iter().chain(&r).all(|v| v.is_finite()), "{:?} at {rate}", first.0);
                assert!(peak(&l[n / 2..]) > 1e-4, "{:?} is heard", first.0);
                // Both tails and the fade, and no longer
                render(&mut s, (rate * 0.14) as usize);
                assert_eq!(s.active_voices(), 0, "{:?} ends", first.0);
            }
        }
    }
}

#[test]
fn an_effect_without_memory_passes_the_sound_by_and_reserved_memory_is_enough_for_any() {
    for (kind, values) in HELD_FX {
        let o = with_fx(osc(Wave::Sine), &[fx(kind, values)]);
        let play = |ready: &dyn Fn(&mut Synth)| {
            let mut s = Synth::new(SR, 1);
            ready(&mut s);
            let mut p = patch(vec![o]);
            s.swap_patch(0, &mut p); // as a native host's audio thread does: never allocates
            s.note_on(1, 0, 220.0, 1.0, 100.0, 57.0, 0, Overrides::none());
            render(&mut s, 4800).0
        };
        let bare = play(&|_| {});
        assert!(bare.iter().all(|v| v.is_finite()));
        let reserved = play(&|s| s.reserve_effects());
        let mut web = Synth::new(SR, 1);
        web.set_patch(0, patch(vec![o]));
        web.note_on(1, 0, 220.0, 1.0, 100.0, 57.0, 0, Overrides::none());
        assert_eq!(reserved, render(&mut web, 4800).0, "{kind:?}");
    }
}

#[test]
fn the_wider_effects_decode_beside_the_first_ones() {
    let mut data = vec![1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0];
    data.extend([0.0, 0.0, 0.0, 100.0, 1.0, 20.0, 100.0, -1.0, 20000.0, 0.0, 0.0, 0.0, 1.0, 0.05, 50.0, 0.0]);
    data.extend([3.0, 0.0, 30.0, 80.0, 0.0, 10.0, -20.0, 12.0, 30.0, 3.0, 250.0, 1.0, 40.0, 0.0, 0.0]);
    let p = Patch::decode(&data).unwrap();
    let kinds: Vec<FxKind> = p.oscs[0].fx.iter().map(|e| e.kind).collect();
    assert_eq!(kinds, [FxKind::Distortion, FxKind::Compressor, FxKind::Pan]);
    assert_eq!(p.oscs[0].fx[1].values, [-20.0, 12.0, 30.0, 3.0, 250.0]);
    assert_eq!(p.oscs[0].fx[2].values[0], 40.0);
    data.truncate(33); // the compressor cut short
    assert!(Patch::decode(&data).is_none());
}

#[test]
fn a_start_that_arrives_late_is_in_phase_with_one_on_time() {
    let mut o = osc(Wave::Sawtooth);
    o.envelope = Adsr { attack: 0.003, decay: 0.01, sustain: 1.0, release: 0.05 };
    let mut p = patch(vec![o]);
    p.drift = 0.0;
    let mut on_time = Synth::new(SR, 1);
    on_time.set_patch(0, p.clone());
    on_time.note_on(1, 0, 220.0, 1.0, 100.0, 57.0, 0, Overrides::none());
    let (a, _) = render(&mut on_time, 9600);
    // The other synth hears of the note three blocks after its frame
    let mut late = Synth::new(SR, 2);
    late.set_patch(0, p);
    let (head, _) = render(&mut late, 384);
    late.note_on(1, 0, 220.0, 1.0, 100.0, 57.0, 0, Overrides::none());
    let (tail, _) = render(&mut late, 9600 - 384);
    let b: Vec<f32> = head.into_iter().chain(tail).collect();
    let worst = (4800..9600).map(|i| (a[i] - b[i]).abs()).fold(0.0, f32::max);
    assert!(worst < 1e-3, "late start off by {worst}");
}
