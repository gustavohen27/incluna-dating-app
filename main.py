from random import choice, random
from tipos import FIELDS, REQUIRED_FIELDS, UNKNOWN, CATEGORIES, ESSENTIAL_FIELDS

def generate_people(how_many):
    people = {}
    for i in range(how_many):
        person = {}
        for field, options in FIELDS.items():
            if field not in REQUIRED_FIELDS and random() < 0.2:
                person[field] = UNKNOWN
            else:
                person[field] = choice(options)
        people[i] = person
    return people

def field_score(value, wanted_values):
    if value == UNKNOWN:
        return 0.5
    return 1 if value in wanted_values else 0

def default_filters(profile):
    interested = profile["Interested in"]
    genders = FIELDS["Gender"] if interested == "all" else [interested]
    return {"Gender": genders}

def ranked_search(people, required, wanted, age_range, min_match=1.0,
                  me_id=None, only_interested_in_me=True):
    me = people.get(me_id) if me_id is not None else None
    results = {}
    for id_, data in people.items():
        if id_ == me_id:
            continue
        if me is not None and only_interested_in_me and not is_interested(data, me):
            continue
        if not age_range[0] <= data["Age"] <= age_range[1]:
            continue
        if not all(data.get(field, UNKNOWN) in values for field, values in required.items()):
            continue
        matched = sum(field_score(data.get(field, UNKNOWN), values)
                      for field, values in wanted.items())
        ratio = matched / len(wanted) if wanted else 1
        if ratio >= min_match:
            results[id_] = {**data, "Match %": round(ratio * 100),
                            "By category": category_scores(data, required, wanted)}
    return dict(sorted(results.items(),
                       key=lambda item: item[1]["Match %"], reverse=True))

def is_interested(person, other):
    wanted = person["Interested in"]
    return wanted == "all" or wanted == other["Gender"]

def category_scores(data, required, wanted):
    """Compatibility per category (0-100), using only the criteria the searcher set."""
    criteria = {**required, **wanted}
    scores = {}
    for category, fields in CATEGORIES.items():
        used = [f for f in fields if f in criteria]
        if used:
            points = sum(field_score(data.get(f, UNKNOWN), criteria[f]) for f in used)
            scores[category] = round(points / len(used) * 100)
    return scores

def public_row(person):
    """Only what other users are allowed to see in the results table."""
    row = {"Name": person.get("Name", ""), "Age": person.get("Age")}
    for field in ESSENTIAL_FIELDS:
        row[field] = person.get(field, UNKNOWN)
    row["Match %"] = person["Match %"]
    categories = person.get("By category", {})
    if categories:
        row["Balanced %"] = round(sum(categories.values()) / len(categories))
    for category, value in categories.items():
        row[f"{category} %"] = value
    return row