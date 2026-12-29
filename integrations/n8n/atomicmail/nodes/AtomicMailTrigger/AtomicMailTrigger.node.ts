import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { ApplicationError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { executeOpsJson, type JmapSession } from '../../lib/jmap';
import { readOpsFile } from '../../vendor/agentic-core/index.js';
import { createOAuthSession, oauthErrorMessage, oauthInboxOptions } from '../../lib/oauth';
import { credentialsFromData, resolveSessionForExecute, scopeDigest } from '../../lib/session';
import { normalizeAccountId, optionalTrimmedString } from '../../lib/props';

interface InboxEmailRow {
	id: string;
	receivedAt: string;
	subject?: string;
	from?: unknown;
	preview?: string;
}

const PAGE_SIZE = 50;
const MAX_PAGES = 100;
const OVERLAP_MS = 5 * 60 * 1000;

interface Page {
	rows: InboxEmailRow[];
	queryState?: string;
}

function readPage(body: unknown): Page {
	const methods = (body as { methodResponses?: unknown[] } | null)?.methodResponses;
	if (!Array.isArray(methods))
		throw new ApplicationError('Invalid JMAP response. Expected methodResponses.');
	for (const entry of methods) {
		if (Array.isArray(entry) && entry[0] === 'error') {
			throw new ApplicationError(
				'JMAP inbox query failed (' + String(entry[1]?.type ?? 'unknown') + ').',
			);
		}
	}
	const [query, get] = methods;
	if (
		!Array.isArray(query) ||
		query[0] !== 'Email/query' ||
		!Array.isArray(query[1]?.ids) ||
		!Array.isArray(get) ||
		get[0] !== 'Email/get' ||
		!Array.isArray(get[1]?.list)
	) {
		throw new ApplicationError('Invalid JMAP inbox response. Expected Email/query and Email/get.');
	}
	const rows: InboxEmailRow[] = get[1].list;
	const ids = new Set(query[1].ids);
	if (
		rows.length !== query[1].ids.length ||
		new Set(rows.map((row) => row?.id)).size !== ids.size ||
		rows.some(
			(row) =>
				!row ||
				typeof row.id !== 'string' ||
				!row.id ||
				!ids.has(row.id) ||
				typeof row.receivedAt !== 'string' ||
				!Number.isFinite(Date.parse(row.receivedAt)),
		)
	) {
		throw new ApplicationError('Incomplete JMAP inbox page. The next poll will retry.');
	}
	return { rows, queryState: query[1].queryState };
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
			'Polls your Atomic Mail inbox at the configured Poll Times and starts the workflow when new mail arrives',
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
				displayName: 'Account Namespace',
				name: 'accountId',
				type: 'string',
				default: 'default',
				description:
					'Leave as `default` to match **Register**, or set a unique name for multiple inboxes',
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
		const now = Date.now();
		const manual = this.getMode() === 'manual';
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
						undefined,
						this.getWorkflow?.().id,
					);
			const scope = (oauth ? 'oauth:' : 'api:') + (await session.getPrimaryMailAccountId());
			const sameInbox = nodeStaticData.pollInbox === scope || (!oauth && !nodeStaticData.pollInbox);
			// n8n can discard the node cursor after its activation probe. Retain the
			// activation time in workflow data until a scheduled poll owns the cursor.
			const activationKey = 'atomicMailTriggerStart:' + this.getNode().id;
			const seed = credentialStaticData[activationKey] as IDataObject | undefined;
			const saved =
				sameInbox &&
				typeof nodeStaticData.lastPollMs === 'number' &&
				Number.isFinite(nodeStaticData.lastPollMs)
					? nodeStaticData.lastPollMs
					: undefined;
			const fingerprint = !manual && saved === undefined ? await scopeDigest(scope) : undefined;
			const initial =
				fingerprint &&
				seed?.scope === fingerprint &&
				typeof seed.at === 'number' &&
				Number.isFinite(seed.at) &&
				seed.at <= now
					? seed.at
					: undefined;
			const old = saved ?? initial ?? now;
			// Preserve the activation boundary when upgrading a v1 workflow.
			const activatedAt =
				sameInbox && typeof nodeStaticData.pollStartedMs === 'number'
					? nodeStaticData.pollStartedMs
					: old;
			const since = Math.max(activatedAt, old - OVERLAP_MS);
			const seen = new Map<string, number>();
			if (sameInbox && Array.isArray(nodeStaticData.pollSeen)) {
				for (const entry of nodeStaticData.pollSeen) {
					if (
						Array.isArray(entry) &&
						typeof entry[0] === 'string' &&
						typeof entry[1] === 'number' &&
						entry[1] >= since
					) {
						seen.set(entry[0], entry[1]);
					}
				}
			}
			const ops = JSON.parse(await readOpsFile(session.credentialDir, 'list_inbox.json'));
			const args = ops.methodCalls[0][1];
			args.limit = manual ? 1 : PAGE_SIZE;
			if (!manual) args.filter.after = new Date(since).toISOString();
			const fresh: InboxEmailRow[] = [];
			let state: string | undefined;
			for (let page = 0; ; page++) {
				if (page === MAX_PAGES)
					throw new ApplicationError('Inbox exceeds the poll limit. The cursor was not advanced.');
				args.position = page * PAGE_SIZE;
				const result = await executeOpsJson(session, JSON.stringify(ops));
				if (!result.ok)
					throw new ApplicationError(oauth ? oauthErrorMessage(result) : result.message);
				const { rows, queryState } = readPage(result.body);
				if (page && state !== queryState)
					throw new ApplicationError('Inbox changed during pagination. The next poll will retry.');
				state = queryState;
				if (manual) {
					if (rows.length) fresh.push(rows[0]);
					break;
				}
				let older = false;
				for (const row of rows) {
					const at = Date.parse(row.receivedAt);
					if (at <= activatedAt || at < since) {
						older = true;
						continue;
					}
					if (seen.has(row.id)) continue;
					seen.set(row.id, at);
					fresh.push(row);
				}
				if (older || rows.length < PAGE_SIZE) break;
			}
			// Commit only after every page has succeeded. Manual previews never move this cursor.
			if (!manual) {
				if (fingerprint && initial === undefined) {
					credentialStaticData[activationKey] = { scope: fingerprint, at: now };
				} else if (seed !== undefined) {
					delete credentialStaticData[activationKey];
				}
				nodeStaticData.pollInbox = scope;
				nodeStaticData.pollStartedMs = activatedAt;
				// A server clock ahead of ours must not skip the next batch.
				nodeStaticData.lastPollMs = Math.max(old, now);
				nodeStaticData.pollSeen = Array.from(seen).filter(([, at]) => at >= now - OVERLAP_MS);
			}
			if (!fresh.length) return null;
			return [
				fresh.map(({ id, subject, from, preview, receivedAt }) => ({
					json: { id, subject, from, preview, receivedAt } as IDataObject,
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
