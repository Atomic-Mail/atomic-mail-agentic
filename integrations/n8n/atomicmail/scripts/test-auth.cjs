'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const pkg = process.argv[2] || path.resolve(__dirname, '..');
const { AtomicMail } = require(path.join(pkg, 'dist/nodes/AtomicMail/AtomicMail.node.js'));
const { AtomicMailOAuth2Api } = require(
	path.join(pkg, 'dist/credentials/AtomicMailOAuth2Api.credentials.js'),
);
const { createN8nCredentialStore, n8nStaticDataBackend } = require(
	path.join(pkg, 'dist/vendor/agentic-core/index.js'),
);
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => {
	throw Error('offline test: unexpected fetch');
};
const ID = '12340000-0000-4000-8000-0123456789ab',
	OTHER = 'ffff0000-0000-4000-8000-0123456789ab';
const first = { accountId: ID, inboxId: 'alice', email: 'alice@atomicmail.ai' };
const second = { accountId: OTHER, inboxId: 'alice', email: 'alice@demo.example', default: true };
const cap =
	'fixture.' +
	Buffer.from(
		JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, inboxId: 'alice' }),
	).toString('base64url') +
	'.fixture';
const key = 'offline-api-key-omitted-from-output';
const apiUrl = 'https://api.demo.example';
const authUrl = 'https://auth.demo.example';
const base = {
	resource: 'email',
	operation: 'send',
	to: 'target@example.test',
	subject: 'Test "quotes"',
	body: 'Hi\nfixture $draft',
	mailId: 'm5',
};
const rejectBody = {
	methodResponses: [
		[
			'EmailSubmission/set',
			{
				notCreated: {
					s1: {
						type: 'invalidRecipients',
						description: 'Recipient #1 previously failed with 5.1.1. Do not retry.',
					},
				},
			},
			'c1',
		],
	],
};
const noSentResponse = {
	methodResponses: [['Email/set', { created: { d1: { id: 'draft' } } }, 'c0']],
};
const methodError = {
	methodResponses: [['error', { type: 'invalidArguments', description: 'fixture failure' }, 'q0']],
};
const makeReply = ({ methodCalls }) => ({
	methodResponses: methodCalls.map(([name, args, tag]) => {
		let result;
		switch (name) {
			case 'Mailbox/query':
				result = { ids: [args.filter.role + '-folder'] };
				break;
			case 'Email/get':
				result = {
					list: [
						{
							id: 'm5',
							messageId: ['message@demo.example'],
							from: [{ email: 'from@demo.example' }],
							replyTo: [{ email: 'support@demo.example' }],
							subject: 'Old subject',
						},
					],
				};
				break;
			case 'Email/query':
				result = { ids: ['m5'] };
				break;
			case 'Email/set':
				result = { created: { d1: { id: 'draft' } } };
				break;
			case 'EmailSubmission/set':
				result = { created: { s1: { id: 'sent' } } };
				break;
			default:
				throw Error('unexpected call ' + name);
		}
		return [name, result, tag];
	}),
});
async function harness({
	kind = 'oauth',
	params = {},
	agents = [first],
	fail,
	setupFail,
	status = 200,
	staticData = {},
	items = [{ json: {} }],
	continueOnFail = false,
} = {}) {
	const node = new AtomicMail();
	const calls = [];
	const options = { ...base, authentication: kind === 'oauth' ? 'oAuth2' : 'apiKey', ...params };
	const mock = (env) => {
		calls.push({ type: 'jmap', env });
		const isSetup =
			env.methodCalls[0][0] === 'Mailbox/query' ||
			(env.methodCalls[0][0] === 'Email/get' && env.methodCalls[0][2] === 'rg0');
		const data = isSetup && setupFail ? setupFail : !isSetup && fail ? fail : makeReply(env);
		return { statusCode: isSetup ? 200 : status, body: data };
	};
	const ctx = {
		getNode: () => ({ name: 'Atomic Mail offline test', type: 'atomicMail', typeVersion: 1.1 }),
		getMode: () => 'manual',
		getInputData: () => items,
		getWorkflowStaticData: () => staticData,
		getNodeParameter: (name, i, fallback) => options[name] ?? fallback,
		getCredentials: async (name) => {
			assert.equal(name, 'atomicMailApi');
			assert.equal(kind, 'api');
			return { apiKey: key, authUrl, apiUrl };
		},
		continueOnFail: () => continueOnFail,
		helpers: {
			async httpRequestWithAuthentication(name, q) {
				assert.equal(kind, 'oauth');
				assert.equal(name, 'atomicMailOAuth2Api');
				assert.equal(this, ctx);
				if (q.method === 'GET') {
					assert.equal(q.url, 'https://auth.atomicmail.ai/api/v1/agents');
					calls.push({ type: 'agents' });
					return { agents };
				}
				assert.equal(q.method, 'POST');
				assert.equal(q.url, 'https://api.atomicmail.ai/jmap');
				assert.equal(q.headers['X-Atomic-Account-Id'], options.inbox || agents[0].accountId);
				assert.equal(q.headers.Authorization, undefined);
				assert.equal(q.returnFullResponse, true);
				assert.deepEqual(q.ignoreHttpStatusErrors, { ignore: true, except: [401] });
				assert.ok(!q.body.methodCalls.some((c) => 'accountId' in c[1]));
				return mock(q.body);
			},
		},
	};
	if (kind === 'api') {
		await createN8nCredentialStore(n8nStaticDataBackend(staticData), 'default').save({
			capabilityJwt: cap,
			credentials: {
				apiKey: key,
				inboxId: 'alice',
				authUrl,
				apiUrl,
				scryptSalt: 'fixture-salt',
				uploadUrl: apiUrl + '/upload',
				downloadUrl: apiUrl + '/download',
			},
		});
		globalThis.fetch = async (url, opts) => {
			assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer ' + cap);
			if (url === apiUrl + '/.well-known/jmap') {
				calls.push({ type: 'session' });
				return Response.json({
					primaryAccounts: { 'urn:ietf:params:jmap:mail': 'alice@atomicmail.ai' },
					apiUrl: apiUrl + '/jmap/',
					uploadUrl: apiUrl + '/upload',
					downloadUrl: apiUrl + '/download',
				});
			}
			assert.equal(url, apiUrl + '/jmap/');
			const body = JSON.parse(opts.body);
			for (const c of body.methodCalls) assert.equal(c[1].accountId, 'alice@atomicmail.ai');
			const r = mock(body);
			return Response.json(r.body, { status: r.statusCode });
		};
	}
	const execute = async () => {
		try {
			const output = await node.execute.call(ctx);
			assert.ok(!JSON.stringify(output).includes(key));
			assert.ok(!JSON.stringify(output).includes(cap));
			return output[0][0].json;
		} finally {
			if (kind === 'api')
				globalThis.fetch = async () => {
					throw Error('offline test: unexpected fetch');
				};
		}
	};
	const last = () => calls.filter((x) => x.type === 'jmap').at(-1).env.methodCalls;
	return { node, ctx, calls, execute, last };
}
test('OAuth credentials advertise public PKCE, read-only default and correct resource', () => {
	const c = new AtomicMailOAuth2Api();
	const p = Object.fromEntries(c.properties.map((i) => [i.name, i.default]));
	assert.equal(p.grantType, 'pkce');
	assert.equal(p.authentication, 'body');
	assert.equal(p.clientSecret, '');
	assert.equal(p.scope, 'mail.read');
	assert.equal(
		new URLSearchParams(p.authQueryParameters).get('resource'),
		'https://api.atomicmail.ai/jmap',
	);
});
test('OAuth rejects unavailable, ambiguous and empty inboxes without JMAP', async () => {
	for (const a of [{ agents: [] }, { agents: [first, second] }, { params: { inbox: OTHER } }]) {
		const h = await harness(a);
		await assert.rejects(h.execute, /inbox/i);
		assert.deepEqual(h.calls, [{ type: 'agents' }]);
	}
});
test('OAuth rejects registration and sending attachments', async () => {
	for (const [params, match] of [
		[{ resource: 'account', operation: 'register' }, /register/i],
		[{ binaryProperty: 'binary' }, /attachments/i],
	]) {
		const h = await harness({ params });
		await assert.rejects(h.execute, match);
		assert.equal(h.calls.filter((x) => x.type === 'jmap').length, 0);
	}
});
test('OAuth denied send gives insufficient-scope guidance', async () => {
	const h = await harness({ status: 403, fail: { error: 'insufficient_scope' } });
	await assert.rejects(h.execute, /Read and Send/);
});
test('OAuth inbox selector shows the full mailbox address of custom-domain senders', async () => {
	const h = await harness({ agents: [first, second] });
	const opts = await h.node.methods.loadOptions.getInboxes.call(h.ctx);
	assert.equal(opts.length, 2);
	assert.equal(opts[1].value, OTHER);
	assert.match(opts[1].name, /alice@demo\.example/);
});
test('OAuth custom-domain sender matches the authenticated mailbox, in From and SMTP envelope', async () => {
	const h = await harness({ agents: [first, second], params: { inbox: OTHER } });
	await h.execute();
	assert.equal(h.last()[0][1].create.d1.from[0].email, second.email);
	assert.equal(h.last()[1][1].create.s1.envelope.mailFrom.email, second.email);
});
test('OAuth strips untrusted accountId from inline JMAP and pins selected account', async () => {
	const h = await harness({
		params: {
			resource: 'jmap',
			operation: 'request',
			requestSource: 'inline',
			ops: {
				using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'],
				methodCalls: [['Email/get', { accountId: OTHER, ids: ['m5'] }, 'c0']],
			},
		},
	});
	await h.execute();
	assert.equal(h.last()[0][1].accountId, undefined);
});
for (const kind of ['oauth', 'api']) {
	test(kind + ' reads inbox with role lookup and filters mail', async () => {
		const h = await harness({ kind, params: { resource: 'inbox', operation: 'list' } });
		const out = await h.execute();
		assert.equal(out.ok, true);
		assert.equal(h.last()[0][1].filter.inMailbox, 'inbox-folder');
	});
	test(
		kind + ' sends valid mail via Sent folder and preserves subject, body and recipient',
		async () => {
			const h = await harness({ kind, items: [{ json: { apiKey: key, other: 'ignored' } }] });
			const out = await h.execute();
			assert.equal(out.ok, true);
			const draft = h.last()[0][1].create.d1;
			assert.equal(draft.to[0].email, base.to);
			assert.equal(draft.subject, base.subject);
			assert.equal(draft.bodyValues.b.value, base.body);
			assert.equal(draft.from[0].email, first.email);
			assert.equal(draft.mailboxIds['sent-folder'], true);
			assert.equal(h.last()[1][1].create.s1.envelope.rcptTo[0].email, base.to);
		},
	);
	test(kind + ' replies using Reply-To, not From', async () => {
		const h = await harness({ kind, params: { operation: 'reply' } });
		const out = await h.execute();
		assert.equal(out.ok, true);
		assert.equal(h.last()[0][1].create.d1.to[0].email, 'support@demo.example');
	});
	for (const operation of ['send', 'reply'])
		test(kind + ' surfaces 5.1.1 for ' + operation + ' on HTTP 200 without retry', async () => {
			const h = await harness({ kind, params: { operation }, fail: rejectBody });
			await assert.rejects(h.execute, /5\.1\.1.*Do not retry/);
			assert.equal(
				h.calls.filter(
					(c) => c.type === 'jmap' && c.env.methodCalls.some((x) => x[0] === 'EmailSubmission/set'),
				).length,
				1,
			);
		});
	test(kind + ' catches missing submission acknowledgement', async () => {
		const h = await harness({ kind, fail: noSentResponse });
		await assert.rejects(h.execute, /submit|submission|confirm/i);
	});
	test(kind + ' catches method-level errors for inbox list', async () => {
		const h = await harness({
			kind,
			params: { resource: 'inbox', operation: 'list' },
			fail: methodError,
		});
		await assert.rejects(h.execute, /invalidArguments/);
	});
	test(kind + ' puts a 5.1.1 in the error field with continueOnFail', async () => {
		const h = await harness({ kind, fail: rejectBody, continueOnFail: true });
		const out = await h.execute();
		assert.match(out.error, /5\.1\.1/);
		assert.equal(out.ok, undefined);
	});
}

