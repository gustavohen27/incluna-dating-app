export type ProfileFieldType = "text" | "number" | "select";

export type ProfileFieldDefinition = {
  id: string;
  key: string;
  label: string;
  type: ProfileFieldType;
  required?: boolean;
  options?: readonly string[];
  optionLabels?: Readonly<Record<string, string>>;
  min?: number;
  max?: number;
};

function permutations(values: string[]): string[][] {
  if (values.length <= 1) return [values];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, current) => current !== index)).map((rest) => [value, ...rest]),
  );
}

const tritypeOptions = ["8", "9", "1"].flatMap((first) =>
  ["2", "3", "4"].flatMap((second) =>
    ["5", "6", "7"].flatMap((third) =>
      permutations([first, second, third]).map((parts) => parts.join("")),
    ),
  ),
);

const sloanOptions = ["S", "R"].flatMap((first) =>
  ["L", "C"].flatMap((second) =>
    ["O", "U"].flatMap((third) =>
      ["A", "E"].flatMap((fourth) =>
        ["N", "I"].map((fifth) => first + second + third + fourth + fifth),
      ),
    ),
  ),
);

const levels = ["Low", "Medium", "High"] as const;

export type ProfileGroupDefinition =
  | { title: string; fields: readonly ProfileFieldDefinition[] }
  | { title: string; subgroups: readonly { title: string; fields: readonly ProfileFieldDefinition[] }[] };

