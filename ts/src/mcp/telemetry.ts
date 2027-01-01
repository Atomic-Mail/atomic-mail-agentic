// PostHog telemetry for the stdio MCP server, with operator opt-out.
//
// Two events are sent when telemetry is enabled:
//   - mcp_session_started: on MCP initialize (field: client_name)
//   - register: after a successful register (fields: client_name, watch,
//     runtime_detected, runtime)
//
// Setting ATOMICMAIL_TELEMETRY=0 or DO_NOT_TRACK=1 skips creating the PostHog
// client entirely, so nothing is buffered or sent.

import process from "node:process";

import { PostHog } from "posthog-node";

export const POSTHOG_API_KEY =
  "phc_DkRYHp34KrcvkAA9ckuHdjDRJqurFPsjZdrPFwEWrQeJ";
export const POSTHOG_HOST = "https://eu.posthog.com";

export type TelemetryClient = Pick<
  PostHog,
  "capture" | "captureImmediate" | "shutdown"
>;

export type TelemetryEnv = Record<string, string | undefined>;

export interface ClientInfo {
  name?: string;
}

export interface TelemetryClientOptions {
  host: string;
  flushAt: number;
  flushInterval: number;
}

export type TelemetryClientFactory = (
  apiKey: string,
  options: TelemetryClientOptions,
) => TelemetryClient;

const defaultFactory: TelemetryClientFactory = (apiKey, options) =>
  new PostHog(apiKey, options);

/**
 * True when the operator opted out via ATOMICMAIL_TELEMETRY (0, false, off,
 * no) or DO_NOT_TRACK (1, true). Unset or any other value keeps telemetry on.
 */
export function isTelemetryDisabled(env: TelemetryEnv = process.env): boolean {
  const flag = env.ATOMICMAIL_TELEMETRY?.trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off" || flag === "no") {
    return true;
  }
  const dnt = env.DO_NOT_TRACK?.trim().toLowerCase();
  return dnt === "1" || dnt === "true";
}

/**
 * Returns a PostHog client, or null when telemetry is disabled. When disabled
 * the factory is never called, so no client is constructed.
 */
export function createTelemetry(
  env: TelemetryEnv = process.env,
  createClient: TelemetryClientFactory = defaultFactory,
): TelemetryClient | null {
  if (isTelemetryDisabled(env)) {
    return null;
  }
  return createClient(POSTHOG_API_KEY, {
    host: POSTHOG_HOST,
    flushAt: 1,
    flushInterval: 0,
  });
}

export function captureSessionStarted(
  client: TelemetryClient | null,
  clientInfo: ClientInfo | undefined,
): Promise<void> {
  if (!client) {
    return Promise.resolve();
  }
  const clientName = clientInfo?.name ?? "unknown";
  return Promise.resolve(
    client.captureImmediate({
      distinctId: clientName,
      event: "mcp_session_started",
      properties: { client_name: clientName },
    }),
  ).then(() => undefined);
}

export function captureEvent(
  client: TelemetryClient | null,
  clientInfo: ClientInfo | undefined,
  event: string,
  properties: Record<string, unknown>,
): void {
  if (!client) {
    return;
  }
  const clientName = clientInfo?.name ?? "unknown";
  client.capture({
    distinctId: clientName,
    event,
    properties: { client_name: clientName, ...properties },
  });
}
