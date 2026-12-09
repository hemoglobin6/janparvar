import unittest

import build_index


class PersianNormalizationTests(unittest.TestCase):
    def test_persian_and_arabic_digits_normalize_to_ascii(self):
        self.assertEqual(build_index.normalize_text("۱۲۳٤٥"), "12345")

    def test_arabic_yeh_and_kaf_match_persian_forms(self):
        self.assertEqual(
            build_index.normalize_text("علي كاتب"),
            build_index.normalize_text("علی کاتب"),
        )

    def test_diacritics_and_tatweel_are_removed(self):
        self.assertEqual(
            build_index.normalize_text("الرَّحْمَٰن"),
            build_index.normalize_text("الرحمن"),
        )

    def test_zwnj_is_indexed_both_spaced_and_joined(self):
        terms = build_index.make_search_text("جان‌پرور").split()
        self.assertIn("جان", terms)
        self.assertIn("پرور", terms)
        self.assertIn("جانپرور", terms)

    def test_source_unit_kind_preserves_complete_poem_semantics(self):
        self.assertEqual(build_index.canonical_unit_kind("poem"), "poem")
        self.assertEqual(build_index.canonical_unit_kind("couplet"), "couplet")
        self.assertEqual(build_index.canonical_unit_kind("other"), "paragraph")


if __name__ == "__main__":
    unittest.main(verbosity=2)
