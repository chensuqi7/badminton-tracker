'use strict';

const SmartActivity = (() => {
  const tags=['弹性好','控制稳定','手感偏硬','手感偏软','击球清晰','出球轻松','耐用','后期掉磅明显'];
  const all=(state,kind)=>(state.extensions??[]).filter(row=>row.kind===kind);
  const equipment=(state,id)=>Life.all(state,'equipment').find(row=>row.type==='racket'&&row.id===id);
  const target=(state,type,id)=>type==='records'?state.records.find(row=>row.id===id&&Ledger.training(row))
    :type==='activities'?Life.all(state,'activities').find(row=>row.id===id):undefined;
  const ref=row=>({targetId:row.ledgerId??row.id,targetType:row.ledgerId?'records':'activities'});
  const matches=(a,b)=>a.targetType===b.targetType&&a.targetId===b.targetId;
  const stringing=(state,id)=>Life.all(state,'stringings').find(row=>row.id===id);
  const paymentTarget=(state,row)=>row.targetType==='expenses'?state.expenses.some(r=>r.id===row.targetId)
    :row.targetType==='records'&&state.records.some(r=>r.id===row.targetId&&r.kind==='purchase');
  function prune(state){
    if(state.extensions===undefined)return state;
    const extensions=state.extensions.flatMap(row=>{
      if(row.kind==='usage')return equipment(state,row.equipmentId)&&target(state,row.targetType,row.targetId)?[row]:[];
      if(row.kind==='default-racket')return equipment(state,row.equipmentId)?[row]:[];
      if(row.kind==='string-rating')return stringing(state,row.targetId)?[row]:[];
      if(row.kind==='payment')return paymentTarget(state,row)?[row]:[];
      if(row.kind==='workout'&&row.targetId&&!target(state,row.targetType,row.targetId))
        return [{...row,status:'pending',targetId:null,targetType:null}];
      return [row];
    });
    return {...state,extensions};
  }
  const change=(state,row)=>({...state,rules:state.rules??[],extensions:[...(state.extensions??[]).filter(item=>item.id!==row.id),row]});
  const remove=(state,id)=>({...state,extensions:(state.extensions??[]).filter(row=>row.id!==id)});
  function move(state,from,to){
    if(state.extensions===undefined)return state;
    return {...state,extensions:state.extensions.map(row=>
      ['usage','workout'].includes(row.kind)&&matches(row,from)?{...row,...to}:row)};
  }
  function use(state,activity,ids){
    const key=ref(activity);
    let next={...state,extensions:(state.extensions??[]).filter(row=>row.kind!=='usage'||!matches(row,key))};
    for(const equipmentId of new Set(ids)){
      if(!equipment(state,equipmentId))throw Error('所选球拍已更新，请重新选择。');
      const existing=all(state,'usage').find(row=>matches(row,key)&&row.equipmentId===equipmentId);
      next=change(next,existing??{...key,id:crypto.randomUUID(),kind:'usage',equipmentId});
    }
    return next;
  }
  const iso=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
  const integer=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
  function valid(items){
    if(!Array.isArray(items)||items.length>3000||new Set(items.map(item=>item?.id)).size!==items.length)return false;
    const key=item=>JSON.stringify([item.targetType,item.targetId,item.equipmentId]);
    const unique=(kind,selector)=>{const rows=items.filter(row=>row?.kind===kind);return new Set(rows.map(selector)).size===rows.length};
    return unique('usage',key)&&unique('string-rating',row=>row.targetId)
      &&items.every(row=>{
        if(typeof row?.id!=='string'||!row.id||row.id.length>128)return false;
        const targetOK=['records','activities'].includes(row.targetType)&&typeof row.targetId==='string'&&!!row.targetId;
        switch(row.kind){
          case 'usage':return targetOK&&typeof row.equipmentId==='string'&&!!row.equipmentId;
          case 'default-racket':return row.id==='default-racket'&&typeof row.equipmentId==='string'&&!!row.equipmentId;
          case 'string-rating':return typeof row.targetId==='string'&&integer(row.stars,1,5)&&typeof row.note==='string'&&row.note.length<=300
            &&Array.isArray(row.tags)&&row.tags.every(tag=>tags.includes(tag))&&(row.ended===null||Life.date(row.ended));
          case 'payment':return /^(wechat|alipay)-([0-9a-f]{64}|unkeyed-[0-9a-f-]{36})$/.test(row.id)&&['records','expenses'].includes(row.targetType)&&typeof row.targetId==='string'&&!!row.targetId&&typeof row.refund==='boolean'&&(!row.refund||Life.date(row.date)&&integer(row.cents,1,100000000000));
          case 'workout':return Life.date(row.date)&&row.source==='apple-watch'&&['pending','ignored','linked','created'].includes(row.status)
            &&(row.start===null||iso(row.start))&&(row.end===null||iso(row.end))
            &&(!row.start||!row.end||Date.parse(row.start)<Date.parse(row.end))
            &&(row.minutes===null||integer(row.minutes,1,1440))&&(row.energy===null||integer(row.energy,0,100000))
            &&(['linked','created'].includes(row.status)?targetOK:row.targetId===null&&row.targetType===null);
          default:return false;
        }
      })&&unique('workout',row=>row.targetId?JSON.stringify([row.targetType,row.targetId]):row.id);
  }
  function validRefunds(state){
    const events=all(state,'payment').filter(row=>row.refund);
    if(!events.length)return true;
    const expenses=new Map(Ledger.expenses(state).map(row=>[row.id,row]));
    const ids=new Set();
    for(const row of events){
      const id=row.targetType==='records'?'purchase:'+row.targetId:row.targetId;
      const expense=expenses.get(id);
      if(!expense||row.date<expense.date)return false;
      ids.add(id);
    }
    return [...ids].every(id=>{
      const expense=expenses.get(id);
      return Ledger.refunds(state,expense).reduce((sum,row)=>sum+row.cents,0)<=expense.cents;
    });
  }
  async function workouts(json){
    const rows=Array.isArray(json)?json:json?.workouts;
    if(!Array.isArray(rows)||rows.length>300)throw Error('请选择含有 workouts 数组的 JSON，每次最多 300 条。');
    const result=new Map();
    for(const row of rows){
      if(!row||!['badminton','羽毛球'].includes(row.type)||!Life.date(row.date)
        ||row.source!=='apple-watch'||(row.externalId!=null&&(typeof row.externalId!=='string'||row.externalId.length>128)))
        throw Error('仅接受来源明确的 Apple Watch 羽毛球记录。');
      const id=row.externalId?.trim()?await hash('watch-',row.externalId.trim()):'watch-unkeyed-'+crypto.randomUUID();
      const item={id,kind:'workout',date:row.date,source:'apple-watch',start:row.start??null,end:row.end??null,
        minutes:row.minutes??null,energy:row.energy??null,status:'pending',targetId:null,targetType:null};
      if(!valid([item]))throw Error('运动时间、时长或活动能量格式无效。');
      result.set(id,item);
    }
    return [...result.values()];
  }
  async function hash(prefix,value){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return prefix+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  function gear(state,id,today){
    const item=equipment(state,id);
    const activities=all(state,'usage').filter(row=>row.equipmentId===id).flatMap(row=>{
      const entry=target(state,row.targetType,row.targetId);
      if(!entry||entry.date>today)return [];
      const workout=all(state,'workout').find(detail=>matches(detail,row));
      return [{...entry,minutes:entry.minutes??workout?.minutes??null}];
    }).sort((a,b)=>b.date.localeCompare(a.date));
    const expenses=new Map(state.expenses.map(row=>[row.id,row]));
    const net=row=>{
      const expense=expenses.get(row.expenseId);
      return expense?expense.cents-Ledger.refunds(state,expense).filter(row=>row.date<=today).reduce((sum,row)=>sum+row.cents,0):row.cents;
    };
    const strings=Life.all(state,'stringings').filter(row=>row.equipmentId===id&&row.date<=today)
      .sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt));
    const cycles=strings.map((row,index)=>{
      const rating=all(state,'string-rating').find(value=>value.targetId===row.id);
      const end=[row.broken,rating?.ended,strings[index+1]?.date].filter(date=>date&&date>=row.date&&date<=today).sort()[0]??null;
      const days=Math.round((Date.parse(end??today)-Date.parse(row.date))/86400000);
      return {row,rating,end,days,cost:net(row),
        uses:activities.filter(activity=>activity.date>=row.date&&(!end||activity.date<end)).length};
    });
    const costs=[item?net(item):null,...cycles.map(cycle=>cycle.cost)];
    const known=costs.filter(value=>value!==null&&value!==undefined);
    const total=known.length?known.reduce((sum,value)=>sum+value,0):null;
    const maintenance=cycles.filter(cycle=>cycle.cost!=null);
    return {activities,cycles,current:cycles.at(-1)?.end===null?cycles.at(-1):null,total,
      coverage:known.length+'/'+costs.length,
      maintenance:maintenance.length?maintenance.reduce((sum,cycle)=>sum+cycle.cost,0):null,
      average:total!==null&&activities.length?Math.round(total/activities.length):null,
      minutes:activities.some(row=>row.minutes!==null)?activities.reduce((sum,row)=>sum+(row.minutes??0),0):null,
      month:activities.filter(row=>row.date.startsWith(today.slice(0,7))).length};
  }
  return {tags,all,ref,matches,equipment,target,prune,change,remove,move,use,valid,validRefunds,workouts,gear};
})();
