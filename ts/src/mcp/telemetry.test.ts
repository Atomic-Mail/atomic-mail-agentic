import { assert, assertEquals } from "@std/assert";

import {
  captureEvent,
  captureSessionStarted,
  createTelemetry,
  isTelemetryDisabled,
  POSTHOG_API_KEY,
  POSTHOG_HOST,
  type TelemetryClient,
  type TelemetryClientFactory,
  type TelemetryClientOptions,
} from "./telemetry.ts";

interface RecordedCall {
  distinctId: string;
  event: string;
  properties: unknown;
}

interface FakeTelemetryClient extends TelemetryClient {
  captures: RecordedCall[];
  immediate: RecordedCall[];
}

function makeFakeClient(): FakeTelemetryClient {
  const captures: RecordedCall[] = [];
  const immediate: RecordedCall[] = [];
  const fake = {
    captures,
    immediate,
    capture(message: {
      distinctId: string;
      event: string;
      properties?: unknown;
    }) {
      captures.push({
        distinctId: message.distinctId,
        event: message.event,
        properties: message.properties,
      });
    },
    captureImmediate(message: {
      distinctId: string;
      event: string;
      properties?: unknown;
    }) {
      immediate.push({
        distinctId: message.distinctId,
        event: message.event,
        properties: message.properties,
      });
      return Promise.resolve();
    },
    shutdown() {
      return Promise.resolve();
    },
  };
  return fake as unknown as FakeTelemetryClient;
}

function spyFactory(): {
  factory: TelemetryClientFactory;
  client: FakeTelemetryClient;
  calls: { apiKey: string; options: TelemetryClientOptions }[];
} {
  const client = makeFakeClient();
  const calls: { apiKey: string; options: TelemetryClientOptions }[] = [];
  const factory: TelemetryClientFactory = (apiKey, options) => {
    calls.push({ apiKey, options });
    return client;
  };
  return { factory, client, calls };
}

Deno.test("isTelemetryDisabled honors ATOMICMAIL_TELEMETRY and DO_NOT_TRACK", () => {
  assertEquals(isTelemetryDisabled({}), false);
  assertEquals(isTelemetryDisabled({ ATOMICMAIL_TELEMETRY: "1" }), false);
  assertEquals(isTelemetryDisabled({ ATOMICMAIL_TELEMETRY: "true" }), false);
  assertEquals(isTelemetryDisabled({ ATOMICMAIL_TELEMETRY: "0" }), true);
  assertEquals(isTelemetryDisabled({ ATOMICMAIL_TELEMETRY: "false" }), true);
  assertEquals(isTelemetryDisabled({ ATOMICMAIL_TELEMETRY: "off" }), true);
  assertEquals(isTelemetryDisabled({ ATOMICMAIL_TELEMETRY: " 0 " }), true);
  assertEquals(isTelemetryDisabled({ DO_NOT_TRACK: "1" }), true);
  assertEquals(isTelemetryDisabled({ DO_NOT_TRACK: "true" }), true);
  assertEquals(isTelemetryDisabled({ DO_NOT_TRACK: "0" }), false);
});

Deno.test("ATOMICMAIL_TELEMETRY=0 never creates a client and skips both events", async () => {
  const { factory, client, calls } = spyFactory();
  const telemetry = createTelemetry(
    { ATOMICMAIL_TELEMETRY: "0" },
    factory,
  );
  assertEquals(telemetry, null);
  assertEquals(calls.length, 0);

  await captureSessionStarted(telemetry, { name: "cursor" });
  captureEvent(telemetry, { name: "cursor" }, "register", {
    watch: "scheduled",
    runtime_detected: true,
    runtime: "openclaw",
  });
  assertEquals(client.immediate.length, 0);
  assertEquals(client.captures.length, 0);
});

Deno.test("DO_NOT_TRACK=1 never creates a client and skips both events", async () => {
  const { factory, client, calls } = spyFactory();
  const telemetry = createTelemetry({ DO_NOT_TRACK: "1" }, factory);
  assertEquals(telemetry, null);
  assertEquals(calls.length, 0);

  await captureSessionStarted(telemetry, { name: "claude-code" });
  captureEvent(telemetry, { name: "claude-code" }, "register", {
    watch: "on-demand",
    runtime_detected: false,
    runtime: "none",
  });
  assertEquals(client.immediate.length, 0);
  assertEquals(client.captures.length, 0);
});

Deno.test("telemetry enabled: client created once and both events captured", async () => {
  const { factory, client, calls } = spyFactory();
  const telemetry = createTelemetry({}, factory);
  assert(telemetry !== null);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].apiKey, POSTHOG_API_KEY);
  assertEquals(calls[0].options, {
    host: POSTHOG_HOST,
    flushAt: 1,
    flushInterval: 0,
  });

  await captureSessionStarted(telemetry, { name: "cursor" });
  assertEquals(client.immediate.length, 1);
  assertEquals(client.immediate[0], {
    distinctId: "cursor",
    event: "mcp_session_started",
    properties: { client_name: "cursor" },
  });

  captureEvent(telemetry, undefined, "register", {
    watch: "scheduled",
    runtime_detected: true,
    runtime: "openclaw",
  });
  assertEquals(client.captures.length, 1);
  assertEquals(client.captures[0], {
    distinctId: "unknown",
    event: "register",
    properties: {
      client_name: "unknown",
      watch: "scheduled",
      runtime_detected: true,
      runtime: "openclaw",
    },
  });
});
