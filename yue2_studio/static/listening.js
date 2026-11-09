import { api, songUrl } from "./api.js";
import { fill, h, jobTitle, toast, toastError } from "./ui.js";
import { player } from "./player.js";

const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** A bounded waveform from the server; HTML audio streams independently of waveform data. */
export function regionPlayer(job, { label = "片段试听", onRange = () => {}, onPlay = () => {} } = {}) {
  let wave = null, revision = 0, regions = [], disposed = false, frame = 0, loadedNotes = false;
  let start = 0, end = 0, pointer = null, duration = 0, saving = false, editing = null;
  const audio = h("audio", { preload: "metadata", src: songUrl(job.id, "audio.flac") });
  const canvas = h("canvas", { class: "waveform", height: 120, "aria-label": `${label}波形，拖动选择片段；也可使用下方时间输入`, role: "img" });
  const status = h("span", { class: "hint", role: "status" }, "读取波形…");
  const begin = h("input", { type: "number", min: 0, step: 0.1, value: 0, "aria-label": `${label}开始秒数` });
  const finish = h("input", { type: "number", min: 0.1, step: 0.1, value: 30, "aria-label": `${label}结束秒数` });
  const loop = h("input", { type: "checkbox", checked: true });
  const seek = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: 0, "aria-label": `${label}播放位置`, oninput: () => { audio.currentTime = Number(seek.value); draw(); } });
  const position = h("span", { class: "num" }, "0:00.0");
  const play = h("button", { type: "button", class: "sm", disabled: true, onclick: () => audio.paused ? startPlayback() : audio.pause() }, "播放片段");
  const markers = h("div", { class: "stack listening-markers" });
  const name = h("input", { type: "text", maxLength: 80, placeholder: "片段名称，例如：第一次副歌", "aria-label": `${label}片段名称` });
  const note = h("textarea", { rows: 2, maxLength: 2000, placeholder: "这段哪里好，哪里需要改？", "aria-label": `${label}听评备注` });
  const save = h("button", { type: "button", class: "sm", disabled: true, onclick: async () => {
    const r = range(); if (!r) return;
    if (!name.value.trim()) return toast("请填写片段名称", "info");
    if (regions.length >= 200 && editing === null) return toast("每首歌最多保存 200 个片段", "info");
    const next = regions.slice(), index = editing ?? next.length;
    next[index] = { ...r, name: name.value.trim(), note: note.value.trim() };
    if (await persist(next)) { editing = index; save.textContent = "更新片段与听评"; }
  } }, "保存片段与听评");
  const el = h("section", { class: "panel stack listening-player" },
    h("div", { class: "row between" }, h("h3", {}, label), status), h("a", { href: `#/song/${job.id}` }, jobTitle(job)),
    canvas, h("p", { class: "hint" }, "拖动波形选片段；单击定位。标记由你试听后命名，不会自动猜测主歌或副歌。"),
    h("div", { class: "row listening-times" }, h("label", { class: "field" }, "开始 / 秒", begin), h("label", { class: "field" }, "结束 / 秒", finish),
      h("label", { class: "check" }, loop, "循环片段"), play),
    h("div", { class: "row" }, seek, position), audio,
    h("details", {}, h("summary", {}, "片段标记与听评"), h("div", { class: "stack" }, name, note, h("div", { class: "row" }, save,
      h("button", { type: "button", class: "sm", onclick: () => { editing = null; name.value = ""; note.value = ""; save.textContent = "保存片段与听评"; } }, "新标记")), markers)));

  function range(quiet = false) {
    const s = Number(begin.value), e = Number(finish.value);
    if (!begin.value || !finish.value || !Number.isFinite(s) || !Number.isFinite(e) || !(s >= 0 && e > s && e <= duration + .001)) {
      if (!quiet) toast(`片段时间应在 0 到 ${duration.toFixed(1)} 秒之间，结束晚于开始`, "err");
      return null;
    }
    return { start: s, end: e };
  }
  function setRange(s, e) {
    start = s; end = e; begin.value = s.toFixed(3); finish.value = e.toFixed(3);
    draw(); onRange();
  }
  function changed() { const r = range(true); if (r) { start = r.start; end = r.end; draw(); onRange(); } }
  begin.addEventListener("input", changed); finish.addEventListener("input", changed);
  function draw() {
    if (disposed || !wave) return;
    const rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const width = Math.max(100, rect.width || 600), height = 120;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== height * dpr) { canvas.width = Math.round(width * dpr); canvas.height = height * dpr; }
    const ctx = canvas.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#dca74d33"; ctx.fillRect(start / duration * width, 0, (end - start) / duration * width, height);
    ctx.strokeStyle = "#b88736"; ctx.lineWidth = 1;
    ctx.beginPath();
    wave.peaks.forEach((v, i) => { const x = i / wave.peaks.length * width, y = Math.min(v, 1) * 53; ctx.moveTo(x, 60 - y); ctx.lineTo(x, 60 + y); }); ctx.stroke();
    for (const r of regions) { ctx.fillStyle = "#40bdbb"; ctx.fillRect(r.start / duration * width, 0, 2, 12); }
    ctx.fillStyle = "#e65959"; ctx.fillRect(audio.currentTime / duration * width, 0, 2, height);
    position.textContent = `${clock(audio.currentTime)} / ${clock(duration)}`; seek.value = audio.currentTime;
  }
  const resize = new ResizeObserver(draw); resize.observe(canvas);
  function tick() {
    if (disposed || audio.paused) { frame = 0; return; }
    if (audio.currentTime >= end || audio.currentTime < start - .15) {
      if (loop.checked) audio.currentTime = start;
      else { audio.pause(); audio.currentTime = start; }
    }
    draw(); if (!audio.paused) frame = requestAnimationFrame(tick); else frame = 0;
  }
  audio.addEventListener("play", () => { play.textContent = "暂停"; player.pause(); onPlay(); if (!frame) frame = requestAnimationFrame(tick); });
  audio.addEventListener("pause", () => { play.textContent = "播放片段"; cancelAnimationFrame(frame); frame = 0; draw(); });
  audio.addEventListener("seeked", draw);
  audio.addEventListener("ended", () => { if (loop.checked) startPlayback(); });
  audio.addEventListener("error", () => { status.textContent = "音频加载失败，请刷新后重试"; });
  const offGlobal = player.on(s => { if (s.playing) audio.pause(); });
  const timeAt = e => Math.max(0, Math.min(duration, (e.clientX - canvas.getBoundingClientRect().left) / canvas.getBoundingClientRect().width * duration));
  canvas.addEventListener("pointerdown", e => { if (!wave) return; audio.pause(); pointer = timeAt(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", e => { if (pointer === null) return; const t = timeAt(e); if (Math.abs(t - pointer) >= .15) setRange(Math.min(t, pointer), Math.max(t, pointer)); });
  canvas.addEventListener("pointerup", e => {
    if (pointer === null) return;
    const t = timeAt(e); if (Math.abs(t - pointer) < .15) { audio.currentTime = t; draw(); }
    pointer = null; if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointercancel", () => { pointer = null; });
  async function startPlayback(offset = 0) {
    const r = range(); if (!r || disposed) return;
    start = r.start; end = r.end;
    audio.currentTime = Math.min(r.end - .01, r.start + Math.max(0, offset));
    try { await audio.play(); } catch (err) { if (err.name !== "AbortError") toastError(err); }
  }
  function paintMarkers() {
    fill(markers, regions.length ? regions.map((r, i) => h("div", { class: "listening-marker" },
      h("div", { class: "row between" }, h("button", { type: "button", class: "sm", onclick: () => { setRange(r.start, r.end); editing = i; name.value = r.name; note.value = r.note; save.textContent = "更新片段与听评"; } }, `${r.name} · ${clock(r.start)}–${clock(r.end)}`),
        h("button", { type: "button", class: "ghost sm", disabled: saving, "aria-label": `删除片段 ${r.name}`, onclick: async () => { if (await persist(regions.filter((_, j) => i !== j))) { editing = null; save.textContent = "保存片段与听评"; } } }, "删除标记")), h("p", { class: "hint" }, r.note))) : h("p", { class: "hint" }, "尚无片段标记。"));
    draw();
  }
  async function persist(next) {
    if (!loadedNotes || saving || disposed) return;
    saving = true; save.disabled = true; paintMarkers();
    try {
      const result = await api.saveListening(job.id, { revision, regions: next });
      revision = result.revision; regions = result.regions;
      status.textContent = "片段听评已保存到本机";
      return true;
    } catch (e) { toastError(e); status.textContent = "听评未保存；内容仍在输入框。冲突时请重新打开页面。"; }
    finally { saving = false; save.disabled = !loadedNotes; paintMarkers(); }
  }
  const ready = (async () => {
    const results = await Promise.allSettled([api.waveform(job.id), api.listening(job.id)]);
    if (disposed) return;
    if (results[0].status === "rejected") { status.textContent = "无法读取波形：" + results[0].reason.message; return; }
    wave = results[0].value; duration = wave.duration;
    if (!duration) { status.textContent = "音频为空"; return; }
    begin.max = finish.max = seek.max = duration; play.disabled = false;
    if (results[1].status === "fulfilled") {
      revision = results[1].value.revision; regions = results[1].value.regions; loadedNotes = true; save.disabled = false;
      status.textContent = "拖动选择试听范围";
    } else status.textContent = "波形已读取；听评读取失败，已停用保存以防覆盖";
    const first = regions[0]; setRange(first?.start || 0, Math.min(first?.end || 30, duration)); paintMarkers();
  })();
  return { el, audio, ready, range, start: startPlayback, setRange,
    close() { disposed = true; resize.disconnect(); offGlobal(); cancelAnimationFrame(frame); audio.pause(); audio.removeAttribute("src"); audio.load(); } };
}

export async function listeningView({ el, query }) {
  let closed = false, panels = [null, null], generations = [0, 0], playGeneration = 0;
  let active = -1;
  const match = h("input", { type: "checkbox", checked: true });
  const message = h("p", { class: "hint", role: "status" }, "为 A、B 分别圈选同一段落。切换时保留片段内的播放位置；不自动对齐节拍。音量按所选片段 RMS 衰减匹配，不改动文件。" );
  const slots = [h("div"), h("div")];
  const pause = () => { playGeneration++; panels.forEach(p => p?.audio.pause()); active = -1; };
  const buttons = [0, 1].map(i => h("button", { type: "button", class: "primary", disabled: true, onclick: () => listen(i) }, `试听 ${i ? "B" : "A"}`));
  const choices = [0, 1].map(i => h("select", { "aria-label": `选择${i ? "B" : "A"}版本`, onchange: () => {
    const params = new URLSearchParams();
    choices.forEach((c, k) => { if (c.value) params.set(k ? "b" : "a", c.value); });
    history.replaceState(null, "", "#/listen" + (params.size ? "?" + params : ""));
    load(i, choices[i].value);
  } }));
  const differenceBody = h("div", { class: "stack compare-diff" });
  const differences = h("details", {}, h("summary", {}, "参数与歌词差异"), differenceBody);
  const jobs = [null, null];
  fill(el, h("div", { class: "view-head" }, h("h1", {}, "片段试听与 A/B 对比")),
    h("div", { class: "panel stack" }, h("div", { class: "grid2" }, choices.map((c, i) => h("label", { class: "field" }, `版本 ${i ? "B" : "A"}`, c))),
      h("div", { class: "row" }, buttons, h("button", { type: "button", onclick: pause }, "全部暂停"), h("label", { class: "check" }, match, "匹配播放音量")), message, differences,
      h("p", { class: "hint" }, "列表显示最近 200 首完成的歌曲；更早的歌曲可从歌曲详情或项目进入对比。")), h("div", { class: "grid2 listening-grid" }, slots));
  let list;
  try { list = (await api.jobs({ status: "done", limit: 200 })).jobs.filter(j => j.artifacts?.audio); }
  catch (e) { toastError(e); list = []; }
  async function ensure(id) {
    if (!id || list.some(j => j.id === id)) return;
    try { const { job } = await api.job(id); if (job.status === "done" && job.artifacts?.audio) list.unshift(job); } catch (e) { toastError(e); }
  }
  await Promise.all([ensure(query.a), ensure(query.b)]);
  for (const c of choices) fill(c, h("option", { value: "" }, "选择一首已完成的歌曲…"), list.map(j => h("option", { value: j.id }, `${jobTitle(j)} · ${j.id.slice(0, 6)}`)));
  async function load(i, id) {
    pause(); const gen = ++generations[i]; panels[i]?.close(); panels[i] = null; jobs[i] = null; buttons[i].disabled = true; fill(slots[i]); fill(differenceBody);
    if (!id || closed) return;
    try {
      const { job } = await api.job(id); if (closed || gen !== generations[i]) return;
      jobs[i] = job;
      const panel = regionPlayer(job, { label: `版本 ${i ? "B" : "A"}`, onRange: pause, onPlay: () => {
        panels.forEach((other, k) => { if (k !== i) other?.audio.pause(); }); active = i;
      } });
      panels[i] = panel; fill(slots[i], panel.el); await panel.ready;
      if (closed || gen !== generations[i]) return;
      buttons[i].disabled = !panel.range(true);
      if (jobs.every(Boolean)) {
        const details = j => ({ preset: j.preset, precision: j.precision, steps: j.ode_steps, seed: j.seed, loras: j.loras, params: j.params });
        const values = j => ({ "类型": j.kind, "预设": j.preset, "精度": j.precision, "步数": j.ode_steps, "种子": j.seed,
          "LoRA": j.loras, "规划模式": j.params.cot, "CFG": j.params.cfg_scale, "曲风": j.params.style });
        const a = values(jobs[0]), b = values(jobs[1]);
        const text = v => v == null ? "默认 / 未设置" : typeof v === "object" ? JSON.stringify(v) : String(v);
        const rows = Object.keys(a).filter(k => text(a[k]) !== text(b[k]));
        const aLines = (jobs[0].params.lyrics || "").split("\n"), bLines = (jobs[1].params.lyrics || "").split("\n");
        fill(differenceBody, rows.length ? h("table", {}, h("thead", {}, h("tr", {}, ["变化项", "A", "B"].map(t => h("th", {}, t)))),
          h("tbody", {}, rows.map(k => h("tr", {}, h("th", {}, k), h("td", {}, text(a[k])), h("td", {}, text(b[k])))))) : h("p", { class: "hint" }, "上列生成参数相同。"),
          h("p", {}, "歌词行对照（只列出某一版独有的行，不表示先后顺序）："),
          h("pre", { class: "block draft-diff" }, [...aLines.filter(l => l.trim() && !bLines.includes(l)).map(l => "A − " + l),
            ...bLines.filter(l => l.trim() && !aLines.includes(l)).map(l => "B ＋ " + l)].join("\n") || "歌词行内容相同。"),
          h("details", {}, h("summary", {}, "完整生成参数"), h("pre", { class: "block draft-diff" }, `A：${JSON.stringify(details(jobs[0]), null, 2)}\n\nB：${JSON.stringify(details(jobs[1]), null, 2)}`)));
      }
    } catch (e) { toastError(e); }
  }
  async function listen(i) {
    const p = panels[i], r = p?.range(); if (!p || !r) return;
    const old = panels[active], oldRange = old?.range(true);
    const offset = old && oldRange && !old.audio.paused ? Math.max(0, old.audio.currentTime - oldRange.start) : 0;
    const request = ++playGeneration;
    panels.forEach(p => p?.audio.pause());
    try {
      if (match.checked && panels.every(Boolean)) {
        const ranges = panels.map(p => p.range()); if (ranges.some(r => !r)) return;
        const levels = await Promise.all(panels.map((p, k) => api.rms(jobs[k].id, ranges[k].start, ranges[k].end)));
        if (closed || request !== playGeneration) return;
        const target = Math.min(...levels.map(l => l.rms));
        panels.forEach((p, k) => { p.audio.volume = target > 1e-6 && levels[k].rms > 1e-6 ? Math.min(1, target / levels[k].rms) : 1; });
        message.textContent = target > 1e-6 ? `片段 RMS 音量已匹配；A ${ (20 * Math.log10(panels[0].audio.volume)).toFixed(1)} dB / B ${(20 * Math.log10(panels[1].audio.volume)).toFixed(1)} dB。切换保留片段内位置，较短片段从头开始。` : "选区含静音，已保留原音量；请重新选择有声片段。";
      } else panels.forEach(p => { if (p) p.audio.volume = 1; });
      if (closed || request !== playGeneration) return;
      active = i; await p.start(offset % (r.end - r.start));
      buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(i === k)));
    } catch (e) { toastError(e); }
  }
  match.addEventListener("change", pause);
  choices[0].value = query.a || list[0]?.id || ""; choices[1].value = query.b || "";
  await Promise.all([load(0, choices[0].value), load(1, choices[1].value)]);
  return { unmount() { closed = true; pause(); generations = generations.map(g => g + 1); panels.forEach(p => p?.close()); } };
}
