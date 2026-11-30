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
  function importWorkouts(){
    const account=actor(), target=promptEditor('导入运动 JSON');
    const file=field('Apple Watch 羽毛球运动 JSON','file','',{type:'file',accept:'.json,application/json',required:''});
    target.append(node('p','读取羽毛球运动日期、起止时间、时长、来源、运动标识和可选活动能量。保存至当前账本后，已登录设备会同步到该账号。','hint'));
    submit(async ()=>{
      ensure(account);
      if(file.files[0].size>1024*1024)throw Error('JSON 文件超过 1 MB，请拆分文件。');
      const parsed=await SmartActivity.workouts(JSON.parse(await file.files[0].text()));
      ensure(account);
      const ids=new Set((state.extensions??[]).map(row=>row.id));
      const entries=parsed.filter(row=>!ids.has(row.id));
      if(!entries.length)throw Error('没有新的运动记录可导入。');
      const next={...state,extensions:[...(state.extensions??[]),...entries]};
      if(!L.valid(next))throw Error('导入记录超出容量或格式无效。');
      await persist(next,'已加入 '+entries.length+' 条待确认运动');
    });
  }
  const localTime=value=>value?new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit'}).format(new Date(value)):null;
  const details=row=>[localTime(row.start),row.minutes!=null?row.minutes+' 分钟':null,row.energy!=null?row.energy+' 千卡':null].filter(Boolean).join(' · ');
  function workoutEditor(id){
    const entry=SmartActivity.all(state,'workout').find(row=>row.id===id);
    if(!entry)return;
    const account=actor(), target=promptEditor('Apple Watch 运动');
    target.append(node('p',[entry.date,details(entry)].filter(Boolean).join(' · '),'hint'));
    if(entry.status==='created'||entry.status==='linked'){
      $('save-top').hidden=$('save-editor').hidden=true;
      const undo=button('撤销导入',()=>safe(async()=>{
        ensure(account);
        const creates=entry.status==='created';
        if(!confirm(creates?'撤销会删除本次导入创建的运动记录，培训课时按流水重新计算。继续吗？':'解除关联并删除导入的运动数据？已有运动保留。'))return;
        const linked=SmartActivity.target(state,entry.targetType,entry.targetId);
        let next=SmartActivity.remove(state,id);
        if(creates&&linked)next=entry.targetType==='records'?L.change(next,'records',linked.id,null):Life.remove(next,'activities',linked.id);
        await persist(next,'已撤销导入');$('editor').close();
      }));
      undo.className='delete-record';target.append(undo);
      return;
    }
    const options=Life.activities(state).filter(row=>row.date===entry.date)
      .sort((a,b)=>{const distance=row=>entry.minutes&&row.minutes?Math.abs(row.minutes-entry.minutes):Infinity;return distance(a)-distance(b)||a.id.localeCompare(b.id)})
      .filter(row=>!SmartActivity.all(state,'workout').some(value=>value.id!==id&&SmartActivity.matches(value,SmartActivity.ref(row))));
    const possible=SmartActivity.all(state,'workout').some(row=>row.id!==id&&row.date===entry.date
      &&(!entry.start||!row.start||Math.abs(Date.parse(entry.start)-Date.parse(row.start))<=15*60000));
    if(options.length||possible)target.append(node('p','存在可能重复的运动。请核对时间和时长后选择关联或新建。','hint'));
    const choice=field('处理方式','choice','',{required:'',options:[
      ['','请选择'],['casual','新增日常打球'],['lesson','新增培训（扣 1 节课时）'],['link','关联已有运动'],['ignore','忽略']
    ]});
    const existing=field('已有运动','existing','',{options:[['','请选择'],...options.map(row=>[row.id,activityLabel(row)])]});
    const picks=node('div');
    target.append(picks);
    let selected=useFields(picks,configuredDefault());
    choice.onchange=existing.onchange=()=>{
      const row=options.find(value=>value.id===existing.value);
      picks.replaceChildren();
      selected=useFields(picks,choice.value==='link'&&row?existingUses(row):configuredDefault());
    };
    const remove=button('删除导入数据',()=>safe(async()=>{
      ensure(account);
      if(!confirm('确认永久删除该条导入数据？'))return;
      await persist(SmartActivity.remove(state,id),'已删除导入数据');$('editor').close();
    }));
    remove.className='delete-record';target.append(remove);
    submit(async form=>{
      ensure(account);
      const latest=SmartActivity.all(state,'workout').find(row=>row.id===id);
      if(latest?.status!==entry.status)throw Error('导入状态已更新，请重新打开。');
      let next=state, activity;
      if(form.choice==='ignore'){
        await persist(SmartActivity.change(state,{...entry,status:'ignored'}),'已忽略运动');return;
      }
      if(form.choice==='link'){
        activity=Life.activities(state).find(row=>row.id===form.existing&&row.date===entry.date);
        if(!activity)throw Error('请选择已有运动。');
        if(SmartActivity.all(state,'workout').some(row=>SmartActivity.matches(row,SmartActivity.ref(activity))))
          throw Error('该运动已有外部记录，请先解除关联。');
      }else if(form.choice==='lesson'){
        if(!confirm('登记为培训并扣除 1 节课时，确认继续？'))throw Error('已取消培训登记。');
        next=L.change(next,'records',null,{date:entry.date,kind:'lesson',qty:1,bonus:0,offset:0,cents:null,note:''});
        const record=next.records.at(-1);
        activity={...record,ledgerId:record.id};
      }else{
        next=Life.change(next,'activities',{date:entry.date,place:'',minutes:entry.minutes,note:'',expenseId:null});
        activity=next.activities.at(-1);
      }
      next=SmartActivity.change(next,{...entry,...SmartActivity.ref(activity),status:form.choice==='link'?'linked':'created'});
      next=SmartActivity.use(next,activity,selected());
      if(!L.valid(next))throw Error('运动关联未通过账本校验。');
      await persist(next,'运动已确认');
    });
  }
  return {available,usageEditor,defaultEditor,ratingEditor,importWorkouts,workoutEditor,details,amount,applyDefault};
})();
