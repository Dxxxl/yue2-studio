import { api, songUrl } from "../api.js";
import { h, fill, fmt, toast, toastError, confirmDialog } from "../ui.js";
import { playButton, player } from "../player.js";
import { createVoiceCapture } from "../voice-recorder.js";
import { voicePlan } from "../voice-progress.js";

const field = (label, control) => h("label", { class: "field" }, h("span", { class: "lbl" }, label), control);
const number = (value, min, max, step = 0.1) => h("input", { type: "number", value, min, max, step });
const audioPlayer = (src) => h("audio", { controls: true, preload: "none", src, style: "width:100%" });

export async function voicesView({ el }) {
  const name = h("input", { maxlength: 80, placeholder: "例如：我的自然男声" });
  const file = h("input", { type: "file", accept: "audio/*,.flac,.m4a,.wav,.mp3,.ogg,.webm,.mp4" });
  const start = number(0, 0, 3600), end = number(15, 2, 3600);
  const preview = h("audio", { controls: true, style: "width:100%", hidden: true, "aria-label": "当前参考录音试听" });
  const uploadHint = h("p", { class: "hint", role: "status" });
  const list = h("div", { class: "stack" }), status = h("div", { class: "hint" });
  const timer = h("span", { class: "num", "aria-label": "已录制时长" }, "0.0 / 25 秒");
  const meter = h("div", { class: "meter", "aria-hidden": true }, h("i"));
  const recordHint = h("p", { class: "hint", role: "status" }, "清唱或说话 10～20 秒。点击停止后自动保存为音色，最长 25 秒后自动停止并保存。建议戴耳机，避免录入伴奏。首次使用需要允许麦克风访问。");
  const record = h("button", { type: "button", class: "primary", "aria-pressed": "false" }, "🎙 开始录音");
  const cancel = h("button", { type: "button", hidden: true, onclick: () => { capture.stop(true); recordHint.textContent = "已取消本次录音，可以重新录制。"; } }, "取消本次录音");
  const backup = h("a", { class: "btn sm", hidden: true, download: "参考录音.webm" }, "下载原始录音备份");
  const retry = h("button", { type: "button", hidden: true, onclick: () => { if (lastFile) ingest(lastFile, lastAuto); } }, "重试上传并保存");
  let upload = null, busy = false, objectUrl = null, disposed = false, saved = false;
  let lastFile = null, lastAuto = false, autoName = "";
  let phase = "idle";
  const capture = createVoiceCapture({
    onFile: selected => ingest(selected, true),
    onError: message => { if (!disposed) { recordHint.textContent = message; toast(message, "err"); } },
    onLevel: value => { meter.firstChild.style.width = `${value * 100}%`; },
    onState: (state, seconds) => {
      phase = state;
      if (state === "requesting" || seconds > 0) timer.textContent = `${Math.min(25, seconds).toFixed(1)} / 25 秒`;
      if (state === "requesting") recordHint.textContent = "等待麦克风权限，请允许浏览器使用麦克风。";
      if (state === "recording") recordHint.textContent = "正在录音…清唱或说话即可，停止后会自动保存。";
      if (state === "processing") recordHint.textContent = "正在结束录音并保存，麦克风已关闭…";
      sync();
    },
  });
  function sync() {
    const active = phase !== "idle", blocked = busy || active;
    file.disabled = blocked; name.disabled = busy; start.disabled = end.disabled = blocked;
    save.disabled = !upload || blocked || saved; cutPreview.disabled = !objectUrl || blocked;
    retry.disabled = blocked;
    record.disabled = !capture.supported || busy || phase === "requesting" || phase === "processing";
    record.textContent = phase === "recording" ? "■ 停止并保存音色" : phase === "requesting" ? "等待麦克风…" : phase === "processing" ? "正在保存…" : lastAuto ? "🎙 再录一个音色" : "🎙 开始录音";
    record.setAttribute("aria-pressed", String(phase === "recording"));
    record.classList.toggle("recording", phase === "recording");
    cancel.hidden = !["requesting", "recording"].includes(phase);
  }
  record.addEventListener("click", () => {
    if (phase === "recording") { capture.stop(); return; }
    if (busy || phase !== "idle") return;
    el.querySelectorAll("audio").forEach(audio => audio.pause()); player.pause();
    capture.start();
  });
  file.onchange = () => { const selected = file.files[0]; if (selected && !busy && phase === "idle") ingest(selected, false); file.value = ""; };
  async function persistProfile() {
    const s = Number(start.value), e = Number(end.value);
    if (!upload || !Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e > upload.seconds + .001 || e - s < 2 || e - s > 25) throw new Error("请选择录音内 2～25 秒的片段，建议 10～20 秒。");
    if (!name.value.trim()) throw new Error("请填写音色名称");
    const result = await api.createVoice({ name: name.value.trim(), upload_id: upload.upload_id, start_s: s, end_s: e });
    saved = true;
    if (disposed) return;
    uploadHint.textContent = `“${result.voice.name}”已保存 · 44.1 kHz 单声道 FLAC，可在歌曲详情中选择。`;
    recordHint.textContent = "录音已保存为音色。可以在右侧试听，也可以再录一个说话或清唱版本。";
    toast("音色已保存，打开歌曲即可使用", "ok");
    try { await refresh(); } catch (e) { toastError(e); }
  }
  async function ingest(selected, autoSave) {
    if (busy || disposed) return;
    busy = true; saved = false; upload = null; lastFile = selected; lastAuto = autoSave; retry.hidden = true;
    preview.pause(); if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(selected); preview.src = objectUrl; preview.hidden = false;
    backup.href = objectUrl; backup.download = selected.name; backup.hidden = false;
    if (autoSave && (!name.value.trim() || name.value === autoName)) {
      autoName = "我的清唱 · " + new Date().toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
      name.value = autoName;
    } else if (!name.value.trim()) name.value = selected.name.replace(/\.[^.]+$/, "").slice(0, 80);
    sync();
    try {
      uploadHint.textContent = "正在上传并读取录音…";
      const result = await api.upload(selected); if (disposed) return;
      upload = result; start.value = 0;
      // Keep the full microphone take (capped to the model's 25 s reference limit).
      end.value = Math.min(autoSave ? 25 : 20, result.seconds).toFixed(3);
      uploadHint.textContent = `录音长度 ${fmt.dur(result.seconds)}，请选择 2～25 秒，建议 10～20 秒。`;
      if (autoSave) { uploadHint.textContent = "正在转换为参考音频并保存音色…"; await persistProfile(); }
    } catch (e) {
      if (disposed) return;
      toastError(e); retry.hidden = false; retry.textContent = autoSave ? "重试上传并保存" : "重试上传";
      uploadHint.textContent = `未保存：${e.message}。当前录音仍可试听、下载或重试；没有可用声音时请重录。`;
      recordHint.textContent = "保存未完成，录音仍保留在当前页面。";
    } finally { busy = false; if (!disposed) sync(); }
  }
  const cutPreview = h("button", { type: "button", disabled: true, onclick: () => {
    if (!preview.src) return;
    preview.currentTime = Number(start.value); preview.play().catch(toastError);
  } }, "试听裁剪区间");
  preview.ontimeupdate = () => { if (preview.currentTime >= Number(end.value)) preview.pause(); };
  const save = h("button", { type: "button", class: "primary", disabled: true, onclick: async () => {
    if (!upload || busy || phase !== "idle" || saved) return;
    busy = true; sync();
    try { await persistProfile(); } catch (e) { if (!disposed) toastError(e); }
    finally { busy = false; if (!disposed) sync(); }
  } }, "保存音色");
  for (const input of [name, start, end]) input.addEventListener("input", () => { saved = false; sync(); });
  async function refresh() {
    const result = await api.voices(); if (disposed) return;
    status.textContent = result.available ? "歌声转换模型已就绪 · 录音和转换均在本机处理" : "换声暂不可用：" + result.reasons.join("；");
    list.querySelectorAll("audio").forEach(audio => audio.pause());
    fill(list, result.voices.length ? result.voices.map(v => h("section", { class: "panel stack" },
      h("div", { class: "row" }, h("h3", {}, v.name), h("span", { class: "hint" }, `${v.seconds.toFixed(1)} 秒`),
        h("span", { class: "spacer" }), h("button", { class: "danger sm", onclick: async () => {
          if (!confirmDialog(`删除音色“${v.name}”？已经完成的歌曲会保留。`)) return;
          try { await api.removeVoice(v.id); await refresh(); } catch (e) { toastError(e); }
        } }, "删除音色")), audioPlayer(`/api/voices/${v.id}/reference.flac`),
      h("div", {}, h("a", { class: "btn sm", href: `/api/voices/${v.id}/reference.flac`, download: `${v.name}.flac` }, "下载音色 FLAC")),
      h("p", { class: "hint" }, `参考片段 ${v.start_s.toFixed(1)}～${v.end_s.toFixed(1)} 秒 · ${v.filename}`)))
      : h("p", { class: "empty" }, "还没有音色。可以直接录制，或上传一段自己的录音。"));
  }
  fill(el, h("div", { class: "view-head" }, h("h1", {}, "我的音色")),
    h("p", {}, "保存一段自己的说话或清唱录音，再让已生成的歌曲使用你的音色演唱。"), status,
    h("div", { class: "cols" }, h("section", { class: "panel stack" }, h("h2", {}, "添加音色"),
      h("p", { class: "hint" }, "选择单人、无伴奏、无混响的干净录音。可分别保存说话与清唱两个版本，比较哪种更像你。"),
      field("音色名称（直接录制时可自动命名）", name),
      h("div", { class: "panel stack", style: "gap:8px" }, h("div", { class: "row between" }, h("h3", {}, "麦克风录制"), timer), meter,
        h("div", { class: "row" }, record, cancel), recordHint),
      field("或上传参考录音", file), uploadHint, preview, h("div", { class: "row" }, backup, retry),
      h("div", { class: "grid2" }, field("开始时间（秒）", start), field("结束时间（秒）", end)),
      h("div", { class: "row" }, cutPreview, save)),
      h("section", { class: "stack" }, h("h2", {}, "已保存的音色"), list,
        h("a", { class: "btn", href: "#/library" }, "去音乐库选择歌曲"))));
  if (!capture.supported) recordHint.textContent = "当前浏览器不支持直接录音，请使用支持麦克风的 Safari/Chrome，并通过 localhost 或 HTTPS 访问。也可以继续上传音频文件。";
  sync();
  // Return cleanup immediately: a slow profile-list request must not delay recorder teardown on navigation.
  refresh().catch(e => { if (!disposed) toastError(e); });
  return { unmount: () => { disposed = true; capture.dispose(); el.querySelectorAll("audio").forEach(audio => audio.pause()); if (objectUrl) URL.revokeObjectURL(objectUrl); } };
}

