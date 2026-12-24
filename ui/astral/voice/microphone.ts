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
  });
  stream.getAudioTracks()[0].addEventListener("ended", () => signal.aborted || onLost());
  const context = new AudioContext();
  const close = () => {
    stream.getTracks().forEach((t) => t.stop());
    context.close();
  };
  if (signal.aborted) close();
  signal.throwIfAborted();
  signal.addEventListener("abort", close);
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
  // The screen would go off in the middle of a sentence.
  navigator.wakeLock?.request("screen").then((lock) => {
    if (signal.aborted) lock.release();
    else signal.addEventListener("abort", () => lock.release());
  }).catch(() => {});
  return analyser;
}
