import assert from "node:assert/strict";
import test from "node:test";
import { calculateCompatibilityIndicators, rankRecommendationCandidates } from "./compatibility.ts";

const byId = (items: ReturnType<typeof calculateCompatibilityIndicators>, id: string) => items.find((item) => item.id === id);

test("goals use exact equality only", () => {
  const result = calculateCompatibilityIndicators(
    { "Looking for": "marriage", "Relationship type": "monogamous" },
    { "Looking for": "dating", "Relationship type": "monogamous" },
  );
  assert.equal(byId(result, "basics.looking_for")?.score, 0);
  assert.equal(byId(result, "basics.relationship_type")?.score, 100);
});

test("western zodiac compares element and modality using the documented weights", () => {
  const result = calculateCompatibilityIndicators(
    { Zodiac: "Aries" },
    { Zodiac: "Leo" },
  );
  assert.equal(byId(result, "lifestyle.zodiac")?.score, 85);
  const compatibleElements = calculateCompatibilityIndicators({ Zodiac: "Aries" }, { Zodiac: "Gemini" });
  assert.equal(byId(compatibleElements, "lifestyle.zodiac")?.score, 68);
});

test("Chinese zodiac uses traditional triads, secret friends and clashes", () => {
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Dragon" }), "lifestyle.chinese_zodiac")?.score, 100);
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Ox" }), "lifestyle.chinese_zodiac")?.score, 85);
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Horse" }), "lifestyle.chinese_zodiac")?.score, 0);
  assert.equal(byId(calculateCompatibilityIndicators({ "Chinese zodiac": "Rat" }, { "Chinese zodiac": "Tiger" }), "lifestyle.chinese_zodiac")?.score, 50);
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

test("Enneagram gives weight to core type and wing separately", () => {
  const result = calculateCompatibilityIndicators(
    { Enneagram: "7w6" },
    { Enneagram: "7w8" },
  );
  assert.equal(byId(result, "personality.enneagram")?.score, 70);
});

test("Socionics and alignment use simple structural similarity", () => {
  const result = calculateCompatibilityIndicators(
    { Socionics: "ILE", Alignment: "Lawful Good" },
    { Socionics: "LIE", Alignment: "Lawful Neutral" },
  );
  assert.equal(byId(result, "personality.socionics")?.score, 33);
  assert.equal(byId(result, "personality.alignment")?.score, 50);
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

test("Lifestyle fields and relationship status are excluded from calculations", () => {
  const result = calculateCompatibilityIndicators(
    { Gym: "sometimes", Children: "I have no kids", "Relationship status": "single", Zodiac: "Aries" },
    { Gym: "never", Children: "I have no kids", "Relationship status": "married", Zodiac: "Taurus" },
  );
  assert.equal(byId(result, "lifestyle.gym"), undefined);
  assert.equal(byId(result, "lifestyle.children"), undefined);
  assert.equal(byId(result, "basics.relationship_status"), undefined);
  assert.equal(byId(result, "lifestyle.zodiac")?.score, 33);
});

test("missing, unknown and private fields are not treated as mismatches", () => {
  const result = calculateCompatibilityIndicators(
    { MBTI: "INFP", Gym: "sometimes", Smoke: "Don't know" },
    { Gym: "sometimes", Smoke: "often" },
  );
  assert.equal(byId(result, "personality.mbti"), undefined);
  assert.equal(byId(result, "lifestyle.smoke"), undefined);
});

test("profiles with no comparable answers return no percentage", () => {
  const result = calculateCompatibilityIndicators({ MBTI: "INFP" }, { Gym: "sometimes" });
  assert.equal(result.length, 1);
  assert.equal(result[0].score, null);
});

test("recommendations rank by comparable indicators and then summed similarity", () => {
  const ranked = rankRecommendationCandidates(
    { MBTI: "INFP", "Looking for": "marriage" },
    [
      { profile_id: 3, public_data: { MBTI: "ESTJ", "Looking for": "dating" } },
      { profile_id: 2, public_data: { MBTI: "INFP", "Looking for": "dating" } },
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
