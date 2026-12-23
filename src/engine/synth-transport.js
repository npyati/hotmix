/**
 * Where a synth host's commands go (ENGINES.md). A transport has
 *
 *   post(commands)   send a list of commands, in order
 *   onmessage        set by the host; call it with what the synth sends
 *                    back: { ended: [ids] } or { refused: slot }
 *   dispose()        stop sounding and let go
 *   node             (optional) the AudioNode it plays through
 *   kind             (optional) 'worklet', or 'native' for a synth outside
 *                    the page (the iPhone app)
 *   frameOf(when)    (optional) the synth's sample frame for a context
 *                    time, when its clock isn't the context's
 */

/**
 * An AudioWorklet node running `processor` (default HOT MIX's own
 * 'hotmix-synth'), into `destination`. Any processor that speaks the
 * synth's commands plays here: one stereo output, no inputs.
 */
export function workletTransport(ctx, destination, processor = 'hotmix-synth') {
  const node = new AudioWorkletNode(ctx, processor, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });
  node.connect(destination);
  const transport = {
    kind: 'worklet',
    processor,
    node,
    onmessage: null,
    post(commands) { node.port.postMessage(commands); },
    dispose() {
      try { node.disconnect(); } catch (e) { /* already */ }
    },
  };
  node.port.onmessage = (e) => transport.onmessage?.(e.data);
  return transport;
}
