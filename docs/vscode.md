---
description: Search email in VS Code with GitHub Copilot and Atomic Mail. Connect a test inbox over MCP and run a reusable prompt to find a notification by subject.
---

# Search email in VS Code with GitHub Copilot

Use Atomic Mail to look up a staging notification from Copilot Chat.
The included `/find-email` prompt searches by subject without opening links
or requesting permission to send mail.

## Connect Atomic Mail over MCP

[Add Atomic Mail to VS Code](vscode:mcp/install?%7B%22name%22%3A%22atomicmail%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fmcp.atomicmail.ai%2Fmcp%22%7D)
and review the server URL before confirming. If your browser blocks the
install link, merge the configuration from
`integrations/vscode/mcp.json` into `.vscode/mcp.json` instead:

<<< ../integrations/vscode/mcp.json

Run **MCP: List Servers** in the Command Palette, select `atomicmail`
and start it. When prompted, sign in and grant only `mail.read` for a
dedicated [test inbox](https://dashboard.atomicmail.ai).
Use synthetic mail because tool results can reach your model provider.
See [hosted MCP authentication](./mcp-remote.md) for the permission model.

## Find a notification by subject

Save the following [prompt file](https://code.visualstudio.com/docs/agent-customization/prompt-files)
as `.github/prompts/find-email.prompt.md` in your workspace.

<<< ../integrations/vscode/find-email.prompt.md

1. Have your app send a test notification with a unique subject such as
   **Export ready 4821** to the test inbox.
2. In Copilot Chat, run `/find-email` and enter the subject when prompted.
3. Check that the requested tool is `search_messages` before approving.
   If the tool is unavailable, check the server name and tool picker.

Search spans the mailbox, including Sent. An exact match helps locate a
message. To verify receipt, check the inbox itself with `read_inbox`.

## Disconnect

Stop the server with **MCP: List Servers**, remove its entry and revoke
the grant in the Atomic Mail dashboard.
