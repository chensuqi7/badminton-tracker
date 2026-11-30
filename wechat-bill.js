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
    let text=new TextDecoder().decode(buffer);
    if(text.includes('\uFFFD'))text=new TextDecoder('gb18030').decode(buffer);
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
  async function parse(buffer,filename='bill.csv'){
    const sheets=/\.xlsx?$/i.test(filename)?excelRows(buffer):[csvRows(buffer)];
    const names=['交易时间','交易对方','商品','收/支','金额(元)','当前状态','交易单号'];
    const normalize=cell=>cell.replace('（','(').replace('）',')');
    const headerIndex=rows=>rows.findIndex(row=>names.every(name=>row.some(cell=>normalize(cell)===name)));
    const rows=sheets.find(sheet=>headerIndex(sheet)>=0);
    if(!rows)throw Error('未找到微信支付账单表头。请选择「用于个人对账」导出的交易明细。');
    const header=headerIndex(rows);
    const columns=names.map(name=>rows[header].findIndex(cell=>normalize(cell)===name));
    const entries=new Map();
    for(const row of rows.slice(header+1)){
      const [time,party,product,direction,amount,status,order]=columns.map(i=>row[i]??'');
      if(direction!=='支出'||!['支付成功','已转账','对方已收钱','已收钱','已存入零钱','已收款'].includes(status))continue;
      const date=time.slice(0,10);
      const value=amount.replace(/^[¥￥]\s*/,'').replaceAll(',','');
      const number=order.replace(/^[`']/,'');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))
        ||new Date(date).toISOString().slice(0,10)!==date||!/^\d+(?:\.\d{1,2})?$/.test(value)||!number)continue;
      const [yuan,decimal='']=value.split('.');
      const cents=Number(yuan)*100+Number(decimal.padEnd(2,'0'));
      if(!Number.isSafeInteger(cents)||cents<=0||cents>100000000000)continue;
      entries.set(number,{date,party,product,cents});
    }
    return Promise.all([...entries].map(async ([number,entry])=>{
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(number));
      const id='wechat-'+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
      return {...entry,id};
    }));
  }
  const detail=value=>/^[\s/／-]*$/.test(value)?'':value;
  const imported=row=>row?.id.startsWith('wechat-');
  const title=row=>imported(row)&&!detail(row.item)&&detail(row.note)?row.note:row.item;
  const fields=row=>({
    item:(detail(row.party)||detail(row.product)||'微信支付').slice(0,100),
    note:(detail(row.party)&&detail(row.product)!==detail(row.party)?detail(row.product):'').slice(0,300)
  });
  return {parse,imported,title,fields};
})();
