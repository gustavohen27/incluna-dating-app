from random import choice, random
from tipos import FIELDS, REQUIRED_FIELDS, UNKNOWN, CATEGORIES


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
    """Score an explicit answer; missing fields are handled before this call."""
    if value == UNKNOWN:
        return 0.5
    return 1 if value in wanted_values else 0


def default_filters(profile):
    """Build defaults from the viewer's own profile without assuming old fields exist."""
    interested = (profile or {}).get("Interested in")
    if not interested:
        return {}
    genders = FIELDS["Gender"] if interested == "all" else [interested]
    return {"Gender": genders}


def ranked_search(people, required, wanted, age_range, min_match=1.0,
                  me_id=None, only_interested_in_me=True, viewer_profile=None):
    """Rank only answers present in the supplied data (for discovery: public answers).

    A missing field is not the same as the explicit UNKNOWN answer. Missing values
    are not used to filter or score a profile.
    """
    me = viewer_profile or (people.get(me_id) if me_id is not None else None)
    results = {}

    for id_, data in people.items():
        if id_ == me_id:
            continue

        if me is not None and only_interested_in_me:
            interest_result = is_interested(data, me)
            # If either public answer is unavailable, do not infer or filter.
            if interest_result is False:
                continue

        # Age is used only when it is actually present in the supplied profile.
        # Private/absent ages cannot be used to include or exclude someone.
        if "Age" in data and not age_range[0] <= data["Age"] <= age_range[1]:
            continue

        # Apply a selected filter only when the candidate made that field available.
        if any(
            field in data and data[field] not in values
            for field, values in required.items()
        ):
            continue

        available_wanted = {
            field: values for field, values in wanted.items() if field in data
        }
        if available_wanted:
            matched = sum(
                field_score(data[field], values)
                for field, values in available_wanted.items()
            )
            ratio = matched / len(available_wanted)
            if ratio < min_match:
                continue
            match_percent = round(ratio * 100)
        else:
            # No public answers to score: show no compatibility percentage.
            if min_match > 0:
                continue
            match_percent = None

        results[id_] = {
            **data,
            "Match %": match_percent,
            "By category": category_scores(data, required, wanted),
        }

    return dict(sorted(
        results.items(),
        key=lambda item: (
            item[1]["Match %"] is None,
            -(item[1]["Match %"] or 0),
        ),
    ))


def is_interested(person, other):
    """Return True/False when both relevant answers exist, otherwise None."""
    wanted = person.get("Interested in")
    gender = (other or {}).get("Gender")
    if wanted is None or gender is None:
        return None
    return wanted == "all" or wanted == gender


def category_scores(data, required, wanted):
    """Compatibility per category, using only criteria with available answers."""
    criteria = {**required, **wanted}
    scores = {}
    for category, fields in CATEGORIES.items():
        used = [field for field in fields
                if field in criteria and field in data]
        if used:
            points = sum(
                field_score(data[field], criteria[field]) for field in used
            )
            scores[category] = round(points / len(used) * 100)
    return scores


def public_row(person):
    """Display known profile fields present in the privacy-filtered projection.

    The discovery RPC supplies only fields the profile owner marked public.
    Keep this function restricted to the app's known profile fields so internal
    metadata or unexpected keys are never displayed as profile information.
    """
    row = {
        field: person[field]
        for field in ("Name", *FIELDS)
        if field in person
    }
    row["Match %"] = person.get("Match %")
    categories = person.get("By category", {})
    if categories:
        row["Balanced %"] = round(sum(categories.values()) / len(categories))
    for category, value in categories.items():
        row[f"{category} %"] = value
    return row
