'use strict';

const SmartActivityUI = (() => {
  const available=()=>!cloud.status().account||Boolean(cloud.status().account.extensions);
  const actor=()=>cloud.status().account?.id;
  const amount=value=>value==null?'暂无足够数据':money(value);
  function ensure(account){
    if(account!==actor()||!available())throw Error('账号或同步状态已变更，请重新打开。');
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
  return {available,ratingEditor,amount};
})();
