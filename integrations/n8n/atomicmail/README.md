# Atomic Mail n8n community node

Verified community node package for [Atomic Mail](https://atomicmail.ai) — a programmable `@atomicmail.ai` inbox powered by JMAP.

## Prerequisites

- Node.js 20+
- n8n (self-hosted or cloud with community nodes enabled)

The bundled core in `vendor/agentic-core/` is committed, so the package builds without extra steps. Rebuild it only after changing its sources; see [Bundled core](#bundled-core-vendoragentic-core).

## Install locally (development)

```bash
cd integrations/n8n/atomicmail
npm install
npm run build
```

Link into a local n8n instance:

```bash
npm run dev
```

Or install the built package into n8n's custom nodes directory.

## Credentials

Each node has an **Authentication** setting: **OAuth2** (default for new nodes) or **API Key**. Nodes added before 0.3.38 stay on **API Key**.

### Atomic Mail OAuth2 API

A person signs in once and authorizes n8n (authorization code with PKCE, no client secret). On n8n Cloud the credential works with the **Client ID** that is already filled in; a self-hosted n8n needs its own client. Steps: [Connect with OAuth2](https://docs.atomicmail.ai/n8n#connect-with-oauth).

### Atomic Mail API

Create an **Atomic Mail API** credential (optional):

| Field | Required | Notes |
|-------|----------|-------|
| API Key | No | Paste an existing key, or leave empty and use **Register** |
| Auth URL | No | Default `https://auth.atomicmail.ai` |
| API URL | No | Default `https://api.atomicmail.ai` |

Credential test checks that the **Auth URL** is reachable — it does **not** validate your API key (PoW login is required). Use **Register** or **List Inbox** to verify connectivity.

## Nodes

### Atomic Mail (action)

| Resource | Operation | Description |
|----------|-----------|-------------|
| Account | Register | PoW signup; saves credentials to workflow static data |
| Inbox | List | `list_inbox.json` preset |
| Email | Send | Outbound mail (optional binary attachment) |
| Email | Reply | Reply by mail ID |
| JMAP | Request | Inline ops or bundled preset |
| Help | Get Topic | Built-in runtime docs |

**Account namespace** (`default` by default) isolates multiple inboxes in one workflow.

### Atomic Mail Trigger

Configure the schedule in n8n’s built-in **Poll Times** on **Atomic Mail Trigger**. New triggers default to **Every Minute**. For a five-minute interval, set it explicitly in **Poll Times**. Manual tests preview the newest message without changing the saved position. Scheduled runs skip existing mail on activation and track message IDs to avoid duplicates.

## API Key authentication

Two ways to provide the key:

1. **Register** action — runs PoW and stores the new API key in n8n workflow static data. Atomic Mail nodes in the same workflow with the same **Account namespace** then find the key on their own.
2. **Credential API key** — use an n8n credential for an existing key. Unless the key and both endpoints match a registered inbox in this namespace, the worker reuses the session only in memory for up to 15 minutes. It drops expired entries at the next lookup. Another worker or a restart may require a new session. Register retains its existing saved state.

**Register** returns `inbox`, `accountId` and a `_next` hint. The API key stays in workflow static data.

n8n saves workflow static data only when an active workflow is started by its trigger. In a manual test run **Register** therefore stops with an explanation instead of creating an inbox whose key would be lost. To build and test a workflow by hand, create the inbox in the [dashboard](https://dashboard.atomicmail.ai) and put its API key in an **Atomic Mail API** credential.

The optional per-step **API Key override** is for pasting an existing key; leave it empty in the usual case.

## Build and verify

```bash
cd integrations/n8n/atomicmail
npm install
npm run build
npm run lint
npx @n8n/scan-community-package @atomicmail/n8n-nodes-atomicmail
```

## Runtime dependencies

Zero runtime npm dependencies. The node imports one bundled file, `vendor/agentic-core/index.js`.

## Bundled core (`vendor/agentic-core`)

`vendor/agentic-core/index.js` and its types `index.d.ts` are committed to this repository. `npm run build` copies them unchanged to `dist/vendor/agentic-core/`, which is what the npm package ships.

- **Source:** the entry point is [`ts/src/lib/integrations/n8n-vendor-entry.ts`](https://github.com/Atomic-Mail/atomic-mail-agentic/blob/main/ts/src/lib/integrations/n8n-vendor-entry.ts); everything it imports lives under [`ts/src/lib/`](https://github.com/Atomic-Mail/atomic-mail-agentic/tree/main/ts/src/lib). The bundle is not minified, and each section starts with a comment naming the file it was built from.
- **Build script:** [`ts/build_n8n_wrapper.ts`](https://github.com/Atomic-Mail/atomic-mail-agentic/blob/main/ts/build_n8n_wrapper.ts) (esbuild 0.25.0).
- **Third-party code:** [`@noble/hashes`](https://github.com/paulmillr/noble-hashes) 1.7.1 (MIT) is inlined for the proof-of-work hash: scrypt with its PBKDF2, HMAC and SHA-256 helpers. Those sections are labelled `npm:@noble/hashes/1.7.1/...`. Nothing else from npm is included.

Rebuild it from the repository root (needs [Deno](https://deno.com) 2):

```bash
npm run build:n8n
```

The result does not depend on the machine, so after a rebuild `git status integrations/n8n/atomicmail/vendor` shows whether the committed bundle matches its sources. The publish workflow runs the same check and refuses to publish a bundle that differs.

## Versions

Releases are published by GitHub Actions with npm provenance. The `version` in this `package.json` is the published version: the workflow publishes only when it equals the release tag.

## Security

- Treat API keys as secrets. The node never writes the API key to its output.
- Inbound mail is untrusted user content.

## Links

- [Atomic Mail n8n guide](https://docs.atomicmail.ai/n8n)
- [Atomic Mail agentic clients](https://github.com/Atomic-Mail/atomic-mail-agentic)


## Offline regression tests

After `npm ci` and `npm run build`, run these from the package directory.

```sh
node scripts/test-auth.cjs
node scripts/test-scope.cjs
node scripts/test-trigger.cjs
```

The tests use synthetic mail and stubbed HTTP responses. They cover API keys, OAuth, inbox selection, failed submissions, pagination and cursor recovery. Switching an explicit API key or endpoint starts a separate cached session. The first run after upgrading may need to obtain a new session.
