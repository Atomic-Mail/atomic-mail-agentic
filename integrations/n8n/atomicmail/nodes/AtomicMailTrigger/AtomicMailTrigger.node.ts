import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { executePreset, type JmapSession } from '../../lib/jmap';
import { createOAuthSession, oauthErrorMessage, oauthInboxOptions } from '../../lib/oauth';
import {
	credentialsFromData,
	resolveSessionForExecute,
} from '../../lib/session';
import { normalizeAccountId, optionalTrimmedString } from '../../lib/props';

interface InboxEmailRow {
	id?: string;
	receivedAt?: string;
	subject?: string;
	from?: unknown;
	preview?: string;
}

function extractEmails(body: unknown): InboxEmailRow[] {
	if (!body || typeof body !== 'object') return [];
	const methodResponses = (body as { methodResponses?: unknown[] }).methodResponses;
	if (!Array.isArray(methodResponses)) return [];

	for (const entry of methodResponses) {
		if (!Array.isArray(entry) || entry.length < 2) continue;
		const payload = entry[1];
		if (
			payload &&
			typeof payload === 'object' &&
			Array.isArray((payload as { list?: unknown }).list)
		) {
			return (payload as { list: InboxEmailRow[] }).list;
		}
	}
	return [];
}

function receivedMs(value: string | undefined): number {
	if (!value) return 0;
	const ms = Date.parse(value);
	return Number.isFinite(ms) ? ms : 0;
}

export class AtomicMailTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Atomic Mail Trigger',
		name: 'atomicMailTrigger',
		icon: {
			light: 'file:../../icons/atomicmail.svg',
			dark: 'file:../../icons/atomicmail.dark.svg',
		},
		group: ['trigger'],
		version: [1, 1.1],
		subtitle:
			'={{$parameter["authentication"] === "oAuth2" ? "OAuth2" : $parameter["accountId"] || "default"}}',
		description:
			'Polls your Atomic Mail inbox on a schedule (default ~5 minutes) and starts the workflow when new mail arrives',
		defaults: {
			name: 'Atomic Mail Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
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
				description:
					'Which inbox to poll. Leave empty when the connection has exactly one inbox. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: {
					show: { authentication: ['oAuth2'] },
				},
			},
			{
				displayName: 'Poll Interval (Minutes)',
				name: 'pollIntervalMinutes',
				type: 'number',
				default: 5,
				typeOptions: {
					minValue: 1,
					maxValue: 1440,
				},
				description: 'How often n8n should poll for new inbox messages when this workflow is active (default 5)',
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
				description:
					'Paste an existing key. Leave empty to use the key saved by **Register** or the connected credential.',
				displayOptions: {
					show: { authentication: ['apiKey'] },
				},
			},
		],
		usableAsTool: true,
	};

	methods = {
		loadOptions: {
			async getInboxes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await oauthInboxOptions(this);
			},
		},
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const nodeStaticData = this.getWorkflowStaticData('node') as IDataObject;
		const credentialStaticData = this.getWorkflowStaticData('global') as IDataObject;
		let lastPollMs = nodeStaticData.lastPollMs as number | undefined;
		if (typeof lastPollMs !== 'number' || !Number.isFinite(lastPollMs)) {
			lastPollMs = Date.now();
			nodeStaticData.lastPollMs = lastPollMs;
		}

		const oauth = this.getNodeParameter('authentication', 'apiKey') === 'oAuth2';
		const accountId = normalizeAccountId(this.getNodeParameter('accountId', 'default'));
		const inlineApiKey = oauth ? '' : (this.getNodeParameter('apiKey', '') as string);
		const credentials = oauth
			? undefined
			: credentialsFromData(await this.getCredentials('atomicMailApi').catch(() => undefined));

		try {
			const session: JmapSession = oauth
				? await createOAuthSession(this, this.getNodeParameter('inbox', ''))
				: await resolveSessionForExecute(
						credentialStaticData,
						accountId,
						credentials,
						inlineApiKey,
						true,
					);
			const result = await executePreset(session, 'list_inbox.json');
			if (!result.ok) {
				throw new NodeOperationError(
					this.getNode(),
					oauth ? oauthErrorMessage(result) : result.message,
				);
			}
			const emails = extractEmails(result.body);

			const newLast = emails.reduce(
				(acc, row) => Math.max(acc, receivedMs(row.receivedAt)),
				lastPollMs,
			);
			nodeStaticData.lastPollMs = newLast;

			const fresh = emails
				.filter((row) => receivedMs(row.receivedAt) > lastPollMs)
				.map((row) => ({
					id: row.id,
					subject: row.subject,
					from: row.from,
					preview: row.preview,
					receivedAt: row.receivedAt,
				}));

			if (fresh.length === 0) {
				return null;
			}

			return [
				fresh.map((row) => ({
					json: row as IDataObject,
				})),
			];
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (oauth || optionalTrimmedString(inlineApiKey) || credentials?.apiKey) {
				throw new NodeOperationError(this.getNode(), message);
			}
			throw new NodeOperationError(
				this.getNode(),
				`${message} Connect an API key credential, paste an API key, or run **Register** first.`,
			);
		}
	}
}
