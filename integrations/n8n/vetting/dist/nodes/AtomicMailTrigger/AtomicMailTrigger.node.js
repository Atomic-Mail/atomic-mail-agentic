"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AtomicMailTrigger = void 0;
const n8n_workflow_1 = require("n8n-workflow");
const jmap_1 = require("../../lib/jmap");
const index_js_1 = require("../../vendor/agentic-core/index.js");
const oauth_1 = require("../../lib/oauth");
const session_1 = require("../../lib/session");
const props_1 = require("../../lib/props");
const PAGE_SIZE = 50;
const MAX_PAGES = 100;
const OVERLAP_MS = 5 * 60 * 1000;
function readPage(body) {
    var _a, _b, _c, _d;
    const methods = body === null || body === void 0 ? void 0 : body.methodResponses;
    if (!Array.isArray(methods))
        throw new n8n_workflow_1.ApplicationError('Invalid JMAP response. Expected methodResponses.');
    for (const entry of methods) {
        if (Array.isArray(entry) && entry[0] === 'error') {
            throw new n8n_workflow_1.ApplicationError('JMAP inbox query failed (' + String((_b = (_a = entry[1]) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : 'unknown') + ').');
        }
    }
    const [query, get] = methods;
    if (!Array.isArray(query) ||
        query[0] !== 'Email/query' ||
        !Array.isArray((_c = query[1]) === null || _c === void 0 ? void 0 : _c.ids) ||
        !Array.isArray(get) ||
        get[0] !== 'Email/get' ||
        !Array.isArray((_d = get[1]) === null || _d === void 0 ? void 0 : _d.list)) {
        throw new n8n_workflow_1.ApplicationError('Invalid JMAP inbox response. Expected Email/query and Email/get.');
    }
    const rows = get[1].list;
    const ids = new Set(query[1].ids);
    if (rows.length !== query[1].ids.length ||
        new Set(rows.map((row) => row === null || row === void 0 ? void 0 : row.id)).size !== ids.size ||
        rows.some((row) => !row ||
            typeof row.id !== 'string' ||
            !row.id ||
            !ids.has(row.id) ||
            typeof row.receivedAt !== 'string' ||
            !Number.isFinite(Date.parse(row.receivedAt)))) {
        throw new n8n_workflow_1.ApplicationError('Incomplete JMAP inbox page. The next poll will retry.');
    }
    return { rows, queryState: query[1].queryState };
}
class AtomicMailTrigger {
    constructor() {
        this.description = {
            displayName: 'Atomic Mail Trigger',
            name: 'atomicMailTrigger',
            icon: {
                light: 'file:../../icons/atomicmail.svg',
                dark: 'file:../../icons/atomicmail.dark.svg',
            },
            group: ['trigger'],
            version: [1, 1.1],
            subtitle: '={{$parameter["authentication"] === "oAuth2" ? "OAuth2" : $parameter["accountId"] || "default"}}',
            description: 'Polls your Atomic Mail inbox at the configured Poll Times and starts the workflow when new mail arrives',
            defaults: {
                name: 'Atomic Mail Trigger',
            },
            inputs: [],
            outputs: [n8n_workflow_1.NodeConnectionTypes.Main],
            polling: true,
            credentials: [
                {
                    name: 'atomicMailOAuth2Api',
                    required: true,
                    displayOptions: {
                        show: { authentication: ['oAuth2'] },
                    },
                },
                {
                    name: 'atomicMailApi',
                    required: false,
                    displayOptions: {
                        show: { authentication: ['apiKey'] },
                    },
                },
            ],
            properties: [
                {
                    displayName: 'Authentication',
                    name: 'authentication',
                    type: 'options',
                    noDataExpression: true,
                    options: [
                        {
                            name: 'API Key',
                            value: 'apiKey',
                            description: 'An inbox that the agent registers and owns',
                        },
                        {
                            name: 'OAuth2',
                            value: 'oAuth2',
                            description: 'A person signs in and authorizes n8n',
                        },
                    ],
                    default: 'apiKey',
                    displayOptions: {
                        show: { '@version': [1] },
                    },
                },
                {
                    displayName: 'Authentication',
                    name: 'authentication',
                    type: 'options',
                    noDataExpression: true,
                    options: [
                        {
                            name: 'API Key',
                            value: 'apiKey',
                            description: 'An inbox that the agent registers and owns',
                        },
                        {
                            name: 'OAuth2',
                            value: 'oAuth2',
                            description: 'A person signs in and authorizes n8n',
                        },
                    ],
                    default: 'oAuth2',
                    displayOptions: {
                        show: { '@version': [1.1] },
                    },
                },
                {
                    displayName: 'Inbox Name or ID',
                    name: 'inbox',
                    type: 'options',
                    typeOptions: {
                        loadOptionsMethod: 'getInboxes',
                    },
                    default: '',
                    description: 'Which inbox to poll. Leave empty when the connection has exactly one inbox. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
                    displayOptions: {
                        show: { authentication: ['oAuth2'] },
                    },
                },
                {
                    displayName: 'Account Namespace',
                    name: 'accountId',
                    type: 'string',
                    default: 'default',
                    description: 'Leave as `default` to match **Register**, or set a unique name for multiple inboxes',
                    displayOptions: {
                        show: { authentication: ['apiKey'] },
                    },
                },
                {
                    displayName: 'API Key (Optional Override)',
                    name: 'apiKey',
                    type: 'string',
                    typeOptions: { password: true },
                    default: '',
                    description: 'Paste an existing key. Leave empty to use the key saved by **Register** or the connected credential.',
                    displayOptions: {
                        show: { authentication: ['apiKey'] },
                    },
                },
            ],
            usableAsTool: true,
        };
        this.methods = {
            loadOptions: {
                async getInboxes() {
                    return await (0, oauth_1.oauthInboxOptions)(this);
                },
            },
        };
    }
    async poll() {
        var _a, _b;
        const nodeStaticData = this.getWorkflowStaticData('node');
        const credentialStaticData = this.getWorkflowStaticData('global');
        const now = Date.now();
        const manual = this.getMode() === 'manual';
        const oauth = this.getNodeParameter('authentication', 'apiKey') === 'oAuth2';
        const accountId = (0, props_1.normalizeAccountId)(this.getNodeParameter('accountId', 'default'));
        const inlineApiKey = oauth ? '' : this.getNodeParameter('apiKey', '');
        const credentials = oauth
            ? undefined
            : (0, session_1.credentialsFromData)(await this.getCredentials('atomicMailApi').catch(() => undefined));
        try {
            const session = oauth
                ? await (0, oauth_1.createOAuthSession)(this, this.getNodeParameter('inbox', ''))
                : await (0, session_1.resolveSessionForExecute)(credentialStaticData, accountId, credentials, inlineApiKey, true, undefined, (_a = this.getWorkflow) === null || _a === void 0 ? void 0 : _a.call(this).id);
            const scope = (oauth ? 'oauth:' : 'api:') + (await session.getPrimaryMailAccountId());
            const sameInbox = nodeStaticData.pollInbox === scope || (!oauth && !nodeStaticData.pollInbox);
            const activationKey = 'atomicMailTriggerStart:' + this.getNode().id;
            const seed = credentialStaticData[activationKey];
            const saved = sameInbox &&
                typeof nodeStaticData.lastPollMs === 'number' &&
                Number.isFinite(nodeStaticData.lastPollMs)
                ? nodeStaticData.lastPollMs
                : undefined;
            const fingerprint = !manual && saved === undefined ? await (0, session_1.scopeDigest)(scope) : undefined;
            const initial = fingerprint &&
                (seed === null || seed === void 0 ? void 0 : seed.scope) === fingerprint &&
                typeof seed.at === 'number' &&
                Number.isFinite(seed.at) &&
                seed.at <= now
                ? seed.at
                : undefined;
            const old = (_b = saved !== null && saved !== void 0 ? saved : initial) !== null && _b !== void 0 ? _b : now;
            const activatedAt = sameInbox && typeof nodeStaticData.pollStartedMs === 'number'
                ? nodeStaticData.pollStartedMs
                : old;
            const since = Math.max(activatedAt, old - OVERLAP_MS);
            const seen = new Map();
            if (sameInbox && Array.isArray(nodeStaticData.pollSeen)) {
                for (const entry of nodeStaticData.pollSeen) {
                    if (Array.isArray(entry) &&
                        typeof entry[0] === 'string' &&
                        typeof entry[1] === 'number' &&
                        entry[1] >= since) {
                        seen.set(entry[0], entry[1]);
                    }
                }
            }
            const ops = JSON.parse(await (0, index_js_1.readOpsFile)(session.credentialDir, 'list_inbox.json'));
            const args = ops.methodCalls[0][1];
            args.limit = manual ? 1 : PAGE_SIZE;
            if (!manual)
                args.filter.after = new Date(since).toISOString();
            const fresh = [];
            let state;
            for (let page = 0;; page++) {
                if (page === MAX_PAGES)
                    throw new n8n_workflow_1.ApplicationError('Inbox exceeds the poll limit. The cursor was not advanced.');
                args.position = page * PAGE_SIZE;
                const result = await (0, jmap_1.executeOpsJson)(session, JSON.stringify(ops));
                if (!result.ok)
                    throw new n8n_workflow_1.ApplicationError(oauth ? (0, oauth_1.oauthErrorMessage)(result) : result.message);
                const { rows, queryState } = readPage(result.body);
                if (page && state !== queryState)
                    throw new n8n_workflow_1.ApplicationError('Inbox changed during pagination. The next poll will retry.');
                state = queryState;
                if (manual) {
                    if (rows.length)
                        fresh.push(rows[0]);
                    break;
                }
                let older = false;
                for (const row of rows) {
                    const at = Date.parse(row.receivedAt);
                    if (at <= activatedAt || at < since) {
                        older = true;
                        continue;
                    }
                    if (seen.has(row.id))
                        continue;
                    seen.set(row.id, at);
                    fresh.push(row);
                }
                if (older || rows.length < PAGE_SIZE)
                    break;
            }
            if (!manual) {
                if (fingerprint && initial === undefined) {
                    credentialStaticData[activationKey] = { scope: fingerprint, at: now };
                }
                else if (seed !== undefined) {
                    delete credentialStaticData[activationKey];
                }
                nodeStaticData.pollInbox = scope;
                nodeStaticData.pollStartedMs = activatedAt;
                nodeStaticData.lastPollMs = Math.max(old, now);
                nodeStaticData.pollSeen = Array.from(seen).filter(([, at]) => at >= now - OVERLAP_MS);
            }
            if (!fresh.length)
                return null;
            return [
                fresh.map(({ id, subject, from, preview, receivedAt }) => ({
                    json: { id, subject, from, preview, receivedAt },
                })),
            ];
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (oauth || (0, props_1.optionalTrimmedString)(inlineApiKey) || (credentials === null || credentials === void 0 ? void 0 : credentials.apiKey)) {
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), message);
            }
            throw new n8n_workflow_1.NodeOperationError(this.getNode(), `${message} Connect an API key credential, paste an API key, or run **Register** first.`);
        }
    }
}
exports.AtomicMailTrigger = AtomicMailTrigger;
//# sourceMappingURL=AtomicMailTrigger.node.js.map