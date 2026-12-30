//! The native engine: its queues, its master chain, and that rendering
//! allocates nothing

use super::*;
use crate::oscillator::Wave;
use crate::synth::patch::{Adsr, FxPatch, OscPatch, MAX_FX};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::Arc;

// Every allocation on a thread that is watching is counted
struct Counting;
thread_local! {
    static WATCHING: Cell<bool> = const { Cell::new(false) };
    static COUNT: Cell<usize> = const { Cell::new(0) };
}
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let _ = WATCHING.try_with(|w| if w.get() { COUNT.with(|c| c.set(c.get() + 1)) });
        System.alloc(layout)
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        let _ = WATCHING.try_with(|w| if w.get() { COUNT.with(|c| c.set(c.get() + 1)) });
        System.dealloc(ptr, layout)
    }
}
#[global_allocator]
static ALLOCATOR: Counting = Counting;

/// Allocations and frees made by `f` on this thread
fn allocations(f: impl FnOnce()) -> usize {
    COUNT.with(|c| c.set(0));
    WATCHING.with(|w| w.set(true));
    f();
    WATCHING.with(|w| w.set(false));
    COUNT.with(|c| c.get())
}

const SR: f64 = 48000.0;

fn saw_patch(release: f64) -> Patch {
    let osc = OscPatch {
        fx_n: 0,
        fx: [FxPatch::NONE; MAX_FX],
        wave: Wave::Sawtooth,
        octave: 0,
        detune: 0.0,
        volume: 100.0,
        unison: 1,
        spread: 20.0,
        width: 100.0,
        filter: None,
        cutoff: 20000.0,
        resonance: 0.0,
        envelope: Adsr { attack: 0.005, decay: 0.05, sustain: 0.8, release },
        duty: 50.0,
        sample: None,
    };
    Patch { oscs: vec![osc], ..Default::default() }
}

fn on(id: u32, frame: u64) -> Command {
    Command::On { id, slot: 0, freq: 220.0, gain: 0.5, velocity: 100.0, midi: 57.0, frame, overrides: Overrides::none() }
}

/// Render `blocks` blocks of 128; the peak of each block
fn run(e: &NativeEngine, blocks: usize) -> Vec<f32> {
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    (0..blocks)
        .map(|_| {
            e.render(&mut l, &mut r);
            l.iter().chain(r.iter()).fold(0.0f32, |m, v| m.max(v.abs()))
        })
        .collect()
}

#[test]
fn the_queue_keeps_order_refuses_when_full_and_crosses_threads() {
    let q: Spsc<u32> = Spsc::new(4);
    for i in 0..4 {
        assert!(q.push(i).is_ok());
    }
    assert_eq!(q.push(9), Err(9));
    assert_eq!(q.pop(), Some(0));
    assert!(q.push(4).is_ok());
    assert_eq!((1..5).map(|_| q.pop().unwrap()).collect::<Vec<_>>(), vec![1, 2, 3, 4]);
    assert_eq!(q.pop(), None);

    let q = Arc::new(Spsc::<u64>::new(64));
    let writer = {
        let q = q.clone();
        std::thread::spawn(move || {
            let mut i = 0;
            while i < 200_000 {
                if q.push(i).is_ok() {
                    i += 1;
                }
            }
        })
    };
    let mut next = 0;
    while next < 200_000 {
        if let Some(v) = q.pop() {
            assert_eq!(v, next);
            next += 1;
        }
    }
    writer.join().unwrap();
}

#[test]
fn a_note_sounds_releases_and_comes_back_ended() {
    let e = NativeEngine::new(SR, 7);
    e.push(Command::Master(MasterSettings { volume: 1.0, ..Default::default() }));
    e.push(Command::Patch { slot: 0, patch: Box::new(saw_patch(0.05)) });
    e.push(on(1, 0));
    let held = run(&e, 40);
    assert!(held[20] > 0.1, "sounds: {}", held[20]);
    assert_eq!(e.active(), 1);
    e.push(Command::Off { id: 1, frame: e.frame(), max_release: f64::INFINITY });
    let after = run(&e, 60);
    assert!(after[59] < 1e-6, "releases: {}", after[59]);
    let mut ended = [0u32; 8];
    assert_eq!(e.take_ended(&mut ended), 1);
    assert_eq!(ended[0], 1);
    assert_eq!(e.frame(), 100 * 128);
    assert!(e.take_peak() > 0.1);
}

#[test]
fn a_note_waits_for_its_frame() {
    let e = NativeEngine::new(SR, 7);
    e.push(Command::Patch { slot: 0, patch: Box::new(saw_patch(0.05)) });
    e.push(on(1, 10 * 128 + 64));
    let peaks = run(&e, 12);
    assert_eq!(peaks[9], 0.0);
    assert_eq!(peaks[10] > 0.0, true);
}

