"""AI song assistant: Codex CLI with the local login, or the optional Anthropic API.

Both providers return structured song fields. Codex uses ``exec --output-schema``;
the API uses forced ``tool_use``. The song instructions live in ``assist_prompt.md``.

Pure Python (stdlib + pydantic); never imports mlx. Every network/subprocess call goes through
``run_cli`` / ``_post_json`` so tests can replace them.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

log = logging.getLogger("yue2_studio.assist")

SYSTEM_PROMPT = Path(__file__).with_name("assist_prompt.md").read_text(encoding="utf-8")

API_URL = "https://api.anthropic.com/v1/messages"
API_VERSION = "2023-06-01"
API_DEFAULT_MODEL = "claude-sonnet-5"
API_MAX_TOKENS = 4096
CLI_TIMEOUT = 600
CLI_STRIPPED_ENV = ("OPENAI_API_KEY", "CODEX_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")
API_TIMEOUT = 120
TOOL_NAME = "set_song_fields"
TOOL_DESCRIPTION = ("Fill the 音灵儿工作台 song form. Only include the fields that should change; leave "
                    "the others out.")

PAGES = ("create", "cover", "hum")
Page = Literal["create", "cover", "hum"]
Provider = Literal["cli", "api"]
FIELD_KEYS = ("title", "style", "lyrics", "cot", "cfg_scale", "creative_brief")
LIMITS = {"title": 200, "style": 2000, "lyrics": 20000, "notes": 500, "creative_brief": 22000}

NO_CLI = "Codex CLI not found; install Codex CLI or the Codex desktop app"
NO_LOGIN = "Codex CLI is not logged in; run codex login, then retry"
NO_KEY = "no API key: add one in Settings or set ANTHROPIC_API_KEY"
OFF = "assist is turned off in Settings"

SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "Song title, short, no quotes."},
        "style": {"type": "string", "description": "Style tags or a prose paragraph (language, genre, "
                  "vocal, instrumentation, mood, tempo)."},
        "lyrics": {"type": "string", "description": "Lyrics with [Intro]/[Verse]/[Chorus]... section tags, "
                   "a blank line between sections; instrumental = tags without lines."},
        "cot": {"type": "string", "enum": ["full", "melody", "off"],
                "description": "Generation mode; full unless there is a reason. Create page only."},
        "cfg_scale": {"type": ["number", "null"], "description": "Omit unless it should change: 1.5-3 for "
                      "stronger adherence, null means back to the engine default. Create page only."},
        "notes": {"type": "string", "description": "One line: 'if it comes out X, change Y'."},
    },
    "additionalProperties": False,
}

# Codex structured output requires every property to be required. Nullable placeholders
# alone cannot express "leave CFG unchanged" versus "reset CFG to null"; apply_fields
# explicitly records which fields should change, preserving Refine and Undo semantics.
CLI_SCHEMA = {"type": "object", "additionalProperties": False,
              "properties": {k: {**v, "type": list(dict.fromkeys(
                  (v["type"] if isinstance(v["type"], list) else [v["type"]]) + ["null"])),
                  **({"enum": [*v["enum"], None]} if "enum" in v else {})}
                  for k, v in SCHEMA["properties"].items()}}
CLI_SCHEMA["properties"]["apply_fields"] = {
    "type": "array", "items": {"type": "string", "enum": list(SCHEMA["properties"])},
    "description": "Only fields to apply. Null placeholders outside this list leave the form unchanged."}
CLI_SCHEMA["required"] = list(CLI_SCHEMA["properties"])
_login_cache: dict[tuple[str, str], tuple[float, str | None]] = {}


class AssistError(Exception):
    """The provider ran but did not produce usable fields; the API maps it to 502 ``assist_failed``."""


class AssistUnavailable(Exception):
    """No provider can run with the current settings; the API maps it to 503 ``assist_unavailable``."""

    def __init__(self, reasons: list[str]):
        super().__init__("; ".join(reasons))
        self.reasons = reasons


class Fields(BaseModel):
    """Validate assistant fields, stripping strings and ignoring unknown keys."""

    model_config = ConfigDict(extra="ignore")
    title: str | None = Field(default=None, max_length=LIMITS["title"])
    style: str | None = Field(default=None, max_length=LIMITS["style"])
    lyrics: str | None = Field(default=None, max_length=LIMITS["lyrics"])
    cot: Literal["full", "melody", "off"] | None = None
    cfg_scale: float | None = Field(default=None, ge=0, le=20)
    notes: str | None = Field(default=None, max_length=LIMITS["notes"])

    @field_validator("title", "style", "lyrics", "notes", "cot", mode="before")
    @classmethod
    def _strip(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None  # an empty string means "nothing to say", not a value
        return v

    @field_validator("cfg_scale", mode="before")
    @classmethod
    def _number(cls, v):
        if isinstance(v, bool):
            raise ValueError("must be a number or null")
        return v


def clean(raw: Any, page: str) -> dict:
    """Validate a provider's JSON object into a dict of the present fields (``notes`` included).

    Empty strings and nulls are dropped (except an explicit ``cfg_scale: null`` on create, see below);
    On cover/hum the mode/CFG do not exist in the form, so they are dropped.
    """
    if not isinstance(raw, dict):
        raise AssistError("AI assistant returned no structured output")
    try:
        fields = Fields.model_validate(raw)
    except ValidationError as error:
        parts = [f"{'.'.join(str(x) for x in e.get('loc', ()))}: {e.get('msg')}" for e in error.errors()]
        raise AssistError("AI assistant returned unusable fields: " + "; ".join(parts)) from None
    out = {k: v for k, v in fields.model_dump().items() if v is not None}
    if page == "create":
        # an explicit null is an answer ("back to the engine default"), so Refine can reset the CFG
        if "cfg_scale" in raw and raw["cfg_scale"] is None:
            out["cfg_scale"] = None
    else:
        out.pop("cot", None)
        out.pop("cfg_scale", None)
    return out


def build_user_message(prompt: str, page: str, context: dict | None = None) -> str:
    """``Page:`` line, optional ``Current form:`` fenced JSON (only the known keys, stringified and
    capped at the field limits so a pasted novel cannot blow up the request), then ``Request:``."""
    parts = [f"Page: {page}"]
    current = {}
    for key in FIELD_KEYS:
        value = (context or {}).get(key)
        if value is None or value == "":
            continue
        text = str(value)
        limit = LIMITS.get(key, 200)
        current[key] = text if len(text) <= limit else text[:limit] + "…"
    if current:
        parts.append("Current form:\n```json\n" + json.dumps(current, ensure_ascii=False, indent=1) + "\n```")
    parts.append(f"Request: {prompt.strip()}")
    return "\n\n".join(parts)


# ---------------------------------------------------------------------------------------------
# provider resolution
# ---------------------------------------------------------------------------------------------


def cli_path() -> str | None:
    found = shutil.which("codex")
    if found:
        return found
    # GUI-launched servers often have a minimal PATH. Locate installed CLIs without
    # modifying the user's PATH, shell configuration, or Codex authentication files.
    for candidate in (Path.home() / ".local/bin/codex", Path("/opt/homebrew/bin/codex"),
                      Path("/usr/local/bin/codex"),
                      Path("/Applications/Codex.app/Contents/Resources/codex"),
                      Path("/Applications/ChatGPT.app/Contents/Resources/codex-cli/"
                           "CodexCLI.app/Contents/MacOS/codex")):
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def cli_env() -> dict[str, str]:
    return {k: v for k, v in os.environ.items() if k not in CLI_STRIPPED_ENV}


def cli_login_error(exe: str) -> str | None:
    """Check local credentials without an inference call; cache for the status poll."""
    key = (exe, os.environ.get("CODEX_HOME", str(Path.home() / ".codex")))
    cached = _login_cache.get(key)
    if cached and time.monotonic() - cached[0] < 20:
        return cached[1]
    try:
        proc = subprocess.run([exe, "login", "status"], capture_output=True, text=True,
                              timeout=8, env=cli_env())
        error = None if proc.returncode == 0 else NO_LOGIN
    except (OSError, subprocess.TimeoutExpired):
        error = "Could not check Codex CLI login; run codex login status"
    _login_cache[key] = (time.monotonic(), error)
    return error


def api_key(settings: dict) -> str | None:
    """The key from Settings, else ``ANTHROPIC_API_KEY``; ``None`` when neither is set."""
    key = (settings.get("anthropic_api_key") or "").strip() or os.environ.get("ANTHROPIC_API_KEY", "").strip()
    return key or None


@dataclass(frozen=True)
class Resolved:
    provider: Provider | None
    model: str | None
    reasons: list[str] = field(default_factory=list)
    cli: bool = False  # Codex CLI was found (login checked separately)
    key: bool = False  # an API key is set (Settings or env)


def resolve(settings: dict, *, cli_model: str | None = None) -> Resolved:
    """Which provider a request would use: ``auto`` prefers the CLI (no key to manage) over the API.

    The model is ``assist_model`` when set, else the provider default (the CLI picks its own; the
    API needs one).
    """
    mode = settings.get("assist_provider", "auto")
    model = (settings.get("assist_model") or "").strip() or None
    exe, have_key = cli_path(), api_key(settings) is not None
    have_cli = exe is not None
    if mode == "off":
        return Resolved(None, None, [OFF], have_cli, have_key)
    login_error = cli_login_error(exe) if mode in ("auto", "cli") and exe else None
    if mode in ("auto", "cli") and have_cli and not login_error:
        model = (cli_model or "").strip() or model
        # Old Claude model aliases are not valid Codex model IDs after this migration.
        cli_model = None if model and (model.startswith("claude-") or model in
                                      ("haiku", "sonnet", "opus")) else model
        return Resolved("cli", cli_model, [], have_cli, have_key)
    if mode in ("auto", "api") and have_key:
        return Resolved("api", model or API_DEFAULT_MODEL, [], have_cli, have_key)
    reasons = []
    if mode in ("auto", "cli"):
        reasons.append(login_error or NO_CLI)
    if mode in ("auto", "api"):
        reasons.append(NO_KEY)
    return Resolved(None, None, reasons, have_cli, have_key)


def status(settings: dict) -> dict:
    """``Status.assist`` for ``GET /api/status``."""
    resolved = resolve(settings)
    return {"provider": resolved.provider, "cli": resolved.cli, "api_key": resolved.key,
            "model": resolved.model, "reasons": resolved.reasons}


# ---------------------------------------------------------------------------------------------
# providers
# ---------------------------------------------------------------------------------------------


def _tail(text: str, limit: int = 400) -> str:
    text = (text or "").strip()
    return text if len(text) <= limit else "…" + text[-limit:]


def _stream_cli(argv, *, input, timeout, cwd, env, emit, cancel=None):
    """Read public JSONL messages and connection diagnostics, never reasoning items."""
    # A large prompt can fill a pipe before the CLI reads stdin, blocking cancellation.
    with tempfile.TemporaryFile(dir=cwd) as source:
        source.write(input.encode("utf-8"))
        source.seek(0)
        return _read_cli(argv, source, timeout, cwd, env, emit, cancel)


def _read_cli(argv, source, timeout, cwd, env, emit, cancel):
    with subprocess.Popen([*argv[:-1], "--json", argv[-1]], stdin=source,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                          cwd=cwd, env=env) as proc:
        errors = []
        capacity = threading.Event()
        def check_capacity(text):
            if "at capacity" in text.lower():
                capacity.set()
        def read_stdout():
            for line in proc.stdout:
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(event, dict):
                    continue
                if event.get("type") in ("error", "turn.failed"):
                    check_capacity(line)
                item = event.get("item") or {}
                if item.get("type") == "agent_message" and item.get("text"):
                    emit({"type": "output", "text": item["text"]})
                elif event.get("type") in ("thread.started", "turn.started", "turn.completed"):
                    emit({"type": "status", "text": event["type"]})
                elif event.get("type") in ("error", "turn.failed"):
                    emit({"type": "status", "text": str(event.get("message") or event.get("error"))[:1000]})
        def read_stderr():
            for line in proc.stderr:
                check_capacity(line)
                errors.append(line)
                if len(errors) > 80:
                    del errors[0]
                markers = ("retry", "reconnect", "falling back", "error:", "warning:")
                if any(word in line.lower() for word in markers):
                    emit({"type": "status", "text": line.strip()[:1000]})
        readers = [threading.Thread(target=read_stdout), threading.Thread(target=read_stderr)]
        for reader in readers:
            reader.start()
        try:
            deadline = time.monotonic() + timeout
            while proc.poll() is None:
                if capacity.is_set():
                    raise AssistError("所选模型当前满载，请切换模型后重试。此次等待已结束。")
                if cancel and cancel.is_set():
                    raise AssistError("已停止本次构思")
                if time.monotonic() >= deadline:
                    raise subprocess.TimeoutExpired(argv, timeout)
                time.sleep(0.1)
            if capacity.is_set():
                raise AssistError("所选模型当前满载，请切换模型后重试。此次等待已结束。")
        except BaseException:
            proc.kill()
            proc.wait()
            raise
        finally:
            for reader in readers:
                reader.join()
        return subprocess.CompletedProcess(argv, proc.returncode, "", "".join(errors))


def run_cli(system: str, user: str, model: str | None = None,
            timeout: float = CLI_TIMEOUT, *, effort: str = "low", emit=None,
            cancel=None) -> tuple[dict, str | None]:
    """A non-interactive Codex completion, isolated from the project and user config.

    Authentication still comes from the existing Codex login. No API key is injected.
    The schema and final reply use temporary files; lyrics never go on the command line.
    """
    exe = cli_path()
    if exe is None:
        raise AssistError(NO_CLI)
    log.info("assist: asking codex via cli (model=%s, timeout %.0fs, %d-char message)",
             model or "default", timeout, len(user))
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="yue2-assist-") as directory:
        cwd = Path(directory)
        schema_path, output_path = cwd / "schema.json", cwd / "answer.json"
        schema_path.write_text(json.dumps(CLI_SCHEMA), encoding="utf-8")
        argv = [exe, "-a", "never", "exec", "--ignore-user-config", "--ephemeral",
                "--skip-git-repo-check", "--sandbox", "read-only", "--color", "never",
                "-c", "features.shell_tool=false", "-c", "features.hooks=false",
                "-c", "features.plugins=false", "-c", "features.apps=false",
                "-c", f"model_reasoning_effort={json.dumps(effort)}", "-c", "project_doc_max_bytes=0",
                "-c", "web_search=\"disabled\"",
                "--output-schema", str(schema_path), "--output-last-message", str(output_path)]
        if model:
            argv += ["--model", model]
        # Instructions precede the task on stdin, not argv. No shell or agent action
        # is needed to fill a form. apply_fields preserves absent-versus-null semantics.
        message = (system + "\n\nReturn only the schema-constrained song JSON. Do not use tools, "
                   "read files, or run commands. Put only changed fields in apply_fields. "
                   "Use null for unused properties; cfg_scale:null resets CFG only when "
                   "cfg_scale is listed in apply_fields. Include notes there if present.\n\n" + user)
        try:
            if emit:
                proc = _stream_cli([*argv, "-"], input=message, timeout=timeout,
                                   cwd=cwd, env=cli_env(), emit=emit, cancel=cancel)
            else:
                proc = subprocess.run([*argv, "-"], input=message, capture_output=True, text=True,
                                      timeout=timeout, cwd=cwd, env=cli_env())
        except subprocess.TimeoutExpired:
            log.warning("assist: codex cli timed out after %.0fs", timeout)
            raise AssistError(f"Codex CLI timed out after {timeout:.0f}s") from None
        except OSError as error:
            log.warning("assist: could not run the codex cli: %s", error)
            raise AssistError(f"could not run the Codex CLI: {error}") from None
        elapsed = time.monotonic() - started
        log.debug("assist: codex cli exit %d after %.1fs", proc.returncode, elapsed)
        if proc.returncode:
            detail = _tail(proc.stderr) or f"exit status {proc.returncode}"
            log.warning("assist: codex cli failed (exit %d after %.1fs): %s",
                        proc.returncode, elapsed, detail)
            raise AssistError(f"Codex CLI failed: {detail}")
        try:
            output = json.loads(output_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raise AssistError("Codex returned no structured output") from None
    if not isinstance(output, dict) or not isinstance(output.get("apply_fields"), list):
        raise AssistError("Codex returned no structured output")
    selected = output.pop("apply_fields")
    if any(not isinstance(k, str) or k not in SCHEMA["properties"] for k in selected):
        raise AssistError("Codex returned unusable fields")
    return {k: v for k, v in output.items() if k in selected}, model


def _post_json(url: str, headers: dict, body: dict, timeout: float) -> dict:
    """The one network call of the API provider (tests replace it)."""
    data = json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=data, headers=headers, method="POST")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def _http_error_message(error: urllib.error.HTTPError) -> str:
    if error.code == 401:
        return "API key rejected"
    if error.code == 429:
        return "rate limited by the Anthropic API; try again in a moment"
    try:
        detail = json.loads(error.read().decode("utf-8"))
        message = detail["error"]["message"]
    except (ValueError, KeyError, TypeError, AttributeError, OSError):
        message = error.reason
    return f"Anthropic API error {error.code}: {message}"


def run_api(system: str, user: str, model: str, key: str,
            timeout: float = API_TIMEOUT) -> tuple[dict, str | None]:
    """One Messages API call with a forced ``tool_use`` so the answer is exactly ``SCHEMA``."""
    headers = {"x-api-key": key, "anthropic-version": API_VERSION, "content-type": "application/json"}
    body = {
        "model": model,
        "max_tokens": API_MAX_TOKENS,
        "system": system,
        "messages": [{"role": "user", "content": user}],
        "tools": [{"name": TOOL_NAME, "description": TOOL_DESCRIPTION, "input_schema": SCHEMA}],
        "tool_choice": {"type": "tool", "name": TOOL_NAME},
    }
    log.info("assist: asking claude via api: POST %s model=%s (timeout %.0fs, %d-char message)", API_URL,
             model, timeout, len(user))
    started = time.monotonic()
    try:
        payload = _post_json(API_URL, headers, body, timeout)
    except urllib.error.HTTPError as error:
        message = _http_error_message(error)
        log.warning("assist: anthropic api returned HTTP %d after %.1fs: %s", error.code,
                    time.monotonic() - started, message)
        raise AssistError(message) from None
    except TimeoutError:
        log.warning("assist: anthropic api timed out after %.0fs", timeout)
        raise AssistError(f"Anthropic API timed out after {timeout:.0f}s") from None
    except urllib.error.URLError as error:
        if isinstance(error.reason, TimeoutError):
            log.warning("assist: anthropic api timed out after %.0fs", timeout)
            raise AssistError(f"Anthropic API timed out after {timeout:.0f}s") from None
        log.warning("assist: could not reach the anthropic api: %s", error.reason)
        raise AssistError(f"could not reach the Anthropic API: {error.reason}") from None
    except (OSError, ValueError) as error:
        log.warning("assist: anthropic api request failed: %s", error)
        raise AssistError(f"Anthropic API request failed: {error}") from None
    elapsed = time.monotonic() - started
    usage = payload.get("usage")
    if isinstance(usage, dict):
        log.info("assist: anthropic api usage after %.1fs: input_tokens=%s output_tokens=%s", elapsed,
                 usage.get("input_tokens"), usage.get("output_tokens"))
    if payload.get("stop_reason") == "refusal":
        log.warning("assist: claude declined the request (stop_reason=refusal) after %.1fs", elapsed)
        raise AssistError("Claude declined this request")
    for block in payload.get("content") or []:
        if isinstance(block, dict) and block.get("type") == "tool_use":
            if isinstance(block.get("input"), dict):
                return block["input"], payload.get("model") or model
    log.warning("assist: anthropic api answered after %.1fs without a tool_use block (stop_reason=%s)",
                elapsed, payload.get("stop_reason"))
    raise AssistError("AI assistant returned no structured output")


# ---------------------------------------------------------------------------------------------
# entry points
# ---------------------------------------------------------------------------------------------


@dataclass
class AssistResult:
    fields: dict
    notes: str | None
    provider: Provider
    model: str | None
    seconds: float

    def to_api(self) -> dict:
        return {"fields": self.fields, "notes": self.notes, "provider": self.provider, "model": self.model,
                "seconds": self.seconds}


def assist(settings: dict, *, prompt: str, page: str = "create", context: dict | None = None,
           cli_model: str | None = None, effort: str = "low", emit=None, cancel=None) -> AssistResult:
    """Resolve the provider, run it and return cleaned fields. Blocking: call it off the event loop."""
    resolved = resolve(settings, cli_model=cli_model)
    context_keys = sorted(k for k in FIELD_KEYS if (context or {}).get(k) not in (None, ""))
    provider = resolved.provider or f"unavailable ({'; '.join(resolved.reasons)})"
    log.info("assist: request page=%s prompt=%d chars context=%s provider=%s model=%s", page, len(prompt),
             ",".join(context_keys) or "none", provider, resolved.model or "default")
    log.debug("assist: prompt starts: %r", prompt[:80])
    if resolved.provider is None:
        raise AssistUnavailable(resolved.reasons)
    user = build_user_message(prompt, page, context)
    started = time.monotonic()
    try:
        if resolved.provider == "cli":
            options = {"effort": effort, "emit": emit, "cancel": cancel} if emit or effort != "low" else {}
            raw, used = run_cli(SYSTEM_PROMPT, user, resolved.model, **options)
        else:
            raw, used = run_api(SYSTEM_PROMPT, user, resolved.model, api_key(settings))
        fields = clean(raw, page)
    except AssistError as error:
        log.warning("assist: failed via %s after %.1fs: %s", resolved.provider, time.monotonic() - started,
                    error)
        raise
    notes = fields.pop("notes", None)
    seconds = round(time.monotonic() - started, 2)
    log.info("assist: assistant answered via %s in %.1fs: fields=[%s] notes=%s model=%s", resolved.provider,
             seconds, ", ".join(fields), "yes" if notes else "no", used or resolved.model or "default")
    return AssistResult(fields=fields, notes=notes, provider=resolved.provider, model=used or resolved.model,
                        seconds=seconds)


def test(settings: dict) -> AssistResult:
    """The Settings page's "Test" button: the smallest real round trip through the resolved provider."""
    return assist(settings, prompt="Connection test: reply with the title 'ok' and nothing else.")
