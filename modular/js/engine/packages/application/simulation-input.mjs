import {createHash} from "../../crypto-shim.js";
import { roomDeckIds,shuffleIds } from "../domain/room-map.mjs";
// Reproducible independent random stream; rejection avoids modulo bias.
function seededRandom(seed){
  if(typeof seed!=='string'||!seed.length)throw new TypeError('seed required');
  let counter=0;
  return {uniformInt(min,max){
    const span=max-min+1;
    if(!Number.isSafeInteger(min)||!Number.isSafeInteger(max)||span<1||span>2**32)throw new RangeError('invalid range');
    const limit=2**32-(2**32%span);
    for(;;){const x=createHash('sha256').update(JSON.stringify([seed,counter++])).digest().readUInt32BE(0);if(x<limit)return min+x%span;}
  }};
}
function plannedSeeds(playerCount,difficulty,count=1000){
  if(![2,3,4].includes(playerCount)||![1,2,3,4,5].includes(difficulty)||!Number.isSafeInteger(count)||count<1)throw new RangeError('invalid condition');
  return Array.from({length:count},(_,i)=>`TU-v0.1.5:${playerCount}:${difficulty}:${i}`);
}
function delayedInvestigationOrder(catalog){
  const ids=roomDeckIds(catalog),isInvestigation=id=>catalog.cards.find(c=>c.id===id).kind==='INVESTIGATE';
  return [...ids.filter(id=>!isInvestigation(id)),...ids.filter(isInvestigation)];
}
function simulationRoomOrder(catalog,seed){return shuffleIds(roomDeckIds(catalog),seededRandom(seed));}

export { seededRandom,plannedSeeds,delayedInvestigationOrder,simulationRoomOrder };
