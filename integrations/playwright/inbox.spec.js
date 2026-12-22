import { expect } from "@playwright/test";
import { deliveryCheck, test } from "./inbox.js";

const subject = "Report 42 is ready";
const old = { id: "old", subject };
const other = { id: "other", subject: "Re: " + subject };

function simulatedInbox(responses) {
  const calls = [];
  const check = deliveryCheck({
    apiKey: "test-only",
    fetch: async (url, init) => {
      const { id, params } = JSON.parse(init.body);
      calls.push(params.name);
      const messages = responses.length > 1 ? responses.shift() : responses[0];
      if (messages === 401) return new Response(null, { status: 401 });
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { structuredContent: { messages }, content: [] },
      });
    },
  });
  return { calls, check };
}

test("polls for delivery without repeating the action", async () => {
  const { calls, check } = simulatedInbox([
    [old], [other, old], [{ id: "new", subject }, other, old],
  ]);
  await check(subject, () => calls.push("action"));
  expect(calls).toEqual(["read_inbox", "action", "read_inbox", "read_inbox"]);
});

test("old and partial matches cannot satisfy the assertion", async () => {
  const { check } = simulatedInbox([[old], [other, old]]);
  await expect(check(subject, () => {}, 250)).rejects.toThrow(
    "Expected a new inbox message",
  );
});

test("a rejected key stops the test before the action", async () => {
  const { calls, check } = simulatedInbox([401]);
  await expect(check(subject, () => calls.push("action"))).rejects.toThrow(
    /rejected the API key/,
  );
  expect(calls).toEqual(["read_inbox"]);
});

test("the fixture refuses an empty subject before any request", async ({
  expectDelivery,
}) => {
  await expect(expectDelivery(" ", () => {})).rejects.toThrow(
    "Provide an exact email subject",
  );
});
