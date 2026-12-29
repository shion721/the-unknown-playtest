import { int,uniqueIds,requireThat as req } from "./invariants.mjs";
// 既にカード固有条件で絞った同順位候補だけを渡す。抽選手段をDomainに固定しない。
function selectTarget(eligibleIds,random){
  uniqueIds(eligibleIds,'対象候補');if(!eligibleIds.length)return null;if(eligibleIds.length===1)return eligibleIds[0];
  req(typeof random?.uniformInt==='function','RandomPort が必要');
  return eligibleIds[int(random.uniformInt(0,eligibleIds.length-1),0,eligibleIds.length-1,'対象抽選')];
}

export { selectTarget };