#[test]
fn rendering_allocates_nothing_even_while_patches_and_notes_change() {
    let e = NativeEngine::new(SR, 7);
    e.push(Command::Patch { slot: 0, patch: Box::new(saw_patch(0.05)) });
    e.push(Command::Master(MasterSettings { effect: EFFECT_REVERB, mix: 0.3, limiter: 1, filter_mode: 0, filter_frequency: 3000.0, ..Default::default() }));
    run(&e, 4);
    // Made on the main thread, before watching
    let patches: Vec<Box<Patch>> = (0..4).map(|_| Box::new(saw_patch(0.02))).collect();
    let mut patches = patches.into_iter();
    let mut id = 1;
    let count = allocations(|| {
        let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
        for block in 0..400 {
            if block % 100 == 0 {
                if let Some(p) = patches.next() {
                    e.push(Command::Patch { slot: 0, patch: p });
                }
            }
            if block % 10 == 0 {
                let _ = e.commands.push(on(id, 0));
                id += 1;
            }
            if block % 10 == 5 {
                let _ = e.commands.push(Command::Off { id: id - 1, frame: 0, max_release: f64::INFINITY });
            }
            e.render(&mut l, &mut r);
        }
    });
    assert_eq!(count, 0, "render allocated or freed {count} times");
    // The replaced patches come back to be freed here
    let mut ended = [0u32; 64];
    e.take_ended(&mut ended);
    assert!(e.garbage.is_empty());
}

/// A stereo block of a sine through master
fn through(m: &mut Master, freq: f64, amp: f64, blocks: usize) -> (Vec<f32>, Vec<f32>) {
    let (mut l, mut r) = (vec![], vec![]);
    for b in 0..blocks {
        let mut bl: Vec<f32> = (0..128).map(|i| (amp * (2.0 * std::f64::consts::PI * freq * (b * 128 + i) as f64 / SR).sin()) as f32).collect();
        let mut br = bl.clone();
        m.process(&mut bl, &mut br);
        l.extend(bl);
        r.extend(br);
    }
    (l, r)
}

fn peak_of(x: &[f32]) -> f32 {
    x.iter().fold(0.0f32, |m, v| m.max(v.abs()))
}

#[test]
fn master_volume_and_filter() {
    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 0.5, ..Default::default() });
    // (it glides from its starting 0.8 over about 20 ms)
    let (l, _) = through(&mut m, 440.0, 1.0, 60);
    assert!((peak_of(&l[6000..]) - 0.5).abs() < 0.01);

    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 1.0, filter_mode: 0, filter_frequency: 500.0, ..Default::default() });
    let (low, _) = through(&mut m, 100.0, 0.5, 60);
    let mut m2 = Master::new(SR);
    m2.set(MasterSettings { volume: 1.0, filter_mode: 0, filter_frequency: 500.0, ..Default::default() });
    let (high, _) = through(&mut m2, 8000.0, 0.5, 60);
    assert!(peak_of(&low[4000..]) > 0.45);
    assert!(peak_of(&high[4000..]) < 0.03);
}

#[test]
fn master_reverb_rings_on_and_delay_repeats() {
    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 1.0, effect: EFFECT_REVERB, mix: 0.5, decay: 1.0, ..Default::default() });
    through(&mut m, 440.0, 0.5, 40);
    let (tail, _) = through(&mut m, 440.0, 0.0, 20);
    assert!(peak_of(&tail[1000..]) > 0.001, "the room rings on");

    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 1.0, effect: EFFECT_DELAY, mix: 1.0, time: 0.1, feedback: 0.5, ..Default::default() });
    // A click, then silence: the echo lands 0.1 s (4800 samples) later
    let mut l = vec![0.0f32; 128 * 100];
    let mut r = l.clone();
    for i in 1000..1010 {
        l[i] = 1.0;
        r[i] = 1.0;
    }
    for k in (0..l.len()).step_by(128) {
        let (a, b) = (&mut l[k..k + 128], &mut r[k..k + 128]);
        m.process(a, b);
    }
    // the mix glides in over the first blocks, so look at the second repeat too
    assert!(peak_of(&l[5790..5830]) > 0.3, "first repeat");
    assert!(peak_of(&l[10590..10640]) > 0.1, "second, quieter");
    assert!(peak_of(&l[10590..10640]) < peak_of(&l[5790..5830]));
}

#[test]
fn the_limiter_holds_loud_playing_near_its_threshold() {
    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 1.0, limiter: 1, ..Default::default() });
    let (l, _) = through(&mut m, 200.0, 2.0, 80);
    let p = peak_of(&l[6000..]);
    assert!(p < 0.95 && p > 0.75, "limited to {p}");
    // quiet playing is left as it was
    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 1.0, limiter: 1, ..Default::default() });
    let (q, _) = through(&mut m, 200.0, 0.3, 40);
    assert!((peak_of(&q[3000..]) - 0.3).abs() < 0.005);
}

#[test]
fn distortion_shapes_the_master() {
    let mut m = Master::new(SR);
    m.set(MasterSettings { volume: 1.0, effect: EFFECT_DISTORTION, mix: 1.0, amount: 60.0, ..Default::default() });
    let (l, _) = through(&mut m, 100.0, 0.3, 40);
    assert!(peak_of(&l[3000..]) > 0.3);
}
