// Tactical integration trial. Not the complete Game aggregate or network/API authority.
import { requireThat as req,int,clamp } from "./invariants.mjs";
import { active,objectiveCriteria } from "./outcome.mjs";
import { checkSkill } from "./investigators.mjs";
import { applyExplorationCommand,beginExplorationRound,explorationPublicProjection,loss,heal } from "./exploration.mjs";
import { exactPermutation,shuffleIds,farthestRoom } from "./room-map.mjs";
import { selectTarget } from "./target-selection.mjs";
import { levelSettings,deadlineProjection } from "./difficulty.mjs";
import { drawScenario,revealScenario,scenarioBoss,scenarioSituation,scenarioObjective,scenarioPublicProjection } from "./scenario.mjs";
import { evidenceMilestones,playerBalance } from "./player-balance.mjs";
import { classifyEvent,evidenceExtraEvent } from "./events.mjs";
import { createCombat,normalEnemyIds,living,spawnEnemy,combatAction,enemyTurn,enemyPhaseOrder,enemyProfile,markBossObjective } from "./combat.mjs";
function card(catalog,id){const c=catalog.cards.find(x=>x.id===id);req(c,'カード不明: '+id);return c}
function person(s,id){const p=s.players.find(x=>x.id===id);req(p,'探索者ID');return p}
function choose(candidates,fn,label){req(candidates.length>0,label+'候補なし');if(candidates.length===1)return candidates[0];req(typeof fn==='function',label+'選択が必要');const id=fn([...candidates]);req(candidates.includes(id),label+'不正');return id}
function pile(ids,order,random,label){return {deck:order===undefined?shuffleIds(ids,random):exactPermutation(order,ids,label),discard:[]}}
function draw(p,random,recycle=true){if(!p.deck.length&&recycle&&p.discard.length){p.deck=shuffleIds(p.discard,random);p.discard=[]}return p.deck.shift()??null}
const ids=(catalog,type)=>catalog.cards.filter(c=>c.type===type).map(c=>c.id);
const catIds=(catalog,type,category)=>catalog.cards.filter(c=>c.type===type&&c.category===category).map(c=>c.id);
function createTacticalState(rules,catalog,exploration,{level=3,threat=levelSettings(rules,level).initialThreat,phase='NORMAL',preparation=2,orders={},random,bossId=null}={}){
  req(exploration.round===0&&exploration.pending===null,'探索開始前の状態');int(level,1,Number.MAX_SAFE_INTEGER,'現在難易度');int(threat,0,6,'脅威');int(preparation,0,3,'準備');req(['NORMAL','ESCAPE'].includes(phase),'事件フェーズ');
  if(bossId!==null)req(card(catalog,bossId).type==='BOSS','強敵ID');
  const s=structuredClone(exploration),eventPiles={};
  for(const kind of ['NORMAL','ESCAPE']){
    eventPiles[kind]={};
    for(const category of rules.event.categories){
      const allowed=catIds(catalog,kind==='NORMAL'?'NORMAL_EVENT':'ESCAPE_EVENT',category);req(allowed.length,'分類カード不足');
      eventPiles[kind][category]=pile(allowed,orders.events?.[kind]?.[category],random,kind+' '+category);
    }
  }
  s.tactical={status:'TACTICAL_TRIAL',level,threat,phase,preparation,stage:'READY',combat:createCombat(catalog,orders.normalEnemies??shuffleIds(normalEnemyIds(catalog),random)),eventPiles,madness:pile(ids(catalog,'MADNESS'),orders.madness,random,'狂気'),evidence:pile(ids(catalog,'EVIDENCE'),orders.evidence,random,'証拠'),evidenceOwned:[],milestones:[],support:{DECIPHERING_ASSIST:0,KNOWN_ROUTE:0},blackoutUntilRound:0,escapeOffset:0,emergencyExitBonus:0,absoluteEscapeDeadline:null,bossId,extraEventUsed:false,deferred:[],firstThreatSpawned:false,initialThreatPending:threat>=2,enemyQueue:[],log:[]};
  for(const p of s.players){p.heldMadness=[];p.aided=false;p.nextApLoss=0;p.freeMove=0;p.defenseShield=0}
  return s
}
// Scenario-enabled entry point. Prior component fixtures continue using createTacticalState.
function createScenarioTacticalState(rules,review,catalog,exploration,{baseLevel=3,selection,preparation=2,orders={},random,decisions}={}){
  const scenario=drawScenario(rules,catalog,baseLevel,random,selection);
  const s=createTacticalState(rules,catalog,exploration,{level:scenario.setupLevel,preparation,orders,random});
  scenario.requiredEvidence=playerBalance(review,s.startingPlayers).reveal;
  scenario.objective.requiredProgress=playerBalance(review,s.startingPlayers).objectiveProgress;
  s.tactical.scenario=scenario;
  const tasks=scenario.setupEffects.map(e=>({kind:'SCENARIO_EFFECT',...e}));
  scenario.setupEffects=[];
  schedule(s,tasks);
  return s.pending?resolveTasks(rules,review,catalog,s,{random,decisions}):s
}
function log(s,record){s.tactical.log.push({round:s.round,...record})}
function consumeMadness(s,p,id){const idx=p.heldMadness.indexOf(id);if(idx<0)return false;p.heldMadness.splice(idx,1);s.tactical.madness.discard.push(id);return true}
function statLoss(review,s,p,stat,amount,options,tasks){
  if(p.escaped)return;
  if(stat==='SAN'&&amount>0&&p.items.includes('P07')&&options.decisions?.useSanWard?.(p.id,amount)===true){
    p.items=p.items.filter(id=>id!=='P07');s.discardedItems.push('P07');amount=Math.max(0,amount-2);log(s,{kind:'WARD',playerId:p.id})
  }
  const key=stat==='HP'?'hp':'san',before=p[key];
  tasks.push(...loss(review,p,stat,amount));log(s,{kind:'STAT_LOSS',playerId:p.id,stat,from:before,to:p[key]})
}
function conditionDisadvantage(p,skill){return ['筋力','戦闘','隠密'].includes(skill)?p.hp*2<p.maxHp:['観察','推理','神話','精神','交渉','医学'].includes(skill)&&p.san*2<p.maxSan;}
function skillPlan(s,p,skill,extra={}){
  let advantage=Boolean(extra.advantage),disadvantage=Boolean(extra.disadvantage||(!extra.legacyRules&&conditionDisadvantage(p,skill))),afterSan=0;
  if(p.aided){p.aided=false;if(!consumeMadness(s,p,'F03'))advantage=true}
  if(skill==='観察'){
    if(consumeMadness(s,p,'F01'))disadvantage=true;
    const sc=s.tactical.scenario;
    if(sc?.firstObservationDisadvantage&&sc.observedRound!==s.round){sc.observedRound=s.round;if(!p.items.includes('P04'))disadvantage=true}

    if(s.tactical.blackoutUntilRound>=s.round&&!p.items.includes('P04'))disadvantage=true;
  }
  if(skill==='交渉'&&p.roomId==='R11'&&s.tactical.scenario?.finalNegotiation>0){s.tactical.scenario.finalNegotiation--;advantage=true}
  if(consumeMadness(s,p,'F04')){advantage=true;afterSan=1}
  return {advantage,disadvantage,afterSan}
}
function rand(options,min,max){req(typeof options.random?.uniformInt==='function','乱数ポート');return int(options.random.uniformInt(min,max),min,max,'出目')}
function skillRoll(s,p,name,options,plan){
  const sides=p.skills[name]??4,n=plan.advantage!==plan.disadvantage?2:1,rolls=Array.from({length:n},()=>rand(options,1,sides));
  return {rolls,result:checkSkill(sides,plan,rolls)}
}
function apiFor(review,options,tasks){
  return {legacyRules:options.legacyRules,random:options.random,roll:sides=>rand(options,1,sides),rollGate:detail=>options.decisions?.rollGate?.(detail),
    loss:(s,p,stat,amount)=>statLoss(review,s,p,stat,amount,options,tasks),
    skill:(s,p,name)=>{
      const plan=skillPlan(s,p,name,{legacyRules:options.legacyRules}),{result}=skillRoll(s,p,name,options,plan);
      if(plan.afterSan)statLoss(review,s,p,'SAN',plan.afterSan,options,tasks);
      log(s,{kind:'SKILL',playerId:p.id,skill:name,result});return result
    },
    chooseShadowSan:(p,e,damage)=>{req(typeof options.decisions?.shadowSan==='function','影の徘徊者の被害選択が必要');const x=options.decisions.shadowSan(p.id,e.id,damage);req(typeof x==='boolean','被害選択');return x}
  }
}
function eligible(s){return s.players.filter(active)}
function target(s,options,forced){
  if(forced!==undefined){return eligible(s).find(p=>p.id===forced)??null}
  const id=selectTarget(eligible(s).map(p=>p.id),options.random);return id===null?null:person(s,id)
}
function applyThreat(s,amount,options,tasks){
  const old=s.tactical.threat;s.tactical.threat=clamp(old+amount,0,6);log(s,{kind:'THREAT',from:old,to:s.tactical.threat});
  if(!s.tactical.firstThreatSpawned&&!s.tactical.initialThreatPending&&old<2&&s.tactical.threat>=2){
    s.tactical.firstThreatSpawned=true;
    const p=target(s,options);if(p)tasks.push({kind:'SPAWN_NORMAL',roomId:p.roomId,source:'THREAT_FIRST'})
  }
}
function addItem(s,p,options){
  if(!s.itemDeck.length){log(s,{kind:'ITEM_EMPTY'});return}
  const id=s.itemDeck.shift();
  if(p.items.length<2)p.items.push(id);
  else{
    const discard=choose([...p.items,id],options.decisions?.discardItem,'所持枠超過の破棄');
    if(discard!==id){p.items=p.items.filter(x=>x!==discard);p.items.push(id)}s.discardedItems.push(discard)
  }
  log(s,{kind:'ITEM_DRAW',playerId:p.id,id});
}
function eventNeedsTarget(c){
  if(c.type==='ESCAPE_EVENT')return c.effects.some(e=>e.target==='RANDOM_ELIGIBLE'||e.type==='SPAWN_NORMAL_ENEMY');
  return c.actions.some(a=>['SPAWN_NORMAL','SKILL_CHECK','EVIDENCE','ITEM'].includes(a.kind)||a.kind==='STAT'&&a.target==='TARGET')
}
function escapeActions(c){
  return c.effects.map(e=>{
    switch(e.type){
      case 'ADJUST_STAT':return {kind:'STAT',stat:e.stat,amount:e.amount,target:e.target==='ALL_UNESCAPED'?'ALL_UNESCAPED':'TARGET'};
      case 'CHOOSE_STAT_HEAL':return {kind:'CHOOSE_STAT_HEAL',amount:e.amount};
      case 'NEXT_MOVE_FREE':return {kind:'NEXT_MOVE_FREE'};
      case 'NO_EFFECT':return {kind:'NONE'};
      case 'NEXT_ROUND_AP':return {kind:'NEXT_AP_LOSS',amount:-e.amount};
      case 'SPAWN_NORMAL_ENEMY':return {kind:'SPAWN_NORMAL'};
      case 'MOVE_FARTHEST_ROOM':return {kind:'TELEPORT'};
      case 'NEXT_EMERGENCY_EXIT_THRESHOLD':return {kind:'EXIT_BONUS',amount:e.amount};
      case 'ADJUST_ESCAPE_DEADLINE':return {kind:'ESCAPE_OFFSET',amount:e.amount};
      default:throw new RangeError('専用イベント未対応: '+e.type)
    }
  })
}
function resetRoot(s){s.tactical.extraEventUsed=false}
function extract(s){if(s.pending?.kind==='EXTERNAL'){const q=s.pending.tasks;s.pending=null;return q}return []}
function schedule(s,tasks){
  if(!tasks.length)return;
  if(s.pending&&s.pending.kind!=='EXTERNAL'){s.tactical.deferred.push(...tasks);return}
  const q=extract(s);s.pending={kind:'EXTERNAL',tasks:[...q,...tasks]}
}
function executeAction(rules,review,catalog,s,task,options,tasks){
  const a=task.action,p=task.playerId===null?null:s.players.find(p=>p.id===task.playerId),api=apiFor(review,options,tasks);
  switch(a.kind){
    case 'STAT':for(const x of (a.target==='ALL_UNESCAPED'?s.players.filter(p=>!p.escaped):p?[p]:[])){if(a.amount<0)api.loss(s,x,a.stat,-a.amount);else heal(x,a.stat,a.amount)}break;
    case 'SKILL_CHECK':
      if(p&&active(p)){options.decisions?.rollGate?.({sides:p.skills[a.skill]??4,label:'イベント技能判定：'+a.skill,playerId:p.id,cardId:task.cardId});const result=api.skill(s,p,a.skill);tasks.push(...(result.success?a.success:a.fail).map(action=>({kind:'ACTION',action,playerId:p.id})))}
      break;
    case 'SPAWN_NORMAL':if(p&&!p.escaped)tasks.push({kind:'SPAWN_NORMAL',roomId:p.roomId,source:'EVENT'});break;
    case 'EVIDENCE':if(p&&!p.escaped)tasks.push({kind:'ACQUIRE_EVIDENCE',playerId:p.id,count:1});break;
    case 'ITEM':if(p&&!p.escaped)addItem(s,p,options);break;
    case 'BLACKOUT':s.tactical.blackoutUntilRound=Math.max(s.tactical.blackoutUntilRound,s.round+1);break;
    case 'CLOSE_EXIT':{
      const candidates=Object.values(s.map.rooms).filter(x=>x.remainingExits>0).map(x=>x.id);
      if(candidates.length){const id=choose(candidates,options.decisions?.closeExit,'閉じる未探索出口');s.map.rooms[id].remainingExits--;log(s,{kind:'EXIT_CLOSED',roomId:id})}break;
    }
    case 'CHOOSE_STAT_HEAL':if(p){const stat=choose(['HP','SAN'],options.decisions?.healStat,'回復能力選択');heal(p,stat,a.amount)}break;
    case 'NEXT_MOVE_FREE':if(p)p.freeMove++;break;
    case 'NEXT_AP_LOSS':if(p)p.nextApLoss+=a.amount;break;
    case 'TELEPORT':if(p){const to=farthestRoom(s.map,p.roomId,options.random);if(to)p.roomId=to;}break;
    case 'EXIT_BONUS':s.tactical.emergencyExitBonus+=a.amount;break;
    case 'ESCAPE_OFFSET':s.tactical.escapeOffset+=a.amount;break;
    case 'NONE':break;
    default:throw new RangeError('イベント効果未対応: '+a.kind);
  }
}
function evidenceEffect(rules,review,s,task,options,tasks){
  const e=task.effect,p=person(s,task.playerId),api=apiFor(review,options,tasks);
  switch(e.type){
    case 'ADJUST_STAT':if(e.amount<0)api.loss(s,p,e.stat,-e.amount);else heal(p,e.stat,e.amount);break;
    case 'ADJUST_PREPARATION':s.tactical.preparation=clamp(s.tactical.preparation+e.amount,0,3);break;
    case 'ADJUST_THREAT':applyThreat(s,e.amount,options,tasks);break;
    case 'GRANT_SUPPORT':s.tactical.support[e.support]+=e.count;break;
    case 'QUEUE_EVENT':{
      const r=evidenceExtraEvent({phase:s.tactical.phase,alreadyUsed:s.tactical.extraEventUsed});s.tactical.extraEventUsed=r.alreadyUsed;
      if(r.type==='QUEUE_EVENT')tasks.push({kind:'DRAW_EVENT',source:'EVIDENCE_CHAIN'});else applyThreat(s,r.amount,options,tasks);
      break;
    }
    default:throw new RangeError('証拠効果未対応: '+e.type)
  }
}
function scenarioEffect(rules,review,catalog,s,task,options,children){
  const e=task.effect,sc=s.tactical.scenario,api=apiFor(review,options,children);
  switch(e.type){
    case 'NO_EFFECT':break;
    case 'ADJUST_PREPARATION':s.tactical.preparation=clamp(s.tactical.preparation+e.amount,0,3);break;
    case 'ADJUST_THREAT':applyThreat(s,e.amount,options,children);break;
    case 'ADJUST_STAT':{
      const p=target(s,options);if(p){if(e.amount<0)api.loss(s,p,e.stat,-e.amount);else heal(p,e.stat,e.amount)}break;
    }
    case 'GRANT_FINAL_NEGOTIATION':sc.finalNegotiation++;break;
    case 'SCENARIO_ROUND_THREAT':applyThreat(s,e.amount,options,children);break;
    case 'SCENARIO_CLOSE_EXIT':children.push({kind:'ACTION',action:{kind:'CLOSE_EXIT'},playerId:null});break;
    case 'SCENARIO_ROUND_CHECK':for(const p of eligible(s))children.push({kind:'SCENARIO_CHECK',effect:e,playerId:p.id});break;
    default:throw new RangeError('シナリオ効果未対応: '+e.type)
  }
  log(s,{kind:'SCENARIO_EFFECT',cardId:task.cardId,effect:e.type})
}
function resolveTasks(rules,review,catalog,s,options){
  let queue=extract(s);let count=0;
  while(queue.length){
    req(++count<=512,'誘発処理上限（異常・検証対象）');
    const task=queue.shift(),children=[];
    switch(task.kind){
      case 'SPAWN_NORMAL':{
        let room=task.roomId;if(room===undefined)room=target(s,options)?.roomId;
        if(room!==undefined)log(s,{kind:'SPAWN_NORMAL',...spawnEnemy(rules,review,catalog,s,'NORMAL',room,options.random)});break;
      }
      case 'SPAWN_BOSS':
        if(s.tactical.scenario&&s.tactical.bossId===null)s.tactical.bossId=scenarioBoss(catalog,s.tactical.scenario,options.random);
        if(s.tactical.bossId===null){s.pending={kind:'EXTERNAL',tasks:[task,...queue]};return s}
        log(s,{kind:'SPAWN_BOSS',...spawnEnemy(rules,review,catalog,s,'BOSS',task.roomId,options.random,s.tactical.bossId)});break;
      case 'DRAW_EVENT':{
        const phase=task.phase??s.tactical.phase,roll=(options.decisions?.rollGate?.({sides:100,label:'イベント分類判定'}),rand(options,1,100)),category=classifyEvent(rules,phase,s.tactical.level,roll).category,pile=s.tactical.eventPiles[phase][category];
        const id=draw(pile,options.random);
        if(id===null){log(s,{kind:'EVENT_EMPTY',phase,category,source:task.source});break}
        const c=card(catalog,id),p=eventNeedsTarget(c)?target(s,options,task.forcedTargetId):null;
        log(s,{kind:'EVENT_DRAW',phase,category,id,roll,targetId:p?.id??null,source:task.source});
        for(const action of (c.type==='ESCAPE_EVENT'?escapeActions(c):c.actions))children.push({kind:'ACTION',action,playerId:p?.id??null,cardId:id});
        children.push({kind:'DISCARD_EVENT',phase,category,id});break;
      }
      case 'DISCARD_EVENT':s.tactical.eventPiles[task.phase][task.category].discard.push(task.id);break;
      case 'ACTION':executeAction(rules,review,catalog,s,task,options,children);break;
      case 'DRAW_MADNESS':{
        const p=person(s,task.playerId),id=draw(s.tactical.madness,options.random);
        if(id===null){log(s,{kind:'MADNESS_EMPTY',playerId:p.id});break}
        log(s,{kind:'MADNESS_DRAW',playerId:p.id,id,threshold:task.threshold});
        if(id==='F05'){s.tactical.madness.discard.push(id);children.push({kind:'ACQUIRE_EVIDENCE',playerId:p.id,count:1})}
        else p.heldMadness.push(id); // F06 consumed at next round; F01-04 held until corresponding trigger.
        break;
      }
      case 'ACQUIRE_EVIDENCE':{
        const p=person(s,task.playerId),before=s.tactical.evidenceOwned.length,id=draw(s.tactical.evidence,options.random,false);
        if(id===null){log(s,{kind:'EVIDENCE_EMPTY'});break}
        options.decisions?.revealCard?.({cardId:id,playerId:p.id,label:'証拠カード獲得'});
        s.tactical.evidenceOwned.push(id);log(s,{kind:'EVIDENCE_DRAW',id,playerId:p.id});
        const marks=evidenceMilestones(review,s.startingPlayers,before,before+1);
        if(s.tactical.scenario){
          if(marks.length)children.push({kind:'SCENARIO_REVEAL',milestones:marks})
        }else {
          for(const mark of marks.filter(m=>m==='HINT1'||m==='HINT2'))if(!s.tactical.milestones.includes(mark))s.tactical.milestones.push(mark);
          const reveal=marks.filter(m=>!['HINT1','HINT2'].includes(m));
          if(reveal.length)children.push({kind:'SCENARIO_REVEAL',milestones:reveal});
        }
        for(const effect of card(catalog,id).effects)children.push({kind:'EVIDENCE_EFFECT',effect,playerId:p.id});
        break;
      }
      case 'EVIDENCE_EFFECT':evidenceEffect(rules,review,s,task,options,children);break;
      case 'SCENARIO_REVEAL':{
        if(!s.tactical.scenario){s.pending={kind:'EXTERNAL',tasks:[task,...queue]};log(s,{kind:'SCENARIO_INTEGRATION_REQUIRED',milestones:task.milestones});return s}
        const r=revealScenario(rules,catalog,s,task.milestones);
        for(const mark of task.milestones)if(!s.tactical.milestones.includes(mark))s.tactical.milestones.push(mark);
        log(s,{kind:'SCENARIO_REVEAL',revealed:r.revealed,hints:r.hintCards,oldLevel:r.oldLevel,newLevel:r.newLevel});
        children.push(...r.effects.map(e=>({kind:'SCENARIO_EFFECT',...e})));
        if(r.objectiveNewlyRevealed&&!s.tactical.scenario.revealRewardApplied){
          s.tactical.scenario.revealRewardApplied=true;
          children.push({kind:'REVEAL_REWARD',early:s.round<=s.tactical.scenario.revealTarget})
        }
        break;
      }
      case 'SCENARIO_EFFECT':scenarioEffect(rules,review,catalog,s,task,options,children);break;
      case 'SCENARIO_CHECK':{
        const p=person(s,task.playerId),e=task.effect,api=apiFor(review,options,children);
        if(active(p)&&!api.skill(s,p,e.skill).success)api.loss(s,p,e.stat,-e.amount);
        break;
      }
      case 'REVEAL_REWARD':
        if(task.early)s.tactical.preparation=clamp(s.tactical.preparation+1,0,3);
        else applyThreat(s,1,options,children);
        log(s,{kind:'REVEAL_REWARD',early:task.early});break;
      case 'ADJUST_THREAT':applyThreat(s,task.amount,options,children);break;
      case 'ABSOLUTE_ESCAPE_DEADLINE':s.tactical.absoluteEscapeDeadline=s.tactical.absoluteEscapeDeadline===null?task.deadline:Math.min(s.tactical.absoluteEscapeDeadline,task.deadline);break;
      default:throw new RangeError('未解決タスク: '+task.kind)
    }
    queue=[...children,...queue];
  }
  return s
}
function resolveTacticalPending(rules,review,catalog,state,options={}){
  req(state.tactical&&state.pending?.kind==='EXTERNAL','外部効果の待ちなし');
  return resolveTasks(rules,review,catalog,structuredClone(state),options)
}
function beginTacticalRound(rules,state,{dice,allocatedIds}){
  req(state.tactical&&['READY','ROUND_EVENT_DONE'].includes(state.tactical.stage)&&state.pending===null,'ラウンド開始不可');
  req(state.players.some(active),'行動可能者なし（終了判定は別工程）');
  const s=beginExplorationRound(rules,state,{level:state.tactical.level,threat:state.tactical.threat,dice,allocatedIds});
  for(const p of s.players){
    p.defenseShield=0;
    const freeze=consumeMadness(s,p,'F06')?1:0;
    p.ap=Math.max(0,p.ap-p.nextApLoss-freeze);p.nextApLoss=0;
  }
  s.tactical.stage='INVESTIGATORS';return s
}
const combatKinds=['ATTACK','SUPPRESS','WEAKNESS','NEGOTIATE','MEDICINE','DEFEND','USE_LANTERN'];
function applyTacticalCommand(rules,review,catalog,state,command,options={}){
  req(state.tactical?.stage==='INVESTIGATORS','探索者フェーズ外');let s=structuredClone(state);
  req(s.pending?.kind!=='EXTERNAL','外部効果解決待ち');
  const p=person(s,command.playerId),tasks=[],api=apiFor(review,options,tasks);
  if(!s.pending)resetRoot(s);
  if(command.kind==='WORK_OBJECTIVE'){
    req(command.rolls===undefined&&command.stealthRolls===undefined,'判定は乱数ポートで決定');
    const sc=s.tactical.scenario;req(sc&&!s.pending&&active(p)&&p.ap>=1&&p.roomId==='R11'&&s.tactical.phase==='NORMAL'&&sc.objective.achievedRound===null,'目的作業不可');
    req(s.round<=deadlineProjection(rules,{...sc.normalDeadlineState,elapsed:Math.max(0,s.round-1)}).deadline,'目的期限超過');
    const c=scenarioObjective(catalog,sc);req(c.skills.includes(command.skill),'目的の指定技能');
    const boss=s.tactical.combat.enemies.find(e=>e.kind==='BOSS');
    req(boss,'強敵未処理');
    const advantage=s.tactical.support.DECIPHERING_ASSIST>0;
    if(advantage)s.tactical.support.DECIPHERING_ASSIST--;
    const plan=skillPlan(s,p,command.skill,{legacyRules:options.legacyRules,advantage,disadvantage:options.legacyRules?living(boss)&&!boss.suppressed&&boss.roomId===p.roomId:s.tactical.combat.enemies.some(e=>living(e)&&!e.suppressed&&e.roomId===p.roomId)}),{result}=skillRoll(s,p,command.skill,options,plan);
    p.ap--;if(plan.afterSan)statLoss(review,s,p,'SAN',plan.afterSan,options,tasks);
    if(result.success){
      sc.objective.progress+=result.progress;
      if(!sc.objective.contributors.includes(p.id))sc.objective.contributors.push(p.id);
    }else if(result.result==='FUMBLE')tasks.push({kind:'DRAW_EVENT',source:'OBJECTIVE_FUMBLE',forcedTargetId:p.id});
    const criteria=objectiveCriteria({players:s.players,contributorIds:sc.objective.contributors,progress:sc.objective.progress,requiredProgress:sc.objective.requiredProgress});
    log(s,{kind:'OBJECTIVE_WORK',playerId:p.id,result,progress:sc.objective.progress,criteria});
    if(result.success&&criteria.criteriaMet){
      sc.objective.achievedRound=s.round;s.tactical.phase='ESCAPE';
      tasks.push(...markBossObjective(rules,catalog,s,boss.id));log(s,{kind:'OBJECTIVE_ACHIEVED',round:s.round})
    }
  }else if(command.kind==='AID'){
    req(!s.pending&&active(p)&&p.ap>=1,'援護不可');const recipient=person(s,command.targetId);
    req(recipient.id!==p.id&&active(recipient)&&recipient.roomId===p.roomId,'援護対象は同室の行動可能な仲間');
    p.ap--;recipient.aided=true;log(s,{kind:'AID',playerId:p.id,targetId:recipient.id});
  }else if(combatKinds.includes(command.kind)){
    req(!s.pending,'未解決効果あり');const result=combatAction(rules,catalog,s,command,api);log(s,result);
  }else{
    req(command.rolls===undefined&&command.stealthRolls===undefined,'判定は乱数ポートで決定');
    const cmd={...command},enemyRoomIds=s.tactical.combat.enemies.filter(e=>living(e)&&(options.legacyRules||!e.suppressed)).map(e=>e.roomId),ctx={enemyRoomIds,departureDamage:options.legacyRules?1:Math.min(2,s.tactical.combat.enemies.filter(e=>living(e)&&!e.suppressed&&e.roomId===p.roomId).length),random:options.random,evidenceCount:s.tactical.evidenceOwned.length};
    if(!s.pending){
      if(s.tactical.scenario&&cmd.kind==='PLACE_FINAL')req(s.tactical.scenario.revealed.includes('OBJECTIVE')&&s.tactical.phase==='NORMAL','未公開または目的終了');
      let name=null,departure=false,extra={legacyRules:options.legacyRules};
      if(['MOVE','EXPLORE','PLACE_FINAL'].includes(cmd.kind)&&enemyRoomIds.includes(p.roomId)){name='隠密';departure=true}
      else if(cmd.kind==='INVESTIGATE'||cmd.kind==='SUPPLY'&&card(catalog,p.roomId).action.skills?.length){name=cmd.skill;if(!options.legacyRules&&cmd.kind==='INVESTIGATE'&&enemyRoomIds.includes(p.roomId))extra.disadvantage=true;if(cmd.kind==='SUPPLY'&&p.items.includes('P05'))extra.advantage=true}
      if(name){
        const plan=skillPlan(s,p,name,extra),r=skillRoll(s,p,name,options,plan);
        if(departure){cmd.stealthRolls=r.rolls;ctx.stealthModifiers=plan}else{cmd.rolls=r.rolls;ctx.skillModifiers=plan}
        ctx.afterCheckSan=plan.afterSan;
        log(s,{kind:'SKILL',playerId:p.id,skill:name,result:r.result})
      }
      if(cmd.kind==='MOVE'&&p.freeMove>0){ctx.freeMove=true;p.freeMove--}
      else if(cmd.kind==='MOVE'&&cmd.useRouteSupport===true){req(s.tactical.support.KNOWN_ROUTE>0,'経路把握支援なし');ctx.freeMove=true;s.tactical.support.KNOWN_ROUTE--}
    }
    s=applyExplorationCommand(rules,review,catalog,s,cmd,ctx);
    const q=person(s,command.playerId);
    if(ctx.afterCheckSan)statLoss(review,s,q,'SAN',ctx.afterCheckSan,options,tasks);
    if(['EXPLORE','PLACE_FINAL'].includes(cmd.kind)&&consumeMadness(s,q,'F02'))statLoss(review,s,q,'SAN',1,options,tasks);
    if(cmd.kind==='EXPLORE'&&s.tactical.initialThreatPending&&!s.tactical.firstThreatSpawned){s.tactical.initialThreatPending=false;s.tactical.firstThreatSpawned=true;tasks.push({kind:'SPAWN_NORMAL',roomId:q.roomId,source:'INITIAL_THREAT'})}
  }
  if(!s.pending||s.pending.kind==='EXTERNAL'){tasks.unshift(...s.tactical.deferred.splice(0));}
  schedule(s,tasks);
  return s.pending?.kind==='EXTERNAL'?resolveTasks(rules,review,catalog,s,options):s;
}
function startTacticalEnemyPhase(state){
  req(state.tactical?.stage==='INVESTIGATORS'&&state.pending===null,'敵フェーズ開始不可');const s=structuredClone(state);
  s.tactical.stage='ENEMIES';s.tactical.enemyQueue=enemyPhaseOrder(s);if(!s.tactical.enemyQueue.length)s.tactical.stage='ROUND_EVENT';return s
}
// Resolve one enemy and its induced effects before the next enemy.
function stepTacticalEnemy(rules,review,catalog,state,options={}){
  req(state.tactical?.stage==='ENEMIES'&&state.pending===null,'敵フェーズ/効果処理待ち');const s=structuredClone(state);
  resetRoot(s);let id;
  while(s.tactical.enemyQueue.length){id=s.tactical.enemyQueue.shift();if(s.tactical.combat.enemies.some(e=>e.id===id&&living(e)))break;id=null}
  if(id){const tasks=[],api=apiFor(review,options,tasks);log(s,enemyTurn(rules,catalog,s,id,api));schedule(s,tasks);if(s.pending?.kind==='EXTERNAL')resolveTasks(rules,review,catalog,s,options)}
  if(!s.tactical.enemyQueue.length&&!s.pending)s.tactical.stage='ROUND_EVENT';
  return s;
}
function tacticalRoundEvent(rules,review,catalog,state,options={}){
  req(state.tactical?.stage==='ROUND_EVENT'&&state.pending===null,'ラウンドイベント未到達または処理済み');
  const s=structuredClone(state);resetRoot(s);s.tactical.stage='ROUND_EVENT_DONE';
  if(s.players.every(p=>p.escaped)){log(s,{kind:'ALL_ESCAPED_NO_EVENT'});return s}
  const tasks=[];if(s.tactical.phase==='NORMAL'&&[3,6,9].includes(s.round))tasks.push({kind:'ADJUST_THREAT',amount:1});
  if(s.tactical.phase==='NORMAL'&&s.tactical.scenario){
    for(const effect of scenarioSituation(catalog,s.tactical.scenario).filter(e=>e.timing==='ON_ROUND_END'&&e.rounds.includes(s.round))){
      tasks.push({kind:'SCENARIO_EFFECT',cardId:s.tactical.scenario.cards.SITUATION,effect})
    }
  }
  tasks.push({kind:'DRAW_EVENT',source:'ROUND_END'});schedule(s,tasks);return resolveTasks(rules,review,catalog,s,options)
}
// Trial entry from an authoritative objective-achieved signal. Full objective/escape logic is not supplied.
function tacticalBossObjective(rules,review,catalog,state,enemyId,options={}){
  req(state.tactical?.stage==='INVESTIGATORS'&&!state.tactical.scenario&&state.pending===null,'試作用目的効果処理不可');
  const s=structuredClone(state);resetRoot(s);schedule(s,markBossObjective(rules,catalog,s,enemyId));
  return s.pending?resolveTasks(rules,review,catalog,s,options):s
}
function tacticalPublicProjection(rules,catalog,s){
  const {pending,...publicState}=explorationPublicProjection(s);
  return {...publicState,...(s.tactical.scenario?{scenario:scenarioPublicProjection(rules,catalog,s)}:{}),pending:pending?.kind==='EXTERNAL'?{kind:'EXTERNAL',waitingFor:pending.tasks[0]?.kind}:pending,stage:s.tactical.stage,phase:s.tactical.phase,level:s.tactical.level,threat:s.tactical.threat,evidenceCount:s.tactical.evidenceOwned.length,evidenceOwned:[...s.tactical.evidenceOwned],milestones:[...s.tactical.milestones],enemies:s.tactical.combat.enemies.map(e=>({id:e.id,cardId:e.cardId,roomId:e.roomId,health:enemyProfile(rules,catalog,s.tactical.level,s.tactical.threat,e).hp,maxHp:enemyProfile(rules,catalog,s.tactical.level,s.tactical.threat,e).maxHp,retreated:e.retreated,defeated:e.defeated,suppressed:e.suppressed}))}
}

export { conditionDisadvantage,createTacticalState,createScenarioTacticalState,resolveTacticalPending,beginTacticalRound,applyTacticalCommand,startTacticalEnemyPhase,stepTacticalEnemy,tacticalRoundEvent,tacticalBossObjective,tacticalPublicProjection };
