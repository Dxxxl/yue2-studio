// Test the real view's recording -> upload -> profile flow without DOM or microphone permissions.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { File } from 'node:buffer';

class Element {
  constructor(tag, attrs = {}, ...children) {
    this.tag = tag; this.attrs = attrs; Object.assign(this, attrs); this.children = children.flat(Infinity).filter(x => x != null && x !== false);
    this.value = attrs.value ?? (tag === 'select' ? this.children.find(x => x.tag === 'option')?.value || '' : ''); this.style = {}; this.classList = { toggle() {} }; this.listeners = {};
    this.hidden = !!attrs.hidden; this.disabled = !!attrs.disabled;
  }
  addEventListener(k, fn) { this.listeners[k] = fn; }
  setAttribute(k, v) { this.attrs[k] = v; }
  append(...nodes) { this.children.push(...nodes); }
  get firstChild() { return this.children[0]; }
  get options() { return this.children.filter(x => x.tag === 'option'); }
  pause() {} play() { return Promise.resolve(); }
  querySelectorAll(tag) { return this.children.filter(x => x instanceof Element).flatMap(x => [...(x.tag === tag ? [x] : []), ...x.querySelectorAll(tag)]); }
}
const source = await readFile(new URL('../yue2_studio/static/views/voices.js', import.meta.url), 'utf8');
async function mount({ failUpload = false, failSave = false, delayedUpload = false, seconds = 12.5, profiles = [] } = {}) {
  const calls = { upload: [], profile: [], toast: [], revoked: [], convert: [] };
  let controllerOptions, resolveUpload;
  const capture = { supported: true, dispose() { calls.disposed = true; } };
  const context = createContext({ console, Date, Math, Number, location: { hash: '' }, URL: { createObjectURL: () => 'blob:recording', revokeObjectURL: u => calls.revoked.push(u) } });
  const api = {
    async upload(file) { calls.upload.push(file); if (failUpload) throw new Error('network down'); if (delayedUpload) await new Promise(r => { resolveUpload = r; }); return { upload_id: 'a'.repeat(32), seconds }; },
    async createVoice(body) { calls.profile.push(body); if (failSave) throw new Error('silent reference'); return { voice: { name: body.name } }; },
    async voices() { return { available: true, voices: profiles, reference_selection: true }; },
    async convertVoice(body) { calls.convert.push(body); return { job: { id: 'test-conversion' } }; },
  };
  const modules = {
    '../api.js': { api, songUrl: () => '' },
    '../ui.js': { h: (...args) => new Element(...args), fill: (el, ...nodes) => { el.children = nodes.flat(Infinity).filter(x => x != null && x !== false); }, fmt: { dur: s => String(s) },
      toast: m => calls.toast.push(m), toastError: e => calls.toast.push(e.message), confirmDialog: () => false },
    '../player.js': { playButton: () => new Element('button'), player: { pause() {} } },
    '../voice-recorder.js': { createVoiceCapture: options => { controllerOptions = options; return capture; } },
    '../voice-progress.js': { voicePlan: () => 1 },
  };
  const viewModule = new SourceTextModule(source, { context });
  await viewModule.link(spec => { const values = modules[spec]; return new SyntheticModule(Object.keys(values), function() { for (const [k, v] of Object.entries(values)) this.setExport(k, v); }, { context }); });
  await viewModule.evaluate();
  const el = new Element('main'), view = await viewModule.namespace.voicesView({ el });
  return { calls, el, view, conversionPanel: viewModule.namespace.conversionPanel, complete: async () => { controllerOptions.onState('processing', 12.5); await controllerOptions.onFile(new File(['audio'], 'recording.webm', { type: 'audio/webm' })); controllerOptions.onState('idle'); },
    release: () => resolveUpload?.() };
}
{
  const f = await mount(); await f.complete();
  assert.equal(f.calls.upload.length, 1); assert.equal(f.calls.profile.length, 1, 'Stop must save without another button click');
  assert.equal(f.calls.profile[0].start_s, 0); assert.equal(f.calls.profile[0].end_s, 12.5);
  assert.match(f.calls.profile[0].name, /我的清唱/);
  assert.equal(f.el.querySelectorAll('button').find(b => b.children.includes('保存音色')).disabled, true, 'Already saved take cannot be saved twice by accident');
  assert.equal(f.el.querySelectorAll('audio')[0].src, 'blob:recording'); f.view.unmount(); assert.ok(f.calls.disposed); assert.equal(f.calls.revoked.length, 1);
}
for (const flag of ['failUpload', 'failSave']) {
  const f = await mount({ [flag]: true }); await f.complete();
  assert.equal(f.el.querySelectorAll('a').find(a => a.children.includes('下载原始录音备份')).hidden, false);
  assert.equal(f.el.querySelectorAll('button').find(b => b.children.includes('重试上传并保存')).hidden, false);
  assert.ok(f.calls.toast.some(m => /network down|silent reference/.test(m))); f.view.unmount();
}
{
  const f = await mount({ seconds: 25.25 }); await f.complete();
  assert.equal(f.calls.profile[0].end_s, 25, 'Encoder padding cannot push reference beyond model limit'); f.view.unmount();
}
{
  const f = await mount({ delayedUpload: true }); const pending = f.complete(); await Promise.resolve(); f.view.unmount(); f.release(); await pending;
  assert.equal(f.calls.profile.length, 0, 'Leaving during upload must not create a profile later');
}
console.log('Voice view orchestration passed: automatic save, duration/name, duplicate prevention, preview/backup retention, retry UI, dispose during upload.');
{
  const f = await mount({ profiles: [{ id:'my-voice', name:'Reference', seconds:23.46, start_s:0, end_s:23.46, filename:'test.wav' }] });
  const panel = await f.conversionPanel({ id:'song', timing:{ audio_seconds:273.879 } }, { refreshStatus() {} }, { reference_seconds:10 });
  const reference = panel.querySelectorAll('select').find(x=>x.attrs['aria-label']==='换声使用的参考录音时长');
  assert.equal(reference.value,'10'); assert.equal(reference.options.length,3);
  const button = panel.querySelectorAll('button').find(x=>x.attrs.class==='primary');
  await button.onclick();
  assert.equal(f.calls.convert[0].reference_seconds,10); assert.equal(f.calls.convert[0].end_s,20);
  f.view.unmount();
}
console.log('Reference duration selector and preview request passed.');
