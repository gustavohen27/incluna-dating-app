import assert from "node:assert/strict";
import test from "node:test";
import { calculateCompatibilityIndicators, calculateSimilaritySummary, rankRecommendationCandidates } from "./compatibility.ts";

const byId = (items: ReturnType<typeof calculateCompatibilityIndicators>, id: string) => items.find((item) => item.id === id);

test("goals measure exact answer similarity only", () => {
  const result = calculateCompatibilityIndicators(
    { "Looking for": "marriage", "Relationship type": "monogamous" },
    { "Looking for": "dating", "Relationship type": "monogamous" },
  );
  assert.equal(byId(result, "basics.looking_for")?.score, 0);
  assert.equal(byId(result, "basics.relationship_type")?.score, 100);
});

test("western zodiac measures shared sign attributes, not astrological compatibility", () => {
  assert.equal(byId(calculateCompatibilityIndicators({ Zodiac: "Aries" }, { Zodiac: "aries" }), "lifestyle.zodiac")?.score, 100);
  assert.equal(byId(calculateCompatibilityIndicators({ Zodiac: "Aries" }, { Zodiac: "Leo" }), "lifestyle.zodiac")?.score, 70);
  assert.equal(byId(calculateCompatibilityIndicators({ Zodiac: "Aries" }, { Zodiac: "Cancer" }), "lifestyle.zodiac")?.score, 30);
  assert.equal(byId(calculateCompatibilityIndicators({ Zodiac: "Aries" }, { Zodiac: "Gemini" }), "lifestyle.zodiac")?.score, 0);
});

test("Chinese zodiac measures same animal and shared traditional triad only", () => {
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "rat" }), "lifestyle.chinese_zodiac")?.score, 100);
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Dragon" }), "lifestyle.chinese_zodiac")?.score, 50);
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Ox" }), "lifestyle.chinese_zodiac")?.score, 0);
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Horse" }), "lifestyle.chinese_zodiac")?.score, 0);
});

test("MBTI and SLOAN use the proportion of matching letters", () => {
  const result = calculateCompatibilityIndicators(
    { MBTI: "INFP", "Big 5 (SLOAN)": "SCUAI" },
    { MBTI: "INTJ", "Big 5 (SLOAN)": "SCUEI" },
  );
  assert.equal(byId(result, "personality.mbti")?.score, 50);
  assert.equal(byId(result, "personality.big_five_sloan")?.score, 80);
});

test("Big Five levels use distance between Low, Medium and High", () => {
  const result = calculateCompatibilityIndicators(
    { "Big 5 Extraversion": "High", "Big 5 Openness": "Low" },
    { "Big 5 Extraversion": "Medium", "Big 5 Openness": "High" },
  );
  assert.equal(byId(result, "personality.big_five_extraversion")?.score, 50);
  assert.equal(byId(result, "personality.big_five_openness")?.score, 0);
});

test("Enneagram compares core type and wing as separate dimensions", () => {
  const result = calculateCompatibilityIndicators(
    { Enneagram: "7w6" },
    { Enneagram: "7w8" },
  );
  assert.equal(byId(result, "personality.enneagram")?.score, 70);
});

test("Socionics and alignment compare their shared answer dimensions", () => {
  const result = calculateCompatibilityIndicators(
    { Socionics: "ILE", Alignment: "Lawful Good" },
    { Socionics: "LIE", Alignment: "Lawful Neutral" },
  );
  assert.equal(byId(result, "personality.socionics")?.score, 33);
  assert.equal(byId(result, "personality.alignment")?.score, 50);
  assert.equal(byId(calculateCompatibilityIndicators({ Alignment: "True Neutral" }, { Alignment: "Neutral Good" }), "personality.alignment")?.score, 50);
});

