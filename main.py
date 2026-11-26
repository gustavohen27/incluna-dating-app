from random import choice, random
from tipos import FIELDS, REQUIRED_FIELDS, UNKNOWN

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

def search(people, fields=FIELDS, age_range=(18, 100)):
        return ({id_: data for id_, data in people.items()
                 if all(data[field] in value for field, value in fields.items()) and
                 age_range[0] <= data['Age'] <= age_range[1]})


def ranked_search(people, required, wanted, age_range, min_match=1.0, me_id=None):
    me = people.get(me_id) if me_id is not None else None
    results = {}
    for id_, data in people.items():
        if me is not None and (id_ == me_id or not is_mutual(me, data)):
            continue
        # Obrigatórios: se falhar em um, a pessoa é descartada
        if not all(data[field] in values for field, values in required.items()):
            continue
        # Desejáveis: contam só para a porcentagem
        matched = sum(field_score(data[field], values) for field, values in wanted.items())
        ratio = matched / len(wanted) if wanted else 1
        if ratio >= min_match:
            results[id_] = {**data, "Match %": round(ratio * 100)}
    return dict(sorted(results.items(),
                       key=lambda item: item[1]["Match %"], reverse=True))

def is_interested(person, other):
    wanted = person["Interested in"]
    return wanted == "all" or wanted == other["Gender"]

def is_mutual(a, b):
    return is_interested(a, b) and is_interested(b, a)

if __name__ == "__main__":
    test_data1 = generate_people(100)
    test_search1 = search(test_data1)