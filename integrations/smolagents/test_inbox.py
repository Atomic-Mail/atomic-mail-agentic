import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from inbox import inbox_tools


class InboxToolsTest(unittest.TestCase):
    @patch.dict(os.environ, ATOMIC_MAIL_API_KEY="test")
    @patch("inbox.MCPClient")
    def test_only_one_reader_is_exposed(self, client):
        reader = SimpleNamespace(name="read_inbox")
        writer = SimpleNamespace(name="send_email")
        session = client.return_value
        session.__enter__.return_value = [writer, reader]
        with inbox_tools() as tools:
            self.assertEqual(tools, [reader])
        session.__exit__.assert_called_once()
        for invalid in ([writer], [reader, reader]):
            session.__enter__.return_value = invalid
            with self.assertRaises(RuntimeError):
                with inbox_tools():
                    self.fail("ambiguous or missing reader")
