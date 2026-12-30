//! HOT MIX's own signal processing, in one place for every platform.
//!
//! The web app runs it as WebAssembly inside its AudioWorklet
//! (`src/engine/dsp/worklet.js`); native apps link it as a static library.
//! Both reach it through the C functions in `ffi`.
//!
//! - `filter`: a zero-delay-feedback state-variable filter with a gently
//!   saturating band state
//! - `reverb`: an eight-line feedback delay network with input diffusion
//! - `drive`: the distortion curve at four times the sample rate
//! - `compressor`: the browsers' own compressor, for a note's oscillator
//! - `crush`: fewer bits and a lower sample rate
//! - `shift`: pitch shift by two crossfaded read heads
//! - `limiter`: a stereo-linked lookahead limiter for master peaks
//! - `oscillator`: band-limited sine, square, sawtooth and triangle
//! - `synth`: every note of up to 32 sounds, modulation included
//! - `native`: the synth and master chain for a native app's audio
//!   callback, fed through lock-free queues
//! - `tone`: one oscillator of a note, with its filter, envelope and level
//! - `synth`: every note of a sound in one place, modulation included
//!
//! Everything is allocated when a processor is made; processing a block
//! allocates nothing.

pub mod compressor;
pub mod crush;
pub mod drive;
pub mod ffi;
pub mod filter;
pub mod limiter;
#[cfg(not(target_arch = "wasm32"))]
pub mod native;
pub mod oscillator;
pub mod reverb;
pub mod shift;
pub mod synth;
pub mod tone;

pub use crush::Crush;
pub use drive::{drive_curve, Drive};
pub use filter::{resonance_to_q, soft_clip, Mode, SvFilter};
pub use limiter::Limiter;
pub use oscillator::{Oscillator, Wave};
pub use reverb::FdnReverb;
pub use shift::Shift;
#[cfg(not(target_arch = "wasm32"))]
pub use native::{MasterSettings, NativeEngine};
pub use synth::Synth;
pub use tone::Tone;
