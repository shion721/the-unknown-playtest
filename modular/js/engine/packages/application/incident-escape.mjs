import { active } from "../domain/outcome.mjs";
import { living } from "../domain/combat.mjs";
import { emergencyExitCheck } from "../domain/emergency-exit.mjs";
import { requireThat as req } from "../domain/invariants.mjs";
import { applyTacticalCommand } from "../domain/tactical.mjs";
import { settleIncidentRound } from "./incident-round.mjs";

// Provisional exit location: final room. Keep the location policy explicit.
function emergencyExitAvailable(state,playerId){
  const t=state.tactical,p=state.players.find(x=>x.id===playerId),achieved=t?.scenario?.objective?.achievedRound;
  const boss=t?.combat?.enemies.find(e=>e.kind==='BOSS');
  return Boolean(t?.stage==='INVESTIGATORS'&&!state.pending&&!t.incident?.result&&p&&active(p)&&p.ap>=1&&p.roomId==='R11'&&Number.isInteger(achieved)&&boss&&(!living(boss)||state.round>achieved));
}
function applyIncidentCommand(rules,review,catalog,state,command,options={}){
  req(!state.tactical.incident?.result,'事件終了済み');
  let s;
  if(command.kind==='EMERGENCY_EXIT'){
    req(emergencyExitAvailable(state,command.playerId),'非常出口利用不可');
    req(command.roll===undefined&&command.rolls===undefined,'判定は乱数ポートで決定');
    req(typeof options.random?.uniformInt==='function','乱数ポート');
    s=structuredClone(state);
    const t=s.tactical,p=s.players.find(x=>x.id===command.playerId);
    const roll=options.random.uniformInt(1,20),result=emergencyExitCheck({round:s.round,threat:t.threat,modifier:t.emergencyExitBonus +(!options.legacyRules&&t.combat.enemies.some(e=>living(e)&&!e.suppressed&&e.roomId===p.roomId)?2:0),roll,unlocked:true});
    p.ap--;t.emergencyExitBonus=0;
    if(result.success){p.escaped=true;p.ap=0;}
    t.log.push({kind:'EMERGENCY_EXIT',playerId:p.id,roll,...result});
  }else s=applyTacticalCommand(rules,review,catalog,state,command,options);
  if(!s.pending&&!s.players.some(active)){
    s.tactical.stage='ROUND_EVENT_DONE';
    return settleIncidentRound(rules,review,s,options);
  }
  return s;
}

export { emergencyExitAvailable,applyIncidentCommand };
