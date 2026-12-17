import sys
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))

import lampstage_customer_calls as customer_calls  # noqa: E402


class QueueStallTests(unittest.TestCase):
    def test_unchanged_pool_unavailable_queue_stalls_after_ten_minutes(self):
        marker = ("queued", "pool_unavailable", 4)
        current_marker, started_at, stalled = customer_calls.queue_stall_state(
            None, None, marker, 0,
        )
        self.assertEqual(current_marker, marker)
        self.assertEqual(started_at, 0)
        self.assertFalse(stalled)

        _, _, stalled = customer_calls.queue_stall_state(
            current_marker, started_at, marker, customer_calls.QUEUE_STALL_SECONDS,
        )
        self.assertTrue(stalled)

    def test_revision_change_resets_the_stall_clock(self):
        marker = ("queued", "pool_unavailable", 4)
        changed = ("queued", "pool_unavailable", 5)
        current_marker, started_at, stalled = customer_calls.queue_stall_state(
            marker, 10, changed, 610,
        )
        self.assertEqual(current_marker, changed)
        self.assertEqual(started_at, 610)
        self.assertFalse(stalled)


if __name__ == "__main__":
    unittest.main()
