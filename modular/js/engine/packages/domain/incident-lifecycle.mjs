import { deadlineProjection } from "./difficulty.mjs";
import { active,finalizedOutcome } from "./outcome.mjs";
import { int,requireThat as req } from "./invariants.mjs";

// Called at a fully resolved round boundary, never while effects are pending.
function advanceIncident(rules,state,{round,level,normalDeadline,objectiveAchieved,objectiveAccepted=false,players,evidenceCount,partialEvidenceRequired,mode,escapeOffset=0,absoluteDeadline=null}) {
  if(state.result)return structuredClone(state);
  int(round,1,Number.MAX_SAFE_INTEGER,'経過ラウンド');
  int(normalDeadline,0,Number.MAX_SAFE_INTEGER,'目的期限');
  req(typeof objectiveAchieved==='boolean','目的達成状態');
  req(round>(state.lastRound??0),'終了境界の重複');
  const next={...structuredClone(state),lastRound:round};
  if(!next.escape){
    if(objectiveAchieved&&(objectiveAccepted||round<=normalDeadline))next.escape={start:round,level,objectiveAchievedInTime:true};
    else if(round>=normalDeadline)next.escape={start:round,level,objectiveAchievedInTime:false};
  }
  const deadline=next.escape?deadlineProjection(rules,{level,phase:'ESCAPE',elapsed:round,escapeStart:next.escape.start,escapeStartLevel:next.escape.level,offset:escapeOffset,absoluteDeadline}).deadline:null;
  next.escapeDeadline=deadline;
  const finalized=!players.some(active)||(deadline!==null&&round>=deadline);
  next.result=finalizedOutcome({players,objectiveAchievedInTime:next.escape?.objectiveAchievedInTime??false,finalized,evidenceCount,partialEvidenceRequired,mode});
  return next;
}

export { advanceIncident };
