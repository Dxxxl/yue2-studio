// Compatibility for conversions launched before structured progress was available.
// Uses real tqdm counters from the existing log endpoint; total chunk count is explicitly estimated.
export function voicePlan(sourceSeconds, referenceSeconds) {
  const source = Math.max(1, Math.floor(sourceSeconds * 44100 / 512));
  const window = Math.floor(44100 / 512) * 30 - Math.floor(Math.min(25, referenceSeconds) * 44100 / 512);
  return Math.max(1, Math.ceil(Math.max(0, source - window) / (window - 16)) + 1);
}

export function voiceEstimate(event) {
  const fraction = event?.total > 0 ? Math.min(1, Math.max(0, (event.completed || 0) / event.total)) : 0;
  const eta = event?.stage === "convert" && event.unit === "steps" && event.tps > 0 && event.total > 0
    ? Math.max(0, (event.total - (event.completed || 0)) / event.tps) + 5 : null;
  return { fraction, eta };
}

export function observedVoiceRate(samples, now, completed) {
  if (!samples.length || samples[samples.length - 1].completed !== completed) samples.push({ time: now, completed });
  while (samples.length > 2 && samples[1].time < now - 60) samples.shift();
  const first = samples[0], last = samples[samples.length - 1];
  return last.time - first.time >= 20 && last.completed > first.completed
    ? (last.completed - first.completed) / (last.time - first.time) : null;
}

function seconds(text) { return text.split(":").reduce((sum, n) => sum * 60 + Number(n), 0); }

export function voiceLogProgress(text, { steps, sourceSeconds, referenceSeconds }) {
  if (!steps || !(sourceSeconds > 0) || !(referenceSeconds > 0)) return null;
  const chunks = [];
  const pattern = /\d{1,3}%\|[^\r\n]*?\s(\d+)\/(\d+)\s+\[([\d:]+)[<\]]/g;
  for (const m of text.matchAll(pattern)) {
    const current = Number(m[1]), total = Number(m[2]); if (total !== steps) continue;
    if (!chunks.length || (current === 0 && chunks[chunks.length - 1].step > 0)) chunks.push({ step: 0, seconds: 0 });
    chunks[chunks.length - 1] = { step: current, seconds: seconds(m[3]) };
  }
  if (!chunks.length) return null;
  const count = Math.max(chunks.length, voicePlan(sourceSeconds, referenceSeconds));
  const latest = chunks[chunks.length - 1];
  const completed = (chunks.length - 1) * steps + latest.step;
  const elapsed = chunks.reduce((sum, c) => sum + c.seconds, 0);
  return { type: "stage", stage: "convert", status: "running", unit: "steps", estimated: true,
    ts: new Date().toISOString(), label: `转换音色 · 第 ${chunks.length}/约 ${count} 段，${latest.step}/${steps} 步`,
    completed, total: count * steps, tps: elapsed >= 2 && completed ? completed / elapsed : null, seconds: elapsed };
}
