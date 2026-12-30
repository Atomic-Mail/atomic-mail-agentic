import { atomicMailTools } from "@atomicmail/ai-sdk";
import { expect, test as base } from "@playwright/test";

export function deliveryCheck(options = {}) {
  const { readInbox } = atomicMailTools({ timeout: 5000, ...options });

  async function latest() {
    const { messages } = await readInbox.execute(
      { limit: 50 },
      { toolCallId: "playwright-inbox", messages: [] },
    );
    return messages;
  }

  return async function expectDelivery(subject, trigger, timeout = 20000) {
    if (!subject?.trim()) throw new Error("Provide an exact email subject");
    const previous = new Set((await latest()).map((mail) => mail.id));
    await trigger();

    // Poll only the read. Return a boolean to keep mail out of reports.
    await expect.poll(async () => {
      const messages = await latest();
      return messages.some((mail) =>
        mail.id && !previous.has(mail.id) && mail.subject === subject
      );
    }, {
      message: "Expected a new inbox message with the specified subject",
      timeout,
      intervals: [1000, 2000, 3000],
    }).toBe(true);
  };
}

export const test = base.extend({
  expectDelivery: async ({}, use) => {
    await use(deliveryCheck());
  },
});
