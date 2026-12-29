import { int,requireThat as req,uniqueIds } from "./invariants.mjs";
import { selectTarget } from "./target-selection.mjs";
const card=(c,id)=>{const found=c.cards.find(x=>x.type==='ROOM'&&x.id===id);req(found,'不明な部屋: '+id);return found};
function roomDeckIds(catalog){return catalog.cards.filter(c=>c.type==='ROOM'&&c.kind!=='START'&&c.kind!=='FINAL').map(c=>c.id)}
function exactPermutation(order,ids,label='山札'){
  req(Array.isArray(order),label+'形式');uniqueIds(order,label+'カードID');uniqueIds(ids,label+'候補');
  req(order.length===ids.length&&order.every(id=>ids.includes(id)),label+'は完全な合法順列であること');
  return [...order];
}
// Uniform without replacement. No filtering/reroll based on investigation or hazard.
function shuffleIds(ids,random){
  uniqueIds(ids,'シャッフル対象');req(typeof random?.uniformInt==='function','乱数ポート');
  const order=[...ids];
  for(let i=order.length-1;i>0;i--){const j=int(random.uniformInt(0,i),0,i,'シャッフル出目');[order[i],order[j]]=[order[j],order[i]]}
  return order;
}
function shuffledRoomDeck(catalog,random){return shuffleIds(roomDeckIds(catalog),random)}
function revealed(c){return {id:c.id,remainingExits:c.exits,neighbors:[],investigateFailures:0,investigated:false,supplyUsed:false,specialRestUsedBy:[]}}
function createRoomMap(catalog,roomOrder){
  const order=exactPermutation(roomOrder,roomDeckIds(catalog),'部屋山札');
  req(order.length>0,'部屋山札が空');
  return {rooms:{R00:revealed(card(catalog,'R00'))},deck:order};
}
function get(map,id){req(Object.hasOwn(map.rooms,id),'未公開部屋: '+id);return map.rooms[id]}
function join(map,catalog,from,id,consumeExit){
  const origin=get(map,from);req(!Object.hasOwn(map.rooms,id),'部屋重複');
  const next=structuredClone(map),n=next.rooms[from],room=revealed(card(catalog,id));
  if(consumeExit){req(n.remainingExits>0,'未探索出口なし');n.remainingExits--}
  n.neighbors.push(id);room.neighbors.push(from);next.rooms[id]=room;
  return next;
}
function revealNext(map,catalog,from){
  get(map,from);req(map.deck.length>0,'部屋山札切れ');
  let m=map;
  if(map.rooms[from].remainingExits===0){
    req(from==='R00'&&Object.values(map.rooms).every(x=>x.remainingExits===0),'未探索出口なし');
    m=structuredClone(map);m.rooms.R00.remainingExits=1;
  }
  const id=m.deck[0],next=join(m,catalog,from,id,true);next.deck=next.deck.slice(1);
  if(next.deck.length===0)for(const room of Object.values(next.rooms))room.remainingExits=0;
  return {map:next,roomId:id,entry:card(catalog,id).entry};
}
function placeFinalRoom(map,catalog,from,unlocked){
  req(unlocked===true,'最終室未解禁');const next=join(map,catalog,from,'R11',false);
  return {map:next,roomId:'R11',entry:card(catalog,'R11').entry};
}
function isAdjacent(map,from,to){return get(map,from).neighbors.includes(to)&&get(map,to).neighbors.includes(from)}
function distances(map,from){
  get(map,from);const d=new Map([[from,0]]),queue=[from];
  for(let i=0;i<queue.length;i++){const id=queue[i];for(const neighbor of get(map,id).neighbors){req(get(map,neighbor).neighbors.includes(id),'通路非対称');if(!d.has(neighbor)){d.set(neighbor,d.get(id)+1);queue.push(neighbor)}}}
  req(d.size===Object.keys(map.rooms).length,'未接続部屋');return d;
}
function farthestRooms(map,from){
  const d=distances(map,from);const max=Math.max(...d.values());
  return [...d].filter(([id,v])=>id!==from&&v===max).map(([id])=>id).sort();
}
function farthestRoom(map,from,random){return selectTarget(farthestRooms(map,from),random)}
function publicRoomMap(map){return {rooms:structuredClone(map.rooms),remainingRoomCount:map.deck.length}}

export { roomDeckIds,exactPermutation,shuffleIds,shuffledRoomDeck,createRoomMap,revealNext,placeFinalRoom,isAdjacent,distances,farthestRooms,farthestRoom,publicRoomMap };
