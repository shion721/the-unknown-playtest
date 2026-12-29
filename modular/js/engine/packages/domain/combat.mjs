// Internal mutation helpers: the enclosing tactical command clones state before use.
import { requireThat as req,int } from "./invariants.mjs";
import { enemyHealth } from "./difficulty.mjs";
import { playerBalance,enemyPlayerAdjustment } from "./player-balance.mjs";
import { active } from "./outcome.mjs";
import { distances,exactPermutation,shuffleIds } from "./room-map.mjs";
import { selectTarget } from "./target-selection.mjs";
const living=e=>!e.defeated&&!e.retreated;
const normalEnemyIds=catalog=>catalog.cards.filter(c=>c.type==='NORMAL_ENEMY').map(c=>c.id);
const definition=(catalog,id)=>{const c=catalog.cards.find(c=>c.id===id&&['NORMAL_ENEMY','BOSS'].includes(c.type));req(c,'敵カード不明');return c};
function select(list,random){return selectTarget(list.map(x=>x.id),random)}
function createCombat(catalog,normalOrder){return {enemies:[],normalDeck:exactPermutation(normalOrder,normalEnemyIds(catalog),'通常敵山札'),normalDiscard:[],nextEnemyId:1}}
function enemyProfile(rules,catalog,level,threat,enemy){
  int(threat,0,6,'脅威');const c=definition(catalog,enemy.cardId),base=c.enemy;
  const p={...base,behavior:base.initialBehavior,moveLimit:1,healOther:0,globalLowest:false,optionalSan:0,apLoss:0,sanLoss:0,negotiate:false,medicine:false};
  function apply(x){
    switch(x.kind){
      case 'ATTACK_DICE':p.attackDice=x.value;break;
      case 'DAMAGE_STAT':p.damageStat=x.value;break;
      case 'DEFENSE':p.defense=x.value;break;
      case 'BEHAVIOR':p.behavior=x.value;break;
      case 'DAMAGE_BONUS':p.damage=Math.min(3,p.damage+x.amount);break;
      case 'NEGOTIATE_DEFEAT':p.negotiate=true;break;
      case 'MEDICINE_SUPPRESS':p.medicine=true;break;
      case 'OPTIONAL_SAN_INSTEAD':p.optionalSan=x.amount;break;
      case 'GLOBAL_LOWEST_HP':p.globalLowest=true;break;
      case 'MOVE_LIMIT':p.moveLimit=x.value;break;
      case 'HEAL_OTHER':p.healOther=x.amount;break;
      case 'AP_LOSS_ON_HIT':p.apLoss=x.amount;break;
      case 'SAN_LOSS_ON_HIT':p.sanLoss=x.amount;break;
      // Objective immediate effects are handled once by markBossObjective.
      case 'RETREAT':case 'NEXT_ROUND_DEADLINE':case 'SPAWN_NORMAL':case 'HEAL_SELF':case 'THREAT':break;
      default:throw new RangeError('敵能力未対応: '+x.kind)
    }
  }
  if(c.combat){
    c.combat.traits.forEach(apply);
    c.combat.thresholds.filter(x=>threat>=x.at).sort((a,b)=>a.at-b.at).forEach(apply);
    if(enemy.objectiveApplied)c.combat.objective.forEach(apply);
  }else{
    for(const x of c.effects){
      if(x.timing==='ON_THREAT_THRESHOLD'&&threat>=x.threatAtLeast&&x.type==='CHANGE_BEHAVIOR')p.behavior=x.behavior;
      if(enemy.objectiveApplied&&x.timing==='ON_OBJECTIVE_ACHIEVED'){
        if(x.type==='CHANGE_BEHAVIOR')p.behavior=x.behavior;
        else if(x.type==='SET_DEFENSE')p.defense=x.value;
        else req(x.type==='DO_NOT_RETREAT','強敵の目的効果未実装');
      }
      if(enemy.objectiveApplied&&x.timing==='AFTER_OBJECTIVE_HIT'){req(x.type==='ADJUST_STAT'&&x.stat==='SAN'&&x.amount<=0,'強敵命中効果未実装');p.sanLoss+=-x.amount}
    }
  }
  if(enemy.weaknessExposed)p.defense=0;
  const {damage:damageTaken,...health}=enemyHealth(rules,level,enemy);
  return {...p,...health,damageTaken,retreated:enemy.retreated};
}
function spawnEnemy(rules,review,catalog,s,kind,roomId,random,bossId){
  req(Object.hasOwn(s.map.rooms,roomId),'出現場所 is unknown');
  const b=s.tactical.combat;let cardId;
  if(kind==='NORMAL'){
    if(b.enemies.filter(e=>living(e)&&e.kind==='NORMAL').length>=playerBalance(review,s.startingPlayers).normalEnemyCap)return {status:'CAP_REACHED'};
    if(!b.normalDeck.length&&b.normalDiscard.length){b.normalDeck=shuffleIds(b.normalDiscard,random);b.normalDiscard=[]}
    if(!b.normalDeck.length)return {status:'EMPTY'};
    cardId=b.normalDeck.shift();
  }else{
    req(kind==='BOSS'&&typeof bossId==='string','強敵ID');req(!b.enemies.some(e=>e.kind==='BOSS'),'強敵は1体のみ');cardId=bossId;
  }
  const c=definition(catalog,cardId);req((kind==='NORMAL'&&c.type==='NORMAL_ENEMY')||(kind==='BOSS'&&c.type==='BOSS'),'敵カード種別');
  const e={id:'enemy-'+b.nextEnemyId++,cardId,kind,roomId,baseHp:c.enemy.baseHp,playerAdjustment:enemyPlayerAdjustment(review,s.startingPlayers,kind),damage:0,defeated:false,retreated:false,suppressed:false,weaknessExposed:false,objectiveApplied:false};
  enemyHealth(rules,s.tactical.level,e);
  b.enemies.push(e);return {status:'SPAWNED',enemyId:e.id,cardId,roomId};
}
function defeat(s,e){if(e.defeated||e.retreated)return;e.defeated=true;if(e.kind==='NORMAL')s.tactical.combat.normalDiscard.push(e.cardId)}
function damageEnemy(rules,s,e,amount){
  int(amount,1,999,'敵被害');req(living(e),'撃退済み敵');const hp=enemyHealth(rules,s.tactical.level,e).hp;e.damage+=amount;if(amount>=hp)defeat(s,e)
}
function healEnemy(s,e,amount){int(amount,0,999,'敵回復');req(living(e),'撃退済み敵');e.damage=Math.max(0,e.damage-amount)}
function pGet(s,id){const p=s.players.find(p=>p.id===id);req(p,'探索者ID');return p}
function eGet(s,id){const e=s.tactical.combat.enemies.find(e=>e.id===id&&living(e));req(e,'敵ID/撃退済み');return e}
function combatAction(rules,catalog,s,cmd,api){
  const p=pGet(s,cmd.playerId);req(active(p)&&p.ap>=1,'行動不能またはAP不足');
  if(cmd.kind==='DEFEND'){p.ap--;p.defenseShield=2;return {kind:cmd.kind,playerId:p.id}}
  const enemy=eGet(s,cmd.enemyId);req(enemy.roomId===p.roomId,'敵が同室にいない');
  const profile=enemyProfile(rules,catalog,s.tactical.level,s.tactical.threat,enemy);
  if(cmd.kind==='USE_LANTERN'){
    req(p.items.includes('P08'),'非常用ランタン未所持');p.ap--;p.items=p.items.filter(id=>id!=='P08');s.discardedItems.push('P08');enemy.suppressed=true;
    return {kind:cmd.kind,enemyId:enemy.id};
  }
  if(cmd.kind==='ATTACK')req(cmd.skill===undefined||cmd.skill==='戦闘','攻撃技能');
  if(cmd.kind==='SUPPRESS')req(['戦闘','隠密'].includes(cmd.skill),'牽制技能');
  if(cmd.kind==='WEAKNESS')req(enemy.kind==='BOSS','通常敵は弱点行動不可');
  if(cmd.kind==='NEGOTIATE')req(profile.negotiate,'交渉できない敵');
  if(cmd.kind==='MEDICINE')req(profile.medicine,'医学を使えない敵');
  const skill={ATTACK:'戦闘',SUPPRESS:cmd.skill,WEAKNESS:profile.weakness,NEGOTIATE:'交渉',MEDICINE:'医学'}[cmd.kind];req(skill,'戦闘行動');
  p.ap--;const result=api.skill(s,p,skill);
  if(result.success){
    if(cmd.kind==='ATTACK'){
      const base=p.items.includes('P01')?2:1,bonus=p.ability?.kind==='ATTACK_DAMAGE_BONUS'?p.ability.amount:0;
      const damage=Math.max(1,base+bonus+(result.result==='CRITICAL'?1:0)-profile.defense);
      const hpBefore=enemyHealth(rules,s.tactical.level,enemy).hp;damageEnemy(rules,s,enemy,damage);return {kind:cmd.kind,enemyId:enemy.id,roll:result,damage,defeated:enemy.defeated,hpBefore,hpAfter:enemyHealth(rules,s.tactical.level,enemy).hp}
    }
    if(cmd.kind==='NEGOTIATE')defeat(s,enemy);
    else {enemy.suppressed=true;if(cmd.kind==='WEAKNESS')enemy.weaknessExposed=true}
  }else if(cmd.kind==='NEGOTIATE'&&result.result==='FUMBLE'){
    api.loss(s,p,'SAN',1);
  }else if(cmd.kind==='ATTACK'&&result.result==='FUMBLE'){
    const roll=api.roll(6),others=s.players.filter(x=>x.id!==p.id&&!x.escaped&&x.roomId===p.roomId);
    const id=roll>=4&&others.length?select(others,api.random):p.id;api.loss(s,pGet(s,id),'HP',1);
  }
  return {kind:cmd.kind,enemyId:enemy.id,roll:result,defeated:enemy.defeated,suppressed:enemy.suppressed}
}
function chooseTarget(s,enemy,profile,random){
  let candidates=s.players.filter(active);
  if(!candidates.length)return null;
  const d=distances(s.map,enemy.roomId);
  if(profile.globalLowest){const hp=Math.min(...candidates.map(p=>p.hp));candidates=candidates.filter(p=>p.hp===hp)}
  else{
    const distance=Math.min(...candidates.map(p=>d.get(p.roomId)));candidates=candidates.filter(p=>d.get(p.roomId)===distance);
    if(distance===0){const hp=Math.min(...candidates.map(p=>p.hp));candidates=candidates.filter(p=>p.hp===hp)}
  }
  return pGet(s,select(candidates,random));
}
function attackTarget(s,enemy,profile,target,api){
  api.rollGate?.({sides:profile.attackDice,label:'敵の攻撃',enemyId:enemy.id,cardId:enemy.cardId,playerId:target.id});const roll=api.roll(profile.attackDice);if(roll<3)return {roll,targetId:target.id,hit:false};
  let stat=profile.damageStat,damage=profile.damage+(roll===profile.attackDice?1:0);
  if(stat==='HP'&&profile.optionalSan&&api.chooseShadowSan(target,enemy,damage)){stat='SAN';damage=profile.optionalSan}
  api.loss(s,target,stat,damage);
  if(profile.sanLoss)api.loss(s,target,'SAN',profile.sanLoss);
  if(profile.apLoss)target.nextApLoss=(target.nextApLoss??0)+profile.apLoss;
  return {roll,targetId:target.id,hit:true,stat,damage,apLoss:profile.apLoss,extraSanLoss:profile.sanLoss}
}
function enemyTurn(rules,catalog,s,enemyId,api){
  const enemy=eGet(s,enemyId),p=enemyProfile(rules,catalog,s.tactical.level,s.tactical.threat,enemy);
  if(enemy.suppressed){enemy.suppressed=false;enemy.weaknessExposed=false;return {kind:'SUPPRESSED',enemyId}}
  if(p.healOther){
    const candidates=s.tactical.combat.enemies.filter(e=>e.id!==enemy.id&&living(e)&&e.roomId===enemy.roomId&&enemyHealth(rules,s.tactical.level,e).hp<enemyHealth(rules,s.tactical.level,e).maxHp);
    if(candidates.length){const target=eGet(s,select(candidates,api.random));healEnemy(s,target,p.healOther);return {kind:'HEAL_OTHER',enemyId,targetId:target.id,amount:p.healOther}}
  }
  let target=chooseTarget(s,enemy,p,api.random);if(!target)return {kind:'NO_TARGET',enemyId};
  if(target.roomId===enemy.roomId){const attack=attackTarget(s,enemy,p,target,api);const others=s.players.filter(x=>active(x)&&x.id!==target.id&&x.roomId===enemy.roomId);const splash=!api.legacyRules&&s.tactical.threat>=3&&enemy.kind==='BOSS'&&attack.hit?others.map(x=>{api.loss(s,x,p.damageStat,1);return x.id}):[];return {kind:'ATTACK',enemyId,...attack,splash};}
  if(p.behavior==='GUARD')return {kind:'GUARD',enemyId};
  const from=enemy.roomId;
  for(let i=0;i<p.moveLimit&&enemy.roomId!==target.roomId;i++){
    const d=distances(s.map,target.roomId),candidates=s.map.rooms[enemy.roomId].neighbors.filter(id=>d.get(id)===d.get(enemy.roomId)-1).sort();
    enemy.roomId=selectTarget(candidates,api.random);req(enemy.roomId,'最短移動経路');
  }
  if(p.behavior==='CHASE'){
    // Chase may attack an eligible investigator in the reached room, even if another shortest-path target is further away.
    const candidates=s.players.filter(x=>active(x)&&x.roomId===enemy.roomId);
    if(candidates.length){const hp=Math.min(...candidates.map(x=>x.hp));target=pGet(s,select(candidates.filter(x=>x.hp===hp),api.random));return {kind:'MOVE_ATTACK',enemyId,from,to:enemy.roomId,...attackTarget(s,enemy,p,target,api)}}
  }
  return {kind:'MOVE',enemyId,from,to:enemy.roomId};
}
function enemyPhaseOrder(s){return s.tactical.combat.enemies.filter(living).sort((a,b)=>Number(a.kind==='BOSS')-Number(b.kind==='BOSS')).map(e=>e.id)}
function markBossObjective(rules,catalog,s,enemyId){
  const enemy=s.tactical.combat.enemies.find(e=>e.id===enemyId&&e.kind==='BOSS');req(enemy,'強敵ID');
  if(!living(enemy)||enemy.objectiveApplied)return [];
  enemy.objectiveApplied=true;const c=definition(catalog,enemy.cardId),tasks=[];
  for(const r of c.combat?.objective??[]){
    if(r.kind==='RETREAT')enemy.retreated=true;
    else if(r.kind==='HEAL_SELF')healEnemy(s,enemy,r.amount);
    else if(r.kind==='SPAWN_NORMAL')tasks.push({kind:'SPAWN_NORMAL',roomId:enemy.roomId,source:'BOSS_OBJECTIVE'});
    else if(r.kind==='THREAT')tasks.push({kind:'ADJUST_THREAT',amount:r.amount});
    else if(r.kind==='NEXT_ROUND_DEADLINE')tasks.push({kind:'ABSOLUTE_ESCAPE_DEADLINE',deadline:s.round+1});
  }
  return tasks
}

export { living,normalEnemyIds,createCombat,enemyProfile,spawnEnemy,damageEnemy,healEnemy,combatAction,enemyTurn,enemyPhaseOrder,markBossObjective };
