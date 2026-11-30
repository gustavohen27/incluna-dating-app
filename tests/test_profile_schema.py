import unittest

from profile_schema import (
    DEFAULT_FIELD_VISIBILITY,
    DISCOVERY_FIELD_IDS,
    FIELD_IDS,
    VISIBILITY_LEVELS,
    custom_field_id,
    default_visibility_settings,
    get_field_registry,
    validate_visibility,
)
from tipos import CATEGORIES, FIELDS, REQUIRED_FIELDS


class ProfileSchemaTests(unittest.TestCase):
    def test_every_existing_field_and_name_have_one_stable_id(self):
        self.assertEqual(set(FIELD_IDS), set(FIELDS) | {"Name"})
        self.assertEqual(len(set(FIELD_IDS.values())), len(FIELD_IDS))

    def test_registry_covers_all_fields_and_metadata(self):
        registry = get_field_registry()
        expected = set(FIELDS) | {"Name"}
        self.assertEqual({item.label for item in registry.values()}, expected)
        self.assertEqual(set(registry), set(FIELD_IDS.values()))

        for label, field_id in FIELD_IDS.items():
            definition = registry[field_id]
            self.assertEqual(definition.label, label)
            self.assertEqual(definition.options, tuple(FIELDS.get(label, ())))

    def test_every_non_age_field_has_exactly_one_category(self):
        categorized = [label for labels in CATEGORIES.values() for label in labels]
        self.assertEqual(len(categorized), len(set(categorized)))
        self.assertEqual(set(categorized), set(FIELDS) - {"Age"})

    def test_registry_marks_required_fields(self):
        registry = get_field_registry()
        for label in REQUIRED_FIELDS | {"Name"}:
            self.assertTrue(registry[FIELD_IDS[label]].required)
        self.assertFalse(registry[FIELD_IDS["MBTI"]].required)

    def test_gender_and_interest_are_optional_profile_fields(self):
        registry = get_field_registry()
        self.assertFalse(registry[FIELD_IDS["Gender"]].required)
        self.assertFalse(registry[FIELD_IDS["Interested in"]].required)

    def test_discovery_allowlist_is_explicit_and_valid(self):
        registry = get_field_registry()
        self.assertTrue(DISCOVERY_FIELD_IDS)
        self.assertTrue(DISCOVERY_FIELD_IDS.issubset(registry))
        self.assertTrue(all(
            registry[field_id].discoverable for field_id in DISCOVERY_FIELD_IDS
        ))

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
