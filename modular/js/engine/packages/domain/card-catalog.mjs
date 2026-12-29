import { SKILLS } from "./investigators.mjs";
import { compileEncounterCard } from "./encounter-catalog.mjs";
import { compileRoomItem } from "./room-item-catalog.mjs";
import { compileInvestigator } from "./investigators.mjs";
import { requireThat as req,int,uniqueIds } from "./invariants.mjs";
const TARGET={ALL_ELIGIBLE:'行動可能な未脱出全員',GAME:'事件全体',TEAM:'チーム',ACQUIRER:'獲得者',RANDOM_ELIGIBLE:'適格探索者1人をダイスで選択',ALL_UNESCAPED:'未脱出全員',SELF:'この敵',HIT_TARGET:'命中した対象'};
const TIMING={WHILE_ACTIVE:'有効中',ON_ROUND_END:'ラウンド終了時',ON_SETUP_REVEAL:'開始時公開',ON_DRAW_PENDING:'抽選時に保留し正体公開後に反映',ON_REVEAL:'公開時',ON_FINAL_ROOM:'最終室',ON_ACQUIRE:'獲得時（真相公開処理後）',ON_RESOLVE:'解決時',ON_THREAT_THRESHOLD:'脅威閾値到達',ON_OBJECTIVE_ACHIEVED:'目的達成時',AFTER_OBJECTIVE_HIT:'目的達成後の攻撃命中時'};
const BEHAVIOR={CHASE:'追跡',MOBILE:'移動型',GUARD:'守護'};
const SUP={DECIPHERING_ASSIST:'解読の助け：次の目的進捗技能判定に有利（自動消費）',KNOWN_ROUTE:'経路把握：既知の隣接部屋への通常移動1回を0APに（宣言）'};
const signed=n=>{int(n,-999,999,'効果量');req(n!==0,'ゼロ効果');return n>0?'+'+n:String(n)};
const assertKeys=(e,extra=[])=>req(Object.keys(e).every(k=>['type','target','timing',...extra].includes(k)), '未知の効果属性: '+e.type);
function effectText(e){
  req(e&&Object.hasOwn(TARGET,e.target)&&Object.hasOwn(TIMING,e.timing),'効果の対象・発動時点');
  const prefix=TIMING[e.timing]+'：',target=TARGET[e.target],k=e.type;
  const targetMust=(...t)=>req(t.includes(e.target),'効果対象の不整合: '+k);
  if(e.timing==='ON_DRAW_PENDING')req(k==='ADJUST_DIFFICULTY','保留抽選は難易度補正のみ');
  if(['ADJUST_DIFFICULTY','ADJUST_PREPARATION','ADJUST_THREAT','ADJUST_ESCAPE_DEADLINE'].includes(k)){
    assertKeys(e,['amount']);targetMust(k==='ADJUST_PREPARATION'?'TEAM':'GAME');
    return prefix+({ADJUST_DIFFICULTY:'難易度',ADJUST_PREPARATION:'共有準備',ADJUST_THREAT:'脅威度',ADJUST_ESCAPE_DEADLINE:'脱出猶予'}[k])+signed(e.amount);
  }
  if(k==='ADJUST_STAT'){assertKeys(e,['stat','amount']);targetMust('ACQUIRER','RANDOM_ELIGIBLE','ALL_UNESCAPED','HIT_TARGET');req(['HP','SAN'].includes(e.stat),'不正な能力値');return prefix+target+'：'+e.stat+signed(e.amount)}
  if(k==='GRANT_SUPPORT'){assertKeys(e,['support','count']);targetMust('TEAM');int(e.count,1,1,'支援回数');req(Object.hasOwn(SUP,e.support),'支援型');return prefix+'共有「'+SUP[e.support]+'」1回分'}
  if(k==='QUEUE_EVENT'){assertKeys(e,['count','deck','chainPolicy']);targetMust('GAME');int(e.count,1,1,'追加枚数');req(e.deck==='CURRENT_PHASE'&&e.chainPolicy==='EVIDENCE_EXTRA_EVENT','追加イベント型');return prefix+'現在フェーズ・難易度の追加イベント1枚（連鎖上限適用）'}
  if(k==='SPAWN_SPECIFIC_BOSS'){assertKeys(e,['bossId']);targetMust('GAME');req(/^B\d{2}$/.test(e.bossId),'強敵ID不正');return prefix+e.bossId+'を出現'}
  if(k==='CHANGE_BEHAVIOR'){assertKeys(e,['threatAtLeast','behavior']);targetMust('SELF');req(Object.hasOwn(BEHAVIOR,e.behavior),'行動型');if(e.timing==='ON_THREAT_THRESHOLD')int(e.threatAtLeast,0,6,'脅威閾値');else req(e.threatAtLeast===undefined,'不要な閾値');return prefix+(e.threatAtLeast===undefined?'':'脅威'+e.threatAtLeast+'以上で')+BEHAVIOR[e.behavior]+'に変更'}
  if(k==='SET_DEFENSE'){assertKeys(e,['value']);targetMust('SELF');int(e.value,0,99,'防御');return prefix+'防御'+e.value+'に変更'}
  if(k==='DO_NOT_RETREAT'){assertKeys(e);targetMust('SELF');return prefix+'撤退しない'}
  if(k==='CHOOSE_STAT_HEAL'){assertKeys(e,['stats','amount']);targetMust('RANDOM_ELIGIBLE');req(e.stats?.join(',')==='HP,SAN','回復候補');int(e.amount,1,99,'回復');return prefix+target+'：HPまたはSAN'+signed(e.amount)}
  if(k==='NEXT_MOVE_FREE'){assertKeys(e,['count']);targetMust('RANDOM_ELIGIBLE');int(e.count,1,1,'無料移動回数');return prefix+target+'：次の移動1回0AP'}
  if(k==='FIRST_OBSERVATION_DISADVANTAGE'){assertKeys(e);targetMust('GAME');req(e.timing==='WHILE_ACTIVE','暗闇タイミング');return prefix+'各ラウンド最初の観察判定に不利（懐中電灯で無効）'}
  if(k==='GRANT_FINAL_NEGOTIATION'){assertKeys(e);targetMust('TEAM');req(e.timing==='ON_REVEAL','黒幕タイミング');return prefix+'チームで最終室の交渉判定1回に有利'}
  if(k==='SPAWN_BOSS_CHOICE'){assertKeys(e,['bossIds']);targetMust('GAME');req(e.timing==='ON_FINAL_ROOM'&&Array.isArray(e.bossIds)&&e.bossIds.length===2&&e.bossIds.every(id=>/^B\d{2}$/.test(id)),'強敵抽選');uniqueIds(e.bossIds,'強敵候補');return prefix+'D6：1〜3 '+e.bossIds[0]+'／4〜6 '+e.bossIds[1]}
  if(['SCENARIO_ROUND_THREAT','SCENARIO_ROUND_CHECK','SCENARIO_CLOSE_EXIT'].includes(k)){
    req(e.timing==='ON_ROUND_END'&&Array.isArray(e.rounds)&&e.rounds.length>0&&new Set(e.rounds).size===e.rounds.length,'特殊状況ラウンド');e.rounds.forEach(r=>int(r,1,99,'特殊状況ラウンド'));
    const pre=prefix+e.rounds.join('・')+'ラウンド：';
    if(k==='SCENARIO_ROUND_THREAT'){assertKeys(e,['rounds','amount']);targetMust('GAME');return pre+'脅威'+signed(e.amount)}
    if(k==='SCENARIO_CLOSE_EXIT'){assertKeys(e,['rounds']);targetMust('GAME');return pre+'未探索出口1つを閉鎖'}
    assertKeys(e,['rounds','skill','stat','amount']);targetMust('ALL_ELIGIBLE');req(SKILLS.includes(e.skill)&&['HP','SAN'].includes(e.stat)&&e.amount<0,'特殊判定');return pre+target+'が'+e.skill+'判定、失敗時'+e.stat+signed(e.amount)
  }
  if(k==='NO_EFFECT'){assertKeys(e);targetMust('GAME');return prefix+'効果なし'}
  if(k==='NEXT_ROUND_AP'){assertKeys(e,['amount']);targetMust('RANDOM_ELIGIBLE');return prefix+target+'：次ラウンドAP'+signed(e.amount)}
  if(k==='SPAWN_NORMAL_ENEMY'){assertKeys(e,['count']);targetMust('GAME');int(e.count,1,1,'出現数');return prefix+'通常敵1体出現'}
  if(k==='MOVE_FARTHEST_ROOM'){assertKeys(e);targetMust('RANDOM_ELIGIBLE');return prefix+target+'：最遠部屋へ転送'}
  if(k==='NEXT_EMERGENCY_EXIT_THRESHOLD'){assertKeys(e,['amount']);targetMust('GAME');return prefix+'次の非常出口必要値'+signed(e.amount)}
  throw new Error('未対応の効果型: '+k);
}
function compileCatalog(files){
  req(Array.isArray(files)&&files.length>0,'カードセットなし');
  const cards=files.flatMap(file=>{
    req(file?.schemaVersion===1&&file.status==='REVIEW'&&typeof file.contentVersion==='string'&&Array.isArray(file.cards),'カードセット形式');
    return file.cards.map(c=>{
      req(typeof c.title==='string'&&c.title.length>0&&typeof c.artworkId==='string'&&c.artworkStatus==='NOT_CREATED','カード名/アート参照');
      if(['NORMAL_ENEMY','NORMAL_EVENT','MADNESS'].includes(c.type)||c.type==='BOSS'&&c.combat)return compileEncounterCard(c,file.contentVersion);
      if(c.type==='INVESTIGATOR')return compileInvestigator(c,file.contentVersion);
      if(['ROOM','ITEM'].includes(c.type))return compileRoomItem(c,file.contentVersion);
      const evidence=Array.isArray(c.onAcquireEffects);
      const type=evidence?'EVIDENCE':c.type;
      req(['EVIDENCE','SETTING','INCIDENT','SITUATION','MASTERMIND','MYTHOS','OBJECTIVE','BOSS','ESCAPE_EVENT'].includes(type),'カード種別');
      const prefix={EVIDENCE:'Q',SETTING:'S',INCIDENT:'C',SITUATION:'T',MASTERMIND:'K',MYTHOS:'M',OBJECTIVE:'G',BOSS:'B',ESCAPE_EVENT:'EX'}[type];
      req(new RegExp('^'+prefix+'[0-9]{2,}$').test(c.id),'IDと種別: '+c.id);
      const effects=evidence?c.onAcquireEffects.map(e=>({...e,timing:'ON_ACQUIRE'})):c.effects;
      req(Array.isArray(effects)&&effects.length>0,'効果なし: '+c.id);
      if(type==='EVIDENCE')req(['BENEFIT','COST','HAZARD','EVENT'].includes(c.category),'証拠分類');
      if(type==='ESCAPE_EVENT')req(['FORTUNE','CALM','ANOMALY','CRISIS','CALAMITY'].includes(c.category),'脱出分類');
      const scenarioAllowed={
        SETTING:{ON_SETUP_REVEAL:['NO_EFFECT']},
        INCIDENT:{ON_SETUP_REVEAL:['ADJUST_DIFFICULTY','ADJUST_PREPARATION','ADJUST_STAT','NO_EFFECT']},
        SITUATION:{ON_SETUP_REVEAL:['ADJUST_DIFFICULTY','ADJUST_PREPARATION','ADJUST_STAT','NO_EFFECT'],WHILE_ACTIVE:['FIRST_OBSERVATION_DISADVANTAGE'],ON_ROUND_END:['SCENARIO_ROUND_THREAT','SCENARIO_ROUND_CHECK','SCENARIO_CLOSE_EXIT']},
        MASTERMIND:{ON_DRAW_PENDING:['ADJUST_DIFFICULTY'],ON_REVEAL:['ADJUST_DIFFICULTY','ADJUST_THREAT','ADJUST_PREPARATION','GRANT_FINAL_NEGOTIATION','NO_EFFECT']},
        MYTHOS:{ON_DRAW_PENDING:['ADJUST_DIFFICULTY'],ON_REVEAL:['ADJUST_DIFFICULTY','ADJUST_THREAT','ADJUST_PREPARATION','NO_EFFECT'],ON_FINAL_ROOM:['SPAWN_SPECIFIC_BOSS','SPAWN_BOSS_CHOICE']},
        OBJECTIVE:{ON_DRAW_PENDING:['ADJUST_DIFFICULTY'],ON_REVEAL:['ADJUST_DIFFICULTY','ADJUST_THREAT','ADJUST_PREPARATION','NO_EFFECT']}
      };
      if(scenarioAllowed[type]){
        for(const e of effects){
          req(scenarioAllowed[type][e.timing]?.includes(e.type),'シナリオ種別と効果の不一致: '+c.id);
          if(e.type==='ADJUST_STAT')req(e.target==='RANDOM_ELIGIBLE','開始時被害の対象');
        }
        if(type==='MYTHOS')req(effects.filter(e=>e.timing==='ON_FINAL_ROOM').length===1,'強敵出現定義は1つ');
      }
      const lines=evidence?['証拠数+1（チーム共有）']:[];lines.push(...effects.map(effectText));
      if(type==='OBJECTIVE'){req(Array.isArray(c.hints)&&c.hints.length===2&&c.hints.every(h=>typeof h==='string'&&h.length>0),'ヒント');req(Array.isArray(c.skills)&&c.skills.length===3&&new Set(c.skills).size===3&&c.skills.every(h=>SKILLS.includes(h)),'目的技能');lines.unshift('目的進捗の技能：'+c.skills.join('・'));lines.unshift('ヒント1：'+c.hints[0],'ヒント2：'+c.hints[1])}
      if(type==='BOSS'){const b=c.enemy;int(b.baseHp,1,999,'強敵HP');int(b.defense,0,99,'防御');int(b.attackDice,4,20,'攻撃D');int(b.damage,1,999,'ダメージ');req(['HP','SAN'].includes(b.damageStat)&&Object.hasOwn(BEHAVIOR,b.initialBehavior)&&typeof b.weakness==='string','強敵定義');lines.unshift('HP'+b.baseHp+'／防御'+b.defense+'／攻撃D'+b.attackDice+'・'+b.damage+b.damageStat+'ダメージ／弱点：'+b.weakness+'／初期行動：'+BEHAVIOR[b.initialBehavior])}
      return {id:c.id,type,title:c.title,sourceVersion:file.contentVersion,artworkId:c.artworkId,artworkStatus:c.artworkStatus,change:c.change??'DRAFT',category:c.category??null,effects,rulesText:lines.join('。')+'。',...(c.flavorText?{flavorText:c.flavorText}:{}),...(c.enemy?{enemy:c.enemy}:{}),...(c.hints?{hints:c.hints,skills:c.skills}:{})};
    });
  });
  uniqueIds(cards.map(c=>c.id),'カードID');
  for(const c of cards)for(const e of c.effects)if(['SPAWN_SPECIFIC_BOSS','SPAWN_BOSS_CHOICE'].includes(e.type))for(const id of e.bossIds??[e.bossId])req(cards.some(b=>b.id===id&&b.type==='BOSS'),'参照先強敵が存在しません: '+id);
  return {schemaVersion:1,status:'REVIEW_PARTIAL',visibility:'AUTHORING_ONLY_NOT_GAME_DTO',standalonePlayable:false,cards};
}
function paperReference(catalog){
  return ['# THE UNKNOWN 共通カード効果一覧（試作）','','紙・Web共通の制作資料。ネタバレを含む。原カードの一部のみ移行済み、全カードセットや正式印刷PDFではない。','PATCHは既存カードの追加効果のみ。','数値・対象・例外は検証調整用。','',...catalog.cards.flatMap(c=>['## '+c.id+' '+c.title,'種別: '+c.type+' / '+c.change+' / '+c.sourceVersion,...(c.flavorText?[c.flavorText]:[]),...(c.type==='INVESTIGATOR'?['役割：'+c.identity,'弱点：'+c.weakness,'固有能力は実行未実装。']:[]),'',c.rulesText,''])].join('\n');
}

export { compileCatalog,paperReference };
