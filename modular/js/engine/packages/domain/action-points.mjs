import { int,requireThat as req,uniqueIds,clamp } from "./invariants.mjs";
import { levelSettings } from "./difficulty.mjs";
function apPlan(r,{playerCount,eligibleIds,level,threat}){
  int(playerCount,r.players.min,r.players.max,'開始人数');uniqueIds(eligibleIds,'行動可能探索者ID');req(eligibleIds.length<=playerCount,'行動可能人数');
  int(threat,r.threat.min,r.threat.max,'脅威度');
  const s=levelSettings(r,level),disadvantage=s.disadvantageThreat!==null&&threat>=s.disadvantageThreat;
  const fixed=playerCount===2&&!disadvantage;
  return {playerCount,eligibleIds:[...eligibleIds],disadvantage,fixed,d6Count:fixed?0:disadvantage?s.disadvantageD6:1};
}
function apRoll(r,input,{d6,d20}){
  const plan=apPlan(r,input);
  req(Array.isArray(d6)&&d6.length===plan.d6Count,'D6の個数が不正です');d6.forEach(x=>int(x,1,6,'D6'));int(d20,1,20,'D20');
  // 大きな上位難易度でも Math.min(...array) の引数上限に依存しない。
  const low=d6.reduce((n,x)=>Math.min(n,x),6);
  let base=plan.fixed?r.ap.twoPlayerFixedPool:r.ap.d6Pool[low-1];
  if(plan.playerCount===2&&plan.disadvantage)base=Math.min(base,r.ap.twoPlayerDisadvantageCap);
  const delta=r.ap.d20Delta[d20-1],pool=clamp(base+delta,0,plan.eligibleIds.length);
  return {...plan,base,delta,pool,dice:{d6:[...d6],d20}};
}
function allocateAp(r,input,dice,allocatedIds){
  const result=apRoll(r,input,dice);uniqueIds(allocatedIds,'配分先');
  req(allocatedIds.length<=result.pool&&allocatedIds.every(id=>result.eligibleIds.includes(id)),'運命AP配分が不正です');
  return {roll:result,allocation:result.eligibleIds.map(id=>({id,ap:Math.min(r.ap.personalMax,r.ap.basic+(allocatedIds.includes(id)?1:0))})),discarded:result.pool-allocatedIds.length};
}

export { apPlan,apRoll,allocateAp };
