// Lifecycle tests with fake devices; never requests access to a real microphone.
// node --experimental-vm-modules tests/check_voice_recorder.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SourceTextModule } from 'node:vm';
import { Blob, File } from 'node:buffer';

const root = new URL('../yue2_studio/static/', import.meta.url);
for (const name of ['voice-recorder.js', 'views/voices.js']) new SourceTextModule(await readFile(new URL(name, root), 'utf8'));
const module = new SourceTextModule(await readFile(new URL('voice-recorder.js', root), 'utf8'));
await module.link(() => { throw new Error('Capture must be independent of UI or network'); });
await module.evaluate();
const make = module.namespace.createVoiceCapture;
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function fixture({ mime = 'audio/webm;codecs=opus', permission, brokenConstructor = false, failSave = false, delayedSave = false } = {}) {
  let now = 0, releaseSave;
  const intervals = new Map(), files = [], phases = [], errors = [], encoders = [];
  const track = { stopped: 0, stop() { this.stopped++; } }, stream = { getTracks: () => [track] };
  class Recorder {
    static isTypeSupported(type) { return type === mime; }
    constructor() { if (brokenConstructor) throw new Error('encoder unavailable'); this.state = 'inactive'; this.mimeType = mime; encoders.push(this); }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      Promise.resolve().then(() => {
        this.ondataavailable?.({ data: new Blob(['encoded microphone samples'], { type: mime }) });
        this.onstop?.();
      });
    }
  }
  const platform = { navigator: { mediaDevices: { getUserMedia: () => permission ? permission(stream) : Promise.resolve(stream) } },
    MediaRecorder: Recorder, Blob, File, performance: { now: () => now },
    setInterval(fn) { const key = Symbol(); intervals.set(key, fn); return key; }, clearInterval(key) { intervals.delete(key); } };
  const capture = make({ platform, onState: p => phases.push(p), onError: e => errors.push(e), onFile: async file => {
    files.push(file); if (failSave) throw new Error('upload failed');
    if (delayedSave) await new Promise(resolve => { releaseSave = resolve; });
  } });
  return { capture, files, phases, errors, track, encoders, intervals,
    advance(ms) { now += ms; for (const fn of [...intervals.values()]) fn(); }, release: () => releaseSave?.() };
}
for (const [mime, ext] of [['audio/webm;codecs=opus', 'webm'], ['audio/mp4', 'm4a'], ['audio/ogg;codecs=opus', 'ogg']]) {
  const f = fixture({ mime }); await f.capture.start(); f.advance(12000); f.capture.stop(); await flush();
  assert.equal(f.files.length, 1); assert.ok(f.files[0].name.endsWith('.' + ext)); assert.equal(f.files[0].type, mime);
  assert.equal(f.capture.phase, 'idle'); assert.equal(f.track.stopped, 1); assert.equal(f.intervals.size, 0);
}
{
  const f = fixture(); await f.capture.start(); f.advance(25000); await flush();
  assert.equal(f.files.length, 1, '25 seconds must auto-stop and hand off exactly one file'); assert.equal(f.track.stopped, 1);
}
{
  const f = fixture(); await f.capture.start(); f.advance(800); f.capture.stop(); await flush();
  assert.equal(f.files.length, 0); assert.match(f.errors[0], /不足 2 秒/); assert.equal(f.track.stopped, 1);
}
for (const action of ['cancel', 'dispose']) {
  const f = fixture(); await f.capture.start(); f.advance(5000);
  if (action === 'cancel') f.capture.stop(true); else f.capture.dispose(); await flush();
  assert.equal(f.files.length, 0, action + ' must never auto-save'); assert.equal(f.track.stopped, 1); assert.equal(f.intervals.size, 0);
}
{
  let grant; const f = fixture({ permission: stream => new Promise(resolve => { grant = () => resolve(stream); }) });
  const pending = f.capture.start(); f.capture.dispose(); grant(); await pending; await flush();
  assert.equal(f.track.stopped, 1, 'late permission resolution must release microphone'); assert.equal(f.files.length, 0);
}
{
  const f = fixture({ permission: () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })) });
  await f.capture.start(); assert.equal(f.capture.phase, 'idle'); assert.match(f.errors[0], /未获允许/);
}
{
  const f = fixture({ brokenConstructor: true }); await f.capture.start();
  assert.equal(f.track.stopped, 1); assert.equal(f.capture.phase, 'idle'); assert.match(f.errors[0], /encoder/);
}
{
  const f = fixture({ failSave: true }); await f.capture.start(); f.advance(6000); f.capture.stop(); await flush();
  assert.equal(f.files.length, 1); assert.equal(f.capture.phase, 'idle'); assert.match(f.errors[0], /upload failed/); assert.equal(f.track.stopped, 1);
}
{
  const f = fixture({ delayedSave: true }); await f.capture.start(); f.advance(6000); f.capture.stop(); await flush();
  assert.equal(f.capture.phase, 'processing'); await f.capture.start(); assert.equal(f.encoders.length, 1);
  f.release(); await flush(); assert.equal(f.capture.phase, 'idle');
}
{
  const f = fixture(); await f.capture.start(); f.advance(5000); f.track.onended(); await flush();
  assert.equal(f.files.length, 0); assert.equal(f.track.stopped, 1); assert.match(f.errors[0], /断开/);
}
assert.equal(make({ platform: {}, onFile() {} }).supported, false);
console.log('Voice recorder lifecycle checks passed: 3 encodings, auto-stop, minimum length, cancel, dispose, late permission, denied permission, constructor failure, upload failure, overlapping start and device disconnect.');
