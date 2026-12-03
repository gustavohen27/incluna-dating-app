import { PROFILE_FIELDS } from "./profile-fields.ts";

export type CompatibilityIndicator = {
  id: string;
  label: string;
  detail: string;
  score: number | null;
  coverage: string;
};
type Data = Record<string, unknown>;

function read(data: Data, key: string): string | null {
  const value = data[key];
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized || normalized === "Don't know" || normalized === "Prefer not to say") return null;
  return normalized;
}

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase();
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
  const a = normalized(left);
  const b = normalized(right);
  if (a.length !== b.length || !a.length) return exactScore(left, right);
  const same = [...a].filter((letter, index) => letter === b[index]).length;
  return Math.round((same / a.length) * 100);
}

function enneagramSimilarity(left: string, right: string): number {
  const a = left.match(/^([1-9])(?:w([1-9]))?$/i);
  const b = right.match(/^([1-9])(?:w([1-9]))?$/i);
  if (!a || !b) return exactScore(left, right);
  return (a[1] === b[1] ? 70 : 0) + (a[2] && b[2] && a[2] === b[2] ? 30 : 0);
}

function alignmentSimilarity(left: string, right: string): number {
  const a = normalized(left).split(" ");
  const b = normalized(right).split(" ");
  if (a.length !== 2 || b.length !== 2) return exactScore(left, right);
  return (a[0] === b[0] ? 50 : 0) + (a[1] === b[1] ? 50 : 0);
}

function instinctSimilarity(left: string, right: string): number {
  const a = left.toLowerCase().split("/");
  const b = right.toLowerCase().split("/");
  if (a.length !== 2 || b.length !== 2 || a.some((item) => !["sp", "sx", "so"].includes(item)) || b.some((item) => !["sp", "sx", "so"].includes(item))) {
    return exactScore(left, right);
  }
  if (a[0] === b[0] && a[1] === b[1]) return 100;
  if (a[0] === b[1] && a[1] === b[0]) return 75;
  return a.filter((item) => b.includes(item)).length * 25;
}

function setOverlapSimilarity(left: string, right: string): number {
  const a = [...new Set(left.split("").map((item) => item.toLowerCase()))];
  const b = [...new Set(right.split("").map((item) => item.toLowerCase()))];
  if (a.length !== 3 || b.length !== 3) return exactScore(left, right);
  return Math.round((a.filter((item) => b.includes(item)).length / 3) * 100);
}

function jungianSimilarity(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  if (!/^(ni|ne|si|se|ti|te|fi|fe)$/.test(a) || !/^(ni|ne|si|se|ti|te|fi|fe)$/.test(b)) return exactScore(left, right);
  if (a === b) return 100;
  return a[0] === b[0] ? 50 : 0;
}

const WESTERN_SIGNS: Record<string, { element: string; modality: string }> = {
  Aries: { element: "fire", modality: "cardinal" },
  Taurus: { element: "earth", modality: "fixed" },
  Gemini: { element: "air", modality: "mutable" },
  Cancer: { element: "water", modality: "cardinal" },
  Leo: { element: "fire", modality: "fixed" },
  Virgo: { element: "earth", modality: "mutable" },
  Libra: { element: "air", modality: "cardinal" },
  Scorpio: { element: "water", modality: "fixed" },
  Sagittarius: { element: "fire", modality: "mutable" },
  Capricorn: { element: "earth", modality: "cardinal" },
  Aquarius: { element: "air", modality: "fixed" },
  Pisces: { element: "water", modality: "mutable" },
};
const ELEMENT_COMPATIBILITY = new Set(["fire:air", "air:fire", "earth:water", "water:earth"]);
const CHINESE_TRIADS = [
  ["Rat", "Dragon", "Monkey"],
  ["Ox", "Snake", "Rooster"],
  ["Tiger", "Horse", "Dog"],
  ["Rabbit", "Goat", "Pig"],
];
const CHINESE_SECRET_FRIENDS: Record<string, string> = {
  Rat: "Ox", Ox: "Rat", Tiger: "Pig", Pig: "Tiger", Rabbit: "Dog", Dog: "Rabbit",
  Dragon: "Rooster", Rooster: "Dragon", Snake: "Monkey", Monkey: "Snake", Horse: "Goat", Goat: "Horse",
};
const CHINESE_CLASHES: Record<string, string> = {
  Rat: "Horse", Horse: "Rat", Ox: "Goat", Goat: "Ox", Tiger: "Monkey", Monkey: "Tiger",
  Rabbit: "Rooster", Rooster: "Rabbit", Dragon: "Dog", Dog: "Dragon", Snake: "Pig", Pig: "Snake",
};

function westernZodiacScore(left: string, right: string): number {
  const a = WESTERN_SIGNS[left];
  const b = WESTERN_SIGNS[right];
  if (!a || !b) return exactScore(left, right);
  const elementScore = a.element === b.element ? 100 : ELEMENT_COMPATIBILITY.has(a.element + ":" + b.element) ? 75 : 25;
  const modalityScore = a.modality === b.modality ? 100 : 50;
  return Math.round(elementScore * 0.7 + modalityScore * 0.3);
}

