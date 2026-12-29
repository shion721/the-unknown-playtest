import { int,requireThat as req,deepFreeze } from "./invariants.mjs";
const keys=['hint1','hint2','reveal','objectiveProgress','partialEvidence','normalEnemyCap','normalEnemyHpBonus','bossHpBonus'];
function validateBalanceReview(data){
  req(data?.schemaVersion===1&&data.status==='REVIEW'&&Array.isArray(data.profiles)&&data.profiles.length===3,'人数調整試案');
  for(let i=0;i<3;i++){const p=data.profiles[i];req(p.players===i+2,'人数順');for(const k of keys)int(p[k],0,99,k);req(p.hint1>=1&&p.hint1<p.hint2&&p.hint2<p.reveal&&p.partialEvidence>=1&&p.partialEvidence<p.reveal,'証拠閾値');req(p.objectiveProgress>=p.players&&p.normalEnemyCap>=1,'目的進捗・敵上限');}
  const m=data.madness;req(m?.rounding==='FLOOR'&&m.minimum===1,'狂気閾値方式');for(const k of ['first','second']){int(m[k].numerator,1,100,'狂気分子');int(m[k].denominator,1,100,'狂気分母');req(m[k].numerator<m[k].denominator,'狂気分数')};req(m.first.numerator/m.first.denominator>m.second.numerator/m.second.denominator,'狂気閾値順');
  return deepFreeze(data);
}
// 開始人数固定。行動不能や早期脱出で必要証拠・進捗や敵HPを引き下げない。
function playerBalance(review,startingPlayers){int(startingPlayers,2,4,'開始人数');return {...review.profiles[startingPlayers-2]}}
function evidenceMilestones(review,startingPlayers,previous,next){
  int(previous,0,999,'前証拠');int(next,previous,999,'後証拠');
  const p=playerBalance(review,startingPlayers);
  return [['HINT1',p.hint1],['HINT2',p.hint2],['MASTERMIND',p.hint2],['MYTHOS',p.hint2],['OBJECTIVE',p.reveal]].filter(([,t])=>previous<t&&next>=t).map(([key])=>key);
}
function enemyPlayerAdjustment(review,startingPlayers,kind){
  const p=playerBalance(review,startingPlayers);req(['NORMAL','BOSS'].includes(kind),'敵種別');
  return kind==='BOSS'?p.bossHpBonus:p.normalEnemyHpBonus;
}
function madnessThresholds(review,maxSan){
  int(maxSan,4,999,'最大SAN');const m=review.madness;
  const threshold=k=>Math.max(m.minimum,Math.floor(maxSan*m[k].numerator/m[k].denominator));
  const first=threshold('first'),second=threshold('second');req(first>second,'狂気閾値が重複');return [first,second];
}
// 回復後の再低下では引かない。既に発動した閾値は番号(1,2)で事件中保持。
function madnessCrossings(review,{maxSan,before,after,triggered=[]}){
  const thresholds=madnessThresholds(review,maxSan);int(before,0,maxSan,'以前のSAN');int(after,0,maxSan,'現在のSAN');
  req(Array.isArray(triggered)&&triggered.every(x=>x===1||x===2)&&new Set(triggered).size===triggered.length,'狂気発動ID');
  const crossed=thresholds.flatMap((threshold,i)=>before>threshold&&after<=threshold&&!triggered.includes(i+1)?[{id:i+1,threshold}]:[]);
  return {crossed,triggered:[...triggered,...crossed.map(x=>x.id)].sort()};
}

export { validateBalanceReview,playerBalance,evidenceMilestones,enemyPlayerAdjustment,madnessThresholds,madnessCrossings };
