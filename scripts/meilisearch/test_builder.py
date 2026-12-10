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

    def test_unified_selection_includes_all_records_regardless_of_status(self):
        manifest = {
            "poets": [
                {"slug": "ganjoor-poet", "sourceCommit": "commit-a"},
                {
                    "slug": "curated-edition",
                    "sourceCommit": None,
                    "publicationStatus": "staging-only",
                    "publicRedistributionAllowed": False,
                    "sha256": "abc",
                },
            ]
        }
        catalog = {
            "poets": [
                {"slug": "ganjoor-poet", "personSlug": "person-a"},
                {"slug": "curated-edition", "personSlug": "person-b"},
            ]
        }
        selected = build_index.select_source_entries(manifest, catalog)
        self.assertEqual(set(selected), {"ganjoor-poet", "curated-edition"})
        self.assertIsNone(selected["curated-edition"]["sourceCommit"])

    def test_unified_selection_rejects_catalogue_manifest_mismatch(self):
        manifest = {"poets": [{"slug": "present"}]}
        catalog = {"poets": [{"slug": "present"}, {"slug": "missing"}]}
        with self.assertRaisesRegex(RuntimeError, "Unified corpus/catalogue mismatch"):
            build_index.select_source_entries(manifest, catalog)


if __name__ == "__main__":
    unittest.main(verbosity=2)
