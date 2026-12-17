import sys
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "lampstage-creative-expert/scripts/vrd-customer"
sys.path.insert(0, str(SOURCE))

import crop_portrait  # noqa: E402


class CropPortraitTests(unittest.TestCase):
    def test_center_crop_for_square_to_nine_sixteen(self):
        self.assertEqual(crop_portrait.center_crop(1024, 1024), (224, 0, 576, 1024))

    def test_subject_box_inside_fifty_six_percent_center_band_is_allowed(self):
        crop = crop_portrait.center_crop(1024, 1024)
        self.assertTrue(crop_portrait.subject_in_safe_band(
            (410, 100, 614, 900), crop, safe_width_ratio=0.56,
        ))

    def test_subject_box_crossing_safe_band_is_rejected(self):
        crop = crop_portrait.center_crop(1024, 1024)
        self.assertFalse(crop_portrait.subject_in_safe_band(
            (100, 100, 500, 900), crop, safe_width_ratio=0.56,
        ))

    def test_default_safe_width_ratio_allows_52_percent_square_width_and_rejects_outer_edges(self):
        crop = crop_portrait.center_crop(1024, 1024)
        self.assertTrue(crop_portrait.subject_in_safe_band((260, 100, 760, 900), crop))
        self.assertFalse(crop_portrait.subject_in_safe_band((225, 100, 799, 900), crop))


if __name__ == "__main__":
    unittest.main()
