from random import choice
from tipos import FIELDS
import json
from pathlib import Path

FILE = Path("people.json")
LIKES_FILE = Path("likes.json")

def load_likes():
    if LIKES_FILE.exists():
        return json.loads(LIKES_FILE.read_text(encoding="utf-8"))
    return {}

def like(me_id, other_id):
    likes = load_likes()
    mine = likes.setdefault(str(me_id), [])
    if str(other_id) not in mine:
        mine.append(str(other_id))
    LIKES_FILE.write_text(json.dumps(likes, ensure_ascii=False, indent=2),
                          encoding="utf-8")
    # True = a outra pessoa já tinha curtido de volta
    return str(me_id) in likes.get(str(other_id), [])

def get_matches(me_id):
    likes = load_likes()
    mine = likes.get(str(me_id), [])
    return [other for other in mine if str(me_id) in likes.get(other, [])]

def generate_people(how_many):
    return {i: {name: choice(values) for name, values in FIELDS.items()}
            for i in range(how_many)}

def search(people, fields=FIELDS, age_range=(18, 100)):
        return ({id_: data for id_, data in people.items()
                 if all(data[field] in value for field, value in fields.items()) and
                 age_range[0] <= data['Age'] <= age_range[1]})

def load_registered():
    if FILE.exists():
        return json.loads(FILE.read_text(encoding="utf-8"))
    return {}

def save_person(person):
    people = load_registered()
    new_id = str(max(map(int, people), default=-1) + 1)
    people[new_id] = person
    FILE.write_text(json.dumps(people, ensure_ascii=False, indent=2),
                    encoding="utf-8")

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
        matched = sum(data[field] in values for field, values in wanted.items())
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