'use strict';

const LifeUI = (() => {
  const categories=()=>L.categories.map(c=>[c,c]);
  const choice=items=>Object.entries(items);
  const dateField=(value)=>field('日期','date',value,{type:'date',required:''});
  const noteField=value=>field('备注','note',value,{maxlength:'300'});
  const save=(next,message)=>{
    if(!L.valid(next))throw Error('请核对日期、金额与关联数据。');
    return persist(next,message);
  };
  const byDate=rows=>[...rows].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
  function expenseFields(row,category){
    const used=new Set(Life.collections.flatMap(name=>Life.all(state,name).filter(x=>x.id!==row?.id).map(x=>x.expenseId)));
    const choices=state.expenses.filter(x=>!used.has(x.id)&&(!category||x.category===category));
    field('消费联动','link',row?(row.expenseId?'keep':'none'):'auto',{options:[
      ...(row?.expenseId?[['keep','保留关联与账单金额'],['update','同步更新关联账单金额']]:[]),
      ['auto','按填写金额新增消费'],['existing','关联已有消费'],['none','仅保存档案']
    ]});
    field('已有消费','expenseId','',{options:[['','请选择'],...choices.map(x=>[x.id,x.date+' · '+x.item+' · '+money(x.cents)])]});
    field('金额（元，可选）','amount',row?.cents==null?'':row.cents/100,yuan);
  }
  function resolveExpense(next,row,form,category,name){
    const amount=cents(form.amount);
    let id=null;
    if(form.link==='keep'||form.link==='update'){
      id=row?.expenseId;
      if(!id)throw Error('关联账单不存在。');
      if(form.link==='update'){
        const old=next.expenses.find(x=>x.id===id);
        if(!old||amount===null)throw Error('请填写关联账单金额。');
        next=L.change(next,'expenses',id,{...old,cents:amount},{deferValidation:true});
      }
    }else if(form.link==='existing'){
      id=form.expenseId;
      if(!next.expenses.some(x=>x.id===id))throw Error('请选择已有消费。');
    }else if(form.link==='auto'&&amount!==null){
      next=L.change(next,'expenses',null,{date:form.date,cents:amount,item:name,category,note:form.note,source:'manual',businessId:null},{deferValidation:true});
      id=next.expenses.at(-1).id;
    }
    return {next,id,amount};
  }
  function removeEntry(container,name,row){
    const control=button('删除记录',()=>safe(async()=>{
      if(name==='equipment'&&Life.all(state,'stringings').some(x=>x.equipmentId===row.id)){
        throw Error('这件装备有穿线历史，请将状态改为已退役或已出售，以保留历史。');
      }
      if(!confirm('确认删除此记录？历史消费默认保留。'))return;
      let next=Life.remove(state,name,row.id);
      if(row.expenseId&&confirm('这笔关联支出也是错误录入，需要一并撤销吗？'))
        next=L.change(next,'expenses',row.expenseId,null,{deferValidation:true});
      await save(next,'已删除记录');$('editor').close();
    }));
    control.className='delete-record';
    container.append(control);
  }
  function activityEditor(row,selected=L.today()){
    const target=promptEditor(row?'编辑日常打球':'补记日常打球');
    dateField(row?.date??selected);
    noteField(row?.note);
    expenseFields(row,'打球费用');
    if(row)removeEntry(target,'activities',row);
    submit(async form=>{
      const {next,id}=resolveExpense(state,row,form,'打球费用','日常打球');
      let draft=Life.change(next,'activities',{id:row?.id,date:form.date,minutes:row?.minutes??null,place:row?.place??'',note:form.note,expenseId:id});
      if(!row)draft=SmartActivityUI.applyDefault(draft,draft.activities.at(-1));
      await save(draft,'日常打球已保存');
    });
  }
  function equipmentEditor(row){
    const target=promptEditor(row?'编辑装备':'新增装备');
    field('装备类型','type',row?.type??'racket',{options:choice(Life.types)});
    field('名称','name',row?.name,{required:'',maxlength:100});
    field('品牌','brand',row?.brand,{maxlength:100});
    field('型号','model',row?.model,{maxlength:100});
    field('规格（可选）','spec',row?.spec,{maxlength:100});
    field('状态','status',row?.status??'active',{options:choice(Life.statuses)});
    field('购买日期','date',row?.date??L.today(),{type:'date',required:''});
    noteField(row?.note);
    field('其他装备支出类别','category','其他',{options:categories()});
    expenseFields(row);
    if(row)removeEntry(target,'equipment',row);
    submit(async form=>{
      const category=['racket','bag'].includes(form.type)?'球拍装备':['shoes','apparel'].includes(form.type)?'球鞋服饰':form.category;
      const {next,id,amount}=resolveExpense(state,row,form,category,form.name.trim());
      await save(Life.change(next,'equipment',{id:row?.id,type:form.type,name:form.name.trim(),brand:form.brand,model:form.model,spec:form.spec,
        status:form.status,date:form.date,note:form.note,cents:amount,expenseId:id}),'装备已保存');
    });
  }
  function stringEditor(gear,row){
    const target=promptEditor(row?'编辑穿线':'登记穿线');
    dateField(row?.date??L.today());
    field('球线品牌','brand',row?.brand,{maxlength:100});
    field('球线型号','model',row?.model,{required:'',maxlength:100});
    for(const [label,key] of [['主线磅数（可作统一磅数）','main'],['横线磅数','cross']])
      field(label,key,row?.[key],{type:'number',min:'0.01',max:100,step:'.01'});
    field('门店（可选）','shop',row?.shop,{maxlength:120});
    field('更换原因（可选）','reason',row?.reason,{maxlength:300});
    field('断线日期（可选）','broken',row?.broken,{type:'date'});
    noteField(row?.note);
    expenseFields(row,'穿线维护');
    if(row)removeEntry(target,'stringings',row);
    submit(async form=>{
      const {next,id,amount}=resolveExpense(state,row,form,'穿线维护',gear.name+' · 穿线');
      await save(Life.change(next,'stringings',{id:row?.id,equipmentId:gear.id,date:form.date,brand:form.brand,model:form.model.trim(),
        main:form.main?Number(form.main):null,cross:form.cross?Number(form.cross):null,shop:form.shop,reason:form.reason,
        broken:form.broken||null,note:form.note,cents:amount,expenseId:id}),'穿线记录已保存');
    });
  }
  function reconcile(){
    const target=promptEditor('课时对账'), balance=L.balance(state);
    const last=byDate(Life.all(state,'reconciliations'))[0];
    target.append(node('p','当前系统余额 '+balance+' 节'));
    if(last){
      const newer=state.records.filter(r=>r.date>last.date||r.date===last.date&&r.createdAt>last.createdAt);
      const purchases=newer.filter(r=>r.kind==='purchase').reduce((n,r)=>n+L.units(r.qty),0)/100;
      const spent=newer.filter(L.training).reduce((n,r)=>n+L.units(r.qty),0)/100;
      target.append(node('p','上次 '+last.date+' · 教练确认 '+last.confirmed+' 节'),
        node('p','上次后购课 '+purchases+' 节 · 已消课 '+spent+' 节'));
    }
    dateField(L.today());
    const confirmed=field('教练确认余额','confirmed',balance,{type:'number',step:'.01',required:''});
    const difference=node('p','差异 0 节','hint');target.append(difference);
    confirmed.oninput=()=>{difference.textContent='差异 '+(Math.round((Number(confirmed.value)-balance)*100)/100)+' 节'};
    field('差异原因','reason','',{maxlength:300});noteField('');
    target.append(button('查看课时流水',()=>{$('editor').close();window.PrototypeUI.goLedger()}));
    submit(async form=>{
      const status=cloud.status();
      if(status.account){
        if(!navigator.onLine)throw Error('请联网确认对账。');
        await cloud.sync();
        const latest=cloud.status();
        if(latest.error||latest.pending||status.account.id!==latest.account?.id)throw Error('请先同步现有流水。');
      }
      if(L.balance(state)!==balance)throw Error('课时余额已变化，请关闭后重新对账。');
      const final=Number(form.confirmed), adjustment=(L.units(final)-L.units(balance))/100;
      if(!Life.quantity(final)||!Life.quantity(adjustment))throw Error('请输入有效课时数，最多两位小数。');
      if(adjustment&&(!form.reason.trim()||!confirm('确认以教练余额为准，增加一条 '+adjustment+' 节的调整流水？')))
        throw Error('有差异时请填写原因并确认调整。');
      let next=state, adjustmentId=null;
      if(adjustment){
        next=L.change(next,'records',null,{date:form.date,kind:'adjust',qty:adjustment,note:form.reason,cents:null,bonus:0,offset:0});
        adjustmentId=next.records.at(-1).id;
      }
      await save(Life.change(next,'reconciliations',{date:form.date,before:balance,confirmed:final,adjustment,adjustmentId,reason:form.reason,note:form.note}),'对账已保存');
    });
  }
  function motionEditor(date,kind,row){
    const casual=row?.type==='casual';
    const original=row&&(casual?Life.all(state,'activities').find(x=>x.id===row.id)
      :state.records.find(x=>x.id===row.ledgerId));
    if(row&&!original)throw Error('运动记录已更新，请重新打开。');
    const accountId=cloud?.status().account?.id;
    const target=promptEditor(row?'编辑运动记录':kind==='casual'?'补记打球':'补记培训');
    dateField(original?.date??date);
    const type=field('运动类型','kind',kind,{options:[
      ['lesson','培训 · 正常上课'],['makeup','培训 · 补课'],['gift','培训 · 赠送训练'],['casual','日常打球']
    ]});
    const qty=field('扣减课时','qty',!casual&&original?.kind!=='gift'?original?.qty??1:1,
      {type:'number',min:'0',max:'1000000',step:'.01',required:''});
    noteField(original?.note);
    const place=field('地点（可选）','place',casual?original.place:'',{maxlength:'120'});
    const minutes=field('时长（分钟，可选）','minutes',casual?original.minutes:'',{type:'number',min:'1',max:'1440',step:'1'});
    const beforeExpenseFields=target.children.length;
    const linkedExpense=casual?state.expenses.find(expense=>expense.id===original.expenseId):null;
    expenseFields(casual?{...original,cents:linkedExpense?.cents}:null,L.categories[0]);
    const expenseControls=[...target.children].slice(beforeExpenseFields).map(label=>label.querySelector('input,select'));
    for(const control of [place,minutes,...expenseControls,qty])control.parentElement.classList.add('motion-field');
    const oldDeduction=original&&!casual?original.qty:0;
    const hint=node('p','','hint');
    hint.setAttribute('aria-live','polite');
    target.append(hint);
    function balanceMessage(){
      const deduction=['gift','casual'].includes(type.value)?0:Number(qty.value);
      const difference=(L.units(oldDeduction)-L.units(deduction))/100;
      return difference===0?'课时余额保持原样。':`剩余课时将${difference>0?'增加':'减少'} ${Math.abs(difference)} 节。`;
    }
    function configure(){
      const daily=type.value==='casual';
      for(const control of [place,minutes,...expenseControls,qty]){
        const visible=control===qty?!daily&&type.value!=='gift':daily;
        control.disabled=!visible;
        control.parentElement.hidden=!visible;
      }
      hint.textContent=balanceMessage()
        +(casual&&!daily&&original.expenseId?' 原日常打球账单保留为独立支出。':'')
        +(casual&&!daily&&(place.value||minutes.value)?' 地点和时长仅用于日常打球记录。':'');
    }
    type.onchange=qty.oninput=configure;
    configure();
    const current=()=>{
      if(accountId!==cloud?.status().account?.id)throw Error('登录账号已变更，请重新打开记录。');
      if(!original)return;
      const latest=(casual?Life.all(state,'activities'):state.records).find(x=>x.id===original.id);
      if(JSON.stringify(latest)!==JSON.stringify(original))throw Error('运动记录已更新，请重新打开。');
    };
    if(original){
      const remove=button('删除记录',()=>safe(async()=>{
        current();
        const effect=oldDeduction?`剩余课时将增加 ${oldDeduction} 节。`:'课时余额保持原样。';
        if(!confirm('确认删除这条运动记录？'+effect+(casual&&original.expenseId?' 关联消费将保留。':'')))return;
        const next=casual?Life.remove(state,'activities',original.id):L.change(state,'records',original.id,null);
        await save(next,'运动记录已删除');
        $('editor').close();
      }));
      remove.className='delete-record';
      target.append(remove);
    }
    submit(async form=>{
      current();
      const daily=form.kind==='casual';
      if(original&&daily!==casual&&!confirm('确认切换运动类型？'+hint.textContent))throw Error('已取消类型切换。');
      let next=state, savedId;
      const note=form.note.trim();
      if(daily){
        if(original&&!casual)next=L.change(next,'records',original.id,null,{deferValidation:true});
        const linked=resolveExpense(next,casual?original:null,{...form,note},L.categories[0],'日常打球');
        const id=casual||!Life.all(next,'activities').some(activity=>activity.id===original?.id)?original?.id:undefined;
        next=Life.change(linked.next,'activities',{id,date:form.date,place:form.place.trim(),
          minutes:form.minutes===''?null:Number(form.minutes),note,expenseId:linked.id});
        savedId=id??next.activities.at(-1).id;
      }else{
        if(casual)next=Life.remove(next,'activities',original.id);
        const draft={date:form.date,kind:form.kind,qty:form.kind==='gift'?0:Number(form.qty),bonus:0,offset:0,cents:null,note};
        const newId=casual&&!next.records.some(record=>record.id===original.id)?original.id:undefined;
        next=L.change(next,'records',casual?null:original?.id,draft,{newId});
        savedId=casual||!original?next.records.at(-1).id:original.id;
      }
      if(original&&casual!==daily){
        next=SmartActivity.move(next,{targetType:casual?'activities':'records',targetId:original.id},{
          targetType:daily?'activities':'records',targetId:savedId
        });
      }
      if(!original){
        const activity=daily?next.activities.at(-1):next.records.at(-1);
        next=SmartActivityUI.applyDefault(next,daily?activity:{...activity,ledgerId:activity.id});
      }
      await save(next,'运动记录已保存');
    });
  }
  function dayDetails(date){
    const sheet=$('day-sheet'), body=$('day-sheet-body'), actions=$('day-sheet-actions');
    const [year,month,dayOfMonth]=date.split('-').map(Number);
    const weekday=new Intl.DateTimeFormat('zh-CN',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
    $('day-sheet-date').textContent=`${year}年${month}月 · ${weekday}`;
    $('day-sheet-title').textContent=`${dayOfMonth}日运动记录`;
    const close=$('day-sheet-close');
    close.replaceChildren(svgIcon('close'));
    close.onclick=()=>sheet.close();
    const day=byDate(Life.activities(state).filter(r=>r.date===date));
    const training=day.filter(row=>row.type==='training').length;
    const stats=node('div',undefined,'day-record-stats');
    for(const [label,count,tone] of [
      ['运动次数',day.length,''],['培训课程',training,'training'],['日常打球',day.length-training,'casual']
    ]){
      const item=node('div',undefined,tone);
      item.append(node('strong',String(count)),node('span',label));
      stats.append(item);
    }
    body.replaceChildren(stats);
    const heading=node('div',undefined,'day-record-heading');
    heading.append(node('h3','当天记录'),node('span','共 '+day.length+' 条'));
    body.append(heading);
    const open=(kind,row)=>{sheet.close();motionEditor(date,kind,row)};
    if(!day.length)body.append(node('p','当天暂无运动记录','day-record-empty'));
    else{
      const list=node('ul',undefined,'day-record-list');
      for(const row of day){
        const isTraining=row.type==='training';
        const title=isTraining?L.kinds[row.kind]:'日常打球';
        const entry=button('',()=>open(isTraining?row.kind:'casual',row));
        entry.className='day-record '+row.type;
        entry.dataset.recordId=row.id;
        const icon=node('span',undefined,'day-record-icon');
        icon.append(svgIcon(isTraining?'shuttle':'racket'));
        const copy=node('span',undefined,'day-record-copy');
        copy.append(node('strong',title));
        const details=[row.place,row.minutes?`${row.minutes} 分钟`:'',row.note].filter(Boolean);
        if(details.length)copy.append(node('small',details.join(' · ')));
        copy.append(node('small',isTraining?(row.qty?`扣减 ${row.qty} 节课时`:'不扣除培训课时'):'不扣除培训课时'));
        entry.append(icon,copy,svgIcon('chevron'));
        const item=node('li');
        item.append(entry);
        list.append(item);
      }
      body.append(list);
    }
    actions.replaceChildren();
    for(const [label,kind] of [['补记培训','lesson'],['补记打球','casual']]){
      const action=button(label,()=>open(kind));
      action.prepend(svgIcon('plus'));
      actions.append(action);
    }
    if(!sheet.open)sheet.showModal();
    body.scrollTop=0;
  }
  function segmented(entries,onSelect,initial=0){
    const group=node('div',undefined,'segmented');
    group.setAttribute('role','group');
    const controls=entries.map((label,index)=>button(label,()=>select(index)));
    function select(index){
      controls.forEach((control,i)=>control.setAttribute('aria-pressed',String(i===index)));
      onSelect(index);
    }
    controls.forEach((control,i)=>control.setAttribute('aria-pressed',String(i===initial)));
    group.append(...controls);
    return group;
  }
  return {segmented,dayDetails,motionEditor,activityEditor,equipmentEditor,stringEditor,reconcile};
})();
