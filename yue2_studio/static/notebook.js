import { api } from "./api.js";
import { fill, h, store, toast, toastError } from "./ui.js";

const BRIEF_FIELDS = [
  ["theme", "这首歌只想说的一件事", "例如：不是后悔努力过，而是想找回把生活留给自己的勇气。", 2],
  ["speaker", "谁对谁说", "说话人的年龄、语气，以及唱给谁听。", 2],
  ["moment", "发生在什么时刻、地点", "把现在与回忆分清，例如：深夜回到宿舍，想起大学图书馆。", 2],
  ["image", "反复出现的具体事物", "一件真实物品或动作，避免堆砌不相干的意象。", 2],
  ["story", "真实经历与可用细节", "写下地点、事件、转折；助手应优先使用这些素材。", 5],
  ["constraints", "需要遵守的写作要求", "不虚构经历；少用空泛口号；地点评述清楚；保留未解决的感受。", 3],
  ["arrangement", "段落与间奏安排", "例如：前两次副歌后各留 4 小节器乐间奏，最终副歌后 2 小节，再进入尾声。", 3],
];

/** Serialized saves with optimistic revisions: stale tabs never overwrite a newer draft. */
export function creativeNotebook({ fields, initial = {}, detached = false, onChange }) {
  const brief = Object.fromEntries(BRIEF_FIELDS.map(([key, label, placeholder, rows]) => [key,
    h("textarea", { rows, "aria-label": label, placeholder, maxLength: key === "story" ? 8000 : key === "constraints" ? 4000 : key === "theme" || key === "arrangement" ? 2000 : 1000 }, initial.brief?.[key] || "")]));
  const limits = { title: 200, style: 20000, lyrics: 20000 };
  Object.entries(limits).forEach(([k, n]) => fields[k].maxLength = n);
  let current = detached ? null : store.get("notebook.current", null);
  let id = current?.id || null, revision = current?.revision || 0, dirty = false;
  let tail = Promise.resolve(), timer, closed = false, conflict = false, switching = false;
  const status = h("span", { class: "hint", role: "status" }, "正在读取本机草稿…");
  const selector = h("select", { "aria-label": "切换创作草稿", onchange: () => switchDraft(selector.value) });
  const versions = h("select", { "aria-label": "选择歌词历史版本", onchange: preview });
  const review = h("pre", { class: "block draft-diff", hidden: true });
  let history = [];
  const label = h("input", { type: "text", maxLength: 120, placeholder: "版本备注，例如：收紧第二段叙事", "aria-label": "版本备注" });
  const sectionSummary = h("div", { class: "chips", "aria-label": "歌词段落概览" });
  const ready = initialize();

  function content() { return { title: fields.title.value, style: fields.style.value, lyrics: fields.lyrics.value,
    brief: Object.fromEntries(Object.entries(brief).map(([k, el]) => [k, el.value])) }; }
  function apply(c) {
    for (const k of ["title", "style", "lyrics"]) fields[k].value = c[k] || "";
    for (const [k, el] of Object.entries(brief)) el.value = c.brief?.[k] || "";
    onChange?.(); sections();
  }
  function backup() { if (!closed) store.set("notebook.current", { id, revision, content: content(), dirty }); }
  function sections() {
    const matches = [...fields.lyrics.value.matchAll(/^\s*\[([^\]\n]+)\]/gm)];
    fill(sectionSummary, matches.length ? matches.map((m, i) => h("button", { type: "button", class: "chip", onclick: () => {
      fields.lyrics.focus(); fields.lyrics.setSelectionRange(m.index, m.index + m[0].length);
    } }, `${i + 1}. ${m[1]}`)) : h("span", { class: "hint" }, "添加段落标签后，可在这里跳转主歌、副歌与间奏。"));
  }
  function changed() {
    dirty = true; backup(); sections(); status.textContent = conflict ? "保存冲突：请另存副本，当前内容已在浏览器备份。" : "有修改，等待保存…";
    clearTimeout(timer); if (!switching && !conflict) timer = setTimeout(() => flush().catch(() => {}), 900);
  }
  function enqueue(fn) { const task = tail.catch(() => {}).then(fn); tail = task; return task; }
  async function persist() {
    if (!dirty && id) return;
    if (conflict) throw new Error("草稿有保存冲突，请点击“另存副本”保留当前修改。");
    const snapshot = content(), text = JSON.stringify(snapshot);
    status.textContent = "正在保存到本机…";
    try {
      const doc = id ? await api.saveDraft(id, { revision, content: snapshot }) : await api.createDraft(snapshot);
      id = doc.id; revision = doc.revision;
      dirty = JSON.stringify(content()) !== text;
      backup(); status.textContent = dirty ? "有更新，继续保存…" : "已保存到本机 · " + new Date(doc.updated * 1000).toLocaleTimeString();
      await refreshList();
      if (dirty && !closed) { clearTimeout(timer); timer = setTimeout(() => flush().catch(() => {}), 900); }
    } catch (err) {
      conflict = err.status === 409; dirty = true; backup();
      status.textContent = conflict ? "保存冲突：请另存副本，当前内容已在浏览器备份。" : "本机保存失败；浏览器备份仍在，点击保存重试。";
      throw err;
    }
  }
  function flush() { clearTimeout(timer); return enqueue(persist); }
  async function refreshList() {
    const r = await api.drafts();
    fill(selector, h("option", { value: "" }, "选择草稿…"), r.drafts.map(d => h("option", { value: d.id, selected: d.id === id }, d.title || "未命名草稿")));
    selector.value = id || "";
  }
  async function refreshVersions() {
    if (!id) return;
    history = (await api.draft(id)).versions;
    fill(versions, h("option", { value: "" }, `历史版本（${history.length}）`), history.map(v => h("option", { value: v.id }, `${new Date(v.created * 1000).toLocaleString()} · ${v.label}`)));
    review.hidden = true;
  }
  async function checkpoint(note = "手动保存") {
    await flush();
    await enqueue(async () => {
      await api.checkpointDraft(id, { revision, label: note.slice(0, 120) || "手动保存" });
      await refreshVersions(); await refreshList();
    });
  }
  async function initialize() {
    try {
      if (id) {
        const doc = await api.draft(id);
        // A dirty browser recovery copy is never silently discarded, including after a server restart.
        if (current.dirty && JSON.stringify(current.content) !== JSON.stringify(doc.content)) {
          apply(current.content); dirty = true;
          if (doc.revision !== revision) conflict = true;
        } else { revision = doc.revision; apply(doc.content); }
      }
      await refreshList(); await refreshVersions(); sections();
      if (conflict) status.textContent = "另一页面已更新此草稿。浏览器恢复内容已保留，请另存副本。";
      else { status.textContent = id ? "已读取本机草稿" : "填写后自动保存到本机"; if (dirty) await flush(); }
    } catch (err) { status.textContent = "无法读取本机草稿；当前表单内容保留。"; toastError(err); }
  }
  async function switchDraft(next) {
    if (!next || next === id || switching) return;
    switching = true; lock(true);
    try {
      await flush(); const doc = await api.draft(next);
      id = next; revision = doc.revision; conflict = false; dirty = false; apply(doc.content); backup();
      await refreshVersions(); status.textContent = "已读取本机草稿";
    } catch (e) { toastError(e); selector.value = id || ""; }
    finally { switching = false; lock(false); }
  }
  function lock(value) { [...Object.values(brief), fields.title, fields.style, fields.lyrics].forEach(el => { el.disabled = value; }); }
  async function fresh(copy) {
    if (switching) return;
    switching = true; lock(true); clearTimeout(timer);
    try {
      await tail.catch(() => {});
      if (!copy && (id || dirty)) await persist();
      const c = copy ? content() : { title: "", style: "", lyrics: "", brief: {} };
      const doc = await api.createDraft(c);
      id = doc.id; revision = doc.revision; conflict = false; dirty = false; apply(doc.content); backup();
      await refreshList(); await refreshVersions(); status.textContent = copy ? "已另存为独立副本" : "已新建草稿";
    } catch (e) { toastError(e); } finally { switching = false; lock(false); }
  }
  function preview() {
    const v = history.find(v => v.id === versions.value); review.hidden = !v;
    if (!v) return;
    const a = content(), b = v.content;
    const changes = ["title", "style", "lyrics"].filter(k => a[k] !== b[k]);
    const removed = (a.lyrics || "").split("\n").filter(l => l.trim() && !(b.lyrics || "").split("\n").includes(l));
    const added = (b.lyrics || "").split("\n").filter(l => l.trim() && !(a.lyrics || "").split("\n").includes(l));
    review.textContent = `选中版本：${v.label}\n相对当前版本变化：${changes.map(k => ({ title: "标题", style: "曲风", lyrics: "歌词" })[k]).join("、") || "歌词与曲风相同"}${JSON.stringify(a.brief) !== JSON.stringify(b.brief) ? "；创作卡片有变化" : ""}\n\n歌词行对照（− 当前 / ＋ 历史；不表示先后顺序）：\n${removed.map(l => "− " + l).join("\n")}\n${added.map(l => "＋ " + l).join("\n")}\n\n历史全文：\n${b.title}\n${b.style}\n\n${b.lyrics}`;
  }
  async function restore() {
    const v = history.find(v => v.id === versions.value); if (!v) return toast("请先选择一个历史版本", "info");
    try { await checkpoint("恢复历史前的草稿"); apply(v.content); changed(); await flush(); toast("已恢复；恢复前的内容也已留档", "ok"); } catch (e) { toastError(e); }
  }
  Object.values(brief).forEach(el => el.addEventListener("input", () => { changed(); onChange?.(); }));
  for (const k of ["title", "style", "lyrics"]) fields[k].addEventListener("input", changed);
  const el = h("section", { class: "panel stack creative-notebook" },
    h("div", { class: "row between" }, h("h3", {}, "创作草稿"), status),
    h("div", { class: "row" }, selector,
      h("button", { type: "button", class: "sm", onclick: () => fresh(false) }, "新建草稿"),
      h("button", { type: "button", class: "sm", onclick: () => fresh(true) }, "另存副本")),
    h("details", { open: !!initial.brief?.story }, h("summary", {}, "创作卡片 · 助手每次都能读取的要求"),
      h("p", { class: "hint" }, "卡片与歌词一起保存在本机。使用创作助手时会发送给你配置的助手服务；关闭“修改当前内容”也会保留卡片要求。间奏小节数是创作目标，实际生成可能有偏差。"),
      h("div", { class: "grid2" }, BRIEF_FIELDS.map(([key, text]) => h("label", { class: "field" }, h("span", { class: "lbl" }, text), brief[key])))),
    h("details", {}, h("summary", {}, "歌词版本历史"),
      h("div", { class: "stack" }, h("div", { class: "row" }, label, h("button", { type: "button", class: "sm", onclick: () => checkpoint(label.value).then(() => { label.value = ""; toast("版本已留档", "ok"); }).catch(toastError) }, "保存版本")),
        h("div", { class: "row" }, versions, h("button", { type: "button", class: "sm", onclick: () => refreshVersions().catch(toastError) }, "刷新历史"), h("button", { type: "button", class: "sm", onclick: restore }, "恢复选中版本")), review,
        h("p", { class: "hint" }, "编辑后约 1 秒保存；连续编辑每分钟保留旧稿，助手改写前与提交生成前也会留档。多页面同时修改会阻止覆盖。"))), sectionSummary);
  return { el, status, ready, changed, flush, checkpoint, brief: () => Object.fromEntries(Object.entries(brief).map(([k, el]) => [k, el.value])),
    close() { closed = true; clearTimeout(timer); if (dirty && !conflict) flush().catch(() => {}); } };
}
