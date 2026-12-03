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

const CATEGORY_LABELS: Record<string, string> = {
  personality: "Personalidade",
  lifestyle: "Estilo de vida",
  goals: "Objetivos de conexão",
};

function categoryFor(fieldId: string): "personality" | "lifestyle" | "goals" | null {
  if (fieldId.startsWith("personality.")) return "personality";
  if (fieldId.startsWith("lifestyle.")) return "lifestyle";
  if (fieldId === "basics.looking_for" || fieldId === "basics.relationship_type") return "goals";
  return null;
}

/**
 * Compares only explicit public answers. A match is exact equality (100%) or
 * a different answer (0%); missing/private answers are unknown, never zero.
 * These are descriptive matches, not psychological or relationship predictions.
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
  for (const field of PROFILE_FIELDS) {
    const category = categoryFor(field.id);
    if (!category) continue;
    const left = read(viewer, field.key);
    const right = read(candidate, field.key);
    if (left === null || right === null) continue;

    const matched = left.toLocaleLowerCase() === right.toLocaleLowerCase();
    indicators.push({
      id: field.id,
      label: field.label,
      detail: CATEGORY_LABELS[category] + " · correspondência exata das respostas informadas",
      score: matched ? 100 : 0,
      coverage: matched ? "Respostas iguais" : "Respostas diferentes",
    });
  }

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

/** Ranks profiles by number of comparable answers, then exact matches. */
export function rankRecommendationCandidates<T extends { profile_id: number; public_data: Data }>(
  viewer: Data | null,
  candidates: T[],
): RecommendationCandidate<T>[] {
  return candidates
    .map((profile) => {
      const indicators = calculateCompatibilityIndicators(viewer, profile.public_data)
        .filter((indicator) => indicator.score !== null);
      const comparableCategories = indicators.length;
      const exactMatches = indicators.filter((indicator) => indicator.score === 100).length;
      return { profile, indicators, comparableCategories, sharedCoverage: exactMatches };
    })
    .filter((candidate) => candidate.comparableCategories > 0)
    .sort((a, b) =>
      b.comparableCategories - a.comparableCategories
      || b.sharedCoverage - a.sharedCoverage
      || a.profile.profile_id - b.profile.profile_id
    );
}
