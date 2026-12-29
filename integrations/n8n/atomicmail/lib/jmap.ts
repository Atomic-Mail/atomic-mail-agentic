import type { IntegrationJmapSessionPort } from '../vendor/agentic-core/index.js';
import { DEFAULT_JMAP_USING, readOpsFile, runJmapRequest } from '../vendor/agentic-core/index.js';

export type JmapExecutionResult =
	| { ok: true; status: number; body: unknown }
	| { ok: false; status: number; body: unknown; message: string };

/** An API-key `AgentSession`, or the OAuth connection from `./oauth`. */
export type JmapSession = IntegrationJmapSessionPort & { readonly credentialDir: string };

export type VarsParseResult =
	| { ok: true; vars?: Record<string, string> }
	| { ok: false; message: string };

// Some SDK errors append an untrusted upstream body. Keep the operation and
// status so a failed mailbox or reply lookup cannot echo that body to n8n.
async function request(
	input: Parameters<typeof runJmapRequest>[0],
	opsFile?: string,
): Promise<JmapExecutionResult> {
	let result;
	try {
		result = await runJmapRequest(input);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'JMAP request failed.';
		const safe =
			/^((?:Mailbox\/query|Email\/get for reply|JMAP session fetch) failed(?: \(HTTP \d+\))?|auth-service \/api\/v1\/(?:session|challenge|capability) returned \d+):/.exec(
				message,
			);
		return { ok: false, status: 0, body: null, message: safe ? safe[1] + '.' : message };
	}

	const { ok, status, bodyText } = result;
	let body: unknown = bodyText;
	try {
		body = JSON.parse(bodyText);
	} catch {
		// Presets check for the expected JMAP response below.
	}
	if (!ok) {
		return { ok: false, status, body, message: 'JMAP request failed (HTTP ' + status + ').' };
	}
	const failure = opsFile && !input.dryRun ? presetError(opsFile, body) : undefined;
	if (failure) return { ok: false, status, body, message: failure };
	return { ok: true, status, body };
}

// Every bundled send (including Reply and attachments) uses creation ID s1.
// A confirmed submission takes precedence over a later draft-cleanup error.
// Never put raw server text, message data, or credentials into the error field.
function presetError(opsFile: string, body: unknown): string | undefined {
	const listing = opsFile === 'list_inbox.json';
	const sending = [
		'send_mail.json',
		'reply.json',
		'send_mail_attachment.json',
		'send_mail_blob_attachment.json',
	].includes(opsFile);
	if (!listing && !sending) return undefined;

	const responses = (body as { methodResponses?: unknown[] } | null)?.methodResponses;
	let failure: string | undefined;
	let hasList = false;
	for (const entry of Array.isArray(responses) ? responses : []) {
		if (!Array.isArray(entry) || !entry[1] || typeof entry[1] !== 'object') continue;
		const [name, payload] = entry;
		if (name === 'Email/get' && Array.isArray(payload.list)) hasList = true;
		if (sending && name === 'EmailSubmission/set') {
			if (typeof payload.created?.s1?.id === 'string' && payload.created.s1.id.trim()) {
				return undefined;
			}
			const rejection = payload.notCreated?.s1 ?? payload.notSubmitted?.s1;
			if (rejection?.type === 'invalidRecipients' && typeof rejection.description === 'string') {
				const position = /^Recipient #([1-9]\d{0,3}) previously failed with 5\.1\.1\b/.exec(
					rejection.description,
				)?.[1];
				if (position) {
					return (
						'Recipient #' +
						position +
						' previously failed with 5.1.1 (mailbox not found). No message was sent. Delivery to this address is paused for up to 24 hours after the failure. Do not retry. Verify and correct the address or remove it before sending.'
					);
				}
			}
			if (rejection) failure = 'JMAP rejected the email submission.';
		}
		if (name === 'error') {
			failure ??=
				payload.type === 'invalidArguments'
					? 'JMAP request failed (invalidArguments).'
					: 'JMAP request failed.';
		} else if (
			name === 'Email/set' &&
			payload.notCreated &&
			Object.keys(payload.notCreated).length
		) {
			failure ??= 'JMAP rejected the email draft.';
		}
	}
	if (failure) return failure;
	if (listing) return hasList ? undefined : 'JMAP did not return an inbox list.';
	return 'JMAP did not confirm the submission. Check Sent before retrying.';
}

export async function executePreset(
	session: JmapSession,
	opsFile: string,
	vars?: Record<string, string>,
	options: { dryRun?: boolean } = {},
): Promise<JmapExecutionResult> {
	const opsJson = await readOpsFile(session.credentialDir, opsFile);
	return await request(
		{
			session,
			opsJson,
			defaultUsing: [...DEFAULT_JMAP_USING],
			sourceLabel: `ops_file '${opsFile}'`,
			vars,
			dryRun: options.dryRun,
		},
		opsFile,
	);
}

export async function executeOpsJson(
	session: JmapSession,
	opsJson: string,
	vars?: Record<string, string>,
	dryRun?: boolean,
): Promise<JmapExecutionResult> {
	return await request({
		session,
		opsJson,
		defaultUsing: [...DEFAULT_JMAP_USING],
		sourceLabel: 'ops',
		vars,
		dryRun,
	});
}

export function parseVarsJson(raw: unknown): VarsParseResult {
	if (raw === undefined || raw === null || raw === '') {
		return { ok: true, vars: undefined };
	}
	let value: unknown = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			return { ok: false, message: `vars must be valid JSON object text: ${message}` };
		}
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return { ok: false, message: 'vars must be a JSON object of string values.' };
	}
	const out: Record<string, string> = {};
	for (const [key, entry] of Object.entries(value)) {
		if (typeof entry !== 'string') {
			return { ok: false, message: 'vars must be a JSON object of string values.' };
		}
		out[key] = entry;
	}
	return { ok: true, vars: out };
}
