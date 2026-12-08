import type {
	IExecuteFunctions,
	IDataObject,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	type AgentSession,
	getHelp,
	HELP_TOPIC_LIST,
	postRegisterCronReminder,
	sharedError,
} from '../../vendor/agentic-core/index.js';
import { attachmentVarsFromBinaryProperty } from '../../lib/attachments';
import {
	executeOpsJson,
	executePreset,
	parseVarsJson,
	type JmapExecutionResult,
	type JmapSession,
} from '../../lib/jmap';
import {
	createOAuthSession,
	jmapSetErrorMessage,
	oauthErrorMessage,
	oauthInboxOptions,
} from '../../lib/oauth';
import {
	authPassthrough,
	credentialsFromData,
	hasStoredCredentials,
	loadStoredInbox,
	resolveSessionForExecute,
} from '../../lib/session';
import { normalizeAccountId, optionalTrimmedString, requiredString } from '../../lib/props';

const MANUAL_REGISTER_MESSAGE =
	'Register cannot create an inbox in a manual test run, because the new API key would be lost when the run ends.';

const MANUAL_REGISTER_DESCRIPTION =
	'Register keeps the new API key in workflow static data, and n8n saves static data only when an active workflow is started by its trigger. ' +
	'Activate the workflow and let its trigger run Register, or create the inbox at https://dashboard.atomicmail.ai and connect its API key with an Atomic Mail API credential.';

function unwrapJmapResult(
	context: IExecuteFunctions,
	itemIndex: number,
	result: JmapExecutionResult,
	oauth: boolean,
): { status: number; body: unknown } {
	if (!result.ok) {
		const message = oauth ? oauthErrorMessage(result) : result.message;
		throw new NodeOperationError(context.getNode(), message, { itemIndex });
	}
	return { status: result.status, body: result.body };
}

