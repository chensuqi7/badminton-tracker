'use strict';

const CostAnalysis = (() => {
  function range(mode,today,start,end){
    if(mode==='custom'){
      if(!Life.date(start)||!Life.date(end)||start>end)throw Error('请选择有效的开始及结束日期。');
      return [start,end];
    }
    if(mode==='year')return [today.slice(0,4)+'-01-01',today];
    const [year,month]=today.split('-').map(Number);
    const first=mode==='three'?Ledger.day(new Date(year,month-3,1,12)):today.slice(0,7)+'-01';
    return [first,today];
  }
  function compute(state,from,through){
    const inRange=date=>date>=from&&date<=through;
    const expenses=Ledger.expenses(state);
    const byId=new Map(state.expenses.map(row=>[row.id,row]));
    const category=Object.fromEntries(Ledger.categories.map(value=>[value,0]));
    let net=0, tuition=0, gross=0, refunds=0;
    for(const expense of expenses){
      const paid=inRange(expense.date)?expense.cents:0;
      const refund=Ledger.refunds(state,expense).filter(row=>inRange(row.date)).reduce((sum,row)=>sum+row.cents,0);
      const amount=paid-refund;
      gross+=paid; refunds+=refund; net+=amount; category[expense.category]+=amount;
      if(Ledger.isPurchaseExpense(expense)||expense.source==='historical-training')tuition+=amount;
    }
    const activity=Life.activities(state).filter(row=>inRange(row.date));
    const daily=activity.filter(row=>row.type==='casual');
    const days=new Set(activity.map(row=>row.date)).size;
    let fees=0, linked=0, timedFees=0, timed=0, minutes=0;
    for(const row of daily){
      const expense=byId.get(row.expenseId);
      if(!expense||expense.date>through)continue;
      const amount=expense.cents-Ledger.refunds(state,expense).filter(row=>row.date<=through).reduce((sum,row)=>sum+row.cents,0);
      linked++;
      fees+=amount;
      const detail=SmartActivity.all(state,'workout').find(value=>SmartActivity.matches(value,SmartActivity.ref(row)));
      const duration=row.minutes??detail?.minutes;
      if(duration){
        timed++;
        timedFees+=amount;
        minutes+=duration;
      }
    }
    const fifo=Ledger.costs(state,inRange);
    return {gross,refunds,net,tuition,category,days,daily:daily.length,linked,timed,minutes,fifo,
      perDay:days?Math.round(net/days):null,
      perDaily:linked?Math.round(fees/linked):null,
      perHour:minutes?Math.round(timedFees*60/minutes):null,
      unitCost:fifo.totalUnits&&fifo.totalUnits===fifo.knownUnits?Math.round(fifo.known*100/fifo.totalUnits):null};
  }
  return {range,compute};
})();
