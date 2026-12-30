"""Search email using Microsoft Agent Framework without a model."""

import asyncio
import os

from agent_framework import MCPStreamableHTTPTool

ENDPOINT = "https://mcp.atomicmail.ai/mcp"


def mailbox_search():
    key = os.environ.get("ATOMIC_MAIL_API_KEY")
    if not key:
        raise SystemExit("Set ATOMIC_MAIL_API_KEY to an inbox API key.")
    return MCPStreamableHTTPTool(
        name="atomicmail",
        url=ENDPOINT,
        static_headers={"Authorization": f"Bearer {key}"},
        allowed_tools=["search_messages"],
        load_prompts=False,
    )


async def main():
    query = input("Search email (including Sent): ").strip()
    if not query:
        raise SystemExit("Enter a search term.")
    async with mailbox_search() as mail:
        results = await mail.call_tool("search_messages", query=query)
        for item in results:
            if item.type == "text":
                print(repr(item.text))


if __name__ == "__main__":
    asyncio.run(main())
