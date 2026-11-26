from itertools import product, permutations

LEVELS = ["Low", "Medium", "High"]

FIELDS = {
    "MBTI": ["INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP",
             "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP",],

    "Enneagram": ["1w9", "1w2", "2w1", "2w3", "3w2", "3w4", "4w3", "4w5", "5w4",
                  "5w6", "6w5", "6w7", "7w6", "7w8", "8w7", "8w9", "9w8", "9w1"],

    "Socionics": ["ILE", "SEI", "ESE", "LII", "EIE", "LSI", "SLE", "IEI",
                  "SEE", "ILI", "LIE", "ESI", "LSE", "EII", "IEE", "SLI"],

    "Alignment": ["Lawful Good", "Neutral Good", "Chaotic Good",
                  "Lawful Neutral", "True Neutral", "Chaotic Neutral",
                  "Lawful Evil", "Neutral Evil", "Chaotic Evil"],

    "Instinctual Variant": ["sp/sx", "sp/so", "sx/sp", "sx/so", "so/sp", "so/sx"],

    "Tritype": ["".join(ordem)
                for trio in product("891", "234", "567")
                for ordem in permutations(trio)],

    "Temperaments": ["Sanguine", "Choleric", "Melancholic", "Phlegmatic"],

    "Big 5 (SLOAN)": ["".join(c) for c in product("SR", "LC", "OU", "AE", "NI")],

    "Classic Jungian": ["Ni", "Ne", "Si", "Se", "Ti", "Te", "Fi", "Fe"],

    "Big 5 Extraversion": LEVELS,
    "Big 5 Neuroticism": LEVELS,
    "Big 5 Conscientiousness": LEVELS,
    "Big 5 Agreeableness": LEVELS,
    "Big 5 Openness": LEVELS,
    "Age": range(18, 100),
    "City": ["Brasília", "Washington", "Moscow", "Beijing", "Tokyo", "Sydney", "Paris", "Berlin", "Ciudad De Mexico", "Toronto"],
    "Hair": ["black", "brown", "dark-brown", "blonde", "ginger", "grayish"],
    "Looking for": ["life partner", "marriage", "dating", "friendship"],
    "Relationship status": ["single", "widowed", "married", "dating someone", "divorced"],
    "Gender": ["man", "woman", "other"],
    "Interested in": ["man", "woman", "other", "all"]
}

UNKNOWN = "Don't know"
# Fields everyone must fill in (no "Don't know" option)
REQUIRED_FIELDS = {
    "Age", "Gender", "Interested in", "City",
    "Looking for", "Relationship status", "Hair",
}

