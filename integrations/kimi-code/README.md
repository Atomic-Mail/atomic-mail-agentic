# Atomic Mail for Kimi Code

Check whether a notification reached your test inbox from inside Kimi Code.
The plugin registers one command and allows only the hosted `read_inbox`
tool. It has no startup hooks, local executables or stored API keys.

## Install

In a [Kimi Code CLI with plugin support](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/customization/plugins.md),
install the directory from a checkout containing this plugin. Replace the
path below with its absolute path on your machine.

```text
/plugins install /path/to/atomic-mail-agentic/integrations/kimi-code
/reload
```

Check `/plugins info atomicmail` and `/mcp`. Use the browser sign-in flow
for the plugin server. If prompted to log in manually, use
`/mcp-config login <server-name>` with the exact server name shown in `/mcp`.
Select one dedicated test inbox and grant read access only. The tool filter
limits the plugin. It does not restrict unrelated servers or the permissions
of an OAuth grant.

## Check a notification

Put a unique marker such as `[export-7f4c2b]` in the subject of a test email
from your application. After triggering delivery, run:

```text
/atomicmail:delivery [export-7f4c2b]
```

The command asks for the number of matches and their timestamps in the latest
25 inbox messages. The model sees the message summaries returned by Atomic
Mail. Use test data and keep private mail out of this inbox. For a strict
automated assertion, use a test runner instead of a model response.

To turn off the connection, run `/plugins mcp disable atomicmail atomicmail`
and `/reload`. Revoke access in the [dashboard](https://dashboard.atomicmail.ai)
when you no longer need it.
