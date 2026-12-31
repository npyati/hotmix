/*
 * Clarity's native engine (dsp/src/native.rs): the Rust synth and the
 * master chain, for a native app's audio callback.
 *
 * Threads: every function except clarity_native_render is called from one
 * thread (the app's main thread); clarity_native_render only from the audio
 * thread. They meet through lock-free queues: nothing here blocks, and
 * render never allocates or frees memory.
 *
 * Frames are the engine's own clock: samples rendered since it was made
 * (clarity_native_frame). Patches are the flat form in dsp/PATCH.md.
 * Functions that queue return 1, or 0 if the queue was full or the input
 * malformed.
 */
#ifndef CLARITY_DSP_H
#define CLARITY_DSP_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct NativeEngine ClarityNativeEngine;

#define CLARITY_FILTER_NONE 99u
#define CLARITY_EFFECT_NONE 0u
#define CLARITY_EFFECT_REVERB 1u
#define CLARITY_EFFECT_DISTORTION 2u
#define CLARITY_EFFECT_DELAY 3u

/* What master holds, in the units the audio uses */
typedef struct {
  double volume;           /* 0..1 */
  uint32_t limiter;        /* 1 on */
  uint32_t filter_mode;    /* 0 lowpass, 1 highpass, 2 bandpass, 3 notch, or CLARITY_FILTER_NONE */
  double filter_frequency; /* Hz */
  double filter_resonance; /* the language's resonance */
  uint32_t effect;         /* CLARITY_EFFECT_* */
  double mix;              /* 0..1 */
  double decay;            /* reverb: seconds to fall 60 dB */
  double amount;           /* distortion: 0..100 */
  double time;             /* delay: seconds */
  double feedback;         /* delay: 0..0.95 */
} ClarityMasterSettings;

ClarityNativeEngine *clarity_native_new(double sample_rate, double seed);
void clarity_native_free(ClarityNativeEngine *engine);

uint32_t clarity_native_set_patch(const ClarityNativeEngine *engine, uint32_t slot, const float *data, uint32_t len);
/* overrides: NULL, or 6 values per oscillator, laid out as patch-format.js encodeOverrides (NaN keeps the patch's) */
uint32_t clarity_native_note_on(const ClarityNativeEngine *engine, uint32_t id, uint32_t slot, double freq, double gain,
                                double velocity, double midi, double frame, const float *overrides, uint32_t len);
uint32_t clarity_native_note_off(const ClarityNativeEngine *engine, uint32_t id, double frame, double max_release);
uint32_t clarity_native_stop(const ClarityNativeEngine *engine, uint32_t id, double frame);
uint32_t clarity_native_glide(const ClarityNativeEngine *engine, uint32_t id, double freq, double frame, double seconds);
/* mask: 1 its start, 2 its release, 4 a stop, 8 a glide */
uint32_t clarity_native_unschedule(const ClarityNativeEngine *engine, uint32_t id, uint32_t mask);
uint32_t clarity_native_set_bend(const ClarityNativeEngine *engine, double value);
uint32_t clarity_native_set_pressure(const ClarityNativeEngine *engine, double value);
uint32_t clarity_native_set_note_pressure(const ClarityNativeEngine *engine, uint32_t id, double value);
/* a knob, a pad or a phone's tilt, by its index (src/engine/dsp/patch-format.js, controlIndex) */
uint32_t clarity_native_set_control(const ClarityNativeEngine *engine, uint32_t index, double value);
uint32_t clarity_native_set_master(const ClarityNativeEngine *engine, const ClarityMasterSettings *settings);

/* The audio thread only: n stereo samples, written */
void clarity_native_render(const ClarityNativeEngine *engine, float *left, float *right, uint32_t n);

double clarity_native_frame(const ClarityNativeEngine *engine);
uint32_t clarity_native_active(const ClarityNativeEngine *engine);
uint32_t clarity_native_dropped(const ClarityNativeEngine *engine);
float clarity_native_take_peak(const ClarityNativeEngine *engine);
/* Ended note ids into out (up to max); also frees replaced patches */
uint32_t clarity_native_take_ended(const ClarityNativeEngine *engine, uint32_t *out, uint32_t max);

#ifdef __cplusplus
}
#endif

#endif
