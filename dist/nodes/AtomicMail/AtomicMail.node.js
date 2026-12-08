"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AtomicMail = void 0;
const n8n_workflow_1 = require("n8n-workflow");
const index_js_1 = require("../../vendor/agentic-core/index.js");
const attachments_1 = require("../../lib/attachments");
const jmap_1 = require("../../lib/jmap");
const oauth_1 = require("../../lib/oauth");
const session_1 = require("../../lib/session");
const props_1 = require("../../lib/props");
const MANUAL_REGISTER_MESSAGE = 'Register cannot create an inbox in a manual test run, because the new API key would be lost when the run ends.';
const MANUAL_REGISTER_DESCRIPTION = 'Register keeps the new API key in workflow static data, and n8n saves static data only when an active workflow is started by its trigger. ' +
    'Activate the workflow and let its trigger run Register, or create the inbox at https://dashboard.atomicmail.ai and connect its API key with an Atomic Mail API credential.';
function unwrapJmapResult(context, itemIndex, result, oauth) {
    if (!result.ok) {
        const message = oauth ? (0, oauth_1.oauthErrorMessage)(result) : result.message;
        throw new n8n_workflow_1.NodeOperationError(context.getNode(), message, { itemIndex });
    }
    return { status: result.status, body: result.body };
}
class AtomicMail {
    constructor() {
        this.description = {
            displayName: 'Atomic Mail',
            name: 'atomicMail',
            icon: {
                light: 'file:../../icons/atomicmail.svg',
                dark: 'file:../../icons/atomicmail.dark.svg',
            },
            group: ['transform'],
            version: [1, 1.1],
            subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
            description: 'Programmable @atomicmail.ai inbox for agents — register, list inbox, send, reply, and raw JMAP.',
            defaults: {
                name: 'Atomic Mail',
            },
            inputs: [n8n_workflow_1.NodeConnectionTypes.Main],
            outputs: [n8n_workflow_1.NodeConnectionTypes.Main],
            usableAsTool: true,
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
                        hide: { resource: ['help'] },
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
                        hide: { resource: ['help'] },
                    },
                },
                {
                    displayName: 'Resource',
                    name: 'resource',
                    type: 'options',
                    noDataExpression: true,
                    options: [
                        { name: 'Account', value: 'account' },
                        { name: 'Email', value: 'email' },
                        { name: 'Help', value: 'help' },
                        { name: 'Inbox', value: 'inbox' },
                        { name: 'JMAP', value: 'jmap' },
                    ],
                    default: 'inbox',
                },
                {
                    displayName: 'Operation',
                    name: 'operation',
                    type: 'options',
                    noDataExpression: true,
                    displayOptions: {
                        show: { resource: ['account'] },
                    },
                    options: [
                        { name: 'Ensure Registered', value: 'ensureRegistered', action: 'Register only if no session is stored' },
                        { name: 'Register', value: 'register', action: 'Register an inbox' },
                    ],
                    default: 'register',
                },
                {
                    displayName: 'Operation',
                    name: 'operation',
                    type: 'options',
                    noDataExpression: true,
                    displayOptions: {
                        show: { resource: ['inbox'] },
                    },
                    options: [{ name: 'List', value: 'list', action: 'List inbox messages' }],
                    default: 'list',
                },
                {
                    displayName: 'Operation',
                    name: 'operation',
                    type: 'options',
                    noDataExpression: true,
                    displayOptions: {
                        show: { resource: ['email'] },
                    },
                    options: [
                        { name: 'Reply', value: 'reply', action: 'Reply to an email' },
                        { name: 'Send', value: 'send', action: 'Send an email' },
                    ],
                    default: 'send',
                },
                {
                    displayName: 'Operation',
                    name: 'operation',
                    type: 'options',
                    noDataExpression: true,
                    displayOptions: {
                        show: { resource: ['jmap'] },
                    },
                    options: [{ name: 'Request', value: 'request', action: 'Send a JMAP request' }],
                    default: 'request',
                },
                {
                    displayName: 'Operation',
                    name: 'operation',
                    type: 'options',
                    noDataExpression: true,
                    displayOptions: {
                        show: { resource: ['help'] },
                    },
                    options: [{ name: 'Get Topic', value: 'get', action: 'Get a help topic' }],
                    default: 'get',
                },
                {
                    displayName: 'Inbox Name or ID',
                    name: 'inbox',
                    type: 'options',
                    typeOptions: {
                        loadOptionsMethod: 'getInboxes',
                    },
                    default: '',
                    description: 'Which inbox to act as. Leave empty when the connection has exactly one inbox. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
                    displayOptions: {
                        show: { authentication: ['oAuth2'] },
                        hide: { resource: ['account', 'help'] },
                    },
                },
                {
                    displayName: 'Account Namespace',
                    name: 'accountId',
                    type: 'string',
                    default: 'default',
                    description: 'Leave as `default` to match **Register**, or set a unique name for multiple inboxes in this workflow',
                    displayOptions: {
                        show: { authentication: ['apiKey'] },
                        hide: { resource: ['help'] },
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
                        hide: { resource: ['account', 'help'] },
                    },
                },
                {
                    displayName: 'Username',
                    name: 'username',
                    type: 'string',
                    default: '',
                    required: true,
                    description: 'Desired inbox username (5–21 characters, before @atomicmail.ai)',
                    displayOptions: {
                        show: { resource: ['account'], operation: ['register', 'ensureRegistered'] },
                    },
                },
                {
                    displayName: 'Forced',
                    name: 'forced',
                    type: 'boolean',
                    default: false,
                    description: 'Whether to replace existing credentials in this account namespace after backing them up',
                    displayOptions: {
                        show: { resource: ['account'], operation: ['register', 'ensureRegistered'] },
                    },
                },
                {
                    displayName: 'To',
                    name: 'to',
                    type: 'string',
                    default: '',
                    required: true,
                    displayOptions: {
                        show: { resource: ['email'], operation: ['send'] },
                    },
                },
                {
                    displayName: 'Subject',
                    name: 'subject',
                    type: 'string',
                    default: '',
                    required: true,
                    displayOptions: {
                        show: { resource: ['email'], operation: ['send'] },
                    },
                },
                {
                    displayName: 'Body',
                    name: 'body',
                    type: 'string',
                    typeOptions: { rows: 4 },
                    default: '',
                    required: true,
                    displayOptions: {
                        show: { resource: ['email'], operation: ['send', 'reply'] },
                    },
                },
                {
                    displayName: 'Binary Property',
                    name: 'binaryProperty',
                    type: 'string',
                    default: '',
                    description: 'Optional input binary field name to attach to the outgoing message',
                    displayOptions: {
                        show: { resource: ['email'], operation: ['send'] },
                    },
                },
                {
                    displayName: 'Mail ID',
                    name: 'mailId',
                    type: 'string',
                    default: '',
                    required: true,
                    displayOptions: {
                        show: { resource: ['email'], operation: ['reply'] },
                    },
                },
                {
                    displayName: 'Request Source',
                    name: 'requestSource',
                    type: 'options',
                    options: [
                        { name: 'Inline Ops JSON', value: 'inline' },
                        { name: 'Preset File', value: 'preset' },
                    ],
                    default: 'preset',
                    displayOptions: {
                        show: { resource: ['jmap'], operation: ['request'] },
                    },
                },
                {
                    displayName: 'Ops JSON',
                    name: 'ops',
                    type: 'json',
                    default: '',
                    description: 'Inline JMAP methodCalls JSON or envelope object',
                    displayOptions: {
                        show: {
                            resource: ['jmap'],
                            operation: ['request'],
                            requestSource: ['inline'],
                        },
                    },
                },
                {
                    displayName: 'Ops File',
                    name: 'opsFile',
                    type: 'options',
                    options: [
                        { name: 'list_inbox.json', value: 'list_inbox.json' },
                        { name: 'reply.json', value: 'reply.json' },
                        { name: 'send_mail_attachment.json', value: 'send_mail_attachment.json' },
                        {
                            name: 'send_mail_blob_attachment.json',
                            value: 'send_mail_blob_attachment.json',
                        },
                        { name: 'send_mail.json', value: 'send_mail.json' },
                    ],
                    default: 'list_inbox.json',
                    description: 'Bundled preset filename from agentic-core',
                    displayOptions: {
                        show: {
                            resource: ['jmap'],
                            operation: ['request'],
                            requestSource: ['preset'],
                        },
                    },
                },
                {
                    displayName: 'Vars JSON',
                    name: 'vars',
                    type: 'json',
                    default: '',
                    description: 'Optional JSON object of $VAR placeholders (keys without $)',
                    displayOptions: {
                        show: { resource: ['jmap'], operation: ['request'] },
                    },
                },
                {
                    displayName: 'Dry Run',
                    name: 'dryRun',
                    type: 'boolean',
                    default: false,
                    description: 'Whether to validate the batch without sending (cannot be used with attachments)',
                    displayOptions: {
                        show: { resource: ['jmap'], operation: ['request'] },
                    },
                },
                {
                    displayName: 'Topic',
                    name: 'topic',
                    type: 'options',
                    options: [
                        { name: 'Auth', value: 'auth' },
                        { name: 'Cron', value: 'cron' },
                        { name: 'Installation', value: 'installation' },
                        { name: 'JMAP Cheatsheet', value: 'jmap_cheatsheet' },
                        { name: 'Multi Account', value: 'multi_account' },
                        { name: 'Overview', value: 'overview' },
                        { name: 'Presets', value: 'presets' },
                        { name: 'Readme', value: 'readme' },
                        { name: 'Tools', value: 'tools' },
                        { name: 'Troubleshooting', value: 'troubleshooting' },
                    ],
                    default: 'overview',
                    description: `Built-in docs. Topics: ${index_js_1.HELP_TOPIC_LIST.join(', ')}, readme.`,
                    displayOptions: {
                        show: { resource: ['help'], operation: ['get'] },
                    },
                },
            ],
        };
        this.methods = {
            loadOptions: {
                async getInboxes() {
                    return await (0, oauth_1.oauthInboxOptions)(this);
                },
            },
        };
    }
    async execute() {
        var _a, _b, _c;
        const items = this.getInputData();
        const returnData = [];
        for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
            try {
                const resource = this.getNodeParameter('resource', itemIndex);
                const operation = this.getNodeParameter('operation', itemIndex);
                const staticData = this.getWorkflowStaticData('global');
                if (resource === 'help' && operation === 'get') {
                    const topic = this.getNodeParameter('topic', itemIndex);
                    const text = await (0, index_js_1.getHelp)(topic, 'skill');
                    returnData.push({
                        json: { topic, text },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                const itemJson = (_a = items[itemIndex]) === null || _a === void 0 ? void 0 : _a.json;
                const oauth = this.getNodeParameter('authentication', itemIndex, 'apiKey') === 'oAuth2';
                if (oauth && resource === 'account') {
                    throw new n8n_workflow_1.NodeOperationError(this.getNode(), 'Register is for API Key authentication. With OAuth2 the inbox is created or picked when you connect the credential.', { itemIndex });
                }
                const accountId = (0, props_1.normalizeAccountId)(this.getNodeParameter('accountId', itemIndex, 'default'));
                const credentials = oauth
                    ? undefined
                    : (0, session_1.credentialsFromData)(await this.getCredentials('atomicMailApi').catch(() => undefined));
                const inlineApiKey = oauth
                    ? ''
                    : this.getNodeParameter('apiKey', itemIndex, '');
                if (resource === 'account' && operation === 'ensureRegistered') {
                    if (await (0, session_1.hasStoredCredentials)(staticData, accountId)) {
                        const storedInbox = await (0, session_1.loadStoredInbox)(staticData, accountId);
                        const session = await (0, session_1.resolveSessionForExecute)(staticData, accountId, credentials, inlineApiKey, false, itemJson);
                        const accountIdResolved = await session.getPrimaryMailAccountId();
                        returnData.push({
                            json: {
                                ...(0, session_1.authPassthrough)(itemJson),
                                skipped: true,
                                idempotent: true,
                                inbox: (_b = storedInbox !== null && storedInbox !== void 0 ? storedInbox : session.currentInboxId) !== null && _b !== void 0 ? _b : '',
                                accountId: accountIdResolved,
                            },
                            pairedItem: { item: itemIndex },
                        });
                        continue;
                    }
                }
                if (resource === 'account' &&
                    (operation === 'register' || operation === 'ensureRegistered')) {
                    const username = (0, props_1.requiredString)(this.getNodeParameter('username', itemIndex), 'username');
                    const forced = this.getNodeParameter('forced', itemIndex, false);
                    const session = await (0, session_1.resolveSessionForExecute)(staticData, accountId, credentials, inlineApiKey, false, itemJson);
                    if (this.getMode() === 'manual' && (!session.hasApiKey || forced)) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), MANUAL_REGISTER_MESSAGE, {
                            itemIndex,
                            description: MANUAL_REGISTER_DESCRIPTION,
                        });
                    }
                    const registered = await session.register(username, { forced });
                    returnData.push({
                        json: {
                            ...(0, session_1.authPassthrough)(itemJson),
                            inbox: registered.inbox,
                            accountId: registered.accountId,
                            ...(registered.idempotent ? { idempotent: true } : {}),
                            _next: [index_js_1.postRegisterCronReminder],
                        },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                const session = oauth
                    ? await (0, oauth_1.createOAuthSession)(this, this.getNodeParameter('inbox', itemIndex, ''))
                    : await (0, session_1.resolveSessionForExecute)(staticData, accountId, credentials, inlineApiKey, true, itemJson);
                if (resource === 'inbox' && operation === 'list') {
                    const result = unwrapJmapResult(this, itemIndex, await (0, jmap_1.executePreset)(session, 'list_inbox.json'), oauth);
                    returnData.push({
                        json: {
                            ...(0, session_1.authPassthrough)(itemJson),
                            ok: true,
                            status: result.status,
                            body: result.body,
                        },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                if (resource === 'email' && operation === 'send') {
                    const to = (0, props_1.requiredString)(this.getNodeParameter('to', itemIndex), 'to');
                    const subject = (0, props_1.requiredString)(this.getNodeParameter('subject', itemIndex), 'subject');
                    const body = (0, props_1.requiredString)(this.getNodeParameter('body', itemIndex), 'body');
                    const binaryProperty = (0, props_1.optionalTrimmedString)(this.getNodeParameter('binaryProperty', itemIndex, ''));
                    if (oauth && binaryProperty) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), 'Attachments are not supported with OAuth2 yet. Use API Key authentication to send attachments.', { itemIndex });
                    }
                    const attachmentResult = await (0, attachments_1.attachmentVarsFromBinaryProperty)(this, session, itemIndex, binaryProperty);
                    if (!attachmentResult.ok) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), attachmentResult.message, {
                            itemIndex,
                        });
                    }
                    const vars = {
                        TO: to,
                        SUBJECT: subject,
                        BODY: body,
                        ...((_c = attachmentResult.vars) !== null && _c !== void 0 ? _c : {}),
                    };
                    const result = unwrapJmapResult(this, itemIndex, await (0, jmap_1.executePreset)(session, attachmentResult.vars
                        ? 'send_mail_blob_attachment.json'
                        : 'send_mail.json', vars), oauth);
                    const sendError = oauth ? (0, oauth_1.jmapSetErrorMessage)(result.body) : undefined;
                    if (sendError) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), sendError, { itemIndex });
                    }
                    returnData.push({
                        json: {
                            ...(0, session_1.authPassthrough)(itemJson),
                            ok: true,
                            status: result.status,
                            body: result.body,
                        },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                if (resource === 'email' && operation === 'reply') {
                    const mailId = (0, props_1.requiredString)(this.getNodeParameter('mailId', itemIndex), 'mailId');
                    const body = (0, props_1.requiredString)(this.getNodeParameter('body', itemIndex), 'body');
                    const result = unwrapJmapResult(this, itemIndex, await (0, jmap_1.executePreset)(session, 'reply.json', {
                        MAIL_ID: mailId,
                        BODY: body,
                    }), oauth);
                    const replyError = oauth ? (0, oauth_1.jmapSetErrorMessage)(result.body) : undefined;
                    if (replyError) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), replyError, { itemIndex });
                    }
                    returnData.push({
                        json: {
                            ...(0, session_1.authPassthrough)(itemJson),
                            ok: true,
                            status: result.status,
                            body: result.body,
                        },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                if (resource === 'jmap' && operation === 'request') {
                    const requestSource = this.getNodeParameter('requestSource', itemIndex, 'preset');
                    const dryRun = this.getNodeParameter('dryRun', itemIndex, false);
                    const parsedVars = (0, jmap_1.parseVarsJson)(this.getNodeParameter('vars', itemIndex, ''));
                    if (!parsedVars.ok) {
                        throw new n8n_workflow_1.NodeOperationError(this.getNode(), parsedVars.message, { itemIndex });
                    }
                    let jmapResult;
                    if (requestSource === 'inline') {
                        const opsParam = this.getNodeParameter('ops', itemIndex, '');
                        const opsJson = typeof opsParam === 'string'
                            ? (0, props_1.optionalTrimmedString)(opsParam)
                            : opsParam && typeof opsParam === 'object'
                                ? JSON.stringify(opsParam)
                                : undefined;
                        if (!opsJson) {
                            throw new n8n_workflow_1.NodeOperationError(this.getNode(), (0, index_js_1.sharedError)('mcp_ops_required'), {
                                itemIndex,
                            });
                        }
                        jmapResult = await (0, jmap_1.executeOpsJson)(session, opsJson, parsedVars.vars, dryRun);
                    }
                    else {
                        const opsFile = (0, props_1.requiredString)(this.getNodeParameter('opsFile', itemIndex, ''), 'opsFile');
                        jmapResult = await (0, jmap_1.executePreset)(session, opsFile, parsedVars.vars, { dryRun });
                    }
                    const result = unwrapJmapResult(this, itemIndex, jmapResult, oauth);
                    returnData.push({
                        json: {
                            ...(0, session_1.authPassthrough)(itemJson),
                            ok: true,
                            status: result.status,
                            body: result.body,
                        },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), `Unsupported operation ${resource}/${operation}.`, { itemIndex });
            }
            catch (error) {
                if (this.continueOnFail()) {
                    returnData.push({
                        json: { error: error instanceof Error ? error.message : String(error) },
                        pairedItem: { item: itemIndex },
                    });
                    continue;
                }
                throw new n8n_workflow_1.NodeOperationError(this.getNode(), error, { itemIndex });
            }
        }
        return [returnData];
    }
}
exports.AtomicMail = AtomicMail;
//# sourceMappingURL=AtomicMail.node.js.map