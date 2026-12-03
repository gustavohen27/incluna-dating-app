import assert from "node:assert/strict";
import test from "node:test";
import { calculateCompatibilityIndicators, rankRecommendationCandidates } from "./compatibility.ts";

const byId = (items: ReturnType<typeof calculateCompatibilityIndicators>, id: string) => items.find((item) => item.id === id);

test("exact answers produce 100 and different answers produce 0", () => {
  const result = calculateCompatibilityIndicators(
    { MBTI: "INFP", "Big 5 (SLOAN)": "SCUAI", Enneagram: "7w8", Gym: "sometimes", "Looking for": "marriage" },
    { MBTI: "INFP", "Big 5 (SLOAN)": "RCOEI", Enneagram: "7w8", Gym: "never", "Looking for": "marriage" },
  );
  assert.equal(byId(result, "personality.mbti")?.score, 100);
  assert.equal(byId(result, "personality.big_five_sloan")?.score, 0);
  assert.equal(byId(result, "personality.enneagram")?.score, 100);
  assert.equal(byId(result, "lifestyle.gym")?.score, 0);
  assert.equal(byId(result, "basics.looking_for")?.score, 100);
});

test("all personality systems are compared independently", () => {
  const values = {
    MBTI: "ESFJ",
    "Big 5 (SLOAN)": "SCUEI",
    "Big 5 Extraversion": "Medium",
    "Big 5 Neuroticism": "High",
    "Big 5 Conscientiousness": "Low",
    "Big 5 Agreeableness": "High",
    "Big 5 Openness": "High",
    Enneagram: "7w6",
    Socionics: "LSE",
    Alignment: "True Neutral",
    "Instinctual Variant": "sx/so",
    Tritype: "278",
    Temperaments: "Choleric",
    "Classic Jungian": "Fi",
  };
  const result = calculateCompatibilityIndicators(values, { ...values });
  for (const id of [
    "personality.mbti", "personality.big_five_sloan", "personality.big_five_extraversion",
    "personality.big_five_neuroticism", "personality.big_five_conscientiousness",
    "personality.big_five_agreeableness", "personality.big_five_openness",
    "personality.enneagram", "personality.socionics", "personality.alignment",
    "personality.instinctual_variant", "personality.tritype", "personality.temperaments",
    "personality.classic_jungian",
  ]) assert.equal(byId(result, id)?.score, 100, id);
});

test("missing, unknown and private fields are not treated as mismatches", () => {
  const result = calculateCompatibilityIndicators(
    { MBTI: "INFP", Gym: "sometimes", Smoke: "Don't know" },
    { Gym: "sometimes", Smoke: "often" },
  );
  assert.equal(byId(result, "personality.mbti"), undefined);
  assert.equal(byId(result, "lifestyle.smoke"), undefined);
  assert.equal(byId(result, "lifestyle.gym")?.score, 100);
});

test("Big Five levels require exact equality", () => {
  const result = calculateCompatibilityIndicators(
    { "Big 5 Extraversion": "High", "Big 5 Openness": "Low" },
    { "Big 5 Extraversion": "Medium", "Big 5 Openness": "Low" },
  );
  assert.equal(byId(result, "personality.big_five_extraversion")?.score, 0);
  assert.equal(byId(result, "personality.big_five_openness")?.score, 100);
});

test("lifestyle and goals fields are compared individually", () => {
  const result = calculateCompatibilityIndicators(
    { Gym: "sometimes", Children: "I'd like to have", Drink: "never", Smoke: "never", "Education level": "undergraduate", Zodiac: "Aries", "Chinese zodiac": "Dragon", "Looking for": "marriage", "Relationship type": "monogamous" },
    { Gym: "sometimes", Children: "I have no kids", Drink: "never", Smoke: "often", "Education level": "undergraduate", Zodiac: "Taurus", "Chinese zodiac": "Dragon", "Looking for": "dating", "Relationship type": "monogamous" },
  );
  assert.equal(byId(result, "lifestyle.gym")?.score, 100);
  assert.equal(byId(result, "lifestyle.children")?.score, 0);
  assert.equal(byId(result, "lifestyle.education_level")?.score, 100);
  assert.equal(byId(result, "lifestyle.zodiac")?.score, 0);
  assert.equal(byId(result, "lifestyle.chinese_zodiac")?.score, 100);
  assert.equal(byId(result, "basics.looking_for")?.score, 0);
  assert.equal(byId(result, "basics.relationship_type")?.score, 100);
});

test("profiles with no comparable answers return no percentage", () => {
  const result = calculateCompatibilityIndicators({ MBTI: "INFP" }, { Gym: "sometimes" });
  assert.equal(result.length, 1);
  assert.equal(result[0].score, null);
});

test("recommendations prioritize comparable answers, then exact matches", () => {
  const ranked = rankRecommendationCandidates(
    { MBTI: "INFP", Gym: "often" },
    [
      { profile_id: 3, public_data: { MBTI: "ESTJ", Gym: "never" } },
      { profile_id: 2, public_data: { MBTI: "INFP", Gym: "never" } },
      { profile_id: 1, public_data: { MBTI: "INFP" } },
      { profile_id: 4, public_data: { Enneagram: "7w8" } },
    ],
  );
  assert.deepEqual(ranked.map((item) => item.profile.profile_id), [2, 3, 1]);
  assert.equal(ranked[0].indicators.every((item) => item.score !== null), true);
});

test("no aggregate compatibility indicator is produced", () => {
  const result = calculateCompatibilityIndicators({ MBTI: "INFP" }, { MBTI: "INFP" });
  assert.equal(result.some((item) => item.id === "overall"), false);
});
