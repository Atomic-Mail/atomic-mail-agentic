import type { IDataObject } from 'n8n-workflow';

import {
	createAgentSession,
	createN8nCredentialStore,
	n8nStaticDataBackend,
	type AgentSession,
	type IntegrationEnv,
} from '../vendor/agentic-core/index.js';

import { isHttpUrl, optionalTrimmedString } from './props';

// n8n runs on Node with Web Crypto. The package does not include DOM types.
declare const crypto: {
	subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
};

export async function scopeDigest(identity: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Explicit connections already have an owner in n8n's credential store.
// Keep their derived bearer tokens out of serialized workflow static data.
const sessionCache = new Map<string, { started: number; data: IDataObject }>();
const temporaryWorkflows = new WeakMap<IDataObject, number>();
let nextWorkflow = 0;

async function explicitSessionStore(
	data: IDataObject,
	workflowId: string | undefined,
	accountId: string,
	env: IntegrationEnv,
	apiKey: string,
) {
	// Unsaved editors have no workflow ID. Never share their cache by default.
	if (!workflowId && !temporaryWorkflows.has(data)) temporaryWorkflows.set(data, ++nextWorkflow);
	const workflow = workflowId || temporaryWorkflows.get(data);
	const scope = await scopeDigest(
		JSON.stringify([workflow, accountId, env.authUrl, env.apiUrl, apiKey]),
	);
	const now = Date.now();
	for (const [key, value] of sessionCache) {
		if (now < value.started || now - value.started >= 15 * 60_000) sessionCache.delete(key);
	}
	let entry = sessionCache.get(scope);
	if (!entry) {
		if (sessionCache.size >= 256) {
			const oldest = sessionCache.keys().next().value;
			if (oldest !== undefined) sessionCache.delete(oldest);
		}
		entry = { started: now, data: {} };
		sessionCache.set(scope, entry);
	}
	return createN8nCredentialStore(n8nStaticDataBackend(entry.data), 'session');
}

/**
 * Non-secret fields forwarded through multi-step workflows (Register → List → Send).
 * The API key is never copied into output items.
 */
export function authPassthrough(itemJson: IDataObject | undefined): IDataObject {
	if (!itemJson) return {};
	const out: IDataObject = {};
	const inbox = optionalTrimmedString(itemJson.inbox);
	const accountId = optionalTrimmedString(itemJson.accountId);
	if (inbox) out.inbox = inbox;
	if (accountId) out.accountId = accountId;
	return out;
}

export function apiKeyFromItemJson(itemJson: IDataObject | undefined): string | undefined {
	return optionalTrimmedString(itemJson?.apiKey);
}

export async function hasStoredCredentials(
	staticData: IDataObject,
	accountId: string,
): Promise<boolean> {
	const store = createN8nCredentialStore(n8nStaticDataBackend(staticData), accountId);
	const loaded = await store.load();
	return Boolean(loaded.credentials?.apiKey);
}

export interface AtomicMailCredentialFields {
	apiKey?: string;
	authUrl?: string;
	apiUrl?: string;
}

export function authEnvFromCredentials(credentials?: AtomicMailCredentialFields): IntegrationEnv {
	const env: IntegrationEnv = {};
	const authUrl = optionalTrimmedString(credentials?.authUrl);
	const apiUrl = optionalTrimmedString(credentials?.apiUrl);
	if (authUrl) env.authUrl = authUrl;
	if (apiUrl) env.apiUrl = apiUrl;
	return env;
}

export function apiKeyFromCredentials(
	credentials?: AtomicMailCredentialFields,
): string | undefined {
	return optionalTrimmedString(credentials?.apiKey);
}

export function credentialsFromData(
	data: IDataObject | undefined,
): AtomicMailCredentialFields | undefined {
	if (!data) return undefined;
	return {
		apiKey: optionalTrimmedString(data.apiKey),
		authUrl: optionalTrimmedString(data.authUrl),
		apiUrl: optionalTrimmedString(data.apiUrl),
	};
}

export function validateCredentialUrls(
	credentials: AtomicMailCredentialFields,
): string | undefined {
	const authUrl = optionalTrimmedString(credentials.authUrl);
	if (authUrl && !isHttpUrl(authUrl)) {
		return 'Auth URL must be a valid http(s) URL.';
	}
	const apiUrl = optionalTrimmedString(credentials.apiUrl);
	if (apiUrl && !isHttpUrl(apiUrl)) {
		return 'API URL must be a valid http(s) URL.';
	}
	return undefined;
}

/**
 * Skip stored-credential lookup when an API key is available from the
 * n8n credential connection or an inline operation field (Activepieces parity).
 */
export async function assertStoredCredentials(
	staticData: IDataObject,
	accountId: string,
	apiKey?: string,
): Promise<void> {
	if (optionalTrimmedString(apiKey)) {
		return;
	}

	const store = createN8nCredentialStore(n8nStaticDataBackend(staticData), accountId);
	const loaded = await store.load();
	if (loaded.credentials?.apiKey) {
		return;
	}

	throw new Error(
		`No Atomic Mail credentials for account "${accountId}". ` +
			'Run **Register** first (Account ID `default`), connect an API key credential, ' +
			'or paste an API key on this step.',
	);
}

export async function createSession(
	staticData: IDataObject,
	accountId: string,
	options: {
		credentials?: AtomicMailCredentialFields;
		inlineApiKey?: string;
		workflowId?: string;
	} = {},
): Promise<AgentSession> {
	const backend = n8nStaticDataBackend(staticData);
	const store = createN8nCredentialStore(backend, accountId);
	const env = authEnvFromCredentials(options.credentials);
	const apiKey =
		optionalTrimmedString(options.inlineApiKey) ?? apiKeyFromCredentials(options.credentials);

	// Registered inboxes own the original namespace. An explicit key for
	// another inbox must never reuse that inbox's valid JWTs or endpoints.
	let selected = store;
	if (apiKey) {
		const saved = (await store.load()).credentials;
		if (
			saved?.apiKey !== apiKey ||
			saved.authUrl !== (env.authUrl ?? 'https://auth.atomicmail.ai') ||
			saved.apiUrl !== (env.apiUrl ?? 'https://api.atomicmail.ai')
		) {
			selected = await explicitSessionStore(staticData, options.workflowId, accountId, env, apiKey);
		}
	}
	return createAgentSession({
		store: selected,
		env,
		apiKey,
		credentialDir: `n8n://account/${accountId}`,
	});
}

export async function resolveSessionForExecute(
	staticData: IDataObject,
	accountId: string,
	credentials: AtomicMailCredentialFields | undefined,
	inlineApiKey: unknown,
	requireStored = true,
	itemJson?: IDataObject,
	workflowId?: string,
): Promise<AgentSession> {
	const mergedApiKey =
		optionalTrimmedString(inlineApiKey) ??
		apiKeyFromItemJson(itemJson) ??
		apiKeyFromCredentials(credentials);

	if (requireStored) {
		await assertStoredCredentials(staticData, accountId, mergedApiKey);
	}

	return createSession(staticData, accountId, {
		credentials,
		inlineApiKey: mergedApiKey,
		workflowId,
	});
}
