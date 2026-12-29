function requireThat(condition, message) { if (!condition) throw new RangeError(message); }
function int(value, min, max, name) { requireThat(Number.isSafeInteger(value) && value >= min && value <= max, name + ' が範囲外です'); return value; }
function id(value, name='ID') { requireThat(typeof value==='string' && value.trim().length>0 && value.length<=128, name+' が不正です'); return value; }
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
function uniqueIds(ids,name='ID') { requireThat(Array.isArray(ids),name+' の一覧が不正です'); ids.forEach(x=>id(x,name)); requireThat(new Set(ids).size===ids.length,name+' が重複しています'); return ids; }
function deepFreeze(x) { if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(deepFreeze);Object.freeze(x)}return x; }

export { requireThat,int,id,clamp,uniqueIds,deepFreeze };
