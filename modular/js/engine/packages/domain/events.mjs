import { int,requireThat as req } from "./invariants.mjs";
function eventDistribution(r,phase,level){
  int(level,1,Number.MAX_SAFE_INTEGER,'現在難易度');req(['NORMAL','ESCAPE'].includes(phase),'終了済みまたは不正なフェーズ');
  const e=r.event,deck=phase==='NORMAL'?'NORMAL':'ESCAPE',weights=[...e[phase.toLowerCase()][Math.min(level,5)-1]];
  // 平穏→異変の順に各段階を最大5ptずつ減らす。下限で停止する。
  let extra=Math.max(0,level-5);
  for(const [idx,floor] of [[1,e.calmFloor],[2,e.anomalyFloor]]){
    const available=Math.max(0,weights[idx]-floor),steps=Math.min(extra,Math.ceil(available/e.upperTransfer));
    const moved=Math.min(available,steps*e.upperTransfer);weights[idx]-=moved;weights[4]+=moved;extra-=steps;
  }
  return {deck,weights};
}
function classifyEvent(r,phase,level,roll){
  int(roll,1,100,'D100');const {deck,weights}=eventDistribution(r,phase,level);
  let cumulative=0;const i=weights.findIndex(weight=>roll<=(cumulative+=weight));req(i>=0,'分類不能');
  return {deck,category:r.event.categories[i],label:r.event.categoryLabels[i]};
}
// 追加イベントは根操作1回。毎ラウンドの必須イベントとは独立。
function evidenceExtraEvent({phase,alreadyUsed}){
  req(['NORMAL','ESCAPE'].includes(phase),'終了済みまたは不正なフェーズ');req(typeof alreadyUsed==='boolean','誘発枠');
  return alreadyUsed?{type:'ADJUST_THREAT',amount:1,alreadyUsed:true}:{type:'QUEUE_EVENT',deck:phase,alreadyUsed:true};
}

export { eventDistribution,classifyEvent,evidenceExtraEvent };
