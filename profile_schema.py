"""Stable metadata and privacy defaults for Incluna profile fields.

The profile answers remain stored in people.data using their legacy labels.
This registry adds stable IDs and metadata without changing stored records.
"""
from dataclasses import dataclass

from tipos import CATEGORIES, FIELDS, REQUIRED_FIELDS


PROFILE_SCHEMA_VERSION = 1
DEFAULT_FIELD_VISIBILITY = "private"
VISIBILITY_LEVELS = frozenset({"public", "private"})

# Persisted IDs must never be generated from labels at runtime.
# When a label is renamed or translated, keep its existing ID.
FIELD_IDS = {
    "Name": "basics.display_name",
    "Age": "basics.age",
    "City": "basics.city",
    "Looking for": "basics.looking_for",
    "Relationship status": "basics.relationship_status",
    "Relationship type": "basics.relationship_type",
    "Gender": "basics.gender",
    "Interested in": "basics.interested_in",
    "MBTI": "personality.mbti",
    "Enneagram": "personality.enneagram",
    "Socionics": "personality.socionics",
    "Alignment": "personality.alignment",
    "Instinctual Variant": "personality.instinctual_variant",
    "Tritype": "personality.tritype",
    "Temperaments": "personality.temperaments",
    "Big 5 (SLOAN)": "personality.big_five_sloan",
    "Classic Jungian": "personality.classic_jungian",
    "Big 5 Extraversion": "personality.big_five_extraversion",
    "Big 5 Neuroticism": "personality.big_five_neuroticism",
    "Big 5 Conscientiousness": "personality.big_five_conscientiousness",
    "Big 5 Agreeableness": "personality.big_five_agreeableness",
    "Big 5 Openness": "personality.big_five_openness",
    "Hair color": "appearance.hair_color",
    "Hair type": "appearance.hair_type",
    "Body type": "appearance.body_type",
    "Body shape": "appearance.body_shape",
    "Nose type": "appearance.nose_type",
    "Eye shape": "appearance.eye_shape",
    "Eye color": "appearance.eye_color",
    "Face shape": "appearance.face_shape",
    "Gym": "lifestyle.gym",
    "Children": "lifestyle.children",
    "Religion": "lifestyle.religion",
    "Education level": "lifestyle.education_level",
    "Drink": "lifestyle.drink",
    "Smoke": "lifestyle.smoke",
    "Zodiac": "lifestyle.zodiac",
}

# This is an explicit application-side mirror of the fields currently
# approved by the discover_profiles SQL projection. Adding a field to FIELD_IDS
# does NOT automatically make it discoverable. Review privacy first, then
# deliberately update this set and the SQL function together.
DISCOVERY_FIELD_IDS = frozenset({
    "basics.display_name",
    "basics.age",
    "basics.city",
    "basics.looking_for",
    "basics.relationship_status",
    "basics.relationship_type",
    "basics.gender",
    "basics.interested_in",
    "personality.mbti",
    "personality.enneagram",
    "personality.socionics",
    "personality.alignment",
    "personality.instinctual_variant",
    "personality.tritype",
    "personality.temperaments",
    "personality.big_five_sloan",
    "personality.classic_jungian",
    "personality.big_five_extraversion",
    "personality.big_five_neuroticism",
    "personality.big_five_conscientiousness",
    "personality.big_five_agreeableness",
    "personality.big_five_openness",
    "appearance.hair_color",
    "appearance.hair_type",
    "appearance.body_type",
    "appearance.body_shape",
    "appearance.nose_type",
    "appearance.eye_shape",
    "appearance.eye_color",
    "appearance.face_shape",
    "lifestyle.gym",
    "lifestyle.children",
    "lifestyle.religion",
    "lifestyle.education_level",
    "lifestyle.drink",
    "lifestyle.smoke",
    "lifestyle.zodiac",
})


@dataclass(frozen=True)
class FieldDefinition:
    field_id: str
    label: str
    category: str
    required: bool
    options: tuple
    discoverable: bool


def get_field_registry():
    """Build the metadata registry and fail loudly on incomplete definitions."""
    categorized_labels = [
        label for labels in CATEGORIES.values() for label in labels
    ]
    if len(categorized_labels) != len(set(categorized_labels)):
        raise ValueError("A profile field cannot belong to multiple categories")

    expected_labels = set(FIELDS) | {"Name"}
    if set(FIELD_IDS) != expected_labels:
        missing = expected_labels - set(FIELD_IDS)
        obsolete = set(FIELD_IDS) - expected_labels
        raise ValueError(
            f"FIELD_IDS mismatch; missing={sorted(missing)}, "
            f"obsolete={sorted(obsolete)}"
        )

    category_by_label = {
        label: category
        for category, labels in CATEGORIES.items()
        for label in labels
    }
    if set(category_by_label) != set(FIELDS) - {"Age"}:
        raise ValueError("Every non-Age field must belong to exactly one category")

    if len(set(FIELD_IDS.values())) != len(FIELD_IDS):
        raise ValueError("Stable profile field IDs must be unique")

    labels_by_id = {field_id: label for label, field_id in FIELD_IDS.items()}
    unknown_discovery_ids = DISCOVERY_FIELD_IDS - set(labels_by_id)
    if unknown_discovery_ids:
        raise ValueError(
            f"Discovery allowlist contains unknown IDs: {sorted(unknown_discovery_ids)}"
        )

    registry = {}
    for label in expected_labels:
        field_id = FIELD_IDS[label]
        category = "Basics" if label in {"Name", "Age"} else category_by_label[label]
        registry[field_id] = FieldDefinition(
            field_id=field_id,
            label=label,
            category=category,
            required=label == "Name" or label in REQUIRED_FIELDS,
            options=tuple(FIELDS.get(label, ())),
            discoverable=field_id in DISCOVERY_FIELD_IDS,
        )
    return registry


def default_visibility_settings():
    """Return private visibility for every known profile field."""
    return {
        field_id: DEFAULT_FIELD_VISIBILITY
        for field_id in get_field_registry()
    }


def validate_visibility(value):
    """Accept only explicit public/private settings; matches grant no access."""
    if value not in VISIBILITY_LEVELS:
        raise ValueError(f"Unsupported visibility level: {value!r}")
    return value


def custom_field_id(question_id):
    """Build a namespaced ID from an immutable ID for a future custom question."""
    value = str(question_id).strip()
    if not value:
        raise ValueError("question_id cannot be empty")
    return f"custom.{value}"
