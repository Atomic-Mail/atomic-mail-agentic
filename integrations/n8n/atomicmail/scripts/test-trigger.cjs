const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const source = process.env.ATOMIC_N8N_PACKAGE_DIR || path.resolve(__dirname, '..');
const R = createRequire(source + '/package.json');
const { NodeHelpers } = R('n8n-workflow');
const pkg = R('./package.json');
const { AtomicMailTrigger } = R('./dist/nodes/AtomicMailTrigger/AtomicMailTrigger.node.js');
const { AtomicMail } = R('./dist/nodes/AtomicMail/AtomicMail.node.js');
const trigger = new AtomicMailTrigger();
const action = new AtomicMail();
const distDir = source + '/dist';
const model = trigger;
const S = require(distDir + '/lib/session.js');
const resolve = S.resolveSessionForExecute;
const A = '11111111-2222-4333-8444-555555555555',
	B = '11111111-2222-4333-8444-555555555556';
const T = Date.parse('2026-12-01T10:00:00.500Z');
const iso = (s = 0) => new Date(T + s * 1000).toISOString();
const msg = (id, sec = 0) => ({
	id,
	receivedAt: iso(sec),
	subject: 'M' + id,
	from: [{ email: 'sender@example.test' }],
	preview: 'p' + id,
});
const sample = () => [{ accountId: A, inboxId: 'first' }];
const ids = (out) => (out?.[0] ?? []).map((x) => x.json.id);
const tests = [];
let current;
const test = (name, fn) => tests.push([name, fn]);
function params(instance, v, raw) {
	return NodeHelpers.getNodeParameters(
		instance.description.properties,
		raw,
		true,
		false,
		{ parameters: raw, typeVersion: v },
		instance.description,
	);
}
globalThis.fetch = async () => {
	throw Error('Network disabled by smoke harness');
};
S.resolveSessionForExecute = async (...args) => {
	const session = await resolve(...args);
	assert(args[2]?.apiKey === 'fixture-key' || args[3] === 'fixture-key');
	return {
		credentialDir: session.credentialDir,
		currentInboxId: 'first@example.test',
		apiUrl: 'https://mock.invalid',
		getJmapPostUrl: async () => 'https://mock.invalid/jmap',
		getPrimaryMailAccountId: async () => A,
		getCapabilityToken: async () => 'fake',
		getBlobUploadLimitsForAccount: async () => null,
		post: async (url, cap, e) => {
			assert.equal(url, 'https://mock.invalid/jmap');
			assert.equal(cap, 'fake');
			for (const [, args] of e.methodCalls) assert.equal(args.accountId, A);
			let r = respond(current, e.methodCalls);
			return { ok: r.statusCode < 300, status: r.statusCode, bodyText: JSON.stringify(r.body) };
		},
	};
};
function respond(x, calls) {
	x.requests.push(JSON.parse(JSON.stringify(calls)));
	const [name, args, tag] = calls[0];
	if (name === 'Mailbox/query')
		return { statusCode: 200, body: { methodResponses: [[name, { ids: ['in-id'] }, tag]] } };
	assert.equal(name, 'Email/query');
	assert.equal(args.filter.inMailbox, 'in-id');
	assert.equal(args.sort[0].property, 'receivedAt');
	assert.equal(args.sort[0].isAscending, false);
	if (x.error === 'http') return { statusCode: 503, body: { error: 'unavailable' } };
	if (x.error === 'jmap')
		return {
			statusCode: 200,
			body: {
				methodResponses: [
					['error', { type: 'serverFail' }, tag],
					['error', { type: 'invalidResultReference' }, 'g0'],
				],
			},
		};
	if (x.error === 'broken') return { statusCode: 200, body: '<not json>' };
	if (x.error === 'wrong-type')
		return {
			statusCode: 200,
			body: { methodResponses: [['Mailbox/get', { list: x.rows }, 'g0']] },
		};
	const sorted = x.rows
		.slice()
		.filter((r) => !args.filter.after || Date.parse(r.receivedAt) >= Date.parse(args.filter.after))
		.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
	const start = args.position ?? 0,
		rows = sorted.slice(start, start + (args.limit ?? 50));
	const tag2 = calls[1][2];
	if (start === 50 && x.error === 'page2')
		return { statusCode: 503, body: { error: 'unavailable' } };
	return {
		statusCode: 200,
		body: {
			methodResponses: [
				[
					name,
					{
						ids: rows.map((r) => r.id),
						position: start,
						queryState: start > 0 && x.error === 'changed' ? 'q2' : 'q',
						total: sorted.length,
					},
					tag,
				],
				[
					'Email/get',
					{ list: x.error === 'missing' ? [] : x.error === 'repeated' ? [rows[0], rows[0]] : rows },
					tag2,
				],
			],
		},
	};
}
function fixture(v = 1.1, raw = {}, opts = {}) {
	const x = {
		rows: [],
		requests: [],
		agents: sample(),
		node: {},
		global: {},
		credentials: { apiKey: 'fixture-key' },
		clock: T,
		mode: 'trigger',
		...opts,
	};
	x.params = params(model, v, raw);
	const getNode = () => ({
		name: 'Trial',
		id: x.nodeId || 'node',
		type: pkg.name + '.atomicMailTrigger',
		typeVersion: v,
		parameters: x.params,
		position: [0, 0],
		credentials: { atomicMailOAuth2Api: { id: 'demo-oauth' }, atomicMailApi: { id: 'demo-api' } },
	});
	const context = {
		getNode,
		getWorkflowStaticData: (k) => x[k],
		getMode: () => x.mode,
		getNodeParameter: (name, alt) => x.params[name] ?? alt,
		getCredentials: async (name) => {
			x.attempted = name;
			return x.credentials;
		},
		helpers: {
			httpRequestWithAuthentication: async (cred, o) => {
				assert.equal(cred, 'atomicMailOAuth2Api');
				if (o.method === 'GET') {
					assert(o.url.endsWith('/api/v1/agents'));
					return { agents: x.agents };
				}
				assert.equal(o.method, 'POST');
				assert.equal(o.headers['X-Atomic-Account-Id'], x.params.inbox || x.agents[0].accountId);
				assert(o.url.endsWith('/jmap'));
				for (const [, a] of o.body.methodCalls) assert(!('accountId' in a));
				return respond(x, o.body.methodCalls);
			},
		},
	};
	x.poll = async (rows) => {
		if (rows) x.rows = rows;
		current = x;
		const real = Date.now;
		try {
			Date.now = () => x.clock;
			return await model.poll.call(context);
		} finally {
			Date.now = real;
		}
	};
	x.execute = async (input) => {
		current = x;
		const ap = params(action, v, { ...raw, resource: 'inbox', operation: 'list' });
		return await action.execute.call({
			...context,
			getNodeParameter: (n, i, alt) => ap[n] ?? alt,
			getInputData: () => input,
			continueOnFail: () => false,
		});
	};
	return x;
}
test('Version and workflow metadata', async () => {
	for (const t of [model, action]) {
		assert.equal(params(t, 1, {}).authentication, 'apiKey');
		assert.equal(params(t, 1.1, {}).authentication, 'oAuth2');
		assert.equal(params(t, 1.1, { authentication: 'apiKey' }).authentication, 'apiKey');
	}
	assert(model.description.polling);
	assert.equal(model.description.inputs.length, 0);
	assert.deepEqual(model.description.outputs, ['main']);
	assert.equal(
		R('./dist/nodes/AtomicMailTrigger/AtomicMailTrigger.node.json').node,
		pkg.name + '.' + model.description.name,
	);
});
for (const [label, v, raw] of [
	['OAuth', 1.1, {}],
	['legacy', 1, {}],
	['API key override', 1.1, { authentication: 'apiKey', apiKey: 'fixture-key' }],
]) {
	test(label + ' activation skips backlog and empty polls', async () => {
		const f = fixture(v, raw);
		assert.equal(await f.poll([msg('old', -50)]), null);
		assert.equal(await f.poll([]), null);
		assert.equal(f.node.lastPollMs, T);
	});
	test(label + ' new messages and repeated poll', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		const out = await f.poll([msg('old', -2), msg('fresh', 3), msg('later', 8)]);
		assert.deepEqual(ids(out), ['later', 'fresh']);
		assert.deepEqual(Object.keys(out[0][0].json), [
			'id',
			'subject',
			'from',
			'preview',
			'receivedAt',
		]);
		assert(!JSON.stringify(out).includes('fixture-key'));
		assert.equal(await f.poll(), null);
		assert.equal(
			f.attempted,
			v === 1 || raw.authentication === 'apiKey' ? 'atomicMailApi' : undefined,
		);
		const result = await f.execute(out[0]);
		assert.equal(result[0].length, 2);
		assert.equal(result[0][1].pairedItem.item, 1);
		assert.equal(result[0][0].json.ok, true);
	});
	test(
		label + ' activation probe with discarded node cursor keeps all first-interval arrivals',
		async () => {
			const f = fixture(v, raw);
			assert.equal(await f.poll([msg('old', -2)]), null);
			const data = JSON.parse(JSON.stringify(f.global));
			const tick = fixture(v, raw, { global: data, clock: T + 60000 });
			const batch = Array.from({ length: 55 }, (_, i) => msg('mail' + i, 1));
			assert.deepEqual(
				ids(await tick.poll([...batch, msg('old', -2)])),
				batch.map((row) => row.id),
			);
			assert.equal(tick.global['atomicMailTriggerStart:node'], undefined);
			tick.clock += 60000;
			assert.equal(await tick.poll(batch), null);
		},
	);
	test(label + ' empty first poll followed by same-time messages', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		assert.deepEqual(ids(await f.poll([msg('m1', 1), msg('m2', 1)])), ['m1', 'm2']);
		assert.equal(await f.poll(), null);
	});
	test(label + ' 503 retry recovers message without advancing watermark', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		const before = JSON.stringify(f.node);
		f.error = 'http';
		await assert.rejects(f.poll([msg('retry', 1)]), /503/);
		assert.equal(JSON.stringify(f.node), before);
		delete f.error;
		assert.deepEqual(ids(await f.poll()), ['retry']);
	});
	test(label + ' JMAP method error inside HTTP 200 must surface', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		f.error = 'jmap';
		await assert.rejects(f.poll(), /serverFail/);
	});
	test(label + ' invalid body inside HTTP 200 must surface', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		f.error = 'broken';
		await assert.rejects(f.poll(), /JMAP/);
	});
	test(label + ' second message same time in NEXT poll must emit', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		await f.poll([msg('one', 1)]);
		assert.deepEqual(ids(await f.poll([msg('two', 1), msg('one', 1)])), ['two']);
		assert.equal(await f.poll(), null);
	});
	test(label + ' 55 arrivals between polls should emit all exactly once', async () => {
		const f = fixture(v, raw);
		await f.poll([]);
		const batch = Array.from({ length: 55 }, (_, i) => msg(String(i), i + 1));
		const got = ids(await f.poll(batch));
		got.push(...ids(await f.poll()));
		assert.equal(new Set(got).size, 55);
		assert.equal(got.length, 55);
	});
}
test('Missing legacy credentials surface actionable error', async () => {
	const f = fixture(1, {}, { credentials: undefined });
	await assert.rejects(f.poll(), /Register/);
});
test('OAuth inbox selection and scope', async () => {
	const f = fixture();
	f.agents = [];
	await assert.rejects(f.poll(), /no inboxes/);
	f.agents = [...sample(), { accountId: B, inboxId: 'second' }];
	await assert.rejects(f.poll(), /several inboxes/);
	f.params.inbox = B;
	await f.poll();
	f.agents = sample();
	await assert.rejects(f.poll(), /not available/);
});
test('Deduplicate repeated ID in one page', async () => {
	const f = fixture();
	await f.poll([]);
	assert.deepEqual(ids(await f.poll([msg('same', 1), msg('same', 1)])), ['same']);
});
test('Reject wrong payload type rather than treating mailbox as an email', async () => {
	const f = fixture();
	await f.poll([]);
	f.error = 'wrong-type';
	await assert.rejects(f.poll([msg('pseudo', 1)]), /JMAP/);
});
test('Use per-inbox state when user selects a different OAuth inbox', async () => {
	const f = fixture();
	await f.poll([]);
	await f.poll([msg('a', 1)]);
	f.params.inbox = B;
	f.agents = [{ accountId: B, inboxId: 'second' }];
	f.clock = T + 5000;
	assert.equal(await f.poll([msg('backlog-B', 3)]), null);
});
test('Manual test poll returns newest existing message without mutating state', async () => {
	const f = fixture(1.1, {}, { mode: 'manual' });
	assert.deepEqual(ids(await f.poll([msg('old', -50), msg('last', -1)])), ['last']);
	assert.deepEqual(f.node, {});
});
test('Older late delivery one second behind latest timestamp still captured', async () => {
	const f = fixture();
	await f.poll([msg('backlog', -1)]);
	await f.poll([msg('front', 3)]);
	assert.deepEqual(ids(await f.poll([msg('late', 2), msg('front', 3)])), ['late']);
	assert.equal(await f.poll(), null);
});
test('Native polling is the only schedule', async () => {
	const names = trigger.description.properties.map((p) => p.name);
	assert.equal(names.includes('pollIntervalMinutes'), false);
	assert.equal(names.includes('pollTimes'), false); // n8n-core adds pollTimes automatically.
});
test('Pages stop without advancing the cursor on HTTP failure', async () => {
	const f = fixture();
	await f.poll([]);
	const original = JSON.stringify(f.node);
	f.error = 'page2';
	const batch = Array.from({ length: 105 }, (_, i) => msg(String(i), i + 1));
	await assert.rejects(f.poll(batch), /503/);
	assert.equal(JSON.stringify(f.node), original);
	delete f.error;
	assert.equal(new Set(ids(await f.poll())).size, 105);
	assert.equal(await f.poll(), null);
});
test('Changing query state across pages does not skip messages', async () => {
	const f = fixture();
	await f.poll([]);
	const original = JSON.stringify(f.node);
	f.error = 'changed';
	await assert.rejects(
		f.poll(Array.from({ length: 51 }, (_, i) => msg(String(i), 1))),
		/pagination/,
	);
	assert.equal(JSON.stringify(f.node), original);
	delete f.error;
	assert.equal(new Set(ids(await f.poll())).size, 51);
	assert.equal(await f.poll(), null);
});
test('A repeated row cannot cover up another missing message', async () => {
	const f = fixture();
	await f.poll([]);
	const original = JSON.stringify(f.node);
	f.error = 'repeated';
	await assert.rejects(f.poll([msg('one', 5), msg('two', 6)]), /Incomplete/);
	assert.equal(JSON.stringify(f.node), original);
	delete f.error;
	assert.deepEqual(new Set(ids(await f.poll())), new Set(['one', 'two']));
});
test('A future message timestamp cannot hide subsequent on-time messages', async () => {
	const f = fixture();
	await f.poll([]);
	f.clock = T + 2000;
	assert.deepEqual(ids(await f.poll([msg('ahead', 3600)])), ['ahead']);
	f.clock = T + 4000;
	assert.deepEqual(ids(await f.poll([msg('ahead', 3600), msg('now', 3)])), ['now']);
});
test('Missing Email/get row surfaces a retryable failure', async () => {
	const f = fixture();
	await f.poll([]);
	const original = JSON.stringify(f.node);
	f.error = 'missing';
	await assert.rejects(f.poll([msg('one', 1)]), /Incomplete/);
	assert.equal(JSON.stringify(f.node), original);
});
test('Legacy cursor skips history during upgrade and survives a restart', async () => {
	const f = fixture(1, {}, { node: { lastPollMs: T } });
	f.clock = T + 8000;
	const rows = [msg('old', -30), msg('new', 4)];
	assert.deepEqual(ids(await f.poll(rows)), ['new']);
	const restored = fixture(1, {}, { node: JSON.parse(JSON.stringify(f.node)), clock: T + 10000 });
	assert.deepEqual(ids(await restored.poll([...rows, msg('second', 4)])), ['second']);
	assert.equal(await restored.poll(), null);
});
test('Existing cursor is immutable during a manual preview', async () => {
	const f = fixture();
	await f.poll([]);
	f.clock = T + 4000;
	const state = JSON.stringify(f.node);
	f.mode = 'manual';
	assert.deepEqual(ids(await f.poll([msg('preview', 2)])), ['preview']);
	assert.equal(JSON.stringify(f.node), state);
	f.mode = 'trigger';
	assert.deepEqual(ids(await f.poll()), ['preview']);
});
test('Persisted state excludes credentials, subjects, previews and email addresses', async () => {
	const f = fixture();
	await f.poll([]);
	await f.poll([msg('id1', 2)]);
	assert.doesNotMatch(JSON.stringify(f.node), /fixture-key|sender@example.test|Mid1|pid1/);
});
test('A different node or inbox never inherits the activation timestamp', async () => {
	const f = fixture();
	await f.poll([]);
	const other = fixture(1.1, {}, { global: f.global, nodeId: 'other', clock: T + 30000 });
	assert.equal(await other.poll([msg('other-old', 2)]), null);
	const switched = fixture(
		1.1,
		{ inbox: B },
		{ global: f.global, agents: [{ accountId: B, inboxId: 'second' }], clock: T + 60000 },
	);
	assert.equal(await switched.poll([msg('old', 2)]), null);
});
test('A failed first scheduled page or manual preview leaves the activation fallback intact', async () => {
	const f = fixture();
	await f.poll([]);
	const seed = JSON.stringify(f.global);
	const tick = fixture(1.1, {}, { global: f.global, clock: T + 60000, mode: 'manual' });
	await tick.poll([msg('preview', 10)]);
	assert.equal(JSON.stringify(tick.global), seed);
	tick.mode = 'trigger';
	tick.error = 'http';
	await assert.rejects(tick.poll());
	assert.equal(JSON.stringify(tick.global), seed);
	tick.error = undefined;
	assert.deepEqual(ids(await tick.poll()), ['preview']);
});
test('Multiple message bursts are read without skipping more than one page', async () => {
	const f = fixture();
	await f.poll([]);
	const batch = Array.from({ length: 152 }, (_, i) => msg('id-' + i, Math.floor(i / 5) + 2));
	f.clock = T + 35000;
	const first = ids(await f.poll(batch));
	assert.equal(first.length, 152);
	assert.equal(new Set(first).size, 152);
	assert.equal(await f.poll(), null);
	f.clock = T + 45000;
	assert.deepEqual(ids(await f.poll([...batch, msg('additional', 30)])), ['additional']);
});
(async () => {
	let fails = 0;
	for (const [n, fn] of tests) {
		try {
			await fn();
			console.log('PASS', n);
		} catch (e) {
			fails++;
			console.log('FAIL', n, e.message.slice(0, 120).replaceAll('\n', ' '));
		}
	}
	console.log('SUMMARY tested', tests.length, 'passed', tests.length - fails, 'failed', fails);
	process.exitCode = fails ? 1 : 0;
})();
