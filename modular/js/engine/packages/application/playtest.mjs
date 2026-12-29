import { seededRandom } from "./simulation-input.mjs";
import { shuffleIds,roomDeckIds } from "../domain/room-map.mjs";
import { createExplorationState,itemIds } from "../domain/exploration.mjs";
import { createScenarioTacticalState,tacticalPublicProjection,startTacticalEnemyPhase,stepTacticalEnemy } from "../domain/tactical.mjs";
import { beginIncidentRound,runIncidentRoundEvent,resumeIncidentEffects } from "./incident-round.mjs";
import { applyIncidentCommand,emergencyExitAvailable } from "./incident-escape.mjs";
import { apPlan,apRoll } from "../domain/action-points.mjs";
import { active } from "../domain/outcome.mjs";
function createPlaytest(rules,review,catalog,{seed,playerCount=2,baseDifficulty=3,rosterIds,legacyRules=false,decisions={}}){
 if(![2,3,4].includes(playerCount)||![1,2,3,4,5].includes(baseDifficulty))throw Error('人数または難易度が不正');
 const rolls=[],random0=seededRandom(seed),random={uniformInt(a,b){const value=random0.uniformInt(a,b);rolls.push({a,b,value});return value}},shuffle=ids=>shuffleIds(ids,random);
 const options={random,legacyRules,decisions:{shadowSan:()=>false,discardItem:ids=>ids.at(-1),closeExit:ids=>ids[0],healStat:()=> 'SAN',useSanWard:()=>true,...decisions}};
 const liveDecisions=options.decisions;options.decisions={shadowSan:()=>false,discardItem:ids=>ids.at(-1),closeExit:ids=>ids[0],healStat:()=> 'SAN',useSanWard:()=>true};
 const roles=shuffle(catalog.cards.filter(c=>c.type==='INVESTIGATOR').map(c=>c.id)),items=shuffle(itemIds(catalog));
 if(rosterIds&&(!Array.isArray(rosterIds)||rosterIds.length!==playerCount||new Set(rosterIds).size!==playerCount||rosterIds.some(id=>!roles.includes(id))))throw Error('探索者選択が不正');
 let s=createScenarioTacticalState(rules,review,catalog,createExplorationState(catalog,{roster:(rosterIds??roles.slice(0,playerCount)).map((definitionId,i)=>({id:'p'+i,definitionId,itemIds:items.slice(i*2,i*2+2)})),roomOrder:shuffle(roomDeckIds(catalog)),itemOrder:items.slice(playerCount*2)}),{baseLevel:baseDifficulty,...options});
 options.decisions=liveDecisions;
 const actions=[];let allocation=null;
 const view=()=>({...tacticalPublicProjection(rules,catalog,s),result:s.tactical.incident?.result??null,allocation,emergencyExitBonus:s.tactical.emergencyExitBonus,exitIds:s.players.filter(p=>emergencyExitAvailable(s,p.id)).map(p=>p.id),log:s.tactical.log.slice(-40)});
 function advance(){for(let i=0;i<100;i++){
  if(s.tactical.incident?.result)return;
  if(s.pending?.kind==='EXTERNAL'){s=resumeIncidentEffects(rules,review,catalog,s,options);continue;}
  if(['READY','ROUND_EVENT_DONE'].includes(s.tactical.stage)){
   if(!allocation){const input={playerCount,eligibleIds:s.players.filter(active).map(p=>p.id),level:s.tactical.level,threat:s.tactical.threat};const dice={d6:Array.from({length:apPlan(rules,input).d6Count},()=>random.uniformInt(1,6)),d20:random.uniformInt(1,20)};allocation={dice,...apRoll(rules,input,dice)};}return;
  }
  if(s.tactical.stage==='INVESTIGATORS')return;
  if(s.tactical.stage==='ENEMIES')s=stepTacticalEnemy(rules,review,catalog,s,options);
  else if(s.tactical.stage==='ROUND_EVENT')s=runIncidentRoundEvent(rules,review,catalog,s,options);
  else throw Error('unknown stage');
 }throw Error('phase limit');}
 advance();
 return {view,act(cmd){if(s.tactical.incident?.result)throw Error('終了済み');if(allocation){if(cmd.kind!=='ALLOCATE')throw Error('AP配分が必要');s=beginIncidentRound(rules,s,{dice:allocation.dice,allocatedIds:cmd.ids});allocation=null;}else if(cmd.kind==='END_ROUND'){if(s.pending)throw Error('未解決効果あり');s=startTacticalEnemyPhase(s);}else{s=applyIncidentCommand(rules,review,catalog,s,cmd,options);}actions.push(structuredClone(cmd));advance();return view();},exportLog(){return {version:legacyRules?'0.1.9-alpha-dev':'0.1.11-alpha-dev',seed,playerCount,baseDifficulty,rosterIds,legacyRules,actions:structuredClone(actions),rolls:structuredClone(rolls),history:s.history,events:s.tactical.log,result:s.tactical.incident?.result??null};}};
}

// Replay from the same seed when a synchronous decision interrupts a command.
// Never commit partial state or consume additional random draws on retry.
function createInteractivePlaytest(rules,review,catalog,config){
 const commands=[],answers=[];let game,waiting=null,stable=null;
 const specs={...(config.manualRolls?{rollGate:detail=>({...detail,choices:[true]}),revealCard:detail=>({...detail,choices:[true]})}:{}),shadowSan:(playerId,enemyId,damage)=>({playerId,enemyId,damage,choices:[false,true]}),discardItem:choices=>({choices}),closeExit:choices=>({choices}),healStat:choices=>({choices}),useSanWard:(playerId,amount)=>({playerId,amount,choices:[false,true]})};
 function replay(){let cursor=0;waiting=null;const decisions=Object.fromEntries(Object.entries(specs).map(([kind,spec])=>[kind,(...args)=>{const detail={kind,...spec(...args)};if(cursor<answers.length){const a=answers[cursor++];if(a.kind!==kind||!detail.choices.includes(a.value))throw Error('選択履歴不一致');return a.value;}throw {decision:detail};}]));
 try{game=createPlaytest(rules,review,catalog,{...config,decisions});stable=game.view();for(const cmd of commands){game.act(cmd);stable=game.view();}}catch(e){if(!e.decision)throw e;waiting=e.decision;}
 }
 replay();return {view(){return {...stable,decision:waiting}},act(cmd){if(waiting){if(cmd.kind!=='DECIDE'||!waiting.choices.includes(cmd.value))throw Error('選択が必要');answers.push({kind:waiting.kind,value:cmd.value});}else{if(cmd.kind==='DECIDE')throw Error('選択なし');commands.push(structuredClone(cmd));}try{replay()}catch(e){if(cmd.kind==='DECIDE')answers.pop();else commands.pop();replay();throw e;}return this.view();},exportLog(){return {...game?.exportLog(),version:config.legacyRules?'0.1.9-alpha-dev':'0.1.10-alpha-dev',commands:structuredClone(commands),decisions:structuredClone(answers),pendingDecision:waiting}}};
}

export { createPlaytest,createInteractivePlaytest };
