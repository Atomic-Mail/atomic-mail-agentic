"""Read five recent emails with Hugging Face smolagents, without a model."""

import os
from contextlib import contextmanager

from smolagents import MCPClient

ENDPOINT = "https://mcp.atomicmail.ai/mcp"


@contextmanager
def inbox_tools():
    key = os.environ.get("ATOMIC_MAIL_API_KEY")
    if not key:
        raise SystemExit("Set ATOMIC_MAIL_API_KEY to an inbox API key.")
    with MCPClient(
        {
            "url": ENDPOINT,
            "transport": "streamable-http",
            "headers": {"Authorization": f"Bearer {key}"},
        },
        structured_output=False,
    ) as tools:
        readers = [tool for tool in tools if tool.name == "read_inbox"]
        if len(readers) != 1:
            raise RuntimeError("Expected one read_inbox tool from Atomic Mail.")
        yield readers


if __name__ == "__main__":
    with inbox_tools() as tools:
        print(repr(tools[0](limit=5)))
