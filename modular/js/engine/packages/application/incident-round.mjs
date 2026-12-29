import { advanceIncident } from "../domain/incident-lifecycle.mjs";
import { deadlineProjection } from "../domain/difficulty.mjs";
import { playerBalance } from "../domain/player-balance.mjs";
import { requireThat as req } from "../domain/invariants.mjs";
import { beginTacticalRound,tacticalRoundEvent,resolveTacticalPending } from "../domain/tactical.mjs";

// Scenario runner boundary: never finalize before all queued effects resolve.
function settleIncidentRound(rules,review,state,{mode='SINGLE'}={}) {
  const t=state.tactical,sc=t?.scenario;
  req(sc&&t.stage==='ROUND_EVENT_DONE'&&!state.pending,'事件ラウンド未解決');
  if(t.incident?.lastRound===state.round)return structuredClone(state);
  const s=structuredClone(state),u=s.tactical;
  u.incident=advanceIncident(rules,u.incident??{}, {
    round:s.round,level:u.level,
    normalDeadline:deadlineProjection(rules,{...sc.normalDeadlineState,elapsed:s.round}).deadline,
    objectiveAchieved:sc.objective.achievedRound!==null,
    objectiveAccepted:sc.objective.achievedRound===s.round,
    players:s.players,evidenceCount:u.evidenceOwned.length,
    partialEvidenceRequired:playerBalance(review,s.startingPlayers).partialEvidence,
    mode,escapeOffset:u.escapeOffset,absoluteDeadline:u.absoluteEscapeDeadline
  });
  if(u.incident.escape)u.phase='ESCAPE';
  if(u.incident.result)u.stage='FINISHED';
  return s;
}
function runIncidentRoundEvent(rules,review,catalog,state,options={}) {
  const s=tacticalRoundEvent(rules,review,catalog,state,options);
  return s.pending?s:settleIncidentRound(rules,review,s,options);
}
function resumeIncidentEffects(rules,review,catalog,state,options={}) {
  const s=resolveTacticalPending(rules,review,catalog,state,options);
  return !s.pending&&s.tactical.stage==='ROUND_EVENT_DONE'?settleIncidentRound(rules,review,s,options):s;
}
function beginIncidentRound(rules,state,input) {
  req(!state.tactical.incident?.result,'事件終了済み');
  req(state.tactical.stage!=='ROUND_EVENT_DONE'||state.tactical.incident?.lastRound===state.round,'終了境界未処理');
  return beginTacticalRound(rules,state,input);
}

export { settleIncidentRound,runIncidentRoundEvent,resumeIncidentEffects,beginIncidentRound };
