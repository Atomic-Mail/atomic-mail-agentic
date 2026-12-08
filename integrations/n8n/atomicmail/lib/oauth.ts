import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	IHttpRequestOptions,
	IPollFunctions,
	INodePropertyOptions,
} from 'n8n-workflow';

import type { JmapExecutionResult, JmapSession } from './jmap';
import { optionalTrimmedString } from './props';

export const OAUTH_CREDENTIAL_NAME = 'atomicMailOAuth2Api';

const AUTH_BASE_URL = 'https://auth.atomicmail.ai';
const API_BASE_URL = 'https://api.atomicmail.ai';
const JMAP_URL = `${API_BASE_URL}/jmap`;
const DEFAULT_INBOX_DOMAIN = 'atomicmail.ai';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OAuthExecuteContext = IExecuteFunctions | IPollFunctions;
type OAuthRequestContext = OAuthExecuteContext | ILoadOptionsFunctions;

export interface OAuthInbox {
	accountId: string;
	inboxId: string;
}

/**
 * Inboxes the connection's owner can act as (GET /api/v1/agents). A 401 here
 * makes n8n refresh the access token, so call this before any JMAP request.
 */
export async function listOAuthInboxes(ctx: OAuthRequestContext): Promise<OAuthInbox[]> {
	const response = (await ctx.helpers.httpRequestWithAuthentication.call(
		ctx,
		OAUTH_CREDENTIAL_NAME,
		{
			method: 'GET',
			url: `${AUTH_BASE_URL}/api/v1/agents`,
			json: true,
		},
	)) as { agents?: unknown };

	if (!Array.isArray(response.agents)) return [];
	const out: OAuthInbox[] = [];
	for (const entry of response.agents) {
		if (!entry || typeof entry !== 'object') continue;
		const row = entry as IDataObject;
		const accountId = optionalTrimmedString(row.accountId);
		if (!accountId || !UUID_RE.test(accountId)) continue;
		out.push({ accountId, inboxId: optionalTrimmedString(row.inboxId) ?? '' });
	}
	return out;
}

export async function oauthInboxOptions(
	ctx: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	const inboxes = await listOAuthInboxes(ctx);
	return inboxes.map((inbox) => ({
		name: inbox.inboxId ? `${inbox.inboxId} (${inbox.accountId})` : inbox.accountId,
		value: inbox.accountId,
	}));
}

/**
 * The configured inbox, or the only one when the connection has exactly one.
 */
function pickInbox(inboxes: OAuthInbox[], configured: unknown): OAuthInbox {
	const value = optionalTrimmedString(configured);
	if (value) {
		const match = inboxes.find((inbox) => inbox.accountId === value);
		if (match) return match;
		throw new Error(
			'The selected inbox is not available on this connection. Pick one from the Inbox dropdown.',
		);
	}
	if (inboxes.length === 1) return inboxes[0];
	if (inboxes.length === 0) {
		throw new Error(
			'This Atomic Mail connection has no inboxes. Reconnect the OAuth2 credential and create or pick an inbox on the consent screen.',
		);
	}
	throw new Error(
		'This Atomic Mail connection has several inboxes. Select one in the Inbox parameter.',
	);
}

/**
 * The server pins the account from the X-Atomic-Account-Id header, so the
 * `accountId` that presets put in method arguments is left out.
 */
function withoutAccountIds(methodCalls: unknown[]): unknown[] {
	return methodCalls.map((call) => {
		if (!Array.isArray(call) || !call[1] || typeof call[1] !== 'object') return call;
		const args: IDataObject = { ...(call[1] as IDataObject) };
		delete args.accountId;
		return [call[0], args, ...call.slice(2)];
	});
}

/**
 * A JMAP session for the OAuth path. It runs the same presets and placeholders
 * as the API-key path; n8n signs each request and stores refreshed tokens.
 */
export async function createOAuthSession(
	ctx: OAuthExecuteContext,
	configuredInbox: unknown,
): Promise<JmapSession> {
	const inbox = pickInbox(await listOAuthInboxes(ctx), configuredInbox);
	const address = inbox.inboxId.includes('@')
		? inbox.inboxId
		: `${inbox.inboxId}@${DEFAULT_INBOX_DOMAIN}`;

	return {
		apiUrl: API_BASE_URL,
		credentialDir: 'n8n://oauth',
		currentInboxId: address,
		getJmapPostUrl: async () => JMAP_URL,
		getPrimaryMailAccountId: async () => inbox.accountId,
		getCapabilityToken: async () => '',
		getBlobUploadLimitsForAccount: async () => null,
		post: async (_url, _token, envelope) => {
			const options: IHttpRequestOptions = {
				method: 'POST',
				url: JMAP_URL,
				headers: {
					'X-Atomic-Account-Id': inbox.accountId,
					'Content-Type': 'application/json',
				},
				body: {
					using: envelope.using,
					methodCalls: withoutAccountIds(envelope.methodCalls),
				},
				json: true,
				returnFullResponse: true,
				// 401 must throw, otherwise n8n never refreshes the token.
				ignoreHttpStatusErrors: { ignore: true, except: [401] },
			};
			const response = (await ctx.helpers.httpRequestWithAuthentication.call(
				ctx,
				OAUTH_CREDENTIAL_NAME,
				options,
			)) as { statusCode?: number; body?: unknown };

			const status = response.statusCode ?? 0;
			const body = response.body;
			return {
				ok: status >= 200 && status < 300,
				status,
				bodyText: typeof body === 'string' ? body : JSON.stringify(body ?? null),
			};
		},
	};
}

/** Plain explanation for the HTTP errors specific to OAuth connections. */
export function oauthErrorMessage(
	result: Extract<JmapExecutionResult, { ok: false }>,
): string {
	const error =
		result.body && typeof result.body === 'object'
			? optionalTrimmedString((result.body as IDataObject).error)
			: undefined;

	if (result.status === 403 && error === 'insufficient_scope') {
		return (
			'This OAuth connection is read-only (scope mail.read). ' +
			'Reconnect the Atomic Mail OAuth2 credential with the "Read and Send" scope to send mail.'
		);
	}
	if (result.status === 403) {
		return (
			'The selected inbox is not owned by this OAuth connection (403). ' +
			'Re-select the Inbox parameter or reconnect the credential.'
		);
	}
	return result.message;
}

/**
 * JMAP reports a rejected send inside an HTTP 200, as notCreated or
 * notSubmitted. Returns a message when the response contains one.
 */
export function jmapSetErrorMessage(body: unknown): string | undefined {
	const methodResponses = (body as { methodResponses?: unknown[] } | undefined)?.methodResponses;
	if (!Array.isArray(methodResponses)) return undefined;
	for (const entry of methodResponses) {
		if (!Array.isArray(entry) || entry.length < 2) continue;
		if (entry[0] === 'error') {
			return `JMAP request failed: ${JSON.stringify(entry[1])}`;
		}
		const payload = entry[1] as IDataObject | undefined;
		if (!payload || typeof payload !== 'object') continue;
		for (const key of ['notCreated', 'notUpdated']) {
			const failures = payload[key];
			if (failures && typeof failures === 'object' && Object.keys(failures).length > 0) {
				return `JMAP ${String(entry[0])} reported ${key}: ${JSON.stringify(failures)}`;
			}
		}
	}
	return undefined;
}