test("instincts, tritype, temperament and Jungian functions are compared transparently", () => {
  const result = calculateCompatibilityIndicators(
    { "Instinctual Variant": "sp/sx", Tritype: "278", Temperaments: "Choleric", "Classic Jungian": "Fi" },
    { "Instinctual Variant": "sx/sp", Tritype: "872", Temperaments: "Sanguine", "Classic Jungian": "Fe" },
  );
  assert.equal(byId(result, "personality.instinctual_variant")?.score, 75);
  assert.equal(byId(result, "personality.tritype")?.score, 100);
  assert.equal(byId(result, "personality.temperaments")?.score, 0);
  assert.equal(byId(result, "personality.classic_jungian")?.score, 50);
});

test("Lifestyle fields and relationship status remain excluded from calculations", () => {
  const result = calculateCompatibilityIndicators(
    { Gym: "sometimes", Children: "I have no kids", "Relationship status": "single", Zodiac: "Aries" },
    { Gym: "never", Children: "I have no kids", "Relationship status": "married", Zodiac: "Leo" },
  );
  assert.equal(byId(result, "lifestyle.gym"), undefined);
  assert.equal(byId(result, "lifestyle.children"), undefined);
  assert.equal(byId(result, "basics.relationship_status"), undefined);
  assert.equal(byId(result, "lifestyle.zodiac")?.score, 70);
});

test("missing, unknown and private fields are not treated as mismatches", () => {
  const result = calculateCompatibilityIndicators(
    { MBTI: "INFP", Gym: "sometimes", Smoke: "Don't know" },
    { Gym: "sometimes", Smoke: "often", Enneagram: "Prefer not to say" },
  );
  assert.equal(byId(result, "personality.mbti"), undefined);
  assert.equal(byId(result, "lifestyle.smoke"), undefined);
  assert.equal(byId(result, "personality.enneagram"), undefined);
});

test("profiles with no comparable answers return no percentage", () => {
  const result = calculateCompatibilityIndicators({ MBTI: "INFP" }, { Gym: "sometimes" });
  assert.equal(result.length, 1);
  assert.equal(result[0].score, null);
});

test("overall similarity gives equal weight to the three available categories", () => {
  const summary = calculateSimilaritySummary(
    { "Looking for": "marriage", Zodiac: "Aries", MBTI: "INFP" },
    { "Looking for": "marriage", Zodiac: "Leo", MBTI: "INTJ" },
  );
  assert.equal(summary.categories.find((item) => item.id === "goals")?.score, 100);
  assert.equal(summary.categories.find((item) => item.id === "signs")?.score, 70);
  assert.equal(summary.categories.find((item) => item.id === "personality")?.score, 50);
  assert.equal(summary.overallScore, 73);
  assert.equal(summary.availableCategoryCount, 3);
});

test("related Big Five and SLOAN fields share one equally weighted personality family", () => {
  const summary = calculateSimilaritySummary(
    { "Big 5 (SLOAN)": "SCUAI", "Big 5 Extraversion": "High", "Big 5 Neuroticism": "High", "Big 5 Conscientiousness": "High", "Big 5 Agreeableness": "High", "Big 5 Openness": "High" },
    { "Big 5 (SLOAN)": "RLOEN", "Big 5 Extraversion": "High", "Big 5 Neuroticism": "High", "Big 5 Conscientiousness": "High", "Big 5 Agreeableness": "High", "Big 5 Openness": "High" },
  );
  assert.equal(summary.categories.find((item) => item.id === "personality")?.score, 50);
});

test("overall similarity averages only the categories with comparable answers", () => {
  const summary = calculateSimilaritySummary(
    { "Looking for": "marriage", Zodiac: "Aries" },
    { "Looking for": "marriage", Zodiac: "Leo" },
  );
  assert.equal(summary.availableCategoryCount, 2);
  assert.equal(summary.overallScore, 85);
});

test("overall similarity is withheld when fewer than two categories are available", () => {
  const summary = calculateSimilaritySummary({ MBTI: "INFP" }, { MBTI: "INFP" });
  assert.equal(summary.overallScore, null);
  assert.equal(summary.availableCategoryCount, 1);
  assert.equal(summary.categories.find((item) => item.id === "personality")?.score, 100);
});

