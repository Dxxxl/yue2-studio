import { api } from "../api.js";
import { h, fill, fmt, jobTitle } from "../ui.js";
import { record } from "../record.js";

const modes = [
  ["create", "写歌", "从一句歌词开始，写出整首歌。", "创作歌曲"],
  ["cover", "改编", "保留熟悉的旋律，试试新的编曲。", "上传音频"],
  ["hum", "哼唱", "哼一段旋律，让乐队跟上来。", "录制哼唱"],
];

export function homeView({ el }) {
  const title = h("h1");
  const description = h("p");
  const launch = h("a", { class: "launch" });
  const tabs = h("div", { class: "modes", role: "group", "aria-label": "创作方式" });
  function choose(i) {
    const [route, label, copy, action] = modes[i];
    fill(title, h("em", {}, "音灵儿"), " ", label);
    description.textContent = copy;
    launch.href = "#/" + route;
    fill(launch, action, h("span", { "aria-hidden": "true" }, "›"));
    Array.from(tabs.children).forEach((button, index) => button.setAttribute("aria-pressed", String(index === i)));
  }
  modes.forEach(([, label], i) => tabs.append(h("button", { onclick: () => choose(i) }, label)));
  choose(0);
  const shelf = h("div", { class: "records" }, "正在读取音乐库…");
  fill(el, h("section", { class: "hero" },
    h("div", { class: "headphones", "aria-hidden": "true" }),
    h("div", { class: "hero-line" }, title, description, tabs, launch)),
    h("section", { class: "latest" },
      h("div", { class: "row between" }, h("h2", {}, "最近作品"), h("a", { href: "#/library" }, "全部音乐 ›")),
      shelf));
  api.jobs({ status: "done", limit: 12 }).then(({ jobs }) => {
    const songs = jobs.filter(j => j.artifacts?.audio);
    fill(shelf, songs.length ? songs.map(job => record(job)) : "完成的歌曲会出现在这里。");
  }).catch(() => fill(shelf, h("a", { href: "#/library" }, "暂时无法读取作品，前往音乐库重试 ›")));
}
