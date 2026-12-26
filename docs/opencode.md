---
description: Connect OpenCode to an Atomic Mail inbox over MCP and check for a test email with a reusable slash command.
---

# Read email in OpenCode with Atomic Mail

Did the app send the welcome email after signup? Use `/check-email` in
OpenCode to check the five newest inbox subjects without copying messages
into chat. This example uses the [hosted MCP server](./mcp-remote.md) with
browser sign-in. No mail package or API key goes into your project.

## Connect a test inbox

1. Choose a dedicated inbox in the [Atomic Mail dashboard](https://dashboard.atomicmail.ai).
   The model can see tool results, so use synthetic messages.
2. Merge the following entry (see `integrations/opencode/opencode.json`) into your project's `opencode.json`. Keep any
   existing servers. This configuration was tested with OpenCode 1.19.6.

<<< ../integrations/opencode/opencode.json

In the project directory, run:

```sh
opencode mcp list
opencode mcp auth atomicmail
```

On first use, the list should show `atomicmail` and request authentication.
Choose the test inbox and grant only `mail.read`. Run `opencode mcp list`
again to check the connection.

## Check for a welcome email

Save this [custom command](https://opencode.ai/docs/commands/) as
`.opencode/commands/check-email.md` and restart OpenCode.

<<< ../integrations/opencode/check-email.md

Trigger signup in your staging app using the test address. If the expected
subject is **Welcome test 4821**, run:

```text
/check-email Welcome test 4821
```

One match means the subject appeared in the latest five received messages.
Zero matches can also mean delivery is delayed or other mail arrived first.
Use `search_messages` for older mail and remember that search includes Sent.

## Disconnect

Run `opencode mcp logout atomicmail` and revoke the grant in the dashboard.
Remove the command and server entry if you no longer need them.
