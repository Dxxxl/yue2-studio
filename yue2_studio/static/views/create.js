import { api } from "../api.js";
import { assistBox, fill, h, loraPicker, presetPicker, rememberGroup, seedField, store, toast, toastError, trackBanner } from "../ui.js";
import { liveCard, resultCard } from "./jobcard.js";
import { creativeNotebook } from "../notebook.js";
import { addChorusBreaks } from "../lyrics.js";

const RECENT_MAX = 20;

const GENRES = ["pop, female vocal, upbeat", "lo-fi hip hop", "orchestral cinematic", "indie rock, male vocal", "jazz trio", "edm, synth", "warm piano ballad", "city pop, groovy bass"];
const SECTIONS = ["[Intro]", "[Verse]", "[Pre-Chorus]", "[Chorus]", "[Bridge]", "[Interlude]", "[Outro]"];
const DEFAULTS = { title: "", style: "", lyrics: "", cot: "full", seed: "", random_seed: true, cfg_scale: "", abc: "", count: 1, random_seeds: false, preset: "quality", precision: "8bit", ode_steps: 16, loras: [] };

export async function createView({ el, query, app }) {
  const saved = { ...DEFAULTS, ...store.get("create", {}) };
  if (app.settings && !store.get("create")) saved.preset = app.settings.default_preset || saved.preset;
  if (query.from) {
    try {
      const { job } = await api.job(query.from);
      Object.assign(saved, { title: job.params.title || "", style: job.params.style || "", lyrics: job.params.lyrics || "", cot: job.params.cot || "full",
        seed: job.seed, random_seed: false, cfg_scale: job.params.cfg_scale ?? "", abc: job.params.abc || "", preset: job.preset, precision: job.precision, ode_steps: job.ode_steps, loras: job.loras || [], count: 3, brief: {} });
      toast(`Prefilled from ${job.title || job.id.slice(0, 8)} — set Variations and submit`, "info");
    } catch (e) { toastError(e); }
  }
  // ?track=<id>: the submission becomes a take of that track. Kept in this closure only — never in store("create").
  let trackId = null;
  const banner = await trackBanner(query.track, { onDismiss: () => { trackId = null; history.replaceState(null, "", "#/create"); } });
  if (banner) trackId = banner.track.id;

  const f = {
    title: h("input", { id: "f-title", type: "text", value: saved.title, placeholder: "给这首歌起个名字（选填）", autocomplete: "off" }),
    style: h("textarea", { id: "f-style", rows: 3, placeholder: "例如，轻快的城市流行，清亮女声，律动贝斯，120 BPM", required: true }, saved.style),
    lyrics: h("textarea", { id: "f-lyrics", class: "lyrics", placeholder: "[Verse]\n写下第一句歌词…\n\n[Chorus]\n…", required: true }, saved.lyrics),
    seed: seedField({ id: "f-seed", seed: saved.seed, random: saved.random_seed !== false, onChange: () => { collect(); updateCount(); } }),
    cfg: h("input", { id: "f-cfg", type: "number", min: 0, max: 20, step: 0.1, value: saved.cfg_scale, placeholder: "engine default" }),
    abc: h("textarea", { id: "f-abc", class: "mono", rows: 8, placeholder: "X:1\nT:\nM:4/4\nL:1/16\nK:C\n…" }, saved.abc),
    count: h("input", { id: "f-count", type: "number", min: 1, max: 16, step: 1, value: saved.count }),
    random: h("input", { id: "f-random", type: "checkbox", checked: !!saved.random_seeds }),
  };
  // A new take is titled after its track (editable); the track name is not remembered as this form's title.
  if (banner) f.title.value = banner.track.name;
  let cot = saved.cot;
  const cotSeg = h("div", { class: "seg", role: "group", "aria-label": "Mode" }, ["full", "melody", "off"].map((m) =>
    h("button", { type: "button", dataset: { m }, "aria-pressed": String(m === cot), onclick: () => { cot = m; cotSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === cot))); abcDetails.hidden = cot === "off"; } }, m)));
  const presets = presetPicker({ preset: saved.preset, precision: saved.precision, ode_steps: saved.ode_steps }, app.status && app.status.presets);
  let adapters = app.status && app.status.loras ? app.status.loras.adapters : [];
  const loras = loraPicker(saved.loras, adapters);
  // Instrumental AR adapters (name contains "inst") overrun to the length cap with timed section tags.
  const instHint = h("span", { class: "hint", hidden: true }, "Instrumental adapter: use bare section tags ([intro], [verse]…) or [instrumental] in the lyrics — timed tags tend to overrun to the length cap; songs land around 3–5 min regardless of the plan.");
  const isInst = (name) => { const a = adapters.find((x) => x.name === name); return /inst/i.test(name) && (!a || !a.parts || a.parts.includes("ar")); };
  const updateInstHint = () => { instHint.hidden = !loras.value().some((l) => isInst(l.name)); };
  loras.addEventListener("input", updateInstHint); updateInstHint();
  const onStatus = (s) => { if (s && s.loras) { adapters = s.loras.adapters; loras.update(adapters); updateInstHint(); } };
  app.listeners.add(onStatus);
  // AI creative assistant: fills title/style/lyrics/mode/CFG; applyFields returns the previous values so the box can undo.
  async function applyFields(fields) {
    await notebook.checkpoint("助手修改前");
    const prev = {};
    for (const k of ["title", "style", "lyrics"]) if (k in fields) { prev[k] = f[k].value; f[k].value = fields[k] ?? ""; }
    if ("cfg_scale" in fields) { prev.cfg_scale = f.cfg.value === "" ? null : Number(f.cfg.value); f.cfg.value = fields.cfg_scale === null || fields.cfg_scale === undefined ? "" : fields.cfg_scale; }
    if ("cot" in fields) { prev.cot = cot; const b = cotSeg.querySelector(`[data-m="${fields.cot}"]`); if (b) b.click(); }
    collect(); notebook.changed();
    return prev;
  }
  const discTitle = h("strong");
  const lyricCount = h("span", { class: "hint" });
  const settingsNote = h("small");
  const notebook = creativeNotebook({ fields: f, initial: saved, detached: !!query.from, onChange: collect });
  await notebook.ready;
  if (query.from) history.replaceState(null, "", trackId ? `#/create?track=${encodeURIComponent(trackId)}` : "#/create");
  const getContext = () => { const c = { title: f.title.value.trim(), style: f.style.value.trim(), lyrics: f.lyrics.value.trim(), creative_brief: JSON.stringify(notebook.brief()), cot, cfg_scale: f.cfg.value === "" ? null : Number(f.cfg.value) }; for (const k in c) if (c[k] === "" || c[k] === null) delete c[k]; return c; };
  const assist = assistBox({ page: "create", app, getContext, apply: applyFields });
  app.listeners.add(assist.onStatus);
  const abcDetails = h("details", { hidden: cot === "off", open: !!saved.abc }, h("summary", {}, "Supply an ABC score (optional)"),
    h("p", { class: "hint" }, "Paste an ABC score (or load a .abc/.txt file) to skip planning; the engine follows it. Not allowed with mode “off”."),
    h("label", { class: "row small" }, "Load file", h("input", { id: "f-abc-file", type: "file", accept: ".abc,.txt,text/plain", style: "width:auto", onchange: async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try { f.abc.value = await file.text(); collect(); toast(`Loaded ${file.name}`, "ok"); } catch (err) { toast(`Could not read ${file.name}: ${err.message}`, "err"); }
      e.target.value = "";
    } })), f.abc);
  const submit = h("button", { type: "submit", class: "primary", id: "f-submit" }, "Create song");
  const variationsHint = h("span", { class: "hint" });
  const updateCount = () => { const n = Number(f.count.value) || 1; submit.textContent = n > 1 ? `Create ${n} variations` : "Create song"; variationsHint.textContent = n > 1 ? "Submitted as one group; seeds " + (f.random.checked || f.seed.isRandom() ? "independent random" : "seed, seed+1, …") : ""; };
  f.count.addEventListener("input", updateCount); f.random.addEventListener("change", updateCount); updateCount();

  const insertTag = (tag) => { const t = f.lyrics, s = t.selectionStart, v = t.value; const pre = v.slice(0, s), post = v.slice(t.selectionEnd); const nl = !pre ? "" : pre.endsWith("\n\n") ? "" : pre.endsWith("\n") ? "\n" : "\n\n"; t.value = pre + nl + tag + "\n" + post; t.focus(); t.selectionStart = t.selectionEnd = (pre + nl + tag + "\n").length; t.dispatchEvent(new Event("input", { bubbles: true })); };
  async function chorusBreaks() {
    const { text, count: n } = addChorusBreaks(f.lyrics.value);
    if (!n) return toast("未找到需要补间奏的 [Chorus] 段落", "info");
    if (text.length > 20000) return toast("添加间奏后歌词超过 20000 字，请先缩短内容", "err");
    try { await notebook.checkpoint("添加副歌间奏前"); f.lyrics.value = text; f.lyrics.dispatchEvent(new Event("input", { bubbles: true })); toast(`已增加 ${n} 处器乐间奏，可继续编辑`, "ok"); } catch (e) { toastError(e); }
  }

  // Menus insert the original engine tokens, while the editor shows short labels.
  function insertMenu(label, names, action) {
    return h("select", { class: "insert-menu", "aria-label": label, onchange: e => {
      const index = e.target.selectedIndex - 1;
      e.target.selectedIndex = 0;
      if (index >= 0) action(index);
    } }, h("option", { disabled: true, selected: true }, "＋ " + label),
      names.map(name => h("option", {}, name)));
  }
  const genres = insertMenu("添加曲风", ["流行女声", "低保真嘻哈", "电影配乐", "独立摇滚", "爵士三重奏", "电子舞曲", "钢琴抒情", "城市流行"], i => {
    const style = f.style.value.trim();
    f.style.value = style ? style.replace(/,?\s*$/, ", ") + GENRES[i] : GENRES[i];
    f.style.focus();
    f.style.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const sections = insertMenu("插入段落", ["前奏", "主歌", "预副歌", "副歌", "桥段", "间奏", "尾奏", "副歌后补间奏"],
    i => i === SECTIONS.length ? chorusBreaks() : insertTag(SECTIONS[i]));
  const editor = h("section", { class: "panel compose-editor" },
    h("label", { for: "f-title" }, "歌名"), f.title,
    h("div", { class: "row between" }, h("label", { for: "f-style" }, "曲风描述"), genres), f.style,
    h("div", { class: "row between" }, h("label", { for: "f-lyrics" }, "歌词"),
      h("div", { class: "row" }, lyricCount, sections)), f.lyrics);
  const advanced = h("details", { class: "compose-advanced" },
    h("summary", {}, "高级设置", settingsNote),
    h("div", { class: "stack" },
      h("label", { class: "field" }, h("span", { class: "lbl" }, "Mode (chain of thought)"), cotSeg,
        h("span", { class: "hint" }, "full = plan score + arrangement, melody = plan melody only, off = no score")),
      abcDetails,
      h("div", { class: "field" }, h("span", { class: "lbl" }, "LoRA adapters"), loras,
        h("span", { class: "hint" }, "Merged into the AR / acoustic weights for this job; stack an AR adapter with a NAR one. Scale 1 = as trained."), instHint),
      h("div", { class: "grid2" },
        h("div", { class: "field" }, h("span", { class: "lbl" }, "Seed"), f.seed),
        h("label", { class: "field" }, h("span", { class: "lbl" }, "CFG scale"), f.cfg)),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", { class: "lbl" }, "Variations"), f.count),
        h("label", { class: "check", style: "align-self:end;padding-bottom:6px" }, f.random, "random seeds")),
      variationsHint));
  const draftPanel = h("div", { id: "compose-drafts", hidden: true }, notebook.el);
  const aiPanel = h("div", { id: "compose-assist", hidden: true }, assist.el, assist.outputEl);
  const tools = h("div", { class: "row compose-tools" });
  function tool(label, panel) {
    const button = h("button", { type: "button", "aria-expanded": "false", "aria-controls": panel.id,
      onclick: () => {
        const open = panel.hidden;
        for (const item of [draftPanel, aiPanel]) item.hidden = item !== panel || !open;
        for (const btn of tools.children) btn.setAttribute("aria-expanded", String(btn === button && open));
      } }, label);
    tools.append(button);
    return button;
  }
  tool("草稿与版本", draftPanel);
  const aiButton = tool("✦ AI 创作助手", aiPanel);
  const syncAssistant = () => { aiButton.hidden = assist.el.hidden; };
  app.listeners.add(syncAssistant);
  syncAssistant();
  function preview() {
    discTitle.textContent = f.title.value.trim() || "未命名作品";
    lyricCount.textContent = f.lyrics.value.replace(/\[[^\]\n]+\]|\s/g, "").length + " 字";
    const changes = [cot !== "full", f.abc.value.trim(), loras.value().length,
      !f.seed.isRandom(), f.cfg.value, Number(f.count.value) > 1].filter(Boolean).length;
    settingsNote.textContent = changes ? `已调整 ${changes} 项` : "默认";
  }
  preview();
  // Decorative rhythm, independent of audio playback or measured levels.
  const rhythm = h("div", { class: "draft-rhythm", "aria-hidden": "true" },
    Array.from({ length: 48 }, (_, i) => {
      const height = 5 + Math.sin(Math.PI * i / 47) * (7 + 14 * Math.sin(i * 1.86) ** 2);
      return h("i", { style: `height:${height}px;animation-delay:-${(i * 137) % 1600}ms` });
    }));
  const form = h("form", { class: "compose-form", onsubmit: onSubmit },
    editor,
    h("aside", { class: "panel compose-controls stack" },
      h("div", { class: "sleeve", style: "--hue:0deg", "aria-hidden": "true" }, h("span", { class: "vinyl" })),
      discTitle, rhythm, presets, advanced, submit));
  let quietTimer;
  editor.addEventListener("input", () => {
    form.classList.add("writing");
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => form.classList.remove("writing"), 700);
  });
  form.addEventListener("invalid", e => {
    if (advanced.contains(e.target)) advanced.open = true;
  }, true);
  cotSeg.addEventListener("click", collect);
  presets.addEventListener("click", collect);
  presets.addEventListener("change", collect);
  // Restore recent results below the editor, newest first.
  const results = h("div", { class: "stack" });
  const resultsHead = h("div", { class: "row between" }, h("h2", {}, "生成结果"),
    h("button", { type: "button", class: "ghost sm", onclick: clearResults }, "Clear list"));
  const historyPanel = h("section", { class: "compose-history stack", hidden: true }, resultsHead, results);
  const live = new Map(); // id -> liveCard
  fill(el, h("div", { class: "view-head compose-head" }, h("h1", {}, "创作歌曲"), notebook.status, tools),
    banner ? banner.el : null, draftPanel, aiPanel, form, historyPanel);

  const recent = () => store.get("recent", []);
  const setRecent = (ids) => store.set("recent", ids.slice(0, RECENT_MAX));
  function clearResults() { live.forEach((c) => c.close()); live.clear(); setRecent([]); fill(results); syncEmpty(); }
  function dismiss(job) { setRecent(recent().filter((id) => id !== job.id)); const el = results.querySelector(`[data-id="${job.id}"]`); el && el.remove(); const c = live.get(job.id); if (c) { c.close(); live.delete(job.id); } syncEmpty(); }
  function syncEmpty() {
    historyPanel.hidden = !results.children.length;
    form.classList.toggle("generating", live.size > 0);
  }
  function useSeed(job) { advanced.open = true; f.seed.setSeed(job.seed); collect(); f.seed.input.focus(); toast(`Seed ${job.seed} copied into the form (random seed off)`, "info", { timeout: 2500 }); }
  const doneCard = (job) => resultCard(job, { onUseSeed: useSeed, onDismiss: dismiss });
  /** Prepend a job or replace its live progress card. */
  function show(job, replace = null) {
    const prev = live.get(job.id); if (prev) { prev.close(); live.delete(job.id); }
    let node;
    if (["done", "failed", "cancelled"].includes(job.status)) node = doneCard(job);
    else {
      const c = liveCard(job, { scoreCollapsed: true, onFinish: (c2, j) => show(j, c2.el), onGone: async (c2) => { try { show((await api.job(c2.job.id)).job, c2.el); } catch { dismiss(c2.job); } } });
      live.set(job.id, c); node = c.el;
    }
    if (replace && replace.parentNode === results) replace.replaceWith(node); else results.prepend(node);
    syncEmpty();
  }
  async function restore() {
    const ids = recent(); if (!ids.length) { syncEmpty(); return; }
    const found = [];
    for (const id of ids.slice().reverse()) { // oldest first so prepend leaves newest on top
      try { const { job } = await api.job(id); found.unshift(id); show(job); }
      catch (e) { if (e.status !== 404) console.warn("recent job", id, e.message); }
    }
    setRecent(found);
  }
  await restore();
  const tick = setInterval(() => live.forEach((c) => c.paint()), 1000);

  function collect() {
    preview();
    const v = { title: f.title.value.trim(), style: f.style.value.trim(), lyrics: f.lyrics.value, cot, seed: f.seed.raw(), random_seed: f.seed.isRandom(),
      cfg_scale: f.cfg.value === "" ? "" : Number(f.cfg.value), abc: f.abc.value, count: Math.max(1, Number(f.count.value) || 1), random_seeds: f.random.checked, loras: loras.value(), brief: notebook.brief(), ...presets.value() };
    store.set("create", trackId ? { ...v, title: saved.title } : v);
    return v;
  }
  form.addEventListener("input", collect);

  async function onSubmit(e) {
    e.preventDefault();
    const v = collect();
    if (!v.style || !v.lyrics.trim()) return toast("Style and lyrics are required", "err");
    if (v.abc.trim() && v.cot === "off") return toast("An ABC score cannot be used with mode “off” — pick full or melody", "err");
    const arrangement = v.brief.arrangement?.trim();
    const style = arrangement ? `${v.style}\nArrangement target: ${arrangement}` : v.style;
    if (style.length > 22000) return toast("曲风与间奏安排合计超过 22000 字，请缩短后提交", "err");
    const base = { style, lyrics: v.lyrics, cot: v.cot, seed: f.seed.value(), cfg_scale: v.cfg_scale === "" ? null : v.cfg_scale, abc: v.abc.trim() || null, title: v.title || null };
    const common = { preset: v.preset, precision: v.precision, ode_steps: v.ode_steps, loras: v.loras, track_id: trackId };
    const link = banner && trackId ? { href: `#/project/${banner.track.project_id}`, label: "Open project" } : undefined;
    submit.disabled = true;
    try {
      await notebook.checkpoint("提交生成前");
      let jobs;
      if (v.count > 1) {
        const r = await api.submit({ kind: "variations", params: { count: v.count, base, random_seeds: v.random_seeds || v.random_seed, label: null }, ...common });
        rememberGroup(r.group, r.jobs); jobs = r.jobs;
        toast(`Queued ${r.jobs.length} variations${trackId ? ` as takes of “${banner.track.name}”` : ""}`, "ok", { link });
      } else {
        const r = await api.submit({ kind: "create", params: base, ...common });
        jobs = [r.job];
        toast(`Queued “${r.job.title || r.job.id.slice(0, 8)}”${trackId ? ` as a take of “${banner.track.name}”` : ""}`, "ok", { link });
      }
      setRecent([...jobs.map((j) => j.id).reverse(), ...recent().filter((id) => !jobs.some((j) => j.id === id))]);
      for (const job of jobs) show(job);
      historyPanel.scrollIntoView({ block: "start" });
    } catch (err) { toastError(err); }
    submit.disabled = false; // queue another take right away
  }
  return { unmount() { clearTimeout(quietTimer); notebook.close(); clearInterval(tick); app.listeners.delete(onStatus); app.listeners.delete(syncAssistant); app.listeners.delete(assist.onStatus); assist.dispose(); live.forEach((c) => c.close()); } };
}
