const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const pkg = process.argv[2] || path.resolve(__dirname, '..');
const { resolveSessionForExecute } = require(path.join(pkg, 'dist/lib/session.js'));
const { createN8nCredentialStore, n8nStaticDataBackend } = require(
	path.join(pkg, 'dist/vendor/agentic-core/index.js'),
);
const authUrl = 'https://auth.example.invalid',
	apiUrl = 'https://api.example.invalid';
const issue = (user) =>
	'fixture.' +
	Buffer.from(
		JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, inboxId: user }),
	).toString('base64url') +
	'.fixture';
const capA = issue('alice'),
	capB = issue('bob');
const a = 'fixture-key-alice',
	b = 'fixture-key-bob';
globalThis.fetch = async () => {
	throw Error('fresh credentials requested');
};
async function setup(registered) {
	const data = {};
	const old = { sessionJwt: capA, capabilityJwt: capA };
	if (registered)
		old.credentials = {
			apiKey: a,
			inboxId: 'alice',
			authUrl,
			apiUrl,
			scryptSalt: 'fixture-salt',
			uploadUrl: apiUrl + '/upload',
			downloadUrl: apiUrl + '/download',
		};
	await createN8nCredentialStore(n8nStaticDataBackend(data), 'default').save(old);
	return data;
}
const use = (data, apiKey, override = {}, ns = 'default') =>
	resolveSessionForExecute(data, ns, { apiKey, authUrl, apiUrl, ...override }, '');
const checkCacheMiss = async (session) => {
	await assert.rejects(session.getCapabilityToken(), /fresh credentials requested/);
	assert.notEqual(session.currentInboxId, 'alice');
};
for (const registered of [true, false]) {
	test(
		'credential change does not reuse an old session (registered=' + registered + ')',
		async () => {
			const data = await setup(registered);
			const other = await use(data, b);
			await checkCacheMiss(other);
			await other.store.save({ capabilityJwt: capB });
			assert.equal(await (await use(data, b)).getCapabilityToken(), capB);
			assert.ok(!JSON.stringify(data).includes(b));
			if (registered) assert.equal(await (await use(data, undefined)).getCapabilityToken(), capA);
		},
	);
}
test('same explicit credential and endpoint can reuse their own cache', async () => {
	const data = {};
	const first = await use(data, a);
	await first.store.save({ capabilityJwt: capA });
	assert.equal(await (await use(data, a)).getCapabilityToken(), capA);
	assert.ok(!JSON.stringify(data).includes(a));
});
test('same registered key may use the previous cache', async () => {
	const data = await setup(true);
	assert.equal(await (await use(data, a)).getCapabilityToken(), capA);
});
for (const key of ['authUrl', 'apiUrl'])
	test('different ' + key + ' never gets another host token', async () => {
		const data = await setup(true);
		await checkCacheMiss(await use(data, a, { [key]: 'https://other.invalid' }));
	});
test('separate workflow namespaces do not share credentials', async () => {
	const data = await setup(true);
	await checkCacheMiss(await use(data, a, {}, 'side'));
});
test('explicit inline keys are scoped to their namespace and given key', async () => {
	const data = await setup(true);
	const other = await resolveSessionForExecute(data, 'default', { apiKey: a, authUrl, apiUrl }, b);
	await checkCacheMiss(other);
});
test('connection tokens stay out of serialized workflow state', async () => {
	const data = {};
	const session = await use(data, a);
	await session.store.save({ sessionJwt: capA, capabilityJwt: capB });
	assert.deepEqual(data, {});
	assert.equal(await (await use(data, a)).getCapabilityToken(), capB);
	await checkCacheMiss(await use({}, a));
});
test('restoring default endpoints does not reuse a registered custom host', async () => {
	const data = await setup(true);
	await checkCacheMiss(await resolveSessionForExecute(data, 'default', { apiKey: a }, ''));
});
const identified = (workflowId, data = {}, apiKey = a) =>
	resolveSessionForExecute(
		data,
		'default',
		{ apiKey, authUrl, apiUrl },
		'',
		true,
		undefined,
		workflowId,
	);
test('workflow identity and connection isolate the worker cache across polls', async () => {
	const first = await identified('qa-one');
	await first.store.save({ capabilityJwt: capA });
	assert.equal(await (await identified('qa-one')).getCapabilityToken(), capA);
	await checkCacheMiss(await identified('qa-one', {}, b));
	await checkCacheMiss(await identified('qa-two'));
});
test('expired worker entries are discarded even if a capability has time left', async () => {
	const orig = Date.now;
	try {
		const first = await identified('qa-expiry');
		await first.store.save({ capabilityJwt: capA });
		Date.now = () => orig() + 900001;
		await checkCacheMiss(await identified('qa-expiry'));
	} finally {
		Date.now = orig;
	}
});
test('worker cache evicts the oldest entry at its fixed capacity', async () => {
	const first = await identified('qa-oldest');
	await first.store.save({ capabilityJwt: capA });
	for (let i = 0; i < 256; i++) await identified('qa-other-' + i);
	await checkCacheMiss(await identified('qa-oldest'));
});
test('Ensure Registered never combines an old inbox with the active account', async () => {
	const data = await setup(true);
	const { AtomicMail } = require(path.join(pkg, 'dist/nodes/AtomicMail/AtomicMail.node.js'));
	const session = await use(data, b);
	await session.store.save({ capabilityJwt: capB });
	const opts = { resource: 'account', operation: 'ensureRegistered', authentication: 'apiKey' };
	const before = JSON.stringify(data);
	const orig = globalThis.fetch;
	try {
		globalThis.fetch = async (url, options) => {
			assert.equal(url, apiUrl + '/.well-known/jmap');
			assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + capB);
			return Response.json({
				primaryAccounts: { 'urn:ietf:params:jmap:mail': 'bob@example.invalid' },
				apiUrl: apiUrl + '/jmap/',
				uploadUrl: apiUrl + '/upload',
				downloadUrl: apiUrl + '/download',
			});
		};
		const out = await new AtomicMail().execute.call({
			getNode: () => ({ name: 'Atomic Mail', type: 'atomicMail', typeVersion: 1.1 }),
			getMode: () => 'manual',
			getInputData: () => [{ json: {} }],
			getWorkflowStaticData: () => data,
			getNodeParameter: (name, i, fallback) => opts[name] ?? fallback,
			getCredentials: async () => ({ apiKey: b, authUrl, apiUrl }),
			continueOnFail: () => false,
		});
		assert.equal(out[0][0].json.accountId, 'bob@example.invalid');
		assert.notEqual(out[0][0].json.inbox, 'alice');
		assert.equal(JSON.stringify(data), before);
	} finally {
		globalThis.fetch = orig;
	}
});
