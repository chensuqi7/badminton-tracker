'use strict';

const WechatBill = (() => {
  function csv(text){
    const rows=[];
    let row=[], cell='', quoted=false;
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(ch==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++}
      else if(ch==='"'&&(quoted||!cell))quoted=!quoted;
      else if(!quoted&&(ch===','||ch==='\n'||ch==='\r')){
        row.push(cell.trim());cell='';
        if(ch!==','){
          rows.push(row);row=[];
          if(ch==='\r'&&text[i+1]==='\n')i++;
        }
      }else cell+=ch;
    }
    if(quoted)throw Error('CSV 有未闭合的引号，请检查文件后重试。');
    if(cell||row.length)rows.push([...row,cell.trim()]);
    return rows;
  }
  function csvRows(buffer){
    const bytes=ArrayBuffer.isView(buffer)?new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength):new Uint8Array(buffer);
    if(bytes[0]===0xff&&bytes[1]===0xfe)return csv(new TextDecoder('utf-16le').decode(bytes));
    if(bytes[0]===0xfe&&bytes[1]===0xff)return csv(new TextDecoder('utf-16be').decode(bytes));
    let text;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{text=new TextDecoder('gb18030').decode(bytes)}
    return csv(text);
  }
  function excelRows(buffer){
    let workbook;
    try{workbook=XLSX.read(buffer,{type:'array',cellDates:true})}
    catch{throw Error('无法读取 Excel 账单。请先解压下载包，并打开表格检查是否需要解除密码。')}
    return workbook.SheetNames.map(name=>XLSX.utils.sheet_to_json(workbook.Sheets[name],{
      header:1,raw:true,defval:'',blankrows:false
    }).map(row=>row.map(value=>{
      if(value instanceof Date)return Number.isFinite(value.getTime())?value.toISOString().slice(0,10):'';
      if(typeof value==='number'&&Number.isInteger(value)&&!Number.isSafeInteger(value))return '';
      return String(value).trim();
    })));
  }
  const providers={
    wechat:{product:['商品','商品名称'],status:['当前状态'],order:['交易单号'],success:['支付成功','已转账','对方已收钱','已收钱','已存入零钱','已收款']},
    alipay:{product:['商品说明','商品名称'],status:['交易状态'],order:['交易订单号','支付宝交易号'],success:['交易成功','支付成功','已完成']}
  };
  function parseDate(value){
    const parts=value.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|[T\s]|$)/);
    if(!parts)return '';
    const date=parts[1]+'-'+parts[2].padStart(2,'0')+'-'+parts[3].padStart(2,'0');
    return Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date?date:'';
  }
  function parseCents(value){
    const text=value.replace(/^[¥￥]\s*/,'').replaceAll(',','');
    if(!/^\d+(?:\.\d{1,2})?$/.test(text))return null;
    const [yuan,decimal='']=text.split('.');
    const amount=Number(yuan)*100+Number(decimal.padEnd(2,'0'));
    return Number.isSafeInteger(amount)&&amount>0&&amount<=100000000000?amount:null;
  }
  async function parse(buffer,filename='bill.csv',platform='wechat'){
    if(buffer.byteLength>20*1024*1024)throw Error('账单文件超过 20 MB，请缩短导出时间范围。');
    const sheets=/\.xlsx?$/i.test(filename)?excelRows(buffer):[csvRows(buffer)];
    const source=providers[platform];
    if(!source)throw Error('请选择账单来源。');
    const aliases=[['交易时间'],['交易对方'],source.product,['收/支','收/支出'],['金额(元)','金额'],source.status,source.order,['交易类型','交易分类'],['退款单号','退款订单号'],['原交易单号','原交易订单号','原支付单号']];
    const normalize=cell=>cell.normalize('NFKC').replace(/\s/g,'');
    const headerIndex=rows=>rows.findIndex(row=>aliases.slice(0,6).every(names=>row.some(cell=>names.includes(normalize(cell)))));
    const rows=sheets.find(sheet=>headerIndex(sheet)>=0);
    if(!rows)throw Error('未找到所选平台的账单表头。请选择「用于个人对账」导出的交易明细。');
    const header=headerIndex(rows);
    const columns=aliases.map(names=>rows[header].findIndex(cell=>names.includes(normalize(cell))));
    const entries=[], seen=new Set();
    for(const row of rows.slice(header+1)){
      const [time,party,product,direction,amount,status,order,kind,refundOrder,originalOrder]=columns.map(i=>row[i]??'');
      const refund=/退款/.test(kind)||/退款成功|已退款/.test(status)&&direction!=='支出';
      if(refund? !/退款成功|已退款|交易成功/.test(status)
        :direction!=='支出'||!source.success.includes(status)||/红包|充值|提现/.test(kind))continue;
      const date=parseDate(time), cents=parseCents(amount);
      const clean=value=>value.replace(/^[`']/,'').trim().replace(/^[-/／]+$/,'');
      const number=clean(refund?refundOrder:order);
      const stable=Boolean(number), key=(refund?'refund:':'payment:')+number;
      if(!date||cents===null||(stable&&seen.has(key)))continue;
      if(stable)seen.add(key);
      entries.push({date,party,product,cents,stable,refund,original:clean(originalOrder||order),
        manualOnly:/转账/.test(kind)||/转账|收钱|已收款/.test(status),number});
    }
    return Promise.all(entries.map(async ({number,original,...entry})=>{
      const id=entry.stable?await token(platform,entry.refund?'refund:'+number:number):platform+'-unkeyed-'+crypto.randomUUID();
      return {...entry,id,originalId:entry.refund&&original?await token(platform,original):null};
    }));
  }
  async function token(platform,value){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return platform+'-'+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  const ruleText=value=>value.normalize('NFKC').trim().toLowerCase();
  const canLearn=row=>!row.manualOnly&&!!detail(row.party)&&row.party.length<=100
    &&!/(淘宝|天猫|京东|拼多多|抖音|便利店|超市|闲鱼|美团|多多|亚马逊|支付宝|微信)/.test(row.party)
    &&/羽毛球|羽球|球馆|体育馆|穿线/.test(row.party);
  function recommend(row,rules=[]){
    if(row.manualOnly||row.refund)return null;
    const merchant=ruleText(row.party);
    const text=(row.party+' '+row.product).normalize('NFKC');
    const manual=rules.filter(rule=>rule.enabled&&rule.mode!=='learned')
      .sort((a,b)=>Number(b.mode==='merchant')-Number(a.mode==='merchant')||b.pattern.length-a.pattern.length);
    const match=manual.find(rule=>rule.mode==='merchant'?merchant===ruleText(rule.pattern):ruleText(text).includes(ruleText(rule.pattern)));
    if(match)return match.category;
    const learned=rules.find(rule=>rule.enabled&&rule.mode==='learned'&&merchant===ruleText(rule.pattern));
    if(learned)return learned.category;
    if(/羽毛球|羽球|球拍|球馆|尤尼克斯|YONEX/i.test(text)){
      if(/穿线|拉线|换线|断线/.test(text))return '穿线维护';
      if(/球鞋|服装|训练服/.test(text))return '球鞋服饰';
      if(/羽毛球拍|球拍|拍包/.test(text))return '球拍装备';
      if(/手胶|球线|球筒|训练球|比赛球/.test(text))return '羽球耗材';
      if(/球馆|场地|订场|培训|教练/.test(text))return '打球费用';
    }
    return null;
  }
  const tuition=row=>/羽毛球.{0,8}(课程|培训|教练)|购买课时|课包|私教/.test(row.product);
  const detail=value=>/^[\s/／-]*$/.test(value)?'':value;
  const imported=row=>row&&/^(wechat|alipay)-/.test(row.id);
  const title=row=>imported(row)&&!detail(row.item)&&detail(row.note)?row.note:row.item;
  const fields=row=>({
    item:(detail(row.party)||detail(row.product)||'微信支付').slice(0,100),
    note:(detail(row.party)&&detail(row.product)!==detail(row.party)?detail(row.product):'').slice(0,300)
  });
  return {parse,imported,title,fields,recommend,tuition,canLearn};
})();
