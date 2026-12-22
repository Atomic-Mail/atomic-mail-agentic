# Check email delivery in Playwright

Use a dedicated Atomic Mail test inbox to verify that an action in your app
delivers an email. The fixture takes a snapshot before the action, runs it
once, then polls the newest 50 inbox messages for a new ID with the exact
subject. It uses the published Atomic Mail AI SDK tools directly. It calls only the hosted
`read_inbox` tool. No model or browser access to the key is required.

## Run the offline tests

From this directory with Node.js 22 or later, run:

```sh
npm install
npm test
```

The tests use simulated inbox responses. No browser, account or key is needed.

## Use in your app

1. Copy `inbox.js` into your Playwright tests. Install the dependencies with
   `npm install -D @playwright/test @atomicmail/ai-sdk ai@^7`.
2. Create a test inbox in the [dashboard](https://dashboard.atomicmail.ai).
   Configure your test app to deliver notifications to that address. Store the
   inbox's **Connect** key as `ATOMIC_MAIL_API_KEY` in the test runner's
   environment. The key grants full inbox access. Keep it out of browser code,
   test data and logs.
3. Import `test` from the fixture. Adapt the URL, selectors and subject to your
   app. This example assumes a configured Playwright base URL and a signed-in
   test user whose report notifications go to the test inbox.

```js
import { randomUUID } from "node:crypto";
import { test } from "./inbox.js";

test("report export sends a notification", async ({ page, expectDelivery }) => {
  test.setTimeout(60_000);
  const title = "Report " + randomUUID();
  await page.goto("/reports/new");
  await page.getByLabel("Report name").fill(title);
  await expectDelivery(title + " is ready", async () => {
    await page.getByRole("button", { name: "Export" }).click();
  });
});
```

Use a unique subject per run so concurrent tests and late deliveries cannot
satisfy another run's assertion. For fixed subjects, isolate the inbox per
worker. A busy inbox can push a message outside the 50-message window.
The default polling budget is 20 seconds after the action. Pass a third
argument in milliseconds for slower jobs and allow time for the action in
the overall test timeout. A failed inbox request stops the check.
