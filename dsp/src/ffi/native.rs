//! The native engine's C interface (dsp/include/clarity_dsp.h): synth and
//! master, fed from an app's main thread. Native builds only: the browser's
//! WebAssembly has no use for it.

use super::{input, output};
use crate::native::{Command, MasterSettings, NativeEngine};
use crate::synth::patch::{Patch as SynthPatch, MAX_OSCS};
use crate::synth::{Overrides, MAX_PATCHES, OVERRIDE_FIELDS};
use std::slice;

/// Room for `n` stereo samples per render call is the host's; frames are
/// the engine's own clock (`clarity_native_frame`), counted from 0.
#[no_mangle]
pub extern "C" fn clarity_native_new(sample_rate: f64, seed: f64) -> *mut NativeEngine {
    Box::into_raw(Box::new(NativeEngine::new(sample_rate, seed.max(1.0) as u64)))
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_free(e: *mut NativeEngine) {
    if !e.is_null() {
        drop(Box::from_raw(e));
    }
}

/// A patch in its flat form (dsp/PATCH.md) for slot `slot`. Decoded here,
/// on the calling thread. Returns 1 if queued, 0 if malformed or full.
#[no_mangle]
pub unsafe extern "C" fn clarity_native_set_patch(e: *const NativeEngine, slot: u32, data: *const f32, len: u32) -> u32 {
    let Some(data) = input(data, len) else { return 0 };
    let Some(patch) = SynthPatch::decode(data) else { return 0 };
    if slot as usize >= MAX_PATCHES {
        return 0;
    }
    (*e).push(Command::Patch { slot, patch: Box::new(patch) }) as u32
}

/// As synth_note_on; `frame` is in the engine's clock
#[no_mangle]
pub unsafe extern "C" fn clarity_native_note_on(
    e: *const NativeEngine,
    id: u32,
    slot: u32,
    freq: f64,
    gain: f64,
    velocity: f64,
    midi: f64,
    frame: f64,
    overrides: *const f32,
    len: u32,
) -> u32 {
    let mut own = Overrides::none();
    if let Some(values) = input(overrides, len) {
        for (i, v) in values.iter().enumerate().take(MAX_OSCS * OVERRIDE_FIELDS) {
            own.0[i / OVERRIDE_FIELDS][i % OVERRIDE_FIELDS] = *v;
        }
    }
    let frame = frame.max(0.0) as u64;
    (*e).push(Command::On { id, slot, freq, gain, velocity, midi, frame, overrides: own }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_note_off(e: *const NativeEngine, id: u32, frame: f64, max_release: f64) -> u32 {
    (*e).push(Command::Off { id, frame: frame.max(0.0) as u64, max_release }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_stop(e: *const NativeEngine, id: u32, frame: f64) -> u32 {
    (*e).push(Command::Stop { id, frame: frame.max(0.0) as u64 }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_glide(e: *const NativeEngine, id: u32, freq: f64, frame: f64, seconds: f64) -> u32 {
    (*e).push(Command::Glide { id, freq, frame: frame.max(0.0) as u64, seconds }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_unschedule(e: *const NativeEngine, id: u32, mask: u32) -> u32 {
    (*e).push(Command::Unschedule { id, mask }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_set_bend(e: *const NativeEngine, value: f64) -> u32 {
    (*e).push(Command::Bend(value)) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_set_pressure(e: *const NativeEngine, value: f64) -> u32 {
    (*e).push(Command::Pressure(value)) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_set_note_pressure(e: *const NativeEngine, id: u32, value: f64) -> u32 {
    (*e).push(Command::NotePressure { id, value }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_set_control(e: *const NativeEngine, index: u32, value: f64) -> u32 {
    (*e).push(Command::Control { index, value }) as u32
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_set_master(e: *const NativeEngine, settings: *const MasterSettings) -> u32 {
    if settings.is_null() {
        return 0;
    }
    (*e).push(Command::Master(*settings)) as u32
}

/// Render `n` stereo samples (the audio thread only)
#[no_mangle]
pub unsafe extern "C" fn clarity_native_render(e: *const NativeEngine, left: *mut f32, right: *mut f32, n: u32) {
    let (Some(l), Some(r)) = (output(left, n), output(right, n)) else { return };
    (*e).render(l, r);
}

/// Frames rendered so far
#[no_mangle]
pub unsafe extern "C" fn clarity_native_frame(e: *const NativeEngine) -> f64 {
    (*e).frame() as f64
}

#[no_mangle]
pub unsafe extern "C" fn clarity_native_active(e: *const NativeEngine) -> u32 {
    (*e).active()
}

/// Commands refused because the queue was full, since the start
#[no_mangle]
pub unsafe extern "C" fn clarity_native_dropped(e: *const NativeEngine) -> u32 {
    (*e).dropped()
}

/// The loudest output sample since the last call
#[no_mangle]
pub unsafe extern "C" fn clarity_native_take_peak(e: *const NativeEngine) -> f32 {
    (*e).take_peak()
}

/// Ended note ids into `out` (up to `max`); returns how many
#[no_mangle]
pub unsafe extern "C" fn clarity_native_take_ended(e: *const NativeEngine, out: *mut u32, max: u32) -> u32 {
    if out.is_null() {
        return 0;
    }
    let out = slice::from_raw_parts_mut(out, max as usize);
    (*e).take_ended(out) as u32
}