function chineseZodiacScore(left: string, right: string): number {
  if (left === right) return 100;
  if (!CHINESE_TRIADS.some((group) => group.includes(left) && group.includes(right))) {
    if (CHINESE_SECRET_FRIENDS[left] === right) return 85;
    if (CHINESE_CLASHES[left] === right) return 0;
    return 50;
  }
  return 100;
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
  const score = scoreFn(left, right);
  return {
    id,
    label,
    detail,
    score,
    coverage: score === 100 ? "Afinidade muito alta" : score === 0 ? "Sem semelhança identificada" : "Semelhança parcial",
  };
}

/**
 * Calculates three independent groups from explicitly supplied public answers.
 * Percentages describe rule-based similarity, not scientific relationship predictions.
 */
export function calculateCompatibilityIndicators(viewer: Data | null, candidate: Data | null): CompatibilityIndicator[] {
  if (!viewer || !candidate) {
    return [{
      id: "no-data",
      label: "Indicadores de afinidade",
      detail: "As comparações aparecerão quando houver informações públicas dos dois perfis.",
      score: null,
      coverage: "Dados insuficientes",
    }];
  }

  const indicators: CompatibilityIndicator[] = [];
  const fields = new Map(PROFILE_FIELDS.map((field) => [field.id, field]));
  const addField = (
    id: string,
    detail: string,
    scoreFn: (a: string, b: string) => number,
  ) => {
    const field = fields.get(id);
    if (!field) return;
    const indicator = makeIndicator(id, field.label, detail, read(viewer, field.key), read(candidate, field.key), scoreFn);
    if (indicator) indicators.push(indicator);
  };

  // Goals: equality only, as requested.
  addField("basics.looking_for", "Objetivos · igualdade exata das respostas", exactScore);
  addField("basics.relationship_type", "Objetivos · igualdade exata das respostas", exactScore);

  // Astrology: traditional, entertainment-only comparison rules.
  addField("lifestyle.zodiac", "Signos · elementos (70%) e modalidades (30%)", westernZodiacScore);
  addField("lifestyle.chinese_zodiac", "Signos chineses · tríades, amigos secretos e oposições tradicionais", chineseZodiacScore);

  // Personality: transparent similarity heuristics, not claims of psychological compatibility.
  addField("personality.mbti", "Personalidade · proporção de letras iguais (4 dimensões)", letterSimilarity);
  addField("personality.big_five_sloan", "Personalidade · proporção de letras iguais (5 dimensões); relacionado ao Big Five", letterSimilarity);
  addField("personality.big_five_extraversion", "Personalidade · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_neuroticism", "Personalidade · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_conscientiousness", "Personalidade · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_agreeableness", "Personalidade · proximidade entre níveis", ordinalSimilarity);
  addField("personality.big_five_openness", "Personalidade · proximidade entre níveis", ordinalSimilarity);
  addField("personality.enneagram", "Personalidade · tipo central (70%) e asa (30%)", enneagramSimilarity);
  addField("personality.socionics", "Personalidade · proporção de letras iguais (3 dimensões)", letterSimilarity);
  addField("personality.alignment", "Personalidade · alinhamento moral (50%) e ético (50%)", alignmentSimilarity);
  addField("personality.instinctual_variant", "Personalidade · instintos compartilhados e ordem", instinctSimilarity);
  addField("personality.tritype", "Personalidade · proporção de tipos compartilhados, sem considerar a ordem", setOverlapSimilarity);
  addField("personality.temperaments", "Personalidade · igualdade do temperamento informado", exactScore);
  addField("personality.classic_jungian", "Personalidade · função cognitiva (50%) e orientação (50%)", jungianSimilarity);

  if (indicators.length === 0) {
    return [{
      id: "no-data",
      label: "Indicadores de afinidade",
      detail: "Nenhuma resposta pública em comum para comparar.",
      score: null,
      coverage: "Dados insuficientes",
    }];
  }
  return indicators;
}

export type RecommendationCandidate<T extends { profile_id: number; public_data: Data }> = {
  profile: T;
  indicators: CompatibilityIndicator[];
  comparableCategories: number;
  sharedCoverage: number;
};

/** Ranks profiles by comparable indicators, then by the sum of their individual similarity scores. */
export function rankRecommendationCandidates<T extends { profile_id: number; public_data: Data }>(
  viewer: Data | null,
  candidates: T[],
): RecommendationCandidate<T>[] {
  return candidates
    .map((profile) => {
      const indicators = calculateCompatibilityIndicators(viewer, profile.public_data)
        .filter((indicator) => indicator.score !== null);
      const comparableCategories = indicators.length;
      const sharedCoverage = indicators.reduce((total, indicator) => total + (indicator.score ?? 0), 0);
      return { profile, indicators, comparableCategories, sharedCoverage };
    })
    .filter((candidate) => candidate.comparableCategories > 0)
    .sort((a, b) =>
      b.comparableCategories - a.comparableCategories
      || b.sharedCoverage - a.sharedCoverage
      || a.profile.profile_id - b.profile.profile_id
    );
}
