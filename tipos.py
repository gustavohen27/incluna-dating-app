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
    "Age": range(18, 101),
    "City": ["Brasília", "Washington", "Moscow", "Beijing", "Tokyo", "Sydney", "Paris", "Berlin", "Ciudad De Mexico", "Toronto"],
    "Hair color": ["black", "brown", "dark-brown", "blonde", "ginger", "grayish", "other"],
    "Hair type": ["1A", "1B", "1C", "2A", "2B", "2C", "3A", "3B", "3C", "4A", "4B", "4C"],
    "Body type": ["Ectomorph", "Mesomorph", "Endomorph"],
    "Body shape": ["Hourglass", "Pear", "Apple", "Rectangle", "Inverted Triangle"],
    "Nose type": ["Aquiline", "Greek",
                  "Hooked", "Upturned",
                  "Button", "Bulbous",
                  "Fleshy", "Nubian",
                  "Flat", "Crooked"],
    "Gym": ["never", "almost never", "sometimes", "every day"],
    "Children": ["I have no kids", "I don't want", "I'd like to have", "I have kids and I want more", "I have kids and I don't want more"],
    "Religion": [ "Catholic", "Protestant",
                  "Islam", "Hinduism",
                 "Buddhism", "Sikhism", "Judaism",
                 "Baháʼí Faith", "Jainism", "Shinto",
                 "Taoism", "Confucianism",
                 "Zoroastrianism", "Spiritism",
                 "Afro-diasporic", "Indigenous",
                 "Wiccan", "Neopagan",
                 "No religion", "Agnostic", "Atheist",
                 "Other"],
    "Education level": ["elementary Education", "high School", "undergraduate", "postgraduate", "technical education", "homeschooling", "none", "other"],
    "Drink": ["never", "often", "sometimes", "sober", "trying to stop", "socially"],
    "Smoke": ["never", "often", "sometimes", "trying to stop", "socially"],
    "Zodiac": ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"],
    "Eye shape": ["almond", "round", "hooded", "monolid", "upturned", "downturned", "deep-set", "protruding"],
    "Eye color": ["brown", "blue", "hazel", "amber", "gray", "green", "violet", "red"],
    "Face shape": ["oval", "round", "square", "heart", "diamond", "Oblong"],
    "Looking for": ["life partner", "marriage", "dating", "friendship", 'mutual connection'],
    "Relationship status": ["single", "widowed", "married", "dating someone", "divorced"],
    "Relationship type": ["monogamous", "open-relationship", "polygamous"],
    "Gender": ["man", "woman", "other"],
    "Interested in": ["man", "woman", "other", "all"]
}

CATEGORIES = {
    "Basics": ["City", "Looking for", "Relationship status", "Relationship type", "Gender", "Interested in"],
    "Personality": ["MBTI", "Enneagram", "Socionics", "Alignment", "Instinctual Variant",
                    "Tritype", "Temperaments", "Big 5 (SLOAN)", "Classic Jungian",
                    "Big 5 Extraversion", "Big 5 Neuroticism", "Big 5 Conscientiousness",
                    "Big 5 Agreeableness", "Big 5 Openness"],
    "Appearance": ["Hair color", "Hair type", "Body type", "Body shape", "Nose type",
                   "Eye shape", "Eye color", "Face shape"],
    "Lifestyle": ["Gym", "Children", "Religion", "Education level", "Drink",
                  "Smoke", "Zodiac"],
}

REPORT_REASONS = [
    "Fake profile or not the person in the photos",
    "Harassment or offensive behavior",
    "Scam or asking for money",
    "Inappropriate photos",
    "Seems to be under 18",
    "Other",
]

# Falha na hora se algum campo ficar sem categoria


UNKNOWN = "Don't know"
# Fields everyone must fill in (no "Don't know" option)
REQUIRED_FIELDS = {
    "Age", "City", "Looking for", "Relationship status",
}

# Gender and Interested in are optional. People can use Incluna without
# disclosing either field; discovery must not infer missing answers.
ESSENTIAL_FIELDS = ["City", "Looking for", "Relationship status"]

assert set(sum(CATEGORIES.values(), [])) == set(FIELDS) - {"Age"}