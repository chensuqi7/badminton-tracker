'use strict';

const SmartActivityUI = (() => {
  const available=()=>!cloud.status().account||Boolean(cloud.status().account.extensions);
  const rackets=()=>Life.all(state,'equipment').filter(row=>row.type==='racket');
  const actor=()=>cloud.status().account?.id;
  const byDate=(a,b)=>b.date.localeCompare(a.date);
  const activityTitle=row=>row.type==='training'?L.kinds[row.kind]:'日常打球';
  const activityLabel=row=>[row.date,activityTitle(row),row.note].filter(Boolean).join(' · ');
  const amount=value=>value==null?'暂无足够数据':money(value);
  function ensure(account){
    if(account!==actor()||!available())throw Error('账号或同步状态已变更，请重新打开。');
  }
  function useFields(target,ids){
    const controls=new Map();
    if(rackets().length)target.append(node('p','使用球拍','field-caption'));
    for(const racket of rackets()){
      const check=checkboxField(target,racket.name,'racket');
      check.checked=ids.includes(racket.id);
      controls.set(racket.id,check);
    }
    return ()=>[...controls].filter(([,check])=>check.checked).map(([id])=>id);
  }
  const existingUses=row=>SmartActivity.all(state,'usage').filter(value=>SmartActivity.matches(value,SmartActivity.ref(row))).map(value=>value.equipmentId);
  const configuredDefault=()=>SmartActivity.all(state,'default-racket').map(row=>row.equipmentId).filter(id=>SmartActivity.equipment(state,id));
  function applyDefault(next,activity){
    const ids=configuredDefault();
    return ids.length?SmartActivity.use(next,activity,ids):next;
  }
  function usageEditor(gearId){
    const target=promptEditor('关联运动与球拍'), account=actor();
    const activities=Life.activities(state).sort(byDate);
    const selected=field('运动记录','activity','',{required:'',options:[['','请选择运动记录'],...activities.map(row=>[row.id,activityLabel(row)])]});
    const controls=node('div');
    target.append(controls);
    let readUses=()=>[];
    selected.onchange=()=>{
      controls.replaceChildren();
      const activity=activities.find(row=>row.id===selected.value);
      if(activity){
        const ids=existingUses(activity);
        readUses=useFields(controls,ids.includes(gearId)?ids:[...ids,gearId]);
      }
    };
    submit(async form=>{
      ensure(account);
      const activity=Life.activities(state).find(row=>row.id===form.activity);
      if(!activity)throw Error('所选运动已不存在。');
      await persist(SmartActivity.use(state,activity,readUses()),'球拍使用已保存');
    });
  }
  function defaultEditor(){
    const account=actor();
    promptEditor('默认球拍');
    field('用于以后新增的运动','equipment',configuredDefault()[0]??'',{options:[
      ['','不设置'],...rackets().map(row=>[row.id,row.name])
    ]});
    submit(async form=>{
      ensure(account);
      const next=form.equipment
        ?SmartActivity.change(state,{id:'default-racket',kind:'default-racket',equipmentId:form.equipment})
        :SmartActivity.remove(state,'default-racket');
      await persist(next,'默认球拍已保存');
    });
  }
  function ratingEditor(stringId){
    const row=Life.all(state,'stringings').find(value=>value.id===stringId);
    if(!row)throw Error('穿线记录不存在。');
    const account=actor();
    const existing=SmartActivity.all(state,'string-rating').find(value=>value.targetId===stringId);
    const target=promptEditor('球线手感评价');
    field('主观评分','stars',String(existing?.stars??5),{options:[1,2,3,4,5].map(stars=>[String(stars),'★'.repeat(stars)])});
    field('更换日期（可选）','ended',existing?.ended??'',{type:'date',min:row.date});
    field('评价备注','note',existing?.note??'',{maxlength:'300'});
    const controls=SmartActivity.tags.map(tag=>{
      const check=checkboxField(target,tag);
      check.checked=existing?.tags.includes(tag)??false;
      return [tag,check];
    });
    submit(async form=>{
      ensure(account);
      const next=SmartActivity.change(state,{id:existing?.id??crypto.randomUUID(),kind:'string-rating',targetId:stringId,
        stars:Number(form.stars),ended:form.ended||null,note:form.note.trim(),tags:controls.filter(([,check])=>check.checked).map(([tag])=>tag)});
      await persist(next,'球线评价已保存');
    });
  }
  return {available,usageEditor,defaultEditor,ratingEditor,amount,applyDefault};
})();
