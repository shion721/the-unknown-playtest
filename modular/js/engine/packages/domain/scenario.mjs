// Internal scenario component. Only scenarioPublicProjection is safe for players.
import { requireThat as req,int } from "./invariants.mjs";
import { effectiveDifficulty,levelSettings,deadlineProjection,updateDeadline } from "./difficulty.mjs";
const SCENARIO_TYPES=Object.freeze(['SETTING','INCIDENT','SITUATION','MASTERMIND','MYTHOS','OBJECTIVE']);
const PUBLIC_TYPES=SCENARIO_TYPES.slice(0,3);
const get=(catalog,id)=>{const c=catalog.cards.find(c=>c.id===id);req(c,'シナリオカード不明');return c};
function scenarioPools(catalog){
  return Object.fromEntries(SCENARIO_TYPES.map(type=>{
    const ids=catalog.cards.filter(c=>c.type===type).map(c=>c.id);req(ids.length>0,'シナリオ分類不足');return [type,ids]
  }))
}
function drawScenario(rules,catalog,baseLevel,random,selection){
  int(baseLevel,1,5,'基本難易度');const pools=scenarioPools(catalog),cards={};
  if(selection!==undefined)req(selection&&Object.keys(selection).length===SCENARIO_TYPES.length,'固定抽選は全6分類が必要');
  for(const type of SCENARIO_TYPES){
    const ids=pools[type];
    const id=selection===undefined?(req(typeof random?.uniformInt==='function','シナリオ乱数ポート'),ids[int(random.uniformInt(0,ids.length-1),0,ids.length-1,'シナリオ抽選')]):selection[type];
    req(ids.includes(id),'シナリオ分類の不一致: '+type);cards[type]=id
  }
  const modifiers=[],setupEffects=[];
  for(const type of SCENARIO_TYPES){
    const c=get(catalog,cards[type]),visible=PUBLIC_TYPES.includes(type);
    c.effects.forEach((e,i)=>{
      if(e.type==='ADJUST_DIFFICULTY'){
        req(visible?e.timing==='ON_SETUP_REVEAL':['ON_DRAW_PENDING','ON_REVEAL'].includes(e.timing),'難易度効果の公開時点');
        modifiers.push({id:c.id+'-'+i,cardId:c.id,delta:e.amount,status:visible?'ACTIVE':'PENDING'})
      }else if(visible&&e.timing==='ON_SETUP_REVEAL')setupEffects.push({cardId:c.id,effect:e})
    })
  }
  const setupLevel=effectiveDifficulty(baseLevel,modifiers);
  return {cards,baseLevel,setupLevel,modifiers,revealed:[...PUBLIC_TYPES],hints:[],setupEffects,
    revealTarget:levelSettings(rules,setupLevel).revealTarget,normalDeadlineState:{level:setupLevel,phase:'NORMAL',elapsed:0},observedRound:0,firstObservationDisadvantage:get(catalog,cards.SITUATION).effects.some(e=>e.type==='FIRST_OBSERVATION_DISADVANTAGE'),
    finalNegotiation:0,objective:{progress:0,contributors:[],achievedRound:null},revealRewardApplied:false
  }
}
// Mutates enclosing cloned tactical state only. All new modifiers are activated in one batch.
function revealScenario(rules,catalog,s,marks){
  const sc=s.tactical.scenario;req(sc,'シナリオ未設定');const revealed=[],effects=[],hintCards=[];
  for(const mark of marks){
    if(mark==='HINT1'||mark==='HINT2'){
      const n=mark==='HINT1'?0:1;if(sc.hints.length<=n){req(sc.hints.length===n,'ヒントの順序');sc.hints.push(get(catalog,sc.cards.OBJECTIVE).hints[n]);hintCards.push(mark)}
      continue
    }
    req(['MASTERMIND','MYTHOS','OBJECTIVE'].includes(mark),'公開分類');
    if(sc.revealed.includes(mark))continue;
    const c=get(catalog,sc.cards[mark]);sc.revealed.push(mark);revealed.push({type:mark,id:c.id});
    sc.modifiers.filter(m=>m.cardId===c.id).forEach(m=>m.status='ACTIVE');
    for(const effect of c.effects.filter(e=>e.timing==='ON_REVEAL'&&e.type!=='ADJUST_DIFFICULTY'))effects.push({cardId:c.id,effect});
  }
  const oldLevel=s.tactical.level,newLevel=effectiveDifficulty(sc.baseLevel,sc.modifiers);
  const elapsed=s.tactical.stage==='ROUND_EVENT_DONE'?s.round:Math.max(0,s.round-1);
  sc.normalDeadlineState=updateDeadline(rules,{...sc.normalDeadlineState,elapsed},newLevel);
  s.tactical.level=newLevel;
  return {revealed,hintCards,effects,oldLevel,newLevel,objectiveNewlyRevealed:revealed.some(x=>x.type==='OBJECTIVE')};
}
function scenarioBoss(catalog,sc,random){
  req(sc.revealed.includes('MYTHOS'),'神話存在未公開');
  const effects=get(catalog,sc.cards.MYTHOS).effects.filter(e=>e.timing==='ON_FINAL_ROOM');
  req(effects.length===1,'強敵出現定義');const e=effects[0];
  if(e.type==='SPAWN_SPECIFIC_BOSS')return e.bossId;
  req(e.type==='SPAWN_BOSS_CHOICE','強敵型');req(typeof random?.uniformInt==='function','強敵抽選ポート');
  return e.bossIds[int(random.uniformInt(1,6),1,6,'強敵出現D6')<=3?0:1]
}
function scenarioSituation(catalog,sc){return get(catalog,sc.cards.SITUATION).effects}
function scenarioObjective(catalog,sc){req(sc.revealed.includes('OBJECTIVE'),'目的未公開');return get(catalog,sc.cards.OBJECTIVE)}
function scenarioPublicProjection(rules,catalog,s){
  const sc=s.tactical.scenario;
  const elapsed=s.tactical.stage==='ROUND_EVENT_DONE'?s.round:Math.max(0,s.round-1);
  return {baseLevel:sc.baseLevel,setupLevel:sc.setupLevel,currentLevel:s.tactical.level,
    revealTarget:sc.revealTarget,requiredEvidence:sc.requiredEvidence,objectiveDeadline:deadlineProjection(rules,{...sc.normalDeadlineState,elapsed}).deadline,
    cards:sc.revealed.map(type=>{const c=get(catalog,sc.cards[type]);return {type,id:c.id,title:c.title,flavorText:c.flavorText??'',rulesText:c.rulesText,...(type==='OBJECTIVE'?{skills:[...c.skills]}:{})}}),
    hints:[...sc.hints],modifiers:sc.modifiers.filter(m=>m.status==='ACTIVE').map(({id,cardId,delta})=>({id,cardId,delta})),
    objective:sc.revealed.includes('OBJECTIVE')?structuredClone(sc.objective):null,finalNegotiation:sc.finalNegotiation};
}

export { SCENARIO_TYPES,scenarioPools,drawScenario,revealScenario,scenarioBoss,scenarioSituation,scenarioObjective,scenarioPublicProjection };
