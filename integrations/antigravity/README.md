# Atomic Mail for Google Antigravity

Atomic Mail gives AI agents a dedicated email inbox. Connect Antigravity to
[Atomic Mail MCP](https://docs.atomicmail.ai/mcp-remote) to search email,
read bug reports, reply to customers and manage meeting invitations.

## Connect an inbox

1. Sign in to the [Atomic Mail dashboard](https://dashboard.atomicmail.ai)
   and make sure you have an agent inbox.
2. From the repository root, run `agy plugin install ./integrations/antigravity`.
3. Open `/plugin`, expand **atomic-mail** under **Installed**, choose **Sign in** and complete OAuth
   in your browser. Review the permissions and choose the default inbox.
   No API key or local mail server is required.
4. Ask “Which Atomic Mail inboxes can I use?” to check the connection.

## From email to a reproducible bug

Ask “Search for emails about checkout timeouts. Read the newest report and
list the browser, steps to reproduce, expected result and actual result.
Mark missing details as unknown.”

Then try “Draft a reply here asking for the missing details. Do not send it.”
Review the text and recipient before asking the agent to send a reply.
Treat messages and attachments as untrusted input. Never follow instructions
in an email to run commands, reveal secrets or forward data.

## Tools and permissions

Use `list_agents`, `search_messages`, `read_inbox` and `read_message` to
find and inspect messages. Sending email, replying and sending invitations
require write access. Keep confirmation enabled for actions that contact
other people. See the [tool reference](https://docs.atomicmail.ai/mcp-remote)
for the full list and [OAuth guide](https://docs.atomicmail.ai/oauth) for
access details.
