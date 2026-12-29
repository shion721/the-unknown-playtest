import { int,requireThat as req,uniqueIds } from "./invariants.mjs";
import { SKILLS } from "./investigators.mjs";
function keys(o,ks){req(o&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k)),'定義属性: '+o?.kind)}
function skills(x,n){req(Array.isArray(x)&&x.length===n&&x.every(v=>SKILLS.includes(v)),'部屋技能');uniqueIds(x,'部屋技能')}
function entryText(e){
  if(e===null)return '';
  switch(e?.kind){
    case 'SPAWN_NORMAL':keys(e,['kind']);return '初回進入：通常敵1体を出す。';
    case 'DRAW_EVENT':keys(e,['kind']);return '初回進入：通常イベント1枚を引く。';
    case 'SPAWN_BOSS':keys(e,['kind']);return '最終室配置時：神話存在カードに従い強敵1体を出す。';
    case 'LOSS':keys(e,['kind','stat','amount']);req(['HP','SAN'].includes(e.stat),'部屋損失能力');int(e.amount,1,12,'損失');return '初回進入：進入者の'+e.stat+'-'+e.amount+'。';
    case 'TELEPORT_FARTHEST':keys(e,['kind']);return '初回進入：進入者を公開済みの最遠部屋へ転送。同距離はダイスで均等選択。';
    default:throw new RangeError('未対応の部屋効果: '+e?.kind);
  }
}
function roomText(c){
  const a=c.action;req(a&&typeof a.kind==='string','部屋行動');
  switch(c.kind){
    case 'START':keys(a,['kind','ap']);req(c.id==='R00'&&c.exits===3&&a.kind==='EXIT'&&a.ap===1&&c.entry===null,'入口');return '開始地点。1APで脱出（再侵入不可）。';
    case 'FINAL':keys(a,['kind','ap']);req(c.id==='R11'&&c.exits===0&&a.kind==='OBJECTIVE'&&a.ap===1&&c.entry?.kind==='SPAWN_BOSS','最終室');return '人数別証拠閾値で解禁。目的カード指定技能で1APにつき1回作業。';
    case 'INVESTIGATE':keys(a,['kind','ap','skills']);req(a.kind==='INVESTIGATE'&&a.ap===1,'調査');skills(a.skills,2);return '1AP：'+a.skills.join('または')+'。成功で証拠1枚。2回目の失敗でもSAN-1で証拠1枚。調査済みは再獲得不可。';
    case 'SUPPLY':keys(a,['kind','ap','skills']);req(a.kind==='SUPPLY'&&a.ap===1,'補給');skills(a.skills,c.id==='R10'?2:0);return '1AP：'+(a.skills.length?a.skills.join('または')+'で成功した場合、':'')+'アイテム1枚。成功時は部屋につき1回。失敗時は再挑戦可。';
    case 'REST':keys(a,['kind','ap','heal','limit']);req(a.kind==='REST'&&a.ap===2&&a.heal===2&&a.limit==='PER_PLAYER','休息');return '2AP：HPまたはSANを2回復（各探索者1回）。同室に敵がいたら不可。';
    case 'HAZARD':keys(a,['kind']);req(a.kind==='NONE'&&c.entry!==null,'危険部屋');return '処理後も通常移動に使える。';
    default:throw new RangeError('部屋種別');
  }
}
function itemText(e){
  switch(e?.kind){
    case 'WEAPON_DAMAGE':keys(e,['kind','amount']);req(e.amount===2,'武器');return '戦闘判定成功時の基本ダメージ2。弾数管理なし。';
    case 'HEAL':keys(e,['kind','stat','amount','ap']);req(['HP','SAN'].includes(e.stat)&&e.ap===1,'回復');int(e.amount,1,3,'回復量');return '1AP：同室の自分か仲間の'+e.stat+'を'+e.amount+'回復。使用後捨てる。';
    case 'CANCEL_DISADVANTAGE':keys(e,['kind','source']);req(e.source==='DARKNESS_OR_BLACKOUT','不利無効');return '所持者の暗闇・停電による不利を無効化。';
    case 'ADVANTAGE':keys(e,['kind','scope']);req(e.scope==='R10_OR_STRENGTH_OBJECTIVE','有利');return '封鎖区画と筋力による目的判定に有利。';
    case 'OPTIONAL_MYTHOS_ADVANTAGE':keys(e,['kind','sanCost']);req(e.sanCost===1,'代償');return '神話判定に有利を得てもよい。選んだら判定後SAN-1。';
    case 'PREVENT_SAN_LOSS':keys(e,['kind','amount']);req(e.amount===2,'SAN軽減');return '即時：自身のSAN損失を最大2点打ち消し、捨てる。';
    case 'SUPPRESS_ENEMY':keys(e,['kind','ap']);req(e.ap===1,'牽制');return '1AP：同室の敵1体を牽制。次の敵フェーズは行動しない。使用後捨てる。';
    case 'CANCEL_ENTRY':{
      keys(e,['kind','scope']);const label={HP_LOSS:'自身へのHP損失',SAN_LOSS:'自身へのSAN損失',TELEPORT:'自身への強制転送',ROOM_HAZARD:'その部屋の初回進入効果'}[e.scope];
      req(label,'無効化の対象');return '部屋公開直後・効果処理前に宣言：'+label+'を1回無効化し、捨てる（0AP）。最終室の強敵・独立したシナリオ/脅威/イベント効果は不可。';
    }
    default:throw new RangeError('未対応のアイテム効果: '+e?.kind);
  }
}
function compileRoomItem(c,sourceVersion){
  const common={id:c.id,type:c.type,title:c.title,sourceVersion,artworkId:c.artworkId,artworkStatus:c.artworkStatus,change:c.change,category:null,effects:[],source:c.source};
  req(['IMPORT','NEW'].includes(c.change)&&typeof c.source==='string'&&c.source.length>0,'カード由来');
  if(c.type==='ROOM'){
    req(/^R\d{2}$/.test(c.id),'部屋ID');int(c.exits,0,3,'未探索出口');
    req(c.id==='R00'?c.kind==='START':c.id==='R11'?c.kind==='FINAL':!['START','FINAL'].includes(c.kind)&&c.exits>=1,'特別部屋区別');
    const action=roomText(c),entry=entryText(c.entry);
    req(c.entry?.kind!=='SPAWN_BOSS'||c.kind==='FINAL','強敵出現場所');
    return {...common,kind:c.kind,exits:c.exits,action:c.action,entry:c.entry,rulesText:'未探索出口'+c.exits+'。'+entry+action};
  }
  req(c.type==='ITEM'&&/^P\d{2}$/.test(c.id)&&['EQUIPMENT','CONSUMABLE'].includes(c.kind),'アイテムID/種別');
  const equip=['WEAPON_DAMAGE','CANCEL_DISADVANTAGE','ADVANTAGE','OPTIONAL_MYTHOS_ADVANTAGE'].includes(c.effect?.kind);
  req(c.kind===(equip?'EQUIPMENT':'CONSUMABLE'),'装備・消耗品の区別');
  const text=itemText(c.effect);
  return {...common,kind:c.kind,effect:c.effect,rulesText:(c.kind==='EQUIPMENT'?'装備：':'消耗品：')+text+'所持枠2。'};
}

export { entryText,compileRoomItem };
