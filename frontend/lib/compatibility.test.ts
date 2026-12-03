import assert from "node:assert/strict";
import test from "node:test";
import { calculateCompatibilityIndicators } from "./compatibility.ts";
const get=(items:ReturnType<typeof calculateCompatibilityIndicators>,id:string)=>items.find(x=>x.id===id)!;
test("missing profiles never produce percentages",()=>assert.equal(calculateCompatibilityIndicators(null,{}).every(x=>x.score===null),true));
test("Big Five requires three shared traits",()=>{const a={"Big 5 Extraversion":"High","Big 5 Openness":"Low"},b={"Big 5 Extraversion":"High","Big 5 Openness":"High"};assert.equal(get(calculateCompatibilityIndicators(a,b),"personality").score,null);assert.equal(get(calculateCompatibilityIndicators({...a,"Big 5 Agreeableness":"Medium"},{...b,"Big 5 Agreeableness":"Medium"}),"personality").score,67);});
test("missing and private fields are unknown",()=>{const r=calculateCompatibilityIndicators({Gym:"sometimes",Drink:"socially","Big 5 Openness":"High"},{"Big 5 Openness":"High"});assert.equal(get(r,"lifestyle").score,null);assert.equal(get(r,"personality").score,null);});
test("habits compare only shared answers",()=>{const r=calculateCompatibilityIndicators({Gym:"sometimes",Drink:"socially",Smoke:"never"},{Gym:"sometimes",Drink:"never",Smoke:"never"});assert.equal(get(r,"lifestyle").score,67);});
test("goals compare only explicit shared answers",()=>{const r=calculateCompatibilityIndicators({"Looking for":"friendship","Relationship type":"monogamous"},{"Looking for":"mutual connection","Relationship type":"monogamous"});assert.equal(get(r,"goals").score,50); const partial=calculateCompatibilityIndicators({"Looking for":"friendship"},{"Looking for":"friendship"}); assert.equal(get(partial,"goals").score,100);});
test("no overall match score is produced",()=>{const r=calculateCompatibilityIndicators({Gym:"sometimes",Drink:"socially"},{Gym:"sometimes",Drink:"socially"});assert.equal(r.some(x=>x.id==="overall"),false);});


import { rankRecommendationCandidates } from "./compatibility.ts";

test("recommendations exclude candidates without comparable categories", () => {
  const ranked = rankRecommendationCandidates(
    { "Big 5 Extraversion": "High", "Big 5 Openness": "High", "Big 5 Agreeableness": "Medium", Gym: "often", Drink: "never" },
    [
      { profile_id: 1, public_data: { Name: "Sem dados" } },
      { profile_id: 2, public_data: { "Big 5 Extraversion": "High", "Big 5 Openness": "High", "Big 5 Agreeableness": "Medium", Gym: "often", Drink: "never" } },
    ],
  );
  assert.deepEqual(ranked.map((item) => item.profile.profile_id), [2]);
  assert.equal(ranked[0].comparableCategories, 2);
  assert.equal(ranked[0].indicators.every((item) => item.score !== null), true);
});

test("recommendations prioritize category breadth, then strongest alignment and shared coverage", () => {
  const viewer = {
    "Big 5 Extraversion": "High",
    "Big 5 Openness": "High",
    "Big 5 Agreeableness": "Medium",
    "Big 5 Neuroticism": "Low",
    Gym: "often",
    Drink: "never",
  };
  const ranked = rankRecommendationCandidates(viewer, [
    { profile_id: 3, public_data: { "Big 5 Extraversion": "Low", "Big 5 Openness": "Low", "Big 5 Agreeableness": "Low" } },
    { profile_id: 2, public_data: { "Big 5 Extraversion": "High", "Big 5 Openness": "High", "Big 5 Agreeableness": "Medium", Gym: "often", Drink: "never" } },
    { profile_id: 1, public_data: { "Big 5 Extraversion": "High", "Big 5 Openness": "High", "Big 5 Agreeableness": "Medium" } },
    { profile_id: 4, public_data: { "Big 5 Extraversion": "High", "Big 5 Openness": "High", "Big 5 Agreeableness": "Medium", "Big 5 Neuroticism": "Low" } },
  ]);
  assert.deepEqual(ranked.map((item) => item.profile.profile_id), [2, 4, 1, 3]);
  assert.equal("overall" in ranked[0], false);
});


const account109 = {
  "Big 5 Extraversion": "Low", "Big 5 Neuroticism": "Low",
  "Big 5 Conscientiousness": "Low", "Big 5 Agreeableness": "Low",
  "Big 5 Openness": "Medium", Gym: "almost never", Children: "I'd like to have",
  Drink: "sober", Smoke: "sometimes", "Looking for": "life partner",
  "Relationship type": "polygamous",
};
const account112 = {
  "Big 5 Extraversion": "Medium", "Big 5 Neuroticism": "High",
  "Big 5 Conscientiousness": "Low", "Big 5 Agreeableness": "Low",
  "Big 5 Openness": "Low", Gym: "sometimes", Children: "I have no kids",
  Drink: "sober", Smoke: "often", "Looking for": "marriage",
  "Relationship type": "monogamous",
};
const account114 = {
  "Big 5 Extraversion": "Medium", "Big 5 Neuroticism": "High",
  "Big 5 Conscientiousness": "Low", "Big 5 Agreeableness": "High",
  "Big 5 Openness": "High", Gym: "almost never", Children: "I'd like to have",
  Drink: "often", "Looking for": "mutual connection",
  "Relationship type": "open-relationship",
};

test("real test accounts 112 and 114 produce the expected descriptive indicators", () => {
  const result = calculateCompatibilityIndicators(account112, account114);
  assert.equal(get(result, "personality").score, 60);
  assert.equal(get(result, "personality").coverage, "5/5 traços compartilhados");
  assert.equal(get(result, "lifestyle").score, 0);
  assert.equal(get(result, "lifestyle").coverage, "3/4 hábitos comparáveis");
  assert.equal(get(result, "goals").score, 0);
  assert.equal(get(result, "goals").coverage, "2/2 respostas comparáveis");
});

test("real test accounts 114 and 109 produce the expected descriptive indicators", () => {
  const result = calculateCompatibilityIndicators(account114, account109);
  assert.equal(get(result, "personality").score, 60);
  assert.equal(get(result, "lifestyle").score, 67);
  assert.equal(get(result, "lifestyle").coverage, "3/4 hábitos comparáveis");
  assert.equal(get(result, "goals").score, 0);
});

test("real test accounts 112 and 109 produce the expected descriptive indicators", () => {
  const result = calculateCompatibilityIndicators(account112, account109);
  assert.equal(get(result, "personality").score, 70);
  assert.equal(get(result, "lifestyle").score, 25);
  assert.equal(get(result, "lifestyle").coverage, "4/4 hábitos comparáveis");
  assert.equal(get(result, "goals").score, 0);
});
