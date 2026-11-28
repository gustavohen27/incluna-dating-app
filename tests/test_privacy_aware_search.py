import unittest

from main import (
    category_scores,
    default_filters,
    is_interested,
    public_row,
    ranked_search,
)
from tipos import UNKNOWN


class PrivacyAwareSearchTests(unittest.TestCase):
    def test_missing_required_field_is_not_used_as_a_filter(self):
        people = {"1": {"Name": "Public name"}}
        results = ranked_search(
            people, {"Gender": ["woman"]}, {}, (18, 40), min_match=0
        )
        self.assertIn("1", results)

    def test_present_required_field_still_filters_mismatch(self):
        people = {"1": {"Gender": "man"}}
        results = ranked_search(
            people, {"Gender": ["woman"]}, {}, (18, 40), min_match=0
        )
        self.assertNotIn("1", results)

    def test_wanted_score_uses_only_available_answers(self):
        people = {"1": {"MBTI": "INTP"}}
        results = ranked_search(
            people, {}, {"MBTI": ["INTP"], "Enneagram": ["5w4"]},
            (18, 40), min_match=1,
        )
        self.assertEqual(results["1"]["Match %"], 100)

    def test_explicit_unknown_is_scored_differently_from_missing(self):
        people = {"1": {"MBTI": UNKNOWN}}
        results = ranked_search(
            people, {}, {"MBTI": ["INTP"]}, (18, 40), min_match=0,
        )
        self.assertEqual(results["1"]["Match %"], 50)

    def test_no_available_answers_has_no_match_percentage(self):
        people = {"1": {"Name": "Visible"}}
        results = ranked_search(
            people, {}, {"MBTI": ["INTP"]}, (18, 40), min_match=0,
        )
        self.assertIsNone(results["1"]["Match %"])

    def test_minimum_match_excludes_profiles_without_score(self):
        people = {"1": {"Name": "Visible"}}
        results = ranked_search(
            people, {}, {"MBTI": ["INTP"]}, (18, 40), min_match=0.5,
        )
        self.assertNotIn("1", results)

    def test_private_or_absent_age_is_not_used_to_filter(self):
        people = {"1": {"Name": "No public age"}}
        results = ranked_search(
            people, {}, {}, (18, 25), min_match=0,
        )
        self.assertIn("1", results)

    def test_public_age_is_used_to_filter(self):
        people = {"1": {"Age": 35}}
        results = ranked_search(
            people, {}, {}, (18, 25), min_match=0,
        )
        self.assertNotIn("1", results)

    def test_missing_interest_or_gender_does_not_exclude_candidate(self):
        self.assertIsNone(is_interested({"Interested in": "woman"}, {}))
        self.assertIsNone(is_interested({}, {"Gender": "man"}))

    def test_known_interest_mismatch_is_detected(self):
        self.assertFalse(
            is_interested(
                {"Interested in": "woman"},
                {"Gender": "man"},
            )
        )

    def test_missing_interest_or_gender_does_not_filter_search(self):
        people = {"1": {"Name": "Visible"}}
        results = ranked_search(
            people, {}, {}, (18, 40), min_match=0,
            me_id="me", only_interested_in_me=True,
            viewer_profile={"Gender": "man"},
        )
        self.assertIn("1", results)

    def test_default_filters_handles_missing_interested_in(self):
        self.assertEqual(default_filters({}), {})
        self.assertEqual(default_filters(None), {})

    def test_category_scores_ignore_unavailable_fields(self):
        scores = category_scores(
            {"MBTI": "INTP"},
            {"Gender": ["woman"]},
            {"MBTI": ["INTP"]},
        )
        self.assertEqual(scores, {"Personality": 100})

    def test_public_row_includes_public_fields_from_every_category(self):
        row = public_row({
            "Name": "Visible",
            "Age": 25,
            "MBTI": "INTP",
            "Hair color": "brown",
            "Religion": "Agnostic",
            "Match %": 90,
        })
        self.assertEqual(row["Name"], "Visible")
        self.assertEqual(row["MBTI"], "INTP")
        self.assertEqual(row["Hair color"], "brown")
        self.assertEqual(row["Religion"], "Agnostic")
        self.assertEqual(row["Match %"], 90)

    def test_public_row_omits_fields_absent_from_public_projection(self):
        row = public_row({
            "Name": "Visible",
            "MBTI": "INTP",
            "Match %": None,
            "By category": {},
            "private_notes": "must not be displayed",
        })
        self.assertEqual(row["Name"], "Visible")
        self.assertEqual(row["MBTI"], "INTP")
        self.assertNotIn("Age", row)
        self.assertNotIn("Gender", row)
        self.assertNotIn("private_notes", row)
        self.assertNotIn("By category", row)
        self.assertIsNone(row["Match %"])


if __name__ == "__main__":
    unittest.main()