export async function conversionPanel(job, app, defaults = {}) {
  const panel = h("section", { class: "panel stack" }, h("h3", {}, "使用我的音色演唱"));
  let result;
  try { result = await api.voices(); } catch (e) { panel.append(h("p", {}, e.message)); return panel; }
  if (!result.available) panel.append(h("p", { class: "warnbox" }, "暂不可用：", result.reasons.join("；")));
  if (!result.voices.length) {
    panel.append(h("p", {}, "先保存一段你的参考录音，然后回到这里转换歌曲。"), h("a", { class: "btn", href: "#/voices" }, "添加我的音色"));
    return panel;
  }
  const voice = h("select", {}, result.voices.map(v => h("option", { value: v.id }, v.name)));
  if (result.voices.some(v => v.id === defaults.voice_id)) voice.value = defaults.voice_id;
  const duration = job.timing?.audio_seconds || 30;
  const start = number(defaults.start_s || 0, 0, duration);
  const end = number(defaults.end_s ?? Math.min(duration, 20), 2, duration);
  const quality = h("select", {}, h("option", { value: "standard" }, "标准 · 30 步"), h("option", { value: "high" }, "精细 · 50 步"));
  quality.value = defaults.quality || "standard";
  const reference = h("select", { "aria-label": "换声使用的参考录音时长", disabled: !result.reference_selection });
  const planHint = h("p", { class: "hint" });
  function referenceOptions() {
    const profile = result.voices.find(v => v.id === voice.value), previous = reference.value || String(defaults.reference_seconds || 0);
    fill(reference, h("option", { value: "0" }, `完整录音 · ${profile.seconds.toFixed(1)} 秒`),
      [10, 15].filter(s => result.reference_selection && s < profile.seconds).map(s => h("option", { value: String(s) }, `前 ${s} 秒`)));
    reference.value = [...reference.options].some(o => o.value === previous) ? previous : "0";
    updatePlan();
  }
  function updatePlan() {
    const profile = result.voices.find(v => v.id === voice.value);
    const seconds = Math.min(Number(reference.value) || 25, profile.seconds);
    const chunks = voicePlan(duration, seconds);
    planHint.textContent = `整首 ${fmt.dur(duration)}；使用 ${seconds.toFixed(1)} 秒参考，预计约 ${chunks} 个换声分段。参考越长，留给歌曲的上下文越少。可对比前 10～15 秒的干净录音；请确保开头有清晰人声。`;
    const length = Number(end.value) - Number(start.value);
    test.textContent = length > 0 ? `转换选中片段（${fmt.dur(length)}）` : "转换片段试听";
  }
  voice.addEventListener("change", referenceOptions); reference.addEventListener("change", updatePlan);
  start.addEventListener("input", updatePlan); end.addEventListener("input", updatePlan);
  const vocal = number(defaults.vocal_db || 0, -12, 6, 1), backing = number(defaults.backing_db || 0, -12, 6, 1);
  const submit = async (preview) => {
    test.disabled = full.disabled = true;
    try {
      const { job: converted } = await api.convertVoice({ parent_id: job.id, voice_id: voice.value,
        start_s: preview ? Number(start.value) : 0, end_s: preview ? Number(end.value) : null,
        quality: quality.value, reference_seconds: Number(reference.value) || null,
        vocal_db: Number(vocal.value), backing_db: Number(backing.value) });
      toast(preview ? "试听已加入队列" : "整首转换已加入队列", "ok");
      app.refreshStatus(); location.hash = "#/queue";
    } catch (e) { toastError(e); test.disabled = full.disabled = !result.available; }
  };
  const test = h("button", { class: "primary", disabled: !result.available, onclick: () => submit(true) }, "转换片段试听");
  const full = h("button", { disabled: !result.available, onclick: () => submit(false) }, `转换整首歌曲（${fmt.dur(duration)}）`);
  referenceOptions();
  panel.append(h("p", { class: "hint" }, "先选一段有清楚独唱的副歌试听。转换保留原曲旋律与节奏，原版仍会保留。"),
    h("div", { class: "grid2" }, field("选择音色", voice), field("转换质量", quality)),
    field("换声使用的参考录音时长", reference), planHint,
    h("div", { class: "grid2" }, field("试听开始（秒）", start), field("试听结束（秒）", end)),
    h("details", {}, h("summary", {}, "混音音量"), h("div", { class: "grid2" }, field("人声增益（dB）", vocal), field("伴奏增益（dB）", backing))),
    h("div", { class: "row" }, test, full, h("a", { href: "#/voices" }, "管理音色")));
  return panel;
}

