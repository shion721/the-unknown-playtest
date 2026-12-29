import { int,requireThat as req } from "./invariants.mjs";
import { SKILLS } from "./investigators.mjs";
const behavior={GUARD:'守護',MOBILE:'移動型',CHASE:'追跡'};
function keys(o,ks){req(o&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k)),'効果属性: '+o?.kind)}
const val=(r,min,max)=>{int(r.value,min,max,'数値');return r.value};
const amt=(r,min=1,max=12)=>{int(r.amount,min,max,'効果量');return r.amount};
function traitText(r,phase){
  const prefix=phase==='threshold'?['at']:[];if(phase==='threshold')int(r.at,1,6,'脅威閾値');
  function only(phases,extra=[]){req(phases.includes(phase),'敵効果タイミング');keys(r,['kind',...prefix,...extra])}
  switch(r.kind){
    case 'ATTACK_DICE':only(['threshold'],['value']);req([4,6,8,10,12].includes(r.value),'攻撃ダイス');return '攻撃D'+r.value;
    case 'DAMAGE_STAT':only(['threshold'],['value']);req(['HP','SAN'].includes(r.value),'ダメージ種');return '攻撃を'+r.value+'に適用';
    case 'DEFENSE':only(['threshold'],['value']);return '防御'+val(r,0,9);
    case 'BEHAVIOR':only(['threshold','objective'],['value']);req(behavior[r.value],'行動種');return behavior[r.value];
    case 'DAMAGE_BONUS':only(['objective'],['amount']);return '基本ダメージ+'+amt(r);
    case 'NEGOTIATE_DEFEAT':only(['trait']);return '交渉成功で撃退（1AP）';
    case 'MEDICINE_SUPPRESS':only(['trait']);return '医学成功で次の敵フェーズ停止（1AP）';
    case 'OPTIONAL_SAN_INSTEAD':only(['trait'],['amount']);return '命中時HPの代わりSAN-'+amt(r)+'を選択可（SAN攻撃時は対象外）';
    case 'GLOBAL_LOWEST_HP':only(['threshold']);return '全探索者のうちHP最低を追う';
    case 'MOVE_LIMIT':only(['threshold'],['value']);return '移動最大'+val(r,1,2)+'部屋、移動時攻撃なし';
    case 'HEAL_OTHER':only(['trait','threshold'],['amount']);return '同室の傷ついた他の敵1体を優先してHP'+amt(r)+'回復（攻撃の代わり）';
    case 'AP_LOSS_ON_HIT':only(['threshold'],['amount']);return '命中した探索者の次ラウンドAP-'+amt(r);
    case 'SAN_LOSS_ON_HIT':only(['threshold'],['amount']);return '命中時SAN-'+amt(r)+'追加';
    case 'RETREAT':only(['objective']);return 'ただちに撤退';
    case 'NEXT_ROUND_DEADLINE':only(['objective']);return '脱出期限を次ラウンド終了までに短縮';
    case 'SPAWN_NORMAL':only(['objective']);return '同室に通常敵1体';
    case 'HEAL_SELF':only(['objective'],['amount']);return 'HP'+amt(r)+'回復（最大まで）';
    case 'THREAT':only(['objective'],['amount']);return '脅威+'+amt(r);
    default:throw new RangeError('未対応の敵能力: '+r.kind)
  }
}
function actionText(a,nested=false){
  switch(a.kind){
    case 'STAT':keys(a,['kind','stat','amount','target']);req(['HP','SAN'].includes(a.stat)&&['TARGET','ALL_UNESCAPED'].includes(a.target),'イベント対象');int(a.amount,-12,12,'増減');req(a.amount!==0,'ゼロ効果');return (a.target==='TARGET'?'対象':'未脱出全員')+'の'+a.stat+(a.amount>0?'+':'')+a.amount;
    case 'SKILL_CHECK':keys(a,['kind','skill','success','fail']);req(!nested&&SKILLS.includes(a.skill)&&Array.isArray(a.success)&&Array.isArray(a.fail),'技能イベント');return '対象が'+a.skill+'判定。成功：'+(a.success.map(a=>actionText(a,true)).join('・')||'効果なし')+'。失敗：'+(a.fail.map(a=>actionText(a,true)).join('・')||'効果なし');
    case 'NEXT_AP_LOSS':keys(a,['kind','amount']);return '次ラウンドAP-'+amt(a);
    default:{
      const names={SPAWN_NORMAL:'対象の部屋に通常敵1体',BLACKOUT:'次ラウンド終了まで観察判定不利（懐中電灯で無効）',EVIDENCE:'対象が証拠1枚獲得',ITEM:'対象がアイテム1枚獲得',CLOSE_EXIT:'公開済み未探索出口1本を選択して閉じる。接続済み通路は維持',NONE:'効果なし',NEXT_OBSERVATION_DISADVANTAGE:'次の観察判定は不利',NEXT_EXPLORE_SAN_LOSS:'次の新部屋探索でSAN-1',NEXT_AID_CANCEL:'次に仲間の援護を受ける判定は援護による有利を得ない',NEXT_CHECK_ADVANTAGE_SAN_COST:'次の判定は有利、判定後SAN-1'};
      req(Object.hasOwn(names,a.kind),'未対応の異変効果: '+a.kind);keys(a,['kind']);return names[a.kind];
    }
  }
}
function compileEncounterCard(c,sourceVersion){
  const common={id:c.id,type:c.type,title:c.title,sourceVersion,artworkId:c.artworkId,artworkStatus:c.artworkStatus,change:c.change,category:c.category??null,effects:[],source:c.source};
  req(['IMPORT','NEW'].includes(c.change)&&typeof c.source==='string','カード由来');
  if(['NORMAL_ENEMY','BOSS'].includes(c.type)){
    req(new RegExp('^'+(c.type==='BOSS'?'B':'N')+'[0-9]{2}$').test(c.id),'敵ID');
    const x=c.combat;keys(x,['baseHp','defense','attackDice','damage','damageStat','initialBehavior','weakness','traits','thresholds','objective']);
    int(x.baseHp,1,999,'敵HP');int(x.defense,0,9,'防御');int(x.damage,1,3,'基本ダメージ');
    req([4,6,8,10,12].includes(x.attackDice)&&['HP','SAN'].includes(x.damageStat)&&behavior[x.initialBehavior],'敵基礎能力');
    req(c.type==='BOSS'?SKILLS.includes(x.weakness):x.weakness===null&&x.initialBehavior==='MOBILE'&&x.objective.length===0,'敵弱点/通常敵');
    req(Array.isArray(x.traits)&&Array.isArray(x.thresholds)&&Array.isArray(x.objective),'敵能力一覧');
    const lines=['HP'+x.baseHp+'／防御'+x.defense+'／攻撃D'+x.attackDice+'・'+x.damage+x.damageStat+'ダメージ／'+behavior[x.initialBehavior]+(x.weakness?'／弱点：'+x.weakness:'')];
    for(const r of x.traits)lines.push(traitText(r,'trait'));
    for(const r of x.thresholds)lines.push('脅威'+r.at+'以上：'+traitText(r,'threshold'));
    for(const r of x.objective)lines.push('目的達成：'+traitText(r,'objective'));
    return {...common,enemy:{baseHp:x.baseHp,defense:x.defense,attackDice:x.attackDice,damage:x.damage,damageStat:x.damageStat,initialBehavior:x.initialBehavior,weakness:x.weakness},combat:x,rulesText:lines.join('。')+'。'};
  }
  req(c.type==='NORMAL_EVENT'&&/^E\d{2}$/.test(c.id)||c.type==='MADNESS'&&/^F\d{2}$/.test(c.id),'異変ID');
  if(c.type==='NORMAL_EVENT')req(['FORTUNE','CALM','ANOMALY','CRISIS','CALAMITY'].includes(c.category),'イベント分類');
  req(Array.isArray(c.actions)&&c.actions.length>0,'効果一覧');
  return {...common,actions:c.actions,rulesText:c.actions.map(a=>actionText(a)).join('。')+'。'};
}

export { compileEncounterCard };
