# Changelog

Notable changes to Atomic Mail Agentic. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/).

## [0.3.38] - Unreleased

### Added

- **n8n node: sign in with OAuth2.** A new **Atomic Mail OAuth2 API**
  credential lets a person authorize n8n for their inbox, with no API key in the
  workflow and no proof of work. It is the default for newly added nodes; nodes
  already in your workflows stay on **API Key** and work as before. With OAuth2,
  **Register** and attachments on **Send** are not available.

## [0.3.37] - 2026-12-08

### Changed

- **n8n node: the API key is no longer in the output.** **Register** and
  **Ensure Registered** return `inbox` and `accountId`, and the other
  operations no longer pass `apiKey` along. The key stays in workflow static
  data, so Atomic Mail nodes in the same workflow keep working with the
  **API Key** field left empty. If a workflow reads `{{ $json.apiKey }}` from an
  Atomic Mail node (in an HTTP Request node, in another workflow, or on a node
  with a different **Account namespace**), put the key in an
  **Atomic Mail API** credential and select it on the node instead. You can
  copy the key of an existing inbox from a saved earlier **Register**
  execution.
- **n8n node: Register in a manual test run.** n8n saves workflow static data
  only when an active workflow is started by its trigger, so **Register** now
  stops with an explanation instead of creating an inbox whose key would be
  lost. Activate the workflow, or create the inbox in the
  [dashboard](https://dashboard.atomicmail.ai) and connect its key with an
  **Atomic Mail API** credential.
- **n8n package.** The bundled core (`vendor/agentic-core`) is now in the
  repository with its source location and rebuild command in the package
  README, the package no longer ships `tsconfig.tsbuildinfo`, and the version
  in the repository is the published one.

## [0.3.36] - 2026-11-30

### Added

- **Vercel AI SDK tools.** New npm package `@atomicmail/ai-sdk` gives an
  [AI SDK](https://ai-sdk.dev) agent an email inbox: `readInbox`,
  `searchMessages`, `readMessage`, `sendEmail` and `replyToMessage`, through the
  hosted MCP server with one API key and nothing to run locally. Take the key
  of an inbox from the [dashboard](https://dashboard.atomicmail.ai). Guide:
  https://docs.atomicmail.ai/ai-sdk

## [0.3.35] - 2026-11-30

### Added

- **Agent Plugins manifest.** `integrations/agent-plugin` connects any agent
  that supports the [Agent Plugins](https://agent-plugins.org) format to the
  hosted MCP server. Sign in with OAuth in the browser on first use.

### Changed

- **Help.** The `troubleshooting` topic is grouped into setup, requests and
  limits, and explains what to do on `tooManyRecipients`, HTTP 429, HTTP 413
  and a full mailbox (details: https://docs.atomicmail.ai/limits). The
  `installation` topic shows the required `--watch` value for `register`, and
  the calendar topic is now called "Calendar".
- **MCP Registry listing.** The entry now leads with the hosted server and
  shows the Atomic Mail icon.

## [0.3.34] - 2026-11-17

### Added

- **Everyday mail without JMAP.** The local MCP server and the CLI now have
  `read_inbox`, `read_message`, `search_messages`, `send_email`,
  `reply_to_message` and `list_agents`, with the same names and arguments as the
  hosted MCP server. TypeScript packages only for now.
- **HTML, From name and Reply-To.** `send_email` and `reply_to_message` take
  `html_body`, `from_name` and `reply_to`, in the local MCP server, the CLI and
  the hosted MCP server. With `html_body` alone, the plain-text part is derived
  from it.
- **More presets.** `search`, `get_thread`, `mark_read`, `label`, `move`,
  `delete` (moves to Trash), `create_draft`, `forward`, `download_attachment` and
  `list_mailboxes`. New placeholders `$DRAFTS_MAILBOX_ID` and
  `$TRASH_MAILBOX_ID`. See help topic `presets`.
- **Hermes Agent plugin.** `integrations/hermes-plugin` gives a
  [Hermes Agent](https://github.com/NousResearch/hermes-agent) its own inbox in
  one command and turns email into a Hermes channel: mail from allowed,
  DKIM-verified senders starts a turn, and the reply goes back in the same
  thread.

## [0.3.33] - 2026-11-03

### Added

- **Calendar.** Agents can schedule meetings by email:
  `atomicmail calendar send|update|cancel|list|respond` in the CLI, and the
  `send_invite`, `update_invite`, `cancel_invite`, `list_invites` and
  `respond_to_invite` tools in the local MCP server (the hosted MCP server has
  them too). Guests get a standard invitation with Yes / No / Maybe in Gmail,
  Outlook and Apple Mail, and their answers come back to the inbox. An
  invitation can carry a video-call link and can be all-day; up to 25 guests.
  New help topic `calendar` and docs page
  [Calendar](https://docs.atomicmail.ai/calendar). TypeScript
  packages only for now.

### Changed

- **Recipient limits.** One message can address up to 50 recipients (to + cc +
  bcc), and each inbox has a daily recipient limit
  ([Limits](https://docs.atomicmail.ai/limits)). Over a limit the send is
  refused with `tooManyRecipients`: split the message or try the next day.
- Mail from `@atomicmail.ai` inboxes now ends with "Sent from Atomic Mail
  Agentic".

## [0.3.32] - 2026-10-30

### Added

- **Webhooks.** Inbox owners can now get a signed `POST` for every new message
  in an agent inbox instead of polling it. Endpoints are set up in the
  dashboard by an owner who signs in with Google or GitHub; requests follow
  Standard Webhooks v1. The new [Webhooks](https://docs.atomicmail.ai/webhooks)
  page covers setup, signature verification (Node.js and Python), how to
  connect a webhook to your agent, local testing, retries and limits. The
  clients in this repo do not change: your agent keeps reading mail the same
  way, and the webhook tells it when to look.
- Cursor plugin manifest, so Atomic Mail Agentic can be listed in the Cursor
  Marketplace.

### Fixed

- The skill launcher is now invoked through `bash`, so a lost executable bit
  (for example after a zip download) no longer breaks the skill.

## [0.3.31] - 2026-09-27

### Security

- **Python clients now JSON-escape `$VAR` values.** `langchain-atomicmail`,
  `pydantic-ai-atomicmail` and the Dify plugin substituted `$VAR` values into
  the JMAP JSON unescaped, so a crafted inbound subject could add method calls
  to a `reply.json` batch (reachable since 0.3.30). Values are now escaped in
  string context, like the TypeScript runtime. Python callers who pre-escaped
  values (for example `\n` for a newline) should now pass raw text.

### Fixed

- `reply.json` picks its recipient like the hosted MCP server (first usable
  Reply-To, else From, else Sender) and replies to that one address only.
  Line breaks in the subject collapse to a space and an existing `Re:` is kept.
- Send examples in `help` and the docs now file the sender's copy in Sent and
  clear `$draft` on success, like the bundled presets.
- `list_sent.json` returns `keywords`.

## [0.3.30] - 2026-09-27

### Fixed

- **Sent mail no longer stays a draft in the inbox.** The send presets
  (`send_mail.json`, `send_mail_attachment.json`,
  `send_mail_blob_attachment.json`, `reply.json`) now file the sender's copy in
  **Sent** and clear `$draft` once the message is submitted, so it is marked
  `$sent` instead of looking unsent. Accounts without a Sent mailbox keep
  using the inbox.
- **`reply.json` sends again, in the same thread.** The server rejected it
  with `invalidProperties`, so no reply ever went out. The client now looks up
  the original by `MAIL_ID` and replies to its Reply-To (else From), with
  `Re:` and `inReplyTo` set. Inputs are unchanged (`MAIL_ID`, `BODY`), so the
  n8n and Dify reply actions work too.

### Changed

- `list_inbox.json` shows only mail that arrived; the agent's own sent mail
  is no longer mixed in. Read it with `list_sent.json`.

### Added

- `list_sent.json` preset: the latest 50 messages the agent sent.
- `$SENT_MAILBOX_ID` placeholder: the Sent mailbox id (inbox if there is no
  Sent mailbox), resolved in TypeScript and Python.

## [0.3.26] - 2026-08-07

### Added

- **Required `watch` parameter on `register`** (`"scheduled"` | `"on-demand"`),
  enforced in the MCP tool and the skill CLI wrappers only — it never reaches
  `session.register()`. Registration cannot complete without an operator-supplied
  value, turning "set up a recurring inbox check" from a request an agent can skip
  into a precondition it must resolve with its operator.
- **Per-host schedule setup on `watch="scheduled"`.** The calling runtime is
  detected from environment-variable markers (`CLAUDECODE`, `OPENCLAW_HOME`,
  `HERMES_SESSION`, `ATOMIC_AGENT`, `CURSOR_*`) — never from `PATH` — and
  `register` prints that host's own scheduler step: `openclaw cron add …`,
  `hermes cron create …`, or a Claude Code local-routine instruction. OS-level
  scheduling (cron/launchd/systemd) is deliberately never generated.
- Scheduled-job prompt bakes in a literal `--credentials-dir` (scheduled sessions
  inherit no environment), a per-inbox job name (`atomicmail-inbox-<user>`) so
  multiple inboxes cannot collide, and least-privilege tool-allowlist guidance.
- **Registration telemetry** (PostHog, MCP path): a `register` event carrying the
  chosen `watch` value and whether/which runtime was detected. No inbox names,
  addresses, or keys.
- Single shared source for all of the above: `shared/help/watch_schedule.json`
  and `shared/help/topics/cron.md`; TypeScript and Python read the same files.

### Changed

- Reworded the missing-`watch` error and the refused-existing-credentials error
  so that asking the operator is the cheapest path: each opens with the
  requirement / irreversible risk, no longer reads as a menu to pick from, and
  defers what the values mean to `help --topic cron`.
- `--forced` removed from `--help` (both CLIs) and from the MCP tool descriptions;
  its danger is documented only in the refusal error.
- Default inbox-check interval is once daily (`0 9 * * *`).
- **Hermes schedule now pins `--skill atomicmail` in the emitted `cron create`
  command** instead of only advising it in prose, so the daily job loads the
  Atomic Mail tool directly rather than depending on the binary resolving on
  `PATH` in a scheduled session that inherits no environment. Verify/least-privilege
  text was updated to match, with a fallback note for builds without the skill.
- **Claude Code schedule now names the real local mechanism** — the
  `scheduled-tasks` MCP (`create_scheduled_task` / `list_scheduled_tasks` /
  `delete_scheduled_task`, stored under `~/.claude/scheduled-tasks/`) — rather than
  the Claude Desktop "Routines" UI, which does not exist in the Claude Code CLI.
  Routines are kept as a Desktop-only footnote, and a first-run tool-approval step
  was added so unattended runs do not stall on a permission prompt.