test("recommendations prioritize overall similarity and then category coverage", () => {
  const ranked = rankRecommendationCandidates(
    { MBTI: "INFP", "Looking for": "marriage" },
    [
      { profile_id: 3, public_data: { MBTI: "ESTJ", "Looking for": "dating" } },
      { profile_id: 2, public_data: { MBTI: "INFP", "Looking for": "dating" } },
      { profile_id: 1, public_data: { MBTI: "INFP" } },
      { profile_id: 4, public_data: { "Looking for": "dating" } },
    ],
  );
  assert.deepEqual(ranked.map((item) => item.profile.profile_id), [2, 3, 1, 4]);
  assert.equal(ranked[0].similarity.overallScore, 50);
  assert.equal(ranked[2].similarity.overallScore, null);
});


test("goals and both zodiac fields calculate from the public profile projection shape", () => {
  const summary = calculateSimilaritySummary(
    { "Looking for": "marriage", "Relationship type": "monogamous", Zodiac: "Aries", "Chinese zodiac": "Rat" },
    { "Looking for": "marriage", "Relationship type": "open-relationship", Zodiac: "Leo", "Chinese zodiac": "Dragon" },
  );
  assert.equal(summary.categories.find((item) => item.id === "goals")?.score, 50);
  assert.equal(summary.categories.find((item) => item.id === "signs")?.score, 60);
  assert.equal(summary.availableCategoryCount, 2);
  assert.equal(summary.overallScore, 55);
});

test("field-id-shaped data remains readable as a fallback", () => {
  const summary = calculateSimilaritySummary(
    { "basics.looking_for": "dating", "basics.relationship_type": "monogamous", "lifestyle.zodiac": "Aries" },
    { "basics.looking_for": "dating", "basics.relationship_type": "monogamous", "lifestyle.zodiac": "Leo" },
  );
  assert.equal(summary.categories.find((item) => item.id === "goals")?.score, 100);
  assert.equal(summary.categories.find((item) => item.id === "signs")?.score, 70);
});

test("unavailable answers are omitted from category averages instead of lowering scores", () => {
  const summary = calculateSimilaritySummary(
    { "Looking for": "marriage", "Relationship type": "Don't know", Zodiac: "Aries", "Chinese zodiac": "Prefer not to say" },
    { "Looking for": "marriage", "Relationship type": "monogamous", Zodiac: "Leo", "Chinese zodiac": "Rat" },
  );
  assert.equal(summary.categories.find((item) => item.id === "goals")?.score, 100);
  assert.equal(summary.categories.find((item) => item.id === "signs")?.score, 70);
  assert.equal(summary.overallScore, 85);
  assert.equal(summary.comparableIndicatorCount, 2);
});

test("recommendation ordering uses overall score first, then category and indicator coverage", () => {
  const ranked = rankRecommendationCandidates(
    { "Looking for": "marriage", "Relationship type": "monogamous", Zodiac: "Aries", MBTI: "INFP" },
    [
      { profile_id: 10, public_data: { "Looking for": "marriage", Zodiac: "Leo", MBTI: "INFP" } },
      { profile_id: 11, public_data: { "Looking for": "marriage", "Relationship type": "monogamous", Zodiac: "Leo" } },
      { profile_id: 12, public_data: { "Looking for": "dating", "Relationship type": "open", Zodiac: "Cancer" } },
      { profile_id: 13, public_data: { MBTI: "INFP" } },
    ],
  );
  assert.deepEqual(ranked.map((item) => item.profile.profile_id), [10, 11, 12, 13]);
  assert.equal(ranked[0].similarity.availableCategoryCount, 3);
  assert.equal(ranked[1].similarity.availableCategoryCount, 2);
  assert.equal(ranked[2].similarity.overallScore, 15);
  assert.equal(ranked[3].similarity.overallScore, null);
});

