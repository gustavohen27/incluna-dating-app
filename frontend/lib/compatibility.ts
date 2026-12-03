import { PROFILE_FIELDS } from "./profile-fields.ts";

export type CompatibilityIndicator = {
  id: string;
  label: string;
  detail: string;
  score: number | null;
  coverage: string;
};
type Data = Record<string, unknown>;
export type SimilarityCategoryId = "goals" | "signs" | "personality";
export type SimilarityCategory = {
  id: SimilarityCategoryId;
  label: string;
  score: number | null;
  indicatorCount: number;
};
export type SimilaritySummary = {
  indicators: CompatibilityIndicator[];
  categories: SimilarityCategory[];
  overallScore: number | null;
  availableCategoryCount: number;
  comparableIndicatorCount: number;
};

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function read(data: Data, key: string, fieldId?: string): string | null {
  const pathValue = fieldId?.split(".").reduce<unknown>((current, part) =>
    current && typeof current === "object" ? (current as Record<string, unknown>)[part] : undefined, data);
  const value = data[key] ?? (fieldId ? data[fieldId] : undefined) ?? pathValue;
  if (typeof value !== "string") return null;
  const result = value.trim();
  if (!result || ["don't know", "prefer not to say"].includes(normalized(result))) return null;
  return result;
}

