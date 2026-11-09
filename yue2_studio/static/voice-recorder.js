// Capture only. Encoding/storage use the same local upload/profile API as file uploads.
// A platform parameter lets lifecycle tests run without opening a real microphone.
export const MAX_VOICE_RECORDING_SECONDS = 25;
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"];

export function createVoiceCapture({ onFile, onState = () => {}, onError = () => {}, onLevel = () => {}, platform = globalThis }) {
  const supported = !!(platform.navigator?.mediaDevices?.getUserMedia && platform.MediaRecorder);
  let phase = "idle", session = null, generation = 0, closed = false;
  const publish = (value, seconds = 0) => { phase = value; if (!closed) onState(value, seconds); };
  const stopTracks = stream => stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
  function cleanup(s) {
    if (!s || s.cleaned) return;
    s.cleaned = true;
    platform.clearInterval(s.timer); platform.cancelAnimationFrame?.(s.frame);
    if (s.context) s.context.close().catch(() => {});
    stopTracks(s.stream); if (!closed) onLevel(0);
  }
  function errorMessage(error) {
    if (error?.name === "NotAllowedError" || error?.name === "SecurityError") return "麦克风访问未获允许，请在浏览器或 macOS 中允许麦克风，再重试；也可以上传录音文件。";
    if (error?.name === "NotFoundError") return "未找到麦克风，请连接麦克风或选择上传录音。";
    if (error?.name === "NotReadableError") return "麦克风无法使用，可能正被其他应用占用。请关闭占用后重试。";
    return "录音失败：" + (error?.message || "无法读取麦克风");
  }
  async function start() {
    if (closed || phase !== "idle" || !supported) return;
    const token = ++generation;
    publish("requesting");
    let stream, s;
    try {
      stream = await platform.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (closed || token !== generation) { stopTracks(stream); return; }
      const mime = TYPES.find(type => platform.MediaRecorder.isTypeSupported?.(type)) || "";
      const recorder = new platform.MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      s = { stream, recorder, chunks: [], started: platform.performance.now(), keep: true, stopping: false };
      session = s;
      recorder.ondataavailable = e => { if (e.data?.size) s.chunks.push(e.data); };
      recorder.onerror = e => { if (!closed && session === s) { onError(errorMessage(e.error)); stop(true); } };
      recorder.onstop = async () => {
        cleanup(s);
        if (session === s) session = null;
        if (closed || token !== generation || !s.keep) { if (!closed && token === generation) publish("idle"); return; }
        if (((s.stoppedAt ?? platform.performance.now()) - s.started) / 1000 < 2) { publish("idle"); onError("录音不足 2 秒，请重新录制，建议清唱或说话 10～20 秒。"); return; }
        const type = recorder.mimeType || mime || "audio/webm";
        const ext = /mp4|m4a/i.test(type) ? "m4a" : /ogg/i.test(type) ? "ogg" : "webm";
        const blob = new platform.Blob(s.chunks, { type });
        if (!blob.size) { publish("idle"); onError("没有录到声音，请检查麦克风后重录。"); return; }
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const file = new platform.File([blob], `voice-${stamp}.${ext}`, { type });
        publish("processing");
        try { await onFile(file); }
        catch (e) { if (!closed) onError(e.message || "录音保存失败"); }
        finally { if (!closed && token === generation) publish("idle"); }
      };
      recorder.start(200); publish("recording");
      stream.getTracks().forEach(track => { track.onended = () => { if (!closed && session === s && !s.stopping) { onError("麦克风已断开，本次录音未保存，请重新录制。"); stop(true); } }; });
      s.timer = platform.setInterval(() => {
        if (session !== s || s.stopping) return;
        const seconds = (platform.performance.now() - s.started) / 1000;
        publish("recording", seconds);
        if (seconds >= MAX_VOICE_RECORDING_SECONDS) stop();
      }, 100);
      try {
        const Context = platform.AudioContext || platform.webkitAudioContext;
        if (Context) {
          s.context = new Context();
          const analyser = s.context.createAnalyser(); analyser.fftSize = 1024;
          s.context.createMediaStreamSource(stream).connect(analyser);
          const data = new Uint8Array(analyser.fftSize);
          const draw = () => {
            if (closed || session !== s || s.stopping) return;
            analyser.getByteTimeDomainData(data);
            let sum = 0; for (const v of data) sum += ((v - 128) / 128) ** 2;
            onLevel(Math.min(1, Math.sqrt(sum / data.length) * 3));
            s.frame = platform.requestAnimationFrame(draw);
          }; draw();
        }
      } catch { /* The optional level meter must not prevent recording. */ }
    } catch (e) {
      cleanup(s); stopTracks(stream);
      if (session === s) session = null;
      if (!closed && token === generation) { publish("idle"); onError(errorMessage(e)); }
    }
  }
  function stop(discard = false) {
    if (phase === "requesting") { generation++; publish("idle"); return; }
    const s = session; if (!s || s.stopping) return;
    s.keep = !discard; s.stopping = true; s.stoppedAt = platform.performance.now();
    publish("processing", (s.stoppedAt - s.started) / 1000);
    cleanup(s); // Release the microphone immediately, even if encoder finalization is slow.
    try { if (s.recorder.state !== "inactive") s.recorder.stop(); else publish("idle"); }
    catch (e) { session = null; if (!closed) { publish("idle"); onError(errorMessage(e)); } }
  }
  return { supported, start, stop,
    dispose() { closed = true; generation++; stop(true); cleanup(session); session = null; },
    get phase() { return phase; } };
}
