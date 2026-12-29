import { int,requireThat as req,deepFreeze,uniqueIds } from "./invariants.mjs";
const SKILLS=Object.freeze(['観察','推理','交渉','戦闘','隠密','医学','精神','筋力','神話']);
const dice=[4,6,8,10,12];
const checkSkills=skills=>{req(skills&&typeof skills==='object'&&!Array.isArray(skills),'技能定義');for(const [skill,d] of Object.entries(skills)){req(SKILLS.includes(skill),'未知の技能: '+skill);req(dice.includes(d),'技能ダイス: '+d)}};
function abilityKeys(a,keys){req(Object.keys(a).every(k=>keys.includes(k))&&keys.every(k=>Object.hasOwn(a,k)),'固有能力の属性: '+a.kind)}
function abilityText(a){
  req(a&&typeof a.kind==='string','固有能力');
  switch(a.kind){
    case 'FIRST_CHECK_ADVANTAGE':
      req(['INVESTIGATE','OBJECTIVE','SKILL'].includes(a.scope),'有利の対象');
      abilityKeys(a,a.scope==='SKILL'?['kind','scope','skill']:['kind','scope']);
      if(a.scope==='SKILL')req(SKILLS.includes(a.skill),'有利の技能');
      return '各ラウンド最初の'+({INVESTIGATE:'調査判定',OBJECTIVE:'最終目的の作業判定',SKILL:a.skill+'判定'}[a.scope])+'は有利。';
    case 'HEAL':
      abilityKeys(a,['kind','stat','amount','ap','limit']);req(['HP','SAN'].includes(a.stat)&&a.amount===2&&a.ap===1&&a.limit==='ROUND','回復能力');
      return '1AP：同室の自分か仲間の'+a.stat+'を2回復。各ラウンド1回。';
    case 'ATTACK_DAMAGE_BONUS':
      abilityKeys(a,['kind','amount']);req(a.amount===1,'ダメージ加算');return '各攻撃の最終ダメージ+1。';
    case 'FIRST_ENEMY_HP_LOSS_REDUCTION':
      abilityKeys(a,['kind','amount']);req(a.amount===1,'被害軽減');return '各ラウンド、自身が初めて受ける敵の攻撃によるHP損失を1軽減（最低0）。';
    case 'FREE_KNOWN_MOVE':
      abilityKeys(a,['kind','limit']);req(a.limit==='INCIDENT','移動回数');return '事件中1回、宣言して既知の隣接部屋への通常移動1回を0APにできる。新部屋の探索・脱出は不可。';
    case 'CANCEL_ENTRY_HAZARD':
      abilityKeys(a,['kind','limit']);req(a.limit==='INCIDENT','無効化回数');return '事件中1回、宣言して初回進入時の部屋固有の自身へのHP/SAN損失または転送を無効化。シナリオ・敵・イベント・部屋の公開自体は無効化しない。';
    default:throw new RangeError('未知の固有能力: '+a.kind)
  }
}
function compileInvestigator(c,sourceVersion){
  req(c?.type==='INVESTIGATOR'&&/^I\d{2,}$/.test(c.id),'探索者ID/種別');
  req(['REBALANCE','NEW'].includes(c.change),'探索者変更種別');
  int(c.hp,4,12,'初期HP');int(c.san,4,12,'初期SAN');checkSkills(c.skills);
  req(typeof c.identity==='string'&&c.identity.trim()&&typeof c.weakness==='string'&&c.weakness.trim(),'特徴と弱点');
  if(c.change==='REBALANCE'){req(c.legacy?.source==='Prototype 0.3 p.21'&&c.legacy.hp===8&&c.legacy.san===8,'元カード情報');checkSkills(c.legacy.skills);req(JSON.stringify(c.skills)===JSON.stringify(c.legacy.skills)&&JSON.stringify(c.ability)===JSON.stringify(c.legacy.ability),'旧技能・固有能力は変更しない');abilityText(c.legacy.ability)}
  else req(c.legacy===undefined,'新規カードに旧カード情報');
  const ab=abilityText(c.ability), skills=Object.fromEntries(SKILLS.map(s=>[s,c.skills[s]??4]));
  return {id:c.id,type:c.type,title:c.title,sourceVersion,artworkId:c.artworkId,artworkStatus:c.artworkStatus,change:c.change,category:null, effects:[],hp:c.hp,san:c.san,skills,ability:c.ability,abilityExecution:'NOT_IMPLEMENTED',identity:c.identity,weakness:c.weakness,...(c.legacy?{legacy:c.legacy}:{}),rulesText:'開始時：HP'+c.hp+'／SAN'+c.san+'。APは共通ルール。'+Object.entries(c.skills).map(([s,d])=>s+'D'+d).join('・')+'。未記載技能D4。'+ab};
}
function investigatorRoster(master,ids){
  req(Array.isArray(ids)&&ids.length>=2&&ids.length<=4,'開始人数2〜4');uniqueIds(ids,'探索者タイプ');
  return ids.map(id=>{const c=master.cards.find(c=>c.id===id&&c.type==='INVESTIGATOR');req(c,'不明な探索者: '+id);return {definitionId:id,maxHp:c.hp,hp:c.hp,maxSan:c.san,san:c.san,skills:{...c.skills},ability:structuredClone(c.ability)}})
}
// 旧0.3 p.4 の技能判定。重複有利/不利は真偽に集約、両方は相殺。
function checkSkill(sides,{advantage=false,disadvantage=false}={},rolls){
  req(dice.includes(sides),'技能ダイス');req(typeof advantage==='boolean'&&typeof disadvantage==='boolean','有利・不利');
  const twice=advantage!==disadvantage;req(Array.isArray(rolls)&&rolls.length===(twice?2:1),'技能ダイス個数');
  rolls.forEach(n=>int(n,1,sides,'出目'));const roll=twice?(advantage?Math.max(...rolls):Math.min(...rolls)):rolls[0];
  const result=roll===1?'FUMBLE':roll===2?'FAIL':roll===sides?'CRITICAL':'SUCCESS';
  return {roll,result,success:roll>=3,progress:roll===sides?2:roll>=3?1:0};
}
function skillDistribution(sides,mode='NORMAL'){
  req(['NORMAL','ADVANTAGE','DISADVANTAGE'].includes(mode),'判定モード');
  const count={FUMBLE:0,FAIL:0,SUCCESS:0,CRITICAL:0};let total=0;
  for(let x=1;x<=sides;x++)for(let y=1;y<=(mode==='NORMAL'?1:sides);y++){const result=checkSkill(sides,{advantage:mode==='ADVANTAGE',disadvantage:mode==='DISADVANTAGE'},mode==='NORMAL'?[x]:[x,y]);count[result.result]++;total++}
  req(total>0,'技能ダイス');return {...count,total,pSuccess:(count.SUCCESS+count.CRITICAL)/total,expectedProgress:(count.SUCCESS+2*count.CRITICAL)/total};
}

export { SKILLS,abilityText,compileInvestigator,investigatorRoster,checkSkill,skillDistribution };