function average(values: number[]): number | null {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

function exactScore(left: string, right: string): number {
  return normalized(left) === normalized(right) ? 100 : 0;
}

function ordinalSimilarity(left: string, right: string): number {
  const levels = ["low", "medium", "high"];
  const a = levels.indexOf(normalized(left));
  const b = levels.indexOf(normalized(right));
  return a < 0 || b < 0 ? exactScore(left, right) : 100 - Math.abs(a - b) * 50;
}

function letterSimilarity(left: string, right: string): number {
  const a = normalized(left).replace(/\s+/g, "");
  const b = normalized(right).replace(/\s+/g, "");
  if (a.length !== b.length || !a.length) return exactScore(left, right);
  const same = [...a].filter((letter, index) => letter === b[index]).length;
  return Math.round((same / a.length) * 100);
}

function enneagramSimilarity(left: string, right: string): number {
  const a = normalized(left).match(/^([1-9])(?:w([1-9]))?$/);
  const b = normalized(right).match(/^([1-9])(?:w([1-9]))?$/);
  if (!a || !b) return exactScore(left, right);
  return (a[1] === b[1] ? 70 : 0) + (a[2] && b[2] && a[2] === b[2] ? 30 : 0);
}

function alignmentAxes(value: string): [string, string] | null {
  const normalizedValue = normalized(value);
  if (normalizedValue === "true neutral") return ["neutral", "neutral"];
  const match = normalizedValue.match(/^(lawful|neutral|chaotic) (good|neutral|evil)$/);
  return match ? [match[1], match[2]] : null;
}

function alignmentSimilarity(left: string, right: string): number {
  const a = alignmentAxes(left);
  const b = alignmentAxes(right);
  if (!a || !b) return exactScore(left, right);
  return (a[0] === b[0] ? 50 : 0) + (a[1] === b[1] ? 50 : 0);
}

function instinctSimilarity(left: string, right: string): number {
  const a = normalized(left).split("/").map((item) => item.trim());
  const b = normalized(right).split("/").map((item) => item.trim());
  const valid = (items: string[]) => items.length === 2
    && items[0] !== items[1]
    && items.every((item) => ["sp", "sx", "so"].includes(item));
  if (!valid(a) || !valid(b)) return exactScore(left, right);
  if (a[0] === b[0] && a[1] === b[1]) return 100;
  if (a[0] === b[1] && a[1] === b[0]) return 75;
  return a.filter((item) => b.includes(item)).length * 25;
}

function setOverlapSimilarity(left: string, right: string): number {
  const parse = (value: string) => value.replace(/[^1-9]/g, "").split("");
  const a = [...new Set(parse(left))];
  const b = [...new Set(parse(right))];
  if (a.length !== 3 || b.length !== 3) return exactScore(left, right);
  return Math.round((a.filter((item) => b.includes(item)).length / 3) * 100);
}

function jungianSimilarity(left: string, right: string): number {
  const a = normalized(left);
  const b = normalized(right);
  if (!/^(ni|ne|si|se|ti|te|fi|fe)$/.test(a) || !/^(ni|ne|si|se|ti|te|fi|fe)$/.test(b)) return exactScore(left, right);
  if (a === b) return 100;
  return a[0] === b[0] ? 50 : 0;
}

const WESTERN_SIGNS: Record<string, { element: string; modality: string }> = {
  aries: { element: "fire", modality: "cardinal" },
  taurus: { element: "earth", modality: "fixed" },
  gemini: { element: "air", modality: "mutable" },
  cancer: { element: "water", modality: "cardinal" },
  leo: { element: "fire", modality: "fixed" },
  virgo: { element: "earth", modality: "mutable" },
  libra: { element: "air", modality: "cardinal" },
  scorpio: { element: "water", modality: "fixed" },
  sagittarius: { element: "fire", modality: "mutable" },
  capricorn: { element: "earth", modality: "cardinal" },
  aquarius: { element: "air", modality: "fixed" },
  pisces: { element: "water", modality: "mutable" },
};
const CHINESE_TRIADS = [
  ["rat", "dragon", "monkey"],
  ["ox", "snake", "rooster"],
  ["tiger", "horse", "dog"],
  ["rabbit", "goat", "pig"],
];

function westernZodiacSimilarity(left: string, right: string): number {
  const a = WESTERN_SIGNS[normalized(left)];
  const b = WESTERN_SIGNS[normalized(right)];
  if (!a || !b) return exactScore(left, right);
  if (normalized(left) === normalized(right)) return 100;
  const sameElement = a.element === b.element ? 100 : 0;
  const sameModality = a.modality === b.modality ? 100 : 0;
  return Math.round(sameElement * 0.7 + sameModality * 0.3);
}

function chineseZodiacSimilarity(left: string, right: string): number {
  const a = normalized(left);
  const b = normalized(right);
  if (a === b) return 100;
  return CHINESE_TRIADS.some((group) => group.includes(a) && group.includes(b)) ? 50 : 0;
}

function makeIndicator(
  id: string,
  label: string,
  detail: string,
  left: string | null,
  right: string | null,
  scoreFn: (a: string, b: string) => number,
): CompatibilityIndicator | null {
  if (left === null || right === null) return null;
  const score = Math.round(Math.max(0, Math.min(100, scoreFn(left, right))));
  return {
    id,
    label,
    detail,
    score,
    coverage: score === 100 ? "Respostas idênticas ou estruturalmente iguais" : score === 0 ? "Nenhuma característica igual identificada" : "Semelhança parcial",
  };
}

function meanIndicatorScores(items: CompatibilityIndicator[]): number | null {
  return average(items.flatMap((item) => item.score === null ? [] : [item.score]));
}

/**
 * Calculates descriptive similarity from explicitly supplied public answers.
 * This is not a compatibility, attraction, or relationship-success prediction.
 */
export function calculateCompatibilityIndicators(viewer: Data | null, candidate: Data | null): CompatibilityIndicator[] {
  if (!viewer || !candidate) {
    return [{
      id: "no-data",
      label: "Indicadores de semelhança",
      detail: "As comparações aparecem quando existem respostas públicas dos dois perfis.",
      score: null,
      coverage: "Dados insuficientes",
    }];
  }

  const indicators: CompatibilityIndicator[] = [];
  const fields = new Map(PROFILE_FIELDS.map((field) => [field.id, field]));
  const addField = (id: string, detail: string, scoreFn: (a: string, b: string) => number) => {
    const field = fields.get(id);
    if (!field) return;
    const indicator = makeIndicator(id, field.label, detail, read(viewer, field.key, field.id), read(candidate, field.key, field.id), scoreFn);
    if (indicator) indicators.push(indicator);
  };

  // Goals: direct similarity of the selected answers.
  addField("basics.looking_for", "Objetivos · igualdade das respostas", exactScore);
  addField("basics.relationship_type", "Objetivos · igualdade das respostas", exactScore);

  // Astrology is an optional, entertainment-oriented category, not scientific evidence.
  addField("lifestyle.zodiac", "Signo ocidental · elemento (70%) e modalidade (30%) iguais", westernZodiacSimilarity);
  addField("lifestyle.chinese_zodiac", "Signo chinês · mesmo animal (100%) ou mesma tríade tradicional (50%)", chineseZodiacSimilarity);

  // Related personality systems are grouped later so they do not gain extra weight
  // merely because the profile contains more fields or overlapping questionnaires.
  addField("personality.mbti", "MBTI · proporção de letras iguais", letterSimilarity);
  addField("personality.big_five_sloan", "SLOAN · proporção de letras iguais; agrupado com Big Five", letterSimilarity);
  addField("personality.big_five_extraversion", "Big Five · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_neuroticism", "Big Five · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_conscientiousness", "Big Five · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_agreeableness", "Big Five · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_openness", "Big Five · proximidade entre níveis", ordinalSimilarity);
  addField("personality.enneagram", "Eneagrama · tipo central (70%) e asa (30%)", enneagramSimilarity);
  addField("personality.socionics", "Socionics · proporção de letras iguais", letterSimilarity);
  addField("personality.alignment", "Alinhamento · eixo de ordem (50%) e moral (50%)", alignmentSimilarity);
  addField("personality.instinctual_variant", "Instintos · instintos compartilhados e ordem", instinctSimilarity);
  addField("personality.tritype", "Tritype · proporção de números compartilhados", setOverlapSimilarity);
  addField("personality.temperaments", "Temperamentos · igualdade da resposta", exactScore);
  addField("personality.classic_jungian", "Jung clássico · função e família cognitiva", jungianSimilarity);

  if (indicators.length === 0) {
    return [{
      id: "no-data",
      label: "Indicadores de semelhança",
      detail: "Nenhuma resposta pública em comum para comparar.",
      score: null,
      coverage: "Dados insuficientes",
    }];
  }
  return indicators;
}

/**
 * Category weights are equal. Within personality, overlapping systems are grouped
 * into five families so a family with more fields cannot dominate the result.
 * An overall score is shown only when at least two of the three categories exist.
 */
export function calculateSimilaritySummary(viewer: Data | null, candidate: Data | null): SimilaritySummary {
  const indicators = calculateCompatibilityIndicators(viewer, candidate)
    .filter((indicator) => indicator.score !== null);
  const goals = indicators.filter((item) => item.id.startsWith("basics."));
  const signs = indicators.filter((item) => item.id === "lifestyle.zodiac" || item.id === "lifestyle.chinese_zodiac");
  const personality = indicators.filter((item) => item.id.startsWith("personality."));

  const cognitiveFamily = meanIndicatorScores(personality.filter((item) =>
    ["personality.mbti", "personality.socionics", "personality.classic_jungian"].includes(item.id),
  ));
  const sloan = meanIndicatorScores(personality.filter((item) => item.id === "personality.big_five_sloan"));
  const bigFiveTraits = meanIndicatorScores(personality.filter((item) => item.id.startsWith("personality.big_five_") && item.id !== "personality.big_five_sloan"));
  const bigFiveFamily = average([sloan, bigFiveTraits].filter((value): value is number => value !== null));
  const enneagramFamily = meanIndicatorScores(personality.filter((item) =>
    ["personality.enneagram", "personality.instinctual_variant", "personality.tritype"].includes(item.id),
  ));
  const alignmentFamily = meanIndicatorScores(personality.filter((item) => item.id === "personality.alignment"));
  const temperamentFamily = meanIndicatorScores(personality.filter((item) => item.id === "personality.temperaments"));
  const personalityScore = average(
    [cognitiveFamily, bigFiveFamily, enneagramFamily, alignmentFamily, temperamentFamily]
      .filter((value): value is number => value !== null),
  );

  const categories: SimilarityCategory[] = [
    { id: "goals", label: "Objetivos", score: meanIndicatorScores(goals), indicatorCount: goals.length },
    { id: "signs", label: "Signos", score: meanIndicatorScores(signs), indicatorCount: signs.length },
    { id: "personality", label: "Personalidade", score: personalityScore, indicatorCount: personality.length },
  ];
  const availableCategories = categories.filter((category) => category.score !== null);
  return {
    indicators,
    categories,
    overallScore: availableCategories.length >= 2
      ? average(availableCategories.map((category) => category.score as number))
      : null,
    availableCategoryCount: availableCategories.length,
    comparableIndicatorCount: indicators.length,
  };
}

export type RecommendationCandidate<T extends { profile_id: number; public_data: Data }> = {
  profile: T;
  indicators: CompatibilityIndicator[];
  similarity: SimilaritySummary;
  comparableCategories: number;
  comparableIndicators: number;
  sharedCoverage: number;
};

/** Ranks first by overall similarity when at least two categories are available. */
export function rankRecommendationCandidates<T extends { profile_id: number; public_data: Data }>(
  viewer: Data | null,
  candidates: T[],
): RecommendationCandidate<T>[] {
  return candidates
    .map((profile) => {
      const similarity = calculateSimilaritySummary(viewer, profile.public_data);
      const indicators = similarity.indicators;
      return {
        profile,
        indicators,
        similarity,
        comparableCategories: similarity.availableCategoryCount,
        comparableIndicators: similarity.comparableIndicatorCount,
        sharedCoverage: indicators.filter((indicator) => indicator.score === 100).length,
      };
    })
    .filter((candidate) => candidate.comparableIndicators > 0)
    .sort((a, b) =>
      Number(b.similarity.overallScore !== null) - Number(a.similarity.overallScore !== null)
      || (b.similarity.overallScore ?? Math.max(...b.similarity.categories.map((item) => item.score ?? -1)))
        - (a.similarity.overallScore ?? Math.max(...a.similarity.categories.map((item) => item.score ?? -1)))
      || b.comparableCategories - a.comparableCategories
      || b.comparableIndicators - a.comparableIndicators
      || b.sharedCoverage - a.sharedCoverage
      || a.profile.profile_id - b.profile.profile_id
    );
}
