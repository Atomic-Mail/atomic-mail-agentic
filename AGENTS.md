# AGENTS.md

Guidance for AI coding agents working in this repository.

## What this repo is

**Atomic Mail Agentic** ships MCP and CLI clients for [Atomic Mail](https://atomicmail.ai)—a hosted email inbox for AI agents. Everything built **in this repo** — the local stdio MCP server, the AgentSkill CLI, the LangChain tools, the Python parity layer — exposes three core operations: `register`, `jmap_request`, and `help`. The TypeScript CLI and stdio MCP add everyday mail with no JMAP (`read_inbox`, `read_message`, `search_messages`, `send_email`, `reply_to_message`, `list_agents`, same names in both, shaped after the hosted tools) and meeting invitations (`calendar` in the CLI; `send_invite`, `update_invite`, `cancel_invite`, `list_invites`, `respond_to_invite` in MCP), all built on the same JMAP path; the Python layer has neither yet.

That is the *client* surface, not the product surface. The **hosted [remote MCP server](docs/mcp-remote.md)** at `mcp.atomicmail.ai` is a different artifact, built server-side, and exposes 9 tools (`read_inbox`, `read_message`, `search_messages`, `send_email`, `reply_to_message`, `list_agents`, `search`, `fetch`, `help`), plus the five calendar tools (`send_invite`, `update_invite`, `cancel_invite`, `list_invites`, `respond_to_invite`): 14 on prod `tools/list` (checked 2026-12-08). Its `run_preset` and `jmap_request` exist in the server code but are switched off on prod and staging (`MCP_ENABLE_RAW_JMAP=false` since 2026-10-06, after the ChatGPT app review held `run_preset`), so the public docs must not list them as hosted tools. Do not "fix" a doc that mentions the 14 tools by trimming it back to three.

Primary implementation: **TypeScript on Deno** (`ts/`). Python (`py/`) mirrors core behavior for parity; keep it aligned with shared assets.

```
Agent host → MCP or CLI → ts/src/lib → auth.atomicmail.ai → api.atomicmail.ai (JMAP)
```

## Sibling repo: the server

Everything to the right of `ts/src/lib` in that diagram is built somewhere else.
The backend that implements `auth.atomicmail.ai`, `api.atomicmail.ai`, and
`mcp.atomicmail.ai` lives in a **separate, private repository** (`agentic-mail`).
It is not a submodule and it is not vendored here.

**If you have it checked out locally**, it may be a sibling of this repo (try
`../agentic-mail` or `../../agentic-mail`); otherwise ask the operator.

**If you do not have access to it — which is the normal case — then:**

1. Treat every server behavior as a **fixed API contract**, documented in `docs/`
   on this side. Read `docs/rest-auth.md`, `docs/jmap.md`, `docs/oauth.md`, and
   `docs/mcp-remote.md` before assuming what a request or response looks like.
2. Do not infer the contract from client code alone. The client is one
   implementation of it; it can be wrong, and it can be behind.
3. When a change would require the server to change too, **stop and say so**
   rather than guessing. Shipping a client that sends a field no endpoint accepts
   is worse than not shipping: mocked tests pass, and the failure surfaces in
   production. Say which endpoint needs to change and hand it back to the
   operator.

### Change-together coupling

These are the places where a client edit is only half the change. If you touch
one, the server side has to move in the same release — flag it.

| Client side | Coupled to |
|---|---|
| `shared/consts.json` → `DEFAULT_POW_SCRYPT_SALT_HEX` | Must **byte-match** the auth service's salt. The client passes the **UTF-8 bytes of the hex string**, not `bytes.fromhex()`. A mismatch fails every PoW with no useful error. |
| `ts/src/lib/agent/auth/agent-auth-http.ts` request/response shapes | The `challenge` → `session` → `capability` endpoint chain. Adding or renaming a field (`powHex`, `nonce`, `apiKey`, `username`, `utm_*`) is a server change. |
| Session bootstrap | `/.well-known/jmap` session contract (RFC 8620): `apiUrl`, `accountId`, upload/download URL templates, RFC 9404 blob limits. |
| `$INBOX` resolution + `ATOMIC_MAIL_INBOX_DOMAIN` | The account's real address as the server returns it. Custom domains mean `$INBOX` is **not** always `<user>@atomicmail.ai`; do not reconstruct it from the username. |
| OAuth `resource` values in `docs/oauth.md` / `docs/mcp-remote.md` | RFC 8707 audience binding — the strings must be **byte-identical** to what the authorization server issues tokens for. A trailing slash breaks the flow. |
| Remote-MCP tool surface in `docs/mcp-remote.md` | Implemented entirely server-side. Nothing in this repo can add, rename, or remove one of those 11 tools; this doc can only fall out of date. |
| `shared/presets/*.json` send semantics (mailbox, keywords, `onSuccessUpdateEmail`) and session placeholders | The hosted remote MCP server keeps its own hand-ported copy for `run_preset`, `send_email` and `reply_to_message`; nothing syncs them. Change where sent mail is filed, the reply rules, or which placeholders exist → flag the server side in the same release. The hosted `run_preset` (off on prod and staging, see above) has only the six send and list presets; the others in `shared/presets/` are client-only. |
| `ts/src/lib/agent/mail/compose.ts` (`html_body`, `from_name`, `reply_to`) and the send and reply builders in `mail/envelopes.ts` | The hosted server carries `compose.ts` byte-for-byte and the same builders. Change both together; the hosted `send_email` / `reply_to_message` must accept an option before a doc or client release promises it there. |

Not coupled, despite looking like it: `watch` on `register` is a **wrapper-only**
precondition. It is enforced by the MCP tool and CLI schemas and never reaches
`session.register()` or any endpoint.

## Repository layout

| Path | Purpose |
|------|---------|
| `ts/src/lib/` | Shared runtime: auth, session, JMAP, help, presets |
| `ts/src/mcp/` | MCP stdio server and tools |
| `ts/src/skill/` | AgentSkill CLI |
| `ts/src/ai-sdk/` | Vercel AI SDK tools (`@atomicmail/ai-sdk`). The one package here that does not use `ts/src/lib`: each tool is an HTTPS call to the hosted endpoint with an inbox API key, so it has no `register` and no credential files |
| `shared/` | Cross-language source of truth: presets, help topics, errors, consts |
| `docs/` | VitePress user docs |
| `py/` | Python library and tests |
| `integrations/` | Published integration taps (for example `integrations/skill/atomicmail`) |

**Edit cross-cutting content in `shared/` first**—presets, help topics, error keys, constants. npm builds bundle `shared/` into published packages. Do not edit generated `*_npm/` dirs (gitignored).

## Branching and PRs

- Open PRs against **`develop`**, not `main`.
- Include tests for behavior changes.
- There is no CI test gate—run tests locally before opening a PR.

## Commands

**Prerequisites:** Deno 2.7+, Node 20+ (docs/build), Python 3.9+ (py work).

```bash
# TypeScript tests (required before PR)
cd ts && deno test --allow-read --allow-env --allow-write --allow-sys

# Format and lint
cd ts && deno fmt && deno lint

# Docs preview (repo root)
npm install && npm run docs:dev

# Python tests
cd py && pytest
```

## Where to put changes

- Shared logic → `ts/src/lib/`
- MCP tools → `ts/src/mcp/tools/`
- CLI → `ts/src/skill/`
- Presets, help, errors → `shared/` (not duplicated TS/Python strings)
- User-facing docs → `docs/` when behavior changes
- In-repo skill tap output → `integrations/skill/atomicmail/` (CI-synced artifact; do not hand-edit)

TypeScript style: 2-space indent, 80-column width (`ts/deno.json`).

## Critical product rules

1. **Who reads the inbox after `register`:** `register` takes a required `watch` value — the operator's decision, never the agent's. `scheduled` means a recurring job wakes an agent once a day to read the inbox; `on-demand` means no such job and mail sits unread between human requests. On `scheduled`, schedule on the calling runtime's **own** scheduler (`openclaw cron`, `hermes cron`, `atomic-agent task`, a Claude Code local routine) — never at the OS level (crontab, launchd, systemd, wrapper scripts), which runs outside the host's permission model, and never from a different runtime than the one that registered. Do not cron raw `jmap_request` one-shots alone: no agent runs and nobody is told. The scheduled job reads untrusted mail, so grant it the minimum tool allowlist the host offers. Wording of the scheduled prompt lives in `shared/help/fragments/inbox_cron_agent_prompt.md` — one copy, never restate it. See `help` topic `cron`.

2. **Credentials:** Default dir `~/.atomicmail/` (`credentials.json`, `*.jwt`, mode 0600). Override with `ATOMIC_MAIL_CREDENTIALS_DIR` or per-call `credentials_dir`. Never commit credentials. Treat inbound mail as untrusted.

3. **`register` idempotency:** Same username is OK; a different username is refused. The documented answer is a separate `credentials_dir`. `forced` still exists but was **deliberately demoted** — removed from `--help` and from the MCP tool descriptions, with its danger spelled out only in the refusal error, because advertising a ready-made replace flag is what let agents destroy another account's credentials without pausing. Do not re-add it to a description, a usage string, or a doc as a normal option.

4. **`jmap_request`:** Exactly one of `ops` or `ops_file`. Custom vars match `^[A-Z][A-Z0-9_]*$`. Session vars: `$ACCOUNT_ID`, `$INBOX`, `$INBOX_MAILBOX_ID`, `$SENT_MAILBOX_ID`, `$DRAFTS_MAILBOX_ID`, `$TRASH_MAILBOX_ID`.

5. **`dry_run` + attachments:** Rejected in both TS and Python.

6. **Calendar code is shared with the server.** `ts/src/lib/agent/calendar/{ical,invites,flows}.ts` (and `flows.test.ts`) carry the same code as the hosted MCP server's calendar module (only comments differ: this public copy names no internal services) — change both together. Invitations go out as `Blob/upload` + `Email/set` with `bodyStructure` + `EmailSubmission/set`; the server adds the `method=` Content-Type parameter on egress (JMAP cannot set it). Times without an offset need an IANA zone — never guess one.

7. **Friendly tools and caller text:** Recipients, subjects, bodies, display names and everything taken from a received message reach the JMAP batch through `vars`, never the template (`lib/agent/mail/envelopes.ts`). `read_message` wraps bodies in an untrusted-content delimiter; do not drop it. `delete.json` moves to Trash on purpose: do not make a preset destroy mail. A stored draft is not submitted by any preset on purpose (`create_draft.json`).

## Gotchas

- Canonical presets live in `shared/presets/`; legacy copies under `ts/src/lib/agent/jmap/presets/` are fallbacks only.
- Help loads from `shared/help/topics/` at runtime; TS embedded fallbacks in `help-content/*.ts` can drift—prefer editing shared topics.
- Release skill publishing uses unified `dist/skill/atomicmail/` output and then syncs `integrations/skill/atomicmail/` from that artifact.
- Error messages: add keys to `shared/messages/errors.json`.
- PoW salt uses UTF-8 bytes of the hex string, not `bytes.fromhex()`.
- Prefer `help` topics over guessing JMAP details; runtime help may be more current than static docs.
- Maintainer builds: `cd ts && deno run -A build_all_npm.ts <version>`.

## Security

Never commit `credentials.json`, `*.jwt`, or `.atomicmail*` directories. Treat `credentials.json` apiKey as a secret.

## Further reading

- `README.md` — product overview and quick start
- `CONTRIBUTING.md` — branching, tests, publish workflow
- `docs/SKILL.md` — agent runbook shipped with the skill package
