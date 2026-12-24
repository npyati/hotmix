/**
 * The synth's commands, run against a Synth (./kernel.js). The page's
 * synth host (../synth-host.js) sends lists of them; the 'hotmix-synth'
 * worklet runs each with this, and so do the tests that render offline.
 * The list is the engine contract in ENGINES.md.
 *
 * `reply(message)` takes what the synth says back besides ended notes
 * ({ refused: slot } for a patch it couldn't read). Returns false once the
 * synth has been disposed.
 */
export function runSynthCommand(s, c, reply = () => {}) {
  switch (c[0]) {
    case 'patch': try { s.setEncodedPatch(c[2], c[1]); } catch (e) { reply({ refused: c[1] }); } break;
    case 'on': {
      const accepted = s.noteOn(c[1], c[3], { slot: c[2], gain: c[4], velocity: c[5], midi: c[6], frame: c[7], overrides: c[8] || null });
      // The host already owns this ID. A refused start will never finish
      // in the renderer, so hand the ID straight back.
      if (accepted === false) reply({ ended: [c[1]] });
      break;
    }
    case 'off': s.noteOff(c[1], c[2], c[3] ?? Infinity); break;
    case 'stop': s.stop(c[1], c[2]); break;
    case 'glide': s.glide(c[1], c[2], c[3], c[4]); break;
    case 'unschedule':
      // The page clock can already be past a start still queued here; only
      // a start taken back needs acknowledging (a playing note fades)
      if (s.unschedule(c[1], c[2])) reply({ ended: [c[1]] });
      break;
    case 'sample': try { s.setSample(c[1], c[2], c[3]); } catch (e) { /* a bad slot or rate: it stays silent */ } break;
    case 'clearSample': s.clearSample(c[1]); break;
    case 'bend': s.setBend(c[1]); break;
    case 'pressure': s.setPressure(c[1]); break;
    case 'notePressure': s.setNotePressure(c[1], c[2]); break;
    case 'control': s.setControl(c[1], c[2]); break;
    case 'dispose': s.free(); return false;
    default: break; // a command this synth doesn't know is ignored
  }
  return true;
}
