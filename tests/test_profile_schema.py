import unittest

from profile_schema import (
    FIELD_IDS,
    VISIBILITY_LEVELS,
    custom_field_id,
    get_field_registry,
    validate_visibility,
)
from tipos import CATEGORIES, FIELDS


class ProfileSchemaTests(unittest.TestCase):
    def test_every_existing_field_has_one_stable_id(self):
        self.assertEqual(set(FIELD_IDS), set(FIELDS))
        self.assertEqual(len(set(FIELD_IDS.values())), len(FIELD_IDS))

    def test_registry_covers_categorized_fields_and_age(self):
        registry = get_field_registry()
        expected = set(sum(CATEGORIES.values(), [])) | {"Age"}
        self.assertEqual({item.label for item in registry.values()}, expected)

    def test_registry_marks_required_fields(self):
        registry = get_field_registry()
        self.assertTrue(registry["basics.age"].required)
        self.assertTrue(registry["basics.gender"].required)
        self.assertFalse(registry["personality.mbti"].required)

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
