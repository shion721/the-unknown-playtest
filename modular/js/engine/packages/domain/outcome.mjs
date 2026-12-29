import { int,uniqueIds,requireThat as req } from "./invariants.mjs";
function validateRoster(players){req(Array.isArray(players)&&players.length>=2&&players.length<=4,'探索者人数');uniqueIds(players.map(p=>p.id));for(const p of players){int(p.hp,0,Number.MAX_SAFE_INTEGER,'HP');int(p.san,0,Number.MAX_SAFE_INTEGER,'SAN');req(typeof p.escaped==='boolean','脱出状態')}}
const active=p=>p.hp>0&&p.san>0&&!p.escaped;
function objectiveCriteria({players,contributorIds,progress,requiredProgress}){
  validateRoster(players);uniqueIds(contributorIds,'貢献者ID');req(contributorIds.every(id=>players.some(p=>p.id===id)),'不明な貢献者');int(progress,0,Number.MAX_SAFE_INTEGER,'目的進捗');int(requiredProgress,1,Number.MAX_SAFE_INTEGER,'必要進捗');
  const requiredIds=players.filter(active).map(p=>p.id),missing=requiredIds.filter(id=>!contributorIds.includes(id));
  return {requiredIds,missing,progressMet:progress>=requiredProgress,criteriaMet:progress>=requiredProgress&&missing.length===0};
}
// これだけで事件を終わらせない。終了判定と部分勝利条件は未確定。
function completeVictory({players,objectiveAchievedInTime}){
  validateRoster(players);req(typeof objectiveAchievedInTime==='boolean','目的達成状態');
  return objectiveAchievedInTime&&players.every(p=>p.escaped);
}
function lossCandidates({players,mode,finalized}){
  validateRoster(players);req(['SINGLE','CAMPAIGN'].includes(mode)&&typeof finalized==='boolean','事件状態');
  return mode==='CAMPAIGN'&&finalized?players.filter(p=>!p.escaped).map(p=>p.id):[];
}

// Review policy: caller supplies the provisional partial-victory threshold.
// No result is emitted until the authoritative game runner signals finalization.
function finalizedOutcome({players,objectiveAchievedInTime,finalized,evidenceCount,partialEvidenceRequired,mode}){
  validateRoster(players);req(typeof finalized==='boolean','終了状態');
  req(typeof objectiveAchievedInTime==='boolean','目的達成状態');
  int(evidenceCount,0,Number.MAX_SAFE_INTEGER,'証拠数');
  int(partialEvidenceRequired,1,Number.MAX_SAFE_INTEGER,'部分勝利必要証拠数');
  req(['SINGLE','CAMPAIGN'].includes(mode),'事件モード');
  if(!finalized)return null;
  const survivedIds=players.filter(p=>p.escaped).map(p=>p.id);
  const outcome=completeVictory({players,objectiveAchievedInTime})?'COMPLETE_VICTORY':survivedIds.length>0&&evidenceCount>=partialEvidenceRequired?'PARTIAL_VICTORY':'DEFEAT';
  return {outcome,points:{COMPLETE_VICTORY:5,PARTIAL_VICTORY:1,DEFEAT:0}[outcome],survivedIds,lostIds:lossCandidates({players,mode,finalized})};
}

export { active,objectiveCriteria,completeVictory,lossCandidates,finalizedOutcome };