export const PROFILE_GROUPS: readonly ProfileGroupDefinition[] = [
  {
    title: "Basic",
    fields: [
      { id: "basics.display_name", key: "Name", label: "Name", type: "text", required: true, min: 2, max: 80 },
      { id: "basics.age", key: "Age", label: "Age", type: "number", required: true, min: 18, max: 100 },
      { id: "basics.city", key: "City", label: "City", type: "text", required: true, min: 2, max: 100 },
      { id: "basics.looking_for", key: "Looking for", label: "Looking for", type: "select", required: true, options: ["life partner", "marriage", "dating", "friendship", "mutual connection"] },
      { id: "basics.relationship_status", key: "Relationship status", label: "Relationship status", type: "select", required: true, options: ["single", "never been in a relationship", "widowed", "married", "dating someone", "divorced"] },
      { id: "basics.relationship_type", key: "Relationship type", label: "Relationship type", type: "select", options: ["monogamous", "open-relationship", "polygamous"] },
      { id: "basics.sexuality", key: "Sexuality", label: "Sexuality", type: "select", options: ["heterosexual", "homosexual", "bisexual", "pansexual", "asexual", "other"] },
    ],
  },
  {
    title: "Personality",
    subgroups: [
      {
        title: "MBTI",
        fields: [{ id: "personality.mbti", key: "MBTI", label: "MBTI", type: "select", options: ["INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP", "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP"] }],
      },
      {
        title: "Big Five",
        fields: [
          { id: "personality.big_five_sloan", key: "Big 5 (SLOAN)", label: "Big 5 (SLOAN)", type: "select", options: sloanOptions },
          { id: "personality.big_five_extraversion", key: "Big 5 Extraversion", label: "Extraversion", type: "select", options: levels },
          { id: "personality.big_five_neuroticism", key: "Big 5 Neuroticism", label: "Neuroticism", type: "select", options: levels },
          { id: "personality.big_five_conscientiousness", key: "Big 5 Conscientiousness", label: "Conscientiousness", type: "select", options: levels },
          { id: "personality.big_five_agreeableness", key: "Big 5 Agreeableness", label: "Agreeableness", type: "select", options: levels },
          { id: "personality.big_five_openness", key: "Big 5 Openness", label: "Openness", type: "select", options: levels },
        ],
      },
      {
        title: "Other systems",
        fields: [
          { id: "personality.enneagram", key: "Enneagram", label: "Enneagram", type: "select", options: ["1w9", "1w2", "2w1", "2w3", "3w2", "3w4", "4w3", "4w5", "5w4", "5w6", "6w5", "6w7", "7w6", "7w8", "8w7", "8w9", "9w8", "9w1"] },
          { id: "personality.socionics", key: "Socionics", label: "Socionics", type: "select", options: ["ILE", "SEI", "ESE", "LII", "EIE", "LSI", "SLE", "IEI", "SEE", "ILI", "LIE", "ESI", "LSE", "EII", "IEE", "SLI"] },
          { id: "personality.alignment", key: "Alignment", label: "Alignment", type: "select", options: ["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil"] },
          { id: "personality.instinctual_variant", key: "Instinctual Variant", label: "Instinctual Variant", type: "select", options: ["sp/sx", "sp/so", "sx/sp", "sx/so", "so/sp", "so/sx"] },
          { id: "personality.tritype", key: "Tritype", label: "Tritype", type: "select", options: tritypeOptions },
          { id: "personality.temperaments", key: "Temperaments", label: "Temperaments", type: "select", options: ["Sanguine", "Choleric", "Melancholic", "Phlegmatic"] },
          { id: "personality.classic_jungian", key: "Classic Jungian", label: "Classic Jungian", type: "select", options: ["Ni", "Ne", "Si", "Se", "Ti", "Te", "Fi", "Fe"] },
        ],
      },
    ],
  },
  {
    title: "Appearance",
    fields: [
      { id: "appearance.hair_color", key: "Hair color", label: "Hair color", type: "select", options: ["black", "brown", "dark-brown", "dark-blonde", "blonde", "ginger", "grayish", "other"] },
      { id: "appearance.hair_type", key: "Hair type", label: "Hair type", type: "select", options: ["1A", "1B", "1C", "2A", "2B", "2C", "3A", "3B", "3C", "4A", "4B", "4C"] },
      { id: "appearance.body_type", key: "Body type", label: "Body type", type: "select", options: ["Ectomorph", "Mesomorph", "Endomorph", "Mixed"] },
      { id: "appearance.body_shape", key: "Body shape", label: "Body shape", type: "select", options: ["Hourglass", "Pear", "Apple", "Rectangle", "Inverted Triangle"] },
      { id: "appearance.nose_type", key: "Nose type", label: "Nose shape", type: "select", options: ["Aquiline", "Greek", "Hooked", "Upturned", "Button", "Bulbous", "Fleshy", "Nubian", "Flat", "Crooked"] },
      { id: "appearance.eye_shape", key: "Eye shape", label: "Eye shape", type: "select", options: ["almond", "round", "hooded", "monolid", "upturned", "downturned", "deep-set", "protruding"] },
      { id: "appearance.eye_color", key: "Eye color", label: "Eye color", type: "select", options: ["brown", "blue", "hazel", "amber", "gray", "green", "violet", "red"] },
      { id: "appearance.face_shape", key: "Face shape", label: "Face shape", type: "select", options: ["oval", "round", "square", "heart", "diamond", "Oblong"] },
    ],
  },
  {
    title: "Lifestyle",
    fields: [
      { id: "lifestyle.gym", key: "Gym", label: "Exercise", type: "select", options: ["never", "almost never", "sometimes", "every day"] },
      { id: "lifestyle.children", key: "Children", label: "Children", type: "select", options: ["I have no kids", "I don't want", "I'd like to have", "I have kids and I want more", "I have kids and I don't want more"], optionLabels: { "I have no kids": "I don't have children", "I don't want": "I don't want children", "I'd like to have": "I'd like to have children", "I have kids and I want more": "I have children and would like to have more", "I have kids and I don't want more": "I have children and don't want more" } },
      { id: "lifestyle.education_level", key: "Education level", label: "Education level", type: "select", options: ["elementary Education", "high School", "undergraduate", "postgraduate", "technical education", "homeschooling", "none", "other"] },
      { id: "lifestyle.drink", key: "Drink", label: "Drinking", type: "select", options: ["never", "often", "sometimes", "sober", "trying to stop", "socially"] },
      { id: "lifestyle.smoke", key: "Smoke", label: "Smoking", type: "select", options: ["never", "often", "sometimes", "trying to stop", "socially"] },
      { id: "lifestyle.zodiac", key: "Zodiac", label: "Zodiac sign", type: "select", options: ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"] },
      { id: "lifestyle.chinese_zodiac", key: "Chinese zodiac", label: "Chinese zodiac", type: "select", options: ["Rat", "Ox", "Tiger", "Rabbit", "Dragon", "Snake", "Horse", "Goat", "Monkey", "Rooster", "Dog", "Pig"] },
    ],
  },
];

export const PROFILE_FIELDS = PROFILE_GROUPS.flatMap((group) =>
  "subgroups" in group
    ? group.subgroups.flatMap((subgroup) => subgroup.fields)
    : group.fields,
);

export const PROFILE_FIELDS_BY_ID = new Map<string, ProfileFieldDefinition>(
  PROFILE_FIELDS.map((field) => [field.id, field] as const),
);

export const PROFILE_UNKNOWN_VALUE = "Don't know";