export class AtomicMail implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Atomic Mail',
		name: 'atomicMail',
		icon: {
			light: 'file:../../icons/atomicmail.svg',
			dark: 'file:../../icons/atomicmail.dark.svg',
		},
		group: ['transform'],
		version: [1, 1.1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Programmable @atomicmail.ai inbox for agents — register, list inbox, send, reply, and raw JMAP.',
		defaults: {
			name: 'Atomic Mail',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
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
				description:
					'Which inbox to act as. Leave empty when the connection has exactly one inbox. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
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
				description:
					'Paste an existing key. Leave empty to use the key saved by **Register** or the connected credential.',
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
				description: `Built-in docs. Topics: ${HELP_TOPIC_LIST.join(', ')}, readme.`,
				displayOptions: {
					show: { resource: ['help'], operation: ['get'] },
				},
			},
		],
	};

	methods = {
		loadOptions: {
			async getInboxes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await oauthInboxOptions(this);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			try {
				const resource = this.getNodeParameter('resource', itemIndex) as string;
				const operation = this.getNodeParameter('operation', itemIndex) as string;
				// Workflow-global so Register credentials are visible to all Atomic Mail nodes.
				const staticData = this.getWorkflowStaticData('global');

				if (resource === 'help' && operation === 'get') {
					const topic = this.getNodeParameter('topic', itemIndex) as string;
					const text = await getHelp(topic, 'skill');
					returnData.push({
						json: { topic, text },
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				const itemJson = items[itemIndex]?.json;
				const oauth =
					this.getNodeParameter('authentication', itemIndex, 'apiKey') === 'oAuth2';
				if (oauth && resource === 'account') {
					throw new NodeOperationError(
						this.getNode(),
						'Register is for API Key authentication. With OAuth2 the inbox is created or picked when you connect the credential.',
						{ itemIndex },
					);
				}
				const accountId = normalizeAccountId(
					this.getNodeParameter('accountId', itemIndex, 'default'),
				);
				const credentials = oauth
					? undefined
					: credentialsFromData(
							await this.getCredentials('atomicMailApi').catch(() => undefined),
						);
				const inlineApiKey = oauth
					? ''
					: (this.getNodeParameter('apiKey', itemIndex, '') as string);

				if (resource === 'account' && operation === 'ensureRegistered') {
					if (await hasStoredCredentials(staticData, accountId)) {
						const storedInbox = await loadStoredInbox(staticData, accountId);
						const session = await resolveSessionForExecute(
							staticData,
							accountId,
							credentials,
							inlineApiKey,
							false,
							itemJson,
						);
						const accountIdResolved = await session.getPrimaryMailAccountId();
						returnData.push({
							json: {
								...authPassthrough(itemJson),
								skipped: true,
								idempotent: true,
								inbox: storedInbox ?? session.currentInboxId ?? '',
								accountId: accountIdResolved,
							},
							pairedItem: { item: itemIndex },
						});
						continue;
					}
				}

				if (
					resource === 'account' &&
					(operation === 'register' || operation === 'ensureRegistered')
				) {
					const username = requiredString(
						this.getNodeParameter('username', itemIndex),
						'username',
					);
					const forced = this.getNodeParameter('forced', itemIndex, false) as boolean;
					const session = await resolveSessionForExecute(
						staticData,
						accountId,
						credentials,
						inlineApiKey,
						false,
						itemJson,
					);
					// n8n saves workflow static data only for production executions, so a key
					// created in a manual test run could never be read again.
					if (this.getMode() === 'manual' && (!session.hasApiKey || forced)) {
						throw new NodeOperationError(this.getNode(), MANUAL_REGISTER_MESSAGE, {
							itemIndex,
							description: MANUAL_REGISTER_DESCRIPTION,
						});
					}
					// The API key stays in workflow static data; only non-secret fields are returned.
					const registered = await session.register(username, { forced });
					returnData.push({
						json: {
							...authPassthrough(itemJson),
							inbox: registered.inbox,
							accountId: registered.accountId,
							...(registered.idempotent ? { idempotent: true } : {}),
							_next: [postRegisterCronReminder],
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				const session: JmapSession = oauth
					? await createOAuthSession(this, this.getNodeParameter('inbox', itemIndex, ''))
					: await resolveSessionForExecute(
							staticData,
							accountId,
							credentials,
							inlineApiKey,
							true,
							itemJson,
						);

				if (resource === 'inbox' && operation === 'list') {
					const result = unwrapJmapResult(
						this,
						itemIndex,
						await executePreset(session, 'list_inbox.json'),
						oauth,
					);
					returnData.push({
						json: {
							...authPassthrough(itemJson),
							ok: true,
							status: result.status,
							body: result.body as IDataObject,
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				if (resource === 'email' && operation === 'send') {
					const to = requiredString(this.getNodeParameter('to', itemIndex), 'to');
					const subject = requiredString(this.getNodeParameter('subject', itemIndex), 'subject');
					const body = requiredString(this.getNodeParameter('body', itemIndex), 'body');
					const binaryProperty = optionalTrimmedString(
						this.getNodeParameter('binaryProperty', itemIndex, ''),
					);
					if (oauth && binaryProperty) {
						throw new NodeOperationError(
							this.getNode(),
							'Attachments are not supported with OAuth2 yet. Use API Key authentication to send attachments.',
							{ itemIndex },
						);
					}
					const attachmentResult = await attachmentVarsFromBinaryProperty(
						this,
						session as AgentSession,
						itemIndex,
						binaryProperty,
					);
					if (!attachmentResult.ok) {
						throw new NodeOperationError(this.getNode(), attachmentResult.message, {
							itemIndex,
						});
					}
					const vars = {
						TO: to,
						SUBJECT: subject,
						BODY: body,
						...(attachmentResult.vars ?? {}),
					};
					const result = unwrapJmapResult(
						this,
						itemIndex,
						await executePreset(
							session,
							attachmentResult.vars
								? 'send_mail_blob_attachment.json'
								: 'send_mail.json',
							vars,
						),
						oauth,
					);
					const sendError = oauth ? jmapSetErrorMessage(result.body) : undefined;
					if (sendError) {
						throw new NodeOperationError(this.getNode(), sendError, { itemIndex });
					}
					returnData.push({
						json: {
							...authPassthrough(itemJson),
							ok: true,
							status: result.status,
							body: result.body as IDataObject,
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				if (resource === 'email' && operation === 'reply') {
					const mailId = requiredString(this.getNodeParameter('mailId', itemIndex), 'mailId');
					const body = requiredString(this.getNodeParameter('body', itemIndex), 'body');
					const result = unwrapJmapResult(
						this,
						itemIndex,
						await executePreset(session, 'reply.json', {
							MAIL_ID: mailId,
							BODY: body,
						}),
						oauth,
					);
					const replyError = oauth ? jmapSetErrorMessage(result.body) : undefined;
					if (replyError) {
						throw new NodeOperationError(this.getNode(), replyError, { itemIndex });
					}
					returnData.push({
						json: {
							...authPassthrough(itemJson),
							ok: true,
							status: result.status,
							body: result.body as IDataObject,
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				if (resource === 'jmap' && operation === 'request') {
					const requestSource = this.getNodeParameter(
						'requestSource',
						itemIndex,
						'preset',
					) as string;
					const dryRun = this.getNodeParameter('dryRun', itemIndex, false) as boolean;
					const parsedVars = parseVarsJson(this.getNodeParameter('vars', itemIndex, ''));
					if (!parsedVars.ok) {
						throw new NodeOperationError(this.getNode(), parsedVars.message, { itemIndex });
					}

					let jmapResult: JmapExecutionResult;
					if (requestSource === 'inline') {
						const opsParam = this.getNodeParameter('ops', itemIndex, '') as string | object;
						const opsJson =
							typeof opsParam === 'string'
								? optionalTrimmedString(opsParam)
								: opsParam && typeof opsParam === 'object'
									? JSON.stringify(opsParam)
									: undefined;
						if (!opsJson) {
							throw new NodeOperationError(this.getNode(), sharedError('mcp_ops_required'), {
								itemIndex,
							});
						}
						jmapResult = await executeOpsJson(session, opsJson, parsedVars.vars, dryRun);
					} else {
						const opsFile = requiredString(
							this.getNodeParameter('opsFile', itemIndex, ''),
							'opsFile',
						);
						jmapResult = await executePreset(session, opsFile, parsedVars.vars, { dryRun });
					}

					const result = unwrapJmapResult(this, itemIndex, jmapResult, oauth);
					returnData.push({
						json: {
							...authPassthrough(itemJson),
							ok: true,
							status: result.status,
							body: result.body as IDataObject,
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				throw new NodeOperationError(
					this.getNode(),
					`Unsupported operation ${resource}/${operation}.`,
					{ itemIndex },
				);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: error instanceof Error ? error.message : String(error) },
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex });
			}
		}

		return [returnData];
	}
}
