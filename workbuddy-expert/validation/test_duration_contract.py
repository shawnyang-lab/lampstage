import sys
import unittest
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))
from validate_plan import valid_output_duration


class DurationContractTests(unittest.TestCase):
    def test_accepts_every_integer_platform_duration(self):
        for value in range(5, 16):
            self.assertTrue(valid_output_duration(value))
            self.assertTrue(valid_output_duration(float(value)))

    def test_rejects_out_of_range_non_integer_and_non_numeric_values(self):
        for value in (4, 16, 5.5, -1, float("nan"), float("inf"), True, "5", None):
            self.assertFalse(valid_output_duration(value))


if __name__ == "__main__":
    unittest.main(verbosity=2)
