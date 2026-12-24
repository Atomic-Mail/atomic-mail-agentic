import os
import unittest
from unittest.mock import patch

from search import main


class SearchTest(unittest.IsolatedAsyncioTestCase):
    @patch("builtins.input", return_value="  ")
    @patch("search.MCPStreamableHTTPTool")
    async def test_empty_query_stays_local(self, tool, prompt):
        with self.assertRaises(SystemExit):
            await main()
        tool.assert_not_called()

    @patch.dict(os.environ, ATOMIC_MAIL_API_KEY="test")
    @patch("builtins.input", return_value="  invoice  ")
    @patch("search.MCPStreamableHTTPTool")
    async def test_only_search_is_enabled(self, tool, prompt):
        session = tool.return_value.__aenter__.return_value
        session.call_tool.return_value = []
        await main()
        self.assertEqual(tool.call_args.kwargs["allowed_tools"], ["search_messages"])
        self.assertFalse(tool.call_args.kwargs["load_prompts"])
        session.call_tool.assert_awaited_once_with("search_messages", query="invoice")
        tool.return_value.__aexit__.assert_awaited_once()
