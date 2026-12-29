import { int,id,requireThat as req,uniqueIds } from "./invariants.mjs";
// PENDING はサーバー内部でのみ保持する。公開側は active だけを扱う。
function effectiveDifficulty(base,modifiers=[]) {
  int(base,1,5,'基本難易度');req(Array.isArray(modifiers),'補正一覧');
  uniqueIds(modifiers.map(x=>x.id),'補正ID');
  let level=base;
  for(const m of modifiers){int(m.delta,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'難易度補正');req(['ACTIVE','PENDING'].includes(m.status),'補正状態');if(m.status==='ACTIVE')level+=m.delta}
  int(level,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'難易度合計');
  return Math.max(1,level);
}
function levelSettings(r,level) {
  int(level,1,Number.MAX_SAFE_INTEGER,'現在難易度');
  if(level<=7)return {...r.difficulty[level-1]};
  const u=r.upperDifficulty;
  return {level,name:'終焉+',deadline:Math.max(u.deadlineFloor,u.deadlineIntercept-level),revealTarget:Math.max(u.revealFloor,u.revealIntercept-Math.floor((level-u.revealLevelOffset)/2)),initialThreat:Math.min(r.threat.max,level-u.threatLevelOffset),bossHpBonus:level-u.bossLevelOffset,disadvantageThreat:0,disadvantageD6:level-u.disadvantageD6Offset,completeVictoryTarget:null};
}
function publicDifficulty(base,modifiers) {
  return {baseDifficulty:base,effectiveDifficulty:effectiveDifficulty(base,modifiers),modifiers:modifiers.filter(m=>m.status==='ACTIVE').map(m=>({id:m.id,delta:m.delta}))};
}
function registerModifier(base,modifiers,modifier) {
  id(modifier.id);req(modifier.delta!==0,'ゼロ補正');const found=modifiers.find(m=>m.id===modifier.id);
  if(found){req(found.delta===modifier.delta&&found.status===modifier.status,'同じ補正IDの衝突');return modifiers.map(m=>({...m}))}
  const next=[...modifiers.map(m=>({...m})),{id:modifier.id,delta:modifier.delta,status:modifier.status}];effectiveDifficulty(base,next);return next;
}
function revealModifiers(base,modifiers,ids) {
  uniqueIds(ids,'公開補正ID');req(ids.every(id=>modifiers.some(m=>m.id===id)),'未登録補正の公開');
  const next=modifiers.map(m=>({...m,status:ids.includes(m.id)?'ACTIVE':m.status}));
  effectiveDifficulty(base,next);return next;
}
function deadlineProjection(r,{level,phase,elapsed,offset=0,floor=0,escapeStart=0,escapeStartLevel=level,absoluteDeadline=null}) {
  req(['NORMAL','ESCAPE'].includes(phase),'進行フェーズ');
  int(elapsed,0,Number.MAX_SAFE_INTEGER,'経過');int(offset,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'期限補正');int(floor,0,Number.MAX_SAFE_INTEGER,'期限下限');
  let raw=levelSettings(r,level).deadline+offset;
  if(phase==='ESCAPE'){int(escapeStart,0,elapsed,'脱出開始');raw=escapeStart+r.escapeGrace+levelSettings(r,level).deadline-levelSettings(r,escapeStartLevel).deadline+offset}
  int(raw,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'計算期限');
  let display=Math.max(0,raw,floor);
  if(absoluteDeadline!==null){int(absoluteDeadline,0,Number.MAX_SAFE_INTEGER,'絶対期限');display=Math.min(display,absoluteDeadline)}
  return {raw,deadline:display,remaining:Math.max(0,display-elapsed)};
}
// 設計案：一度期限が過ぎていれば再延長しない。結果確定済みも呼び出さない。
function updateDeadline(r,input,newLevel) {
  const prev=deadlineProjection(r,input);
  if(prev.deadline<=input.elapsed||newLevel===input.level)return {...input};
  return {...input,level:newLevel,floor:input.elapsed+1};
}
function enemyHealth(r,level,enemy) {
  req(['NORMAL','BOSS'].includes(enemy.kind),'敵種別');
  int(enemy.baseHp,1,Number.MAX_SAFE_INTEGER,'基本HP');int(enemy.damage,0,Number.MAX_SAFE_INTEGER,'被ダメージ');
  req(typeof enemy.defeated==='boolean','撃退済みフラグ');
  const n=enemy.playerAdjustment??0,c=enemy.cardAdjustment??0;
  int(n,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'人数HP補正');int(c,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'個別HP補正');
  const bonus=enemy.kind==='BOSS'?levelSettings(r,level).bossHpBonus:Math.max(0,Math.floor((level-r.normalEnemyHpBonus.levelOffset)/r.normalEnemyHpBonus.divisor));
  int(level,1,Number.MAX_SAFE_INTEGER,'現在難易度');
  const maxHp=Math.max(1,enemy.baseHp+n+c+bonus);int(maxHp,1,Number.MAX_SAFE_INTEGER,'最大HP');
  return {maxHp,hp:enemy.defeated?0:Math.max(1,maxHp-enemy.damage),damage:enemy.damage,defeated:enemy.defeated};
}

export { effectiveDifficulty,levelSettings,publicDifficulty,registerModifier,revealModifiers,deadlineProjection,updateDeadline,enemyHealth };
