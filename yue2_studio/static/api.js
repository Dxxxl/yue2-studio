// HTTP + SSE client for docs/API.md.

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

async function request(method, path, body, opts = {}) {
  const init = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(path, init); }
  catch (e) { throw new ApiError(0, "network_error", `Cannot reach the server (${e.message})`); }
  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const err = data && data.error ? data.error : { code: "http_" + res.status, message: text || res.statusText };
    throw new ApiError(res.status, err.code, err.message);
  }
  return opts.withStatus ? { status: res.status, data } : data;
}

export const api = {
  status: () => request("GET", "/api/status"),
  drafts: () => request("GET", "/api/drafts"),
  draft: (id) => request("GET", `/api/drafts/${id}`),
  createDraft: (body) => request("POST", "/api/drafts", body),
  saveDraft: (id, body) => request("PUT", `/api/drafts/${id}`, body),
  checkpointDraft: (id, body) => request("POST", `/api/drafts/${id}/versions`, body),
  waveform: (id) => request("GET", `/api/songs/${id}/waveform`),
  rms: (id, start, end) => request("GET", `/api/songs/${id}/rms?start=${start}&end=${end}`),
  listening: (id) => request("GET", `/api/songs/${id}/listening`),
  saveListening: (id, body) => request("PUT", `/api/songs/${id}/listening`, body),
  settings: () => request("GET", "/api/settings"),
  saveSettings: (patch) => request("PUT", "/api/settings", patch),
  submit: (body) => request("POST", "/api/jobs", body),
  voices: () => request("GET", "/api/voices"),
  createVoice: (body) => request("POST", "/api/voices", body),
  removeVoice: (id) => request("DELETE", `/api/voices/${id}`),
  convertVoice: (body) => request("POST", "/api/voice-conversions", body),
  jobs: (q = {}) => {
    const qs = Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
    return request("GET", "/api/jobs" + (qs ? "?" + qs : ""));
  },
  job: (id) => request("GET", `/api/jobs/${id}`),
  remove: (id) => request("DELETE", `/api/jobs/${id}`),
  cancel: (id) => request("POST", `/api/jobs/${id}/cancel`, undefined, { withStatus: true }),
  upload: (file) => { const fd = new FormData(); fd.append("file", file, file.name); return request("POST", "/api/upload", fd); },
  listUploads: (unused = false) => request("GET", "/api/uploads" + (unused ? "?unused=true" : "")),
  deleteUpload: (id) => request("DELETE", `/api/uploads/${id}`),
  pruneUploads: (opts = {}) => request("POST", "/api/uploads/prune", { unused: true, older_than_days: null, ...opts }),
  // projects / tracks / takes
  projects: () => request("GET", "/api/projects"),
  createProject: (body) => request("POST", "/api/projects", body),
  project: (id) => request("GET", `/api/projects/${id}`),
  patchJob: (id, patch) => request("PATCH", `/api/jobs/${id}`, patch),
  patchProject: (id, patch) => request("PATCH", `/api/projects/${id}`, patch),
  removeProject: (id) => request("DELETE", `/api/projects/${id}`),
  addTrack: (projectId, name) => request("POST", `/api/projects/${projectId}/tracks`, { name }),
  orderTracks: (projectId, trackIds) => request("PUT", `/api/projects/${projectId}/order`, { track_ids: trackIds }),
  track: (id) => request("GET", `/api/tracks/${id}`),
  patchTrack: (id, patch) => request("PATCH", `/api/tracks/${id}`, patch),
  removeTrack: (id) => request("DELETE", `/api/tracks/${id}`),
  attachTakes: (trackId, jobIds, move = false) => request("POST", `/api/tracks/${trackId}/takes`, { job_ids: jobIds, move }),
  detachTake: (jobId) => request("DELETE", `/api/takes/${jobId}`),
  patchTake: (jobId, patch) => request("PATCH", `/api/takes/${jobId}`, patch),
  // AI creative assistant (fills the Create/Cover/Hum forms from a prompt)
  assist: (body) => request("POST", "/api/assist", body),
  testAssist: () => request("POST", "/api/assist/test"),
  text: async (path) => {
    const res = await fetch(path);
    if (!res.ok) {
      let code = { 404: "not_found", 503: "engine_unavailable", 409: "conflict", 400: "validation_error" }[res.status] || "internal_error", message = `${path}: ${res.status}`;
      try { const body = await res.json(); if (body && body.error) ({ code, message } = body.error); } catch { /* not JSON */ }
      throw new ApiError(res.status, code, message);
    }
    return res.text();
  },
};

export const songUrl = (id, name) => `/api/songs/${id}/${name}`;
export const albumUrl = (projectId, fmt = "flac") => `/api/projects/${projectId}/album.zip?format=${fmt}`;

/** Subscribe to a job's SSE stream. Returns a close() function. */
export function subscribe(jobId, { onProgress, onDone, onError }) {
  const es = new EventSource(`/api/jobs/${jobId}/events`);
  es.addEventListener("progress", (e) => { try { onProgress && onProgress(JSON.parse(e.data)); } catch (err) { console.warn("bad progress frame", err); } });
  es.addEventListener("done", (e) => {
    es.close();
    try { onDone && onDone(JSON.parse(e.data).job); } catch (err) { console.warn("bad done frame", err); }
  });
  es.onerror = () => { if (es.readyState === EventSource.CLOSED) onError && onError(); };
  return () => es.close();
}

// POST streaming uses fetch so the prompt never appears in a URL.
export async function streamAssist(body, onEvent, signal) {
  const response = await fetch("/api/assist/stream", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body), signal });
  if (!response.ok) { const data = await response.json(); throw new Error(data.error?.message || "助手请求失败"); }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "", result;
  while (true) {
    const { value, done } = await reader.read();
    buffer = (buffer + decoder.decode(value, { stream: !done })).replace(/\r\n/g, "\n");
    let index;
    while ((index = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0,index); buffer = buffer.slice(index+2);
      const data = frame.split("\n").filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");
      if (!data) continue;
      const event = JSON.parse(data); onEvent(event);
      if (event.type === "failed") throw new Error(event.message);
      if (event.type === "done") result = event.result;
    }
    if (done) break;
  }
  if (!result) throw new Error("连接已结束，但没有收到完整创作结果，请重试");
  return result;
}