export async function voiceResultView({ el, job, app }) {
  const p = job.params;
  const parent = await api.job(job.parent_id).then(r => r.job).catch(() => null);
  fill(el, h("div", { class: "view-head" }, h("h1", {}, job.title || "音色转换"),
    h("span", { class: "tag" }, p.end_s != null ? "片段试听" : "整首转换"),
    h("a", { class: "btn", href: "#/library" }, "返回音乐库")),
    h("p", {}, `音色：${p.voice_name} · ${p.steps} 步` + (p.end_s != null ? ` · 原曲 ${p.start_s}～${p.end_s} 秒` : "")),
    p.reference_seconds_used ? h("p", { class: "hint" }, `本次使用参考录音的前 ${p.reference_seconds_used.toFixed(1)} 秒。`) : null,
    parent ? h("a", { href: `#/song/${parent.id}` }, "打开原歌曲") : h("p", { class: "hint" }, "原歌曲已删除，当前转换结果仍可播放。"),
    job.status !== "done" ? h("p", { class: "errbox" }, job.error || "任务未完成") :
      h("section", { class: "panel stack" }, h("h2", {}, "试听对比"), playButton(job, { label: true }),
        field("换声歌曲", audioPlayer(songUrl(job.id, "audio.flac"))),
        field("相同区间的原歌曲", audioPlayer(songUrl(job.id, "voice/original"))),
        field("转换后的人声", audioPlayer(songUrl(job.id, "voice/converted"))),
        field("伴奏", audioPlayer(songUrl(job.id, "voice/backing"))),
        h("div", { class: "row" }, h("a", { class: "btn", href: songUrl(job.id, "audio.flac"), download: true }, "下载 FLAC"),
          h("a", { class: "btn", href: songUrl(job.id, "audio.mp3"), download: true }, "下载 MP3"),
          h("a", { class: "btn", href: songUrl(job.id, "voice/converted"), download: "人声.wav" }, "下载人声"))),
    h("p", { class: "hint" }, `转换耗时：${fmt.secs(job.timing?.e2e)} · 输出时长：${fmt.dur(job.timing?.audio_seconds)}`),
    h("a", { href: songUrl(job.id, "voice/log"), target: "_blank" }, "查看任务日志"),
    parent ? await conversionPanel(parent, app, p) : null);
  return {};
}
