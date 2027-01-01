import { fmt, h, jobTitle } from "./ui.js";
import { playButton } from "./player.js";

// Keep each pressing the same colour when filtering, paging or returning home.
export function record(job, { checkbox, extra, selected = false } = {}) {
  const name = jobTitle(job);
  const href = "#/song/" + job.id;
  const hue = parseInt(job.id.slice(0, 6), 16) % 360;
  return h("article", { class: "record" + (extra ? " card" : "") + (selected ? " selected" : "") },
    h("a", { class: "sleeve", href, "aria-label": "查看作品 " + name, style: "--hue:" + hue + "deg" },
      h("span", { class: "vinyl" })),
    h("div", { class: "trackline" }, checkbox,
      h("div", {}, h("a", { href, title: name }, name),
        h("small", {}, fmt.dur(job.timing?.audio_seconds), "  ·  ", job.kind === "voice_convert" ? "音色转换" : "FLAC")),
      playButton(job)), extra);
}
