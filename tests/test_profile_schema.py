import unittest

from profile_schema import (
    DEFAULT_FIELD_VISIBILITY,
    FIELD_IDS,
    VISIBILITY_LEVELS,
    custom_field_id,
    default_visibility_settings,
    get_field_registry,
    validate_visibility,
)
from tipos import CATEGORIES, FIELDS


class ProfileSchemaTests(unittest.TestCase):
    def test_every_existing_field_and_name_have_one_stable_id(self):
        self.assertEqual(set(FIELD_IDS), set(FIELDS) | {"Name"})
        self.assertEqual(len(set(FIELD_IDS.values())), len(FIELD_IDS))

    def test_registry_covers_categorized_fields_age_and_name(self):
        registry = get_field_registry()
        expected = set(sum(CATEGORIES.values(), [])) | {"Age", "Name"}
        self.assertEqual({item.label for item in registry.values()}, expected)

    def test_registry_marks_required_fields(self):
        registry = get_field_registry()
        self.assertTrue(registry["basics.age"].required)
        self.assertTrue(registry["basics.gender"].required)
        self.assertTrue(registry["basics.display_name"].required)
        self.assertFalse(registry["personality.mbti"].required)

    def test_all_known_fields_default_to_private(self):
        settings = default_visibility_settings()
        self.assertEqual(set(settings), set(FIELD_IDS.values()))
        self.assertTrue(all(
            value == DEFAULT_FIELD_VISIBILITY for value in settings.values()
        ))

    def test_visibility_accepts_supported_values(self):
        self.assertEqual(VISIBILITY_LEVELS, {"public", "private"})
        for value in VISIBILITY_LEVELS:
            self.assertEqual(validate_visibility(value), value)

    def test_visibility_rejects_unknown_value(self):
        for value in ("matches", "everyone_except_me", "friends"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    validate_visibility(value)

    def test_custom_fields_use_a_separate_namespace(self):
        self.assertEqual(custom_field_id("question-123"), "custom.question-123")
        with self.assertRaises(ValueError):
            custom_field_id("  ")


if __name__ == "__main__":
    unittest.main()
