export type CompatibilityIndicator = { id: string; label: string; detail: string; score: number | null; coverage: string };
type Data = Record<string, unknown>;
const BIG_FIVE=["Big 5 Extraversion","Big 5 Neuroticism","Big 5 Conscientiousness","Big 5 Agreeableness","Big 5 Openness"] as const;
const HABITS=["Gym","Children","Drink","Smoke"] as const;
const LEVELS:Record<string,number>={Low:0,Medium:1,High:2};
function read(data:Data,key:string):string|null { const v=data[key]; if(typeof v!=="string") return null; const s=v.trim(); return !s||s==="Don't know"||s==="Prefer not to say"?null:s; }
function compare(a:Data,b:Data,fields:readonly string[],minimum:number) { let shared=0,matches=0; for(const f of fields){const x=read(a,f),y=read(b,f);if(x===null||y===null)continue;shared++;if(x.toLowerCase()===y.toLowerCase())matches++;} return {score:shared>=minimum?Math.round(matches/shared*100):null,shared}; }
/** Descriptive alignment only; never predicts attraction or relationship success. */
export function calculateCompatibilityIndicators(viewer:Data|null,candidate:Data|null) {
 const unavailable=(id:string,label:string,detail:string,coverage="Dados insuficientes")=>({id,label,detail,score:null,coverage});
 if(!viewer||!candidate)return [
  unavailable("personality","Personalidade","Semelhança descritiva nos cinco traços Big Five autodeclarados"),
  unavailable("lifestyle","Estilo de vida","Convergência nas respostas sobre hábitos"),
  unavailable("goals","Objetivos de conexão","Alinhamento de intenção e tipo de relacionamento"),
  unavailable("values","Interesses e valores","Ainda não há perguntas estruturadas suficientes","Em preparação"),
 ];
 const personality=BIG_FIVE.flatMap(f=>{const a=read(viewer,f),b=read(candidate,f);return a&&b&&a in LEVELS&&b in LEVELS?[100-Math.abs(LEVELS[a]-LEVELS[b])/2*100]:[];});
 const habits=compare(viewer,candidate,HABITS,2);
 const goals:boolean[]=[];
 const ai=read(viewer,"Looking for"),bi=read(candidate,"Looking for");
 if(ai&&bi){goals.push(ai.toLowerCase()===bi.toLowerCase());}
 const at=read(viewer,"Relationship type"),bt=read(candidate,"Relationship type");
 if(at&&bt)goals.push(at.toLowerCase()===bt.toLowerCase());
 return [
  {id:"personality",label:"Personalidade",detail:"Semelhança descritiva Big Five; não prevê sucesso de relacionamento",score:personality.length>=3?Math.round(personality.reduce((s,n)=>s+n,0)/personality.length):null,coverage:personality.length+"/5 traços compartilhados"},
  {id:"lifestyle",label:"Estilo de vida",detail:"Respostas iguais sobre hábitos; diferenças não são tratadas como defeitos",score:habits.score,coverage:habits.shared+"/4 hábitos comparáveis"},
  {id:"goals",label:"Objetivos de conexão",detail:"Convergência de intenção e tipo de relacionamento informado",score:goals.length?Math.round(goals.filter(Boolean).length/goals.length*100):null,coverage:goals.length+"/2 respostas comparáveis"},
  unavailable("values","Interesses e valores","Ainda não há perguntas estruturadas suficientes","Em preparação"),
 ];
}


export type RecommendationCandidate<T extends { profile_id: number; public_data: Data }> = {
  profile: T;
  indicators: CompatibilityIndicator[];
  comparableCategories: number;
  sharedCoverage: number;
};

/**
 * Orders eligible discovery candidates using only sufficiently comparable,
 * publicly shared compatibility categories. No overall score is created or exposed.
 */
export function rankRecommendationCandidates<T extends { profile_id: number; public_data: Data }>(
  viewer: Data | null,
  candidates: T[],
): RecommendationCandidate<T>[] {
  return candidates
    .map((profile) => {
      const indicators = calculateCompatibilityIndicators(viewer, profile.public_data)
        .filter((indicator) => indicator.score !== null);
      const comparableCategories = indicators.length;
      const strongestIndicator = indicators.reduce((highest, indicator) => Math.max(highest, indicator.score ?? 0), -1);
      const sharedCoverage = indicators.reduce((sum, indicator) => {
        const match = indicator.coverage.match(/^(\d+)\//);
        return sum + (match ? Number(match[1]) : 0);
      }, 0);
      return { profile, indicators, comparableCategories, sharedCoverage, strongestIndicator };
    })
    .filter((candidate) => candidate.comparableCategories > 0)
    .sort((a, b) =>
      b.comparableCategories - a.comparableCategories
      || b.strongestIndicator - a.strongestIndicator
      || b.sharedCoverage - a.sharedCoverage
      || a.profile.profile_id - b.profile.profile_id
    )
    .map(({ strongestIndicator: _strongestIndicator, ...candidate }) => candidate);
}
