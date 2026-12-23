/**
 * Seed document — the instrument users see on first launch, and the
 * fixture the test suite parses. If a DSL change breaks this document,
 * CI fails. It also shows a newcomer a filter, an effect and a ranged
 * variable (a slider), so keep those in it.
 *
 * It is written in the short form (CL-65, Nick Dec 23): components
 * without names, written where they're used, about ten lines. The long
 * document it replaced is the "Full tour" starter in presets.js.
 */
const SEED_DOCUMENT_LINES = [
  '# Play notes on the letter keys. For more, press / and open Starter: Full tour.',
  '',
  'variable brightness = 2400 [300, 9000]',
  '',
  'oscillator',
  '  wave sawtooth',
  '  volume 50',
  '  lowpass brightness',
  '',
  'master',
  '  delay 1/8',
  '  reverb',
  '',
];

const SEED_DOCUMENT = SEED_DOCUMENT_LINES.join('\n');

export { SEED_DOCUMENT_LINES, SEED_DOCUMENT };