for (const kind of ['oauth', 'api']) {
	for (const [k, payload] of [
		['notUpdated', { notUpdated: { m1: { type: 'forbidden' } } }],
		['method error', { type: 'serverFail' }],
	]) {
		test(
			kind + ' does not resubmit a confirmed send when a later batch item has ' + k,
			async () => {
				const fail = {
					methodResponses: [
						['EmailSubmission/set', { created: { s1: { id: 's9' } } }, 'c1'],
						[k === 'notUpdated' ? 'Email/set' : 'error', payload, 'cleanup'],
					],
				};
				const h = await harness({ kind, fail });
				const out = await h.execute();
				assert.equal(out.ok, true);
				assert.equal(out.body.methodResponses.length, 2);
			},
		);
	}
	test(kind + ' 5.1.1 preserves the index without echoing secret or arbitrary text', async () => {
		const warning =
			'Recipient #12 previously failed with 5.1.1 (mailbox not found). No message was sent. Delivery to this address is paused for up to 24 hours after the failure. Do not retry. Verify and correct the address or remove it before sending.';
		const h = await harness({
			kind,
			fail: {
				methodResponses: [
					[
						'EmailSubmission/set',
						{
							notCreated: {
								s1: {
									type: 'invalidRecipients',
									description: warning + 'PRIVATE_BODY ' + key,
									content: 'PRIVATE_RAW_RESPONSE',
								},
							},
						},
						'c1',
					],
				],
			},
			continueOnFail: true,
		});
		const out = await h.execute();
		assert.equal(out.error, warning);
		assert.equal(out.body, undefined);
	});
	test(kind + ' HTTP error body stays private', async () => {
		const h = await harness({
			kind,
			status: 502,
			fail: { error: 'PRIVATE_BODY ' + key },
			continueOnFail: true,
		});
		const out = await h.execute();
		assert.match(out.error, /502/);
		assert.ok(!out.error.includes('PRIVATE_BODY'));
	});
	test(kind + ' Mailbox/query diagnostics do not leak upstream body data', async () => {
		const h = await harness({
			kind,
			setupFail: {
				methodResponses: [
					['error', { type: 'serverFail', description: 'PRIVATE_BODY ' + key }, 'mq0'],
				],
			},
			continueOnFail: true,
		});
		const out = await h.execute();
		assert.match(out.error, /Mailbox\/query failed/);
		assert.ok(!out.error.includes('PRIVATE_BODY'));
	});
	test(kind + ' detects malformed successful responses without echoing data', async () => {
		for (const fail of [
			'PRIVATE_BODY',
			{ methodResponses: [] },
			{ methodResponses: [['EmailSubmission/set', { created: { other: { id: 'alien' } } }, 'c1']] },
			{ methodResponses: [['EmailSubmission/set', { created: { s1: {} } }, 'c1']] },
		]) {
			const h = await harness({ kind, fail, continueOnFail: true });
			const out = await h.execute();
			assert.match(out.error, /did not confirm/);
			assert.ok(!out.error.includes('PRIVATE_BODY'));
		}
	});
	test(
		kind + ' errors on an empty method list for inbox but accepts a real empty inbox',
		async () => {
			const h = await harness({
				kind,
				params: { resource: 'inbox', operation: 'list' },
				fail: { methodResponses: [] },
			});
			await assert.rejects(h.execute, /inbox/);
			const empty = await harness({
				kind,
				params: { resource: 'inbox', operation: 'list' },
				fail: { methodResponses: [['Email/get', { list: [] }, 'g0']] },
			});
			assert.equal((await empty.execute()).ok, true);
		},
	);
	test(kind + ' dry-run preset does not require confirmation or send', async () => {
		const h = await harness({
			kind,
			params: {
				resource: 'jmap',
				operation: 'request',
				requestSource: 'preset',
				opsFile: 'send_mail.json',
				dryRun: true,
				vars: { TO: 'target@example.test', BODY: 'text', SUBJECT: 'Test' },
			},
		});
		const out = await h.execute();
		assert.equal(out.body.dryRun, true);
		assert.ok(
			!h.calls.some(
				(x) => x.type === 'jmap' && x.env.methodCalls.some((t) => t[0] === 'EmailSubmission/set'),
			),
		);
	});
}
test('OAuth keeps legacy agents without a full email field supported', async () => {
	const h = await harness({ agents: [{ accountId: ID, inboxId: 'alice' }] });
	await h.execute();
	assert.equal(h.last()[0][1].create.d1.from[0].email, first.email);
});
