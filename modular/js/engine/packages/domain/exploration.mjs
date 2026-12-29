// Pure exploration component, not Game aggregate. All commands/rolls are trusted domain inputs.
// EXTERNAL tasks deliberately block progress until the future aggregate resolves them.
import { int,requireThat as req,uniqueIds,clamp } from "./invariants.mjs";
import { investigatorRoster,checkSkill } from "./investigators.mjs";
import { allocateAp } from "./action-points.mjs";
import { madnessCrossings,playerBalance } from "./player-balance.mjs";
import { active } from "./outcome.mjs";
import { createRoomMap,exactPermutation,revealNext,isAdjacent,placeFinalRoom,farthestRooms,farthestRoom,publicRoomMap } from "./room-map.mjs";
function definition(catalog,id,type){const c=catalog.cards.find(x=>x.id===id&&x.type===type);req(c,'不明な'+type+': '+id);return c}
function person(s,id){const p=s.players.find(x=>x.id===id);req(p,'不明な探索者');return p}
function spend(p,ap){req(active(p),'行動不能または脱出済み');req(p.ap>=ap,'AP不足');p.ap-=ap}
function held(catalog,p,id){req(p.items.includes(id),'未所持アイテム');return definition(catalog,id,'ITEM')}
function discard(s,p,id){const index=p.items.indexOf(id);req(index>=0,'所持品なし');p.items.splice(index,1);s.discardedItems.push(id)}
function queue(s,tasks){if(tasks.length){req(s.pending===null,'効果処理が競合');s.pending={kind:'EXTERNAL',tasks}}}
function loss(review,p,stat,amount){
  int(amount,0,999,'損失');req(['HP','SAN'].includes(stat),'損失種別');const k=stat==='HP'?'hp':'san',before=p[k];
  if(stat==='HP'&&amount>0&&p.defenseShield>0){amount=Math.max(0,amount-p.defenseShield);p.defenseShield=0}
  p[k]=Math.max(0,p[k]-amount);if(!active(p))p.ap=0;
  if(stat==='HP')return [];
  const found=madnessCrossings(review,{maxSan:p.maxSan,before,after:p.san,triggered:p.madnessTriggered});p.madnessTriggered=found.triggered;
  return found.crossed.map(c=>({kind:'DRAW_MADNESS',playerId:p.id,threshold:c.threshold,thresholdId:c.id}));
}
function heal(p,stat,amount){
  req(['HP','SAN'].includes(stat),'回復種別');const [val,max]=stat==='HP'?['hp','maxHp']:['san','maxSan'];
  p[val]=clamp(p[val]+amount,0,p[max]); // never restores AP within the current round
}
const itemIds=catalog=>catalog.cards.filter(c=>c.type==='ITEM').map(c=>c.id);
function createExplorationState(catalog,{roster,roomOrder,itemOrder}){
  req(Array.isArray(roster)&&roster.length>=2&&roster.length<=4,'開始人数');uniqueIds(roster.map(x=>x.id),'探索者個体ID');
  const snapshots=investigatorRoster(catalog,roster.map(x=>x.definitionId));
  let selected=[];
  for(const x of roster){req(Array.isArray(x.itemIds)&&x.itemIds.length===2,'初期所持品2枚');x.itemIds.forEach(id=>definition(catalog,id,'ITEM'));selected.push(...x.itemIds)}
  uniqueIds(selected,'初期アイテム');
  const items=itemIds(catalog).filter(id=>!selected.includes(id));
  const state={status:'EXPLORATION_COMPONENT_ONLY',startingPlayers:roster.length,round:0,map:createRoomMap(catalog,roomOrder),players:roster.map((x,i)=>({...snapshots[i],id:x.id,roomId:'R00',items:[...x.itemIds],ap:0,escaped:false,madnessTriggered:[]})),itemDeck:exactPermutation(itemOrder,items,'装備山札'),discardedItems:[],pending:null,history:[]};
  return state;
}
// Only the future game aggregate may authorize a new round after enemy/end-round/outcome handling.
function beginExplorationRound(rules,state,{level,threat,dice,allocatedIds}){
  req(state.pending===null,'未解決効果あり');const s=structuredClone(state);
  const eligibleIds=s.players.filter(active).map(p=>p.id);
  const a=allocateAp(rules,{playerCount:s.startingPlayers,eligibleIds,level,threat},dice,allocatedIds);
  s.round++;for(const p of s.players)p.ap=a.allocation.find(x=>x.id===p.id)?.ap??0;
  s.history.push({kind:'BEGIN_EXPLORATION_ROUND',round:s.round,allocation:a.allocation,dice:structuredClone(dice)});
  return s;
}
function afterMove(s,result,p){
  s.map=result.map;p.roomId=result.roomId;
  if(result.entry)s.pending={kind:'ENTRY',playerId:p.id,roomId:p.roomId,entry:structuredClone(result.entry)};
}
function skill(p,skillName,rolls,allowed,modifiers={}){
  req(allowed.includes(skillName),'この部屋の指定技能ではない');
  return checkSkill(p.skills[skillName]??4,{advantage:modifiers.advantage??false,disadvantage:modifiers.disadvantage??false},rolls)
}
function departing(review,s,p,ctx,command){
  if((ctx.enemyRoomIds??[]).includes(p.roomId)){
    const r=skill(p,'隠密',command.stealthRolls,['隠密'],ctx.stealthModifiers);
    if(!r.success)loss(review,p,'HP',ctx.departureDamage??1); // original 0.3 p.7: pay HP and still move
  }else req(command.stealthRolls===undefined,'不要な隠密判定');
}
function supply(s,p,room){
  req(!room.supplyUsed&&s.itemDeck.length>0,'補給不可（使用済み・山札切れ）');
  room.supplyUsed=true;
  const id=s.itemDeck.shift();
  if(p.items.length<2)p.items.push(id);
  else s.pending={kind:'ITEM_CHOICE',playerId:p.id,drawnItemId:id};
}
function resolveEntry(catalog,review,s,command,ctx){
  const pending=s.pending;
  req(pending?.kind==='ENTRY'&&pending.playerId===command.playerId,'進入効果の対象不一致');
  const p=person(s,pending.playerId),e=pending.entry; // applies even if mover became incapacitated on departure
  let cancelled=false, amount=e.amount??0;
  if(command.itemId!==undefined){
    const item=held(catalog,p,command.itemId),effect=item.effect;
    if(effect.kind==='PREVENT_SAN_LOSS'){
      req(e.kind==='LOSS'&&e.stat==='SAN','護符はSAN損失のみ');amount=Math.max(0,amount-effect.amount);discard(s,p,item.id);
    }else{
      req(effect.kind==='CANCEL_ENTRY','選択アイテムは部屋効果を無効化できない');
      const ok=effect.scope==='ROOM_HAZARD'&&e.kind!=='SPAWN_BOSS'||effect.scope==='HP_LOSS'&&e.kind==='LOSS'&&e.stat==='HP'||effect.scope==='SAN_LOSS'&&e.kind==='LOSS'&&e.stat==='SAN'||effect.scope==='TELEPORT'&&e.kind==='TELEPORT_FARTHEST';
      req(ok,'無効化の対象外');cancelled=true;discard(s,p,item.id);
    }
  }
  s.pending=null;
  if(!cancelled){
    if(e.kind==='LOSS'){queue(s,loss(review,p,e.stat,amount))}
    else if(e.kind==='TELEPORT_FARTHEST'){
      const candidates=farthestRooms(s.map,p.roomId);req(candidates.length>0,'転送先なし');
      const to=farthestRoom(s.map,p.roomId,ctx.random);p.roomId=to;
      s.history.push({kind:'TELEPORT',playerId:p.id,candidates,to});
    }else if(['SPAWN_NORMAL','DRAW_EVENT','SPAWN_BOSS'].includes(e.kind)){
      queue(s,[{kind:e.kind,roomId:pending.roomId,playerId:p.id,source:'ROOM_ENTRY'}]);
    }else throw new RangeError('未対応の進入効果');
  }
}
function applyExplorationCommand(rules,review,catalog,state,command,ctx={}){
  req(state.status==='EXPLORATION_COMPONENT_ONLY'&&state.round>=1,'探索ラウンド未開始');
  req(command&&typeof command.kind==='string','コマンド');
  const s=structuredClone(state);const p=person(s,command.playerId);
  if(s.pending){
    req(s.pending.kind!=='EXTERNAL','ゲーム集約の効果解決待ち');
    if(s.pending.kind==='ENTRY'){
      req(command.kind==='RESOLVE_ENTRY','進入効果を先に解決');
      resolveEntry(catalog,review,s,command,ctx);
    }else{
      req(s.pending.kind==='ITEM_CHOICE'&&command.kind==='RESOLVE_ITEM'&&p.id===s.pending.playerId,'取得アイテムの処理待ち');
      const drawn=s.pending.drawnItemId,discardId=command.discardId;
      req(discardId===drawn||p.items.includes(discardId),'破棄対象不正');
      if(discardId===drawn)s.discardedItems.push(drawn);else{discard(s,p,discardId);p.items.push(drawn)}
      s.pending=null;
    }
  }else{
    const node=s.map.rooms[p.roomId],card=definition(catalog,p.roomId,'ROOM');
    switch(command.kind){
      case 'EXPLORE':{
        const r=revealNext(s.map,catalog,p.roomId);spend(p,1);departing(review,s,p,ctx,command);afterMove(s,r,p);break;
      }
      case 'MOVE':
        req(isAdjacent(s.map,p.roomId,command.to),'既知の隣接部屋に限る');
        if(ctx.freeMove===true)req(active(p),'行動不能または脱出済み');else spend(p,1);departing(review,s,p,ctx,command);p.roomId=command.to;break;
      case 'PLACE_FINAL':{
        int(ctx.evidenceCount,0,999,'証拠数（集約からの入力）');
        const unlocked=ctx.evidenceCount>=playerBalance(review,s.startingPlayers).reveal;
        const r=placeFinalRoom(s.map,catalog,p.roomId,unlocked);spend(p,1);departing(review,s,p,ctx,command);afterMove(s,r,p);break;
      }
      case 'INVESTIGATE':{
        req(card.action.kind==='INVESTIGATE'&&!node.investigated,'調査済みまたは対象外');spend(p,1);
        const result=skill(p,command.skill,command.rolls,card.action.skills,ctx.skillModifiers);
        const tasks=[];
        if(!result.success){node.investigateFailures++;if(node.investigateFailures===2)tasks.push(...loss(review,p,'SAN',1))}
        if(result.success||node.investigateFailures===2){
          node.investigated=true;tasks.push({kind:'ACQUIRE_EVIDENCE',playerId:p.id,roomId:node.id,count:1});
        }
        queue(s,tasks);break;
      }
      case 'SUPPLY':{
        req(card.action.kind==='SUPPLY'&&!node.supplyUsed&&s.itemDeck.length>0,'補給不可');spend(p,1);
        if(card.action.skills.length){
          const mod={...ctx.skillModifiers,advantage:Boolean(ctx.skillModifiers?.advantage||p.items.includes('P05'))};
          if(!skill(p,command.skill,command.rolls,card.action.skills,mod).success)break;
        }else req(command.rolls===undefined,'この補給は判定不要');
        supply(s,p,node);break;
      }
      case 'REST':{
        req(!(ctx.enemyRoomIds??[]).includes(p.roomId),'敵と同室では休息不可');spend(p,2);
        const special=card.action.kind==='REST'&&!node.specialRestUsedBy.includes(p.id);
        if(special)node.specialRestUsedBy.push(p.id);
        heal(p,command.stat,special?2:1);break;
      }
      case 'USE_HEAL_ITEM':{
        const item=held(catalog,p,command.itemId),target=person(s,command.targetId);
        req(item.effect.kind==='HEAL'&&!target.escaped&&target.roomId===p.roomId,'回復アイテム/対象が不適格');
        spend(p,item.effect.ap);heal(target,item.effect.stat,item.effect.amount);discard(s,p,item.id);break;
      }
      case 'EXIT':
        req(p.roomId==='R00','入口でのみ通常脱出可');spend(p,1);p.escaped=true;p.ap=0;break;
      default:throw new RangeError('未対応の探索コマンド: '+command.kind);
    }
  }
  s.history.push({kind:command.kind,playerId:p.id,roomId:p.roomId,ap:p.ap,round:s.round});
  return s;
}
// Public preview deliberately omits both ordered decks and undisclosed catalog/secret info.
function explorationPublicProjection(s){
  return {status:s.status,round:s.round,startingPlayers:s.startingPlayers,map:publicRoomMap(s.map),players:structuredClone(s.players),remainingItemCount:s.itemDeck.length,pending:structuredClone(s.pending)};
}

export { loss,heal,itemIds,createExplorationState,beginExplorationRound,applyExplorationCommand,explorationPublicProjection };
