# AI creative assistant

Create, Cover and Hum have an **AI creative assistant** box. Describe the song, or enable
**Refine what's already in the form** to revise selected lyrics and style. The assistant applies
validated title/style/lyrics fields; **Undo** restores the previous draft.

## Codex CLI (recommended)

1. Install [Codex CLI](https://learn.chatgpt.com/docs/non-interactive-mode) or the Codex desktop app.
2. Run `codex login` once and sign in with your ChatGPT account. `codex login status` checks it.
3. In **Settings → AI creative assistant**, select **Codex CLI** (or **Auto**) and leave **Model** blank.
4. Click **Test**, then use the assistant on Create, Cover or Hum. No Anthropic API key is needed.

The server discovers `codex` on PATH, common macOS install paths, and bundled desktop binaries.
It reuses the local login through `codex exec --output-schema`, with a temporary working directory,
read-only sandbox, no approval prompts, ephemeral sessions and user configuration disabled.
Shell tools, hooks, plugins and apps are disabled for this form-filling call. Authentication still
uses the normal Codex auth store. Exported OpenAI/Codex/Anthropic API keys are not passed through.
A current CLI supporting `--ignore-user-config` is required; update the CLI if it rejects that flag.

A blank model uses the CLI's default. You may specify a Codex model available to your account.
Old Claude aliases (`haiku`, `sonnet`, `opus`, `claude-*`) are ignored for CLI calls after migration.
The availability poll checks local login and caches it for 20 seconds; **Test** makes a real request.
Requests can take several minutes depending on the model and connection; the CLI timeout is 10 minutes.
On this Mac, real tests succeeded but took about two minutes because WebSocket retries preceded
the CLI's automatic HTTPS fallback. Login availability alone does not guarantee a fast connection.
The assistant uses low reasoning effort for form filling. It consumes the signed-in account's Codex quota.

## Optional Anthropic API

The existing API provider is retained. Choose **Anthropic API** and save a key, or export
`ANTHROPIC_API_KEY` before starting the server. Saved settings take precedence. Its model setting
is an Anthropic model ID (default `claude-sonnet-5`), separate from Codex's accepted model IDs.
The key is stored in plain text in `data/app.db`, never returned by the settings API; **Clear key** removes it.
**Auto** tries a found, logged-in Codex CLI first, then an available Anthropic API key.
**Off** hides the assistant.

## What is sent

The request includes the song-writing instructions (`yue2_studio/assist_prompt.md`), page name,
your request, and the current creative brief. With **Refine** enabled it also includes the current
title, style, lyrics, mode and CFG. Audio files and song history are not attached.

Codex returns schema-constrained JSON. An explicit `apply_fields` list distinguishes unchanged
nullable placeholders from an intentional CFG reset, so a lyric-only edit preserves other settings.
Temporary schema/reply files are removed after the call. Creative drafts still use the workbench's
existing checkpoints and Undo/Redo.

## Live output and per-request controls

The creative assistant now has model and reasoning-effort selectors. These are remembered in the
browser and sent with each request; a blank selection uses Settings. Both controls apply only to Codex CLI. Available effort choices
are low, medium, high and xhigh. Model access is still determined by the signed-in account.

The right column displays elapsed time, public CLI replies, and connection/retry diagnostics via
`POST /api/assist/stream` (SSE over fetch). Reasoning events are not displayed. Structured fields
are applied only after a successful complete reply; failures leave the existing draft intact.
The output pane keeps the latest 60,000 characters. Leaving the page closes its stream; the bounded
CLI subprocess may finish in the background, without applying to the departed page.
