/** The browser, or whoever uses it, has not let the microphone be opened. Anything that fails after that is not a no. */
export class Refused extends Error {}

/**
 * Opens the microphone until the signal says so. It gives pieces of 20 ms at 16 kHz. `onLost` is for when it goes away by
 * itself, like the one of some headphones that are taken off: nothing else would say it.
 */
export async function openMicrophone(
  onPiece: (piece: Float32Array) => void,
  signal: AbortSignal,
  onLost: () => void = () => {},
): Promise<AnalyserNode> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  }).catch((cause) => {
    throw new Refused("no microphone", { cause });
  });
  let context: AudioContext | undefined, lock: WakeLockSentinel | undefined, closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    stream.getTracks().forEach((t) => t.stop());
    context?.close().catch(() => {});
    lock?.release().catch(() => {});
  };
  signal.addEventListener("abort", close);
  try {
    signal.throwIfAborted();
    stream.getAudioTracks()[0].addEventListener("ended", () => signal.aborted || onLost());
    context = new AudioContext();
    await context.audioWorklet.addModule("/voice-worklet.js");
    signal.throwIfAborted();
    const source = context.createMediaStreamSource(stream);
    const pieces = new AudioWorkletNode(context, "microphone");
    pieces.port.onmessage = ({ data }) => signal.aborted || onPiece(data);
    // It writes nothing there, but what goes nowhere does not run in every browser.
    source.connect(pieces).connect(context.destination);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    // The screen would go off in the middle of a sentence. The browser takes this away whenever the page is hidden, as
    // when changing to another app on a phone, so it is asked for again each time the page comes back.
    const held = () => !!lock && !lock.released;
    const awake = () => {
      if (closed || document.visibilityState !== "visible" || held()) return;
      navigator.wakeLock?.request("screen").then((got) => {
        // One that nobody would give back keeps the screen on after the conversation is over.
        if (closed || held()) return void got.release().catch(() => {});
        lock = got;
      }).catch(() => {});
    };
    awake();
    document.addEventListener("visibilitychange", awake, { signal });
    return analyser;
  } catch (error) {
    // The permission was given, so it is open: it stayed like that, with its light on, when the rest could not be loaded.
    close();
    throw error;
  }
}
