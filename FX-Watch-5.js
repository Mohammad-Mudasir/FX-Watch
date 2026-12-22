// Series indexing. s is the just-closed candle. Higher indexes are older.
function Detect(b,s,fast,slow,last,tick,p){
 let d=0;
 if(last>fast && fast>slow)d=1;
 if(last<fast && fast<slow)d=-1;
 if(d==0 || d*(b[s].close-b[s].open)<=0)return 0;
 let a=0;
 for(let i=s+1;i<=s+14;i++)
   a+=Math.max(b[i].high,b[i+1].close)-Math.min(b[i].low,b[i+1].close);
 a/=14;
 if(a<=0 || b[s].high-b[s].low>2*a)return 0;
 for(let k=s+2;k<=s+8;k++){
   // The impulse closes through the six previous bars.
   let top=b[k+1].high,bot=b[k+1].low;
   for(let j=k+2;j<=k+6;j++){
     top=Math.max(top,b[j].high); bot=Math.min(bot,b[j].low);
   }
   if(d*(b[k].close-b[k].open)<0.8*a || (d>0?b[k].close<=top:b[k].close>=bot))continue;
   let lo=d>0?b[k+1].high:b[k-1].high;
   let hi=d>0?b[k-1].low:b[k+1].low;
   if(hi-lo<Math.max(tick,0.08*a))continue;
   let ob=0;
   let sweep=false;
   for(let j=k+1;j<=k+3;j++){
     if(ob==0 && d*(b[j].close-b[j].open)<0)ob=j;
     let level=d>0?b[j+1].low:b[j+1].high;
     for(let h=j+2;h<=j+6;h++)
       level=d>0?Math.min(level,b[h].low):Math.max(level,b[h].high);
     if(d>0?(b[j].low<level && b[j].close>level):(b[j].high>level && b[j].close<level))sweep=true;
   }
   if(!sweep || ob==0)continue;
   let edge=d>0?b[ob].low:b[ob].high;
   let fresh=true;
   for(let j=k-2;j>s;j--)if(d>0?b[j].low<=hi:b[j].high>=lo)fresh=false;
   for(let j=ob-1;j>=s;j--)if(d>0?b[j].low<edge:b[j].high>edge)fresh=false;
   if(!fresh)continue;
   if(d>0?(b[s].low>hi || b[s].close<=hi):(b[s].high<lo || b[s].close>=lo))continue;
   p.atr=a;p.edge=edge;p.lo=lo;p.hi=hi;p.obLo=b[ob].low;p.obHi=b[ob].high;p.shift=d>0?top:bot;
   return d;
 }
 return 0;
}
// FX Watch Cloud 5. No trading, broker credentials, terminal or local files.
// Cloudflare Workers module. KV binding STATE. Secrets BOT_TOKEN and PAIR_CODE.
const M=60000,Q=15*M,H=60*M, DAY=24*H;
const date=t=>new Date(t+270*M).toISOString().slice(0,16).replace('T',' ')+' Kabul';
const ok=(test,why)=>{if(!test)throw new Error(why)};
function symbols(env){
 const list=(env.SYMBOLS||'XAUUSD').toUpperCase().split(',').map(x=>x.trim());
 ok(list.length<=3 && list.includes('XAUUSD') && list.length===new Set(list).size &&
 list.every(x=>/^(XAUUSD|EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD)$/.test(x)),'SYMBOLS');
 return list;
}
function session(t){
 if([0,6].includes(new Date(t).getUTCDay()))return '';
 const hours=z=>+new Intl.DateTimeFormat('en-GB',{timeZone:z,hour:'2-digit',hourCycle:'h23'}).format(t);
 const open=h=>h>=8&&h<17;
 return [open(hours('Europe/London'))?'London':'',open(hours('America/New_York'))?'New York':''].filter(Boolean).join(' + ');
}
async function request(url,body){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),10000);
 try{
 const opts={redirect:'manual',signal:controller.signal,headers:{Accept:'application/json'}};
 if(body){opts.method='POST';opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body)}
 let r;
 try{r=await fetch(url,opts)}catch(e){
 if(controller.signal.aborted)throw Error('timeout after 10s');
 if(/dns|resolve hostname/i.test(e.message))throw Error('DNS failure');
 if(/certificate|tls|ssl/i.test(e.message))throw Error('TLS failure');
 throw Error(e.name==='TypeError'?'fetch TypeError':'network request failed');
 }
 if(!r.ok)throw Error('HTTP '+r.status);
 try{return await r.json()}catch{throw Error(controller.signal.aborted?'timeout after 10s':'invalid JSON response')}
 }finally{clearTimeout(timer)}
}
async function tg(env,method,body){
 const token=env.BOT_TOKEN.trim();
 if(!/^[0-9]+:[A-Za-z0-9_-]+$/.test(token)){
 console.error('BOT_TOKEN format invalid. Use raw BotFather token without quotes or bot prefix.');
 throw Error('Invalid token format');
 }
 try{
 const r=await request('https://api.telegram.org/bot'+token+'/'+method,body);
 if(!r?.ok)throw Error('HTTP '+Number(r?.error_code));
 if(method==='getUpdates'){
 ok(Array.isArray(r.result),'invalid JSON response');
 console.log('Telegram getUpdates OK, updates: '+r.result.length);
 }
 return r.result;
 }catch(err){
 const known=['timeout after 10s','DNS failure','TLS failure','fetch TypeError','network request failed','invalid JSON response'];
 const status=/^HTTP [0-9]{3}$/.test(err.message)||known.includes(err.message)?err.message:'request initialization failed';
 const help={'HTTP 401':'check BOT_TOKEN','HTTP 404':'check BOT_TOKEN','HTTP 409':'check webhook or another bot poller','HTTP 403':'check bot is unblocked','HTTP 429':'rate limited'};
 console.error('Telegram '+method+' '+status+' '+(help[status]||''));
 throw Error('Telegram '+method+' failed');
 }
}
function parseCalendar(data,t){
 const stamp=Date.parse(data.generated_at);
 ok(Number.isFinite(stamp)&&stamp>=t-45*M&&stamp<=t+2*M&&
 Date.parse(data.from)<=t-15*M&&Date.parse(data.to)>=t+2*H&&
 Array.isArray(data.events)&&data.events.length===data.count&&data.count>0,'calendar coverage');
 const events=[];
 for(const v of data.events){
 const at=v.ts*1000;
 ok(Number.isSafeInteger(v.ts)&&Math.abs(Date.parse(v.time)-at)<1000&&
 typeof v.currency==='string'&&typeof v.title==='string'&&v.title.length&&
 ['scheduled','tentative','moved'].includes(v.status)&&['high','medium','low','holiday'].includes(v.impact),'calendar event');
 if(v.impact==='high'||/\bCPI\b|consumer price index|non.?farm payroll/i.test(v.title)){
 events.push({at,ccy:v.currency,title:v.title.slice(0,120),uncertain:v.status==='tentative'||v.confidence==='sources_disagree'});
 }
 }
 ok(data.events.some(x=>x.currency==='USD'&&x.ts*1000>t),'USD coverage');
 return {stamp,events};
}
const relevant=(p,e)=>p.includes(e.ccy);
function paused(events,t,p){
 return events.some(e=>relevant(p,e)&&(e.uncertain?Math.abs(e.at-t)<=6*H:e.at>=t-15*M&&e.at<=t+30*M));
}
const esc=x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const clean=x=>x.replace(/\s+/g,' ').trim();
const clock=t=>date(t).slice(11,16);
function day(t){
 const d=new Date(t+270*M);
 return d.getUTCDate()+' '+('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[d.getUTCMonth()]);
}
function groupNews(events,list,t){
 const map=new Map();
 for(const e of [...events].sort((a,b)=>a.at-b.at)){
   if(e.at<t||!list.some(p=>relevant(p,e)))continue;
   const key=[e.ccy,e.at,!!e.uncertain].join('/');
   if(!map.has(key))map.set(key,{...e,titles:new Set()});
   map.get(key).titles.add(clean(e.title));
 }
 return [...map.values()];
}
function present(g){
 const labels=[],cpi=new Map(),earn=new Set();
 for(const line of g.titles){
   const m=line.match(/^(?:Consumer Price Index|CPI)\s+(MoM|YoY)(?:\s*\(([A-Z]{2})\))?$/i);
   if(m){
     const area=m[2]==='PT'?'Portugal':m[2]||'';
     if(!cpi.has(area))cpi.set(area,new Set());
     cpi.get(area).add(m[1].toLowerCase()==='mom'?'monthly':'annual');
   }else if(/^Average Earnings (Including|Excluding) Bonus 3Mo\/Y$/i.test(line))
     earn.add(/Excluding/i.test(line)?'without':'with');
   else if(/^Employment Change 3M$/i.test(line))labels.push('Change in employment over 3 months');
   else if(/^ILO Unemployment Rate 3M$/i.test(line))labels.push('Unemployment rate (3 months)');
   else labels.push(line.replace(/\bMoM\b/gi,'month over month').replace(/\bYoY\b/gi,'year over year'));
 }
 for(const [area,kinds] of cpi)labels.unshift((area?area+' · ':'')+'Consumer prices (CPI), '+[...kinds].join(' and '));
 if(earn.size)labels.unshift('Annual wage growth '+(earn.size===2?'with and without':[...earn][0])+' bonuses (3-month average)');
 const all=[...g.titles].join(' ');
 const inflation=/\bCPI\b|consumer price/i.test(all),jobs=/employment|earnings|jobs|payroll/i.test(all);
 const heading=inflation&&!jobs?'Inflation':jobs&&!inflation?'Jobs and wages':'Economic news';
 const reason=inflation&&!jobs?'Inflation surprises can change interest rate expectations.':jobs&&!inflation?'Jobs and wage figures can change interest rate expectations.':'Prices can move quickly and spreads can widen.';
 return {heading,labels,reason};
}
function card(g,list,t,alert){
 const {heading,labels,reason}=present(g);
 const items=labels.slice(0,6).map(x=>'• '+esc(x.length>100?[...x].slice(0,97).join('')+'…':x));
 if(labels.length>6)items.push('+ '+(labels.length-6)+' other releases');
 const from=g.at-(g.uncertain?6*H:30*M),until=g.at+(g.uncertain?6*H:15*M);
 const range=day(from)===day(until)?clock(from)+'–'+clock(until):day(from)+' '+clock(from)+' – '+day(until)+' '+clock(until);
 const instruments=list.filter(p=>relevant(p,g)).join(', ');
 const eta=g.uncertain?' · Time tentative':alert?' · In '+Math.ceil((g.at-t)/M)+' min':'';
 return ['<b>'+esc(g.ccy)+' · '+heading+'</b>',day(g.at)+' · '+clock(g.at)+eta,...items,
 '<b>⏸ '+instruments+'</b> · '+range,
 ...(alert?['<i>'+reason+'</i>']:[])].join('\n');
}
function newsHeading(alert){
 const title=alert?'🔔 <b>News alert</b>':'📅 <b>Upcoming news</b>';
 return title+' · Kabul time\n<i>ShowMyTrades · ⏸ = pause on new signals</i>';
}
function renderNews(groups,list,t,alert){
 const lines=[newsHeading(alert)];
 for(const g of groups){
   const block=card(g,list,t,alert);
   if(!alert&&lines.join('\n\n').length+block.length>3400){lines.push('More releases scheduled. Check the full calendar.');break}
   lines.push(block);
 }
 if(!groups.length)lines.push('No matching releases in the next 36 hours.');
 return lines.join('\n\n');
}
function pack(parts){
 const pages=[];
 for(const part of parts){
   if(!pages.length||pages.at(-1).length+part.length+2>3900)pages.push(part);
   else pages[pages.length-1]+='\n\n'+part;
 }
 return pages;
}

// Completed candles only. Index 0 is the most recently closed candle.
const FOUR=4*H;
const frame=n=>n===DAY?'D1':n===FOUR?'H4':n===H?'H1':'M15';
const interval=n=>n===DAY?'1d':n===FOUR?'4h':n===H?'1h':'15m';
const side=d=>d>0?'bullish':d<0?'bearish':'mixed';
const places=p=>p==='XAUUSD'?2:p.endsWith('JPY')?3:5;
function bias(b){
 const avg=n=>b.slice(0,n).reduce((x,c)=>x+c.close,0)/n;
 const a=avg(20),z=avg(50),c=b[0].close;
 return c>a&&a>z?1:c<a&&a<z?-1:0;
}
function range(b,i,n=6){
 let hi=-Infinity,lo=Infinity;
 for(let j=i+1;j<=i+n;j++){hi=Math.max(hi,b[j].high);lo=Math.min(lo,b[j].low)}
 return {hi,lo};
}
function volatility(b,i){
 let sum=0;
 for(let j=i+1;j<=i+14;j++)sum+=Math.max(b[j].high,b[j+1].close)-Math.min(b[j].low,b[j+1].close);
 return sum/14;
}
function breakout(b,i){
 const {hi,lo}=range(b,i);
 return b[i].close>hi?1:b[i].close<lo?-1:0;
}
// A zone is identified only after a strong structural break or a three-bar imbalance.
function formed(b,i,tick){
 const a=volatility(b,i);
 if(a<=0)return [];
 const z=[],c=b[i],d=breakout(b,i);
 if(d&&d*(c.close-c.open)>=a){
  for(let j=i+1;j<=i+3;j++){
   const ob=b[j];
   if(d*(ob.close-ob.open)>=0)continue;
   if(!b.slice(i,j).some(x=>d>0?x.low<ob.low:x.high>ob.high))
    z.push({kind:'Order block',d,lo:ob.low,hi:ob.high,born:c.stamp});
   break;
  }
 }
 const impulse=b[i+1],prior=b[i+2],dir=impulse.close>impulse.open?1:-1;
 const lo=dir>0?prior.high:c.high,hi=dir>0?c.low:prior.low;
 if(hi-lo>=Math.max(2*tick,.20*a)&&dir*(impulse.close-impulse.open)>=.8*a)
  z.push({kind:'Fair value gap',d:dir,lo,hi,born:c.stamp});
 return z;
}
const touched=(bar,z)=>bar.low<=z.hi&&bar.high>=z.lo;
const broken=(bar,z)=>z.d>0?bar.close<z.lo:bar.close>z.hi;
const rejects=(bar,z)=>z.d>0?bar.close>z.hi&&bar.close>bar.open:bar.close<z.lo&&bar.close<bar.open;
function inspect(p,b,span,old){
 const c=b[0],stamp=c.stamp,a=volatility(b,0),tick=10**-places(p),f=x=>x.toFixed(places(p));
 const zoneLabel=z=>z.kind+' '+f(z.lo)+'–'+f(z.hi);
 const lines=[];
 const add=(title,why)=>lines.push('<b>'+title+'</b> · '+why);
 // Bootstrap active zones silently, then consume each on its first return.
 let pool=old?.zones||[];
 if(old?.stamp!==b[1].stamp){
  pool=[];
  for(let i=Math.min(16,b.length-16);i>=1;i--){
   pool=pool.filter(z=>!touched(b[i],z)&&!broken(b[i],z));
   pool.push(...formed(b,i,tick));
  }
 }
 const active=[],revisits=[];
 for(const z of old?.revisits||[]){
  if(stamp-z.born>span*24)continue;
  if(broken(c,z))add('Invalidated',zoneLabel(z)+' failed on a closing price.');
  else if(!z.held&&rejects(c,z)){
   add('Confirmation candle',zoneLabel(z)+' held after the retest. Price closed '+(z.d>0?'above':'below')+' the zone.');
   revisits.push({...z,held:true});
  }else revisits.push(z);
 }
 for(const z of pool){
  if(stamp-z.born>span*24)continue;
  if(broken(c,z))add('Invalidated',zoneLabel(z)+' lost support or resistance at the close.');
  else if(touched(c,z)){
   revisits.push({...z,held:rejects(c,z)});
   add(rejects(c,z)?'Retest + confirmation':'First retest',zoneLabel(z)+(rejects(c,z)?' held. The candle closed back '+(z.d>0?'above':'below')+' it.':' was touched. No confirming close.'));
  }else active.push(z);
 }
 const {hi,lo}=range(b,0),d=breakout(b,0);
 if(a>0){
  if(c.low<lo-tick/2&&c.close>lo)add('Low swept','Price went below '+f(lo)+' and closed back above it.');
  if(c.high>hi+tick/2&&c.close<hi)add('High swept','Price went above '+f(hi)+' and closed back below it.');
  if(d&&Math.abs(c.close-c.open)>=.6*a){
   let prior=0;
   for(let j=1;j<=Math.min(12,b.length-7)&&!prior;j++)prior=breakout(b,j);
   const turn=prior===-d;
   add(turn?'Direction shift (CHoCH)':'Structure break (BOS)', 'A '+side(d)+' close broke '+f(d>0?hi:lo)+(turn?', reversing the previous break.':', the prior six-candle '+(d>0?'high.':'low.')));
  }
  // Pivot confirmed with one subsequent close. Match a distinct older pivot.
  for(const sign of [1,-1]){
   const field=sign>0?'high':'low',v=b[1][field];
   const pivot=i=>sign*(b[i][field]-b[i-1][field])>0&&sign*(b[i][field]-b[i+1][field])>0;
   if(!pivot(1))continue;
   for(let j=4;j<=12;j++){
    if(!pivot(j)||Math.abs(b[j][field]-v)>Math.max(tick,.07*a))continue;
    if(b.slice(2,j).some(x=>sign*(x[field]-v)>.07*a))continue;
    add(sign>0?'Equal highs':'Equal lows','Two swing points near '+f(v)+' mark a possible liquidity area.');break;
   }
  }
 }
 for(const z of formed(b,0,tick)){
  active.push(z);
  add(side(z.d)+' '+z.kind.toLowerCase(),f(z.lo)+'–'+f(z.hi)+(z.kind==='Order block'?' preceded a strong break of the six-bar range.':' formed across three candles after a strong move.'));
 }
 return {stamp,dir:span===Q?0:bias(b),zones:active.slice(-10),revisits:revisits.slice(-6),lines};
}
function parentNotice(bar,parents,p,notes,x){
 const f=v=>v.toFixed(places(p));
 let why='';
 for(const [tf,ctx] of parents){
  if(!ctx)continue;
  for(const z of ctx.zones){
   if(z.born+(tf==='D1'?DAY:FOUR)>bar.stamp)continue;
   const id=tf+':'+z.born+':'+z.kind;
   const label=tf+' '+z.kind.toLowerCase();
   if(!touched(bar,z)&&!notes[id])continue;
   if(notes[id]?.phase==='lost')continue;

   const zone=label+' '+f(z.lo)+'–'+f(z.hi);
   let phase='',text='';
   if(broken(bar,z)){
    phase='lost';text='M15 closed through the '+zone+'. The short-term reaction failed.';
   }else if(rejects(bar,z)&&touched(bar,z)&&notes[id]?.phase!=='held'){
    phase='held';text='Confirmation candle · M15 touched the '+zone+' and closed back '+(z.d>0?'above':'below')+' it.';
   }else if(!notes[id]){
    phase='touch';text='First M15 return to the '+zone+'. No confirming close yet.';
   }
   if(phase){
    notes[id]={phase,at:bar.stamp};
    x.lines.unshift('<b>'+tf+' zone</b> · '+text);
   }
   if(!why&&(touched(bar,z)||phase))why=label;
  }
 }
 return why;
}

function describe(p,ctx){
 return ['D1','H4','H1'].map(k=>k+' '+(ctx[k]?side(ctx[k].dir):'unavailable')).join(' · ');
}
function summary(p,s){
 const c=s.context?.[p]||{};
 return '<b>'+p+'</b>\n'+['D1','H4','H1','M15'].map(k=>{
  const x=c[k],span={D1:DAY,H4:FOUR,H1:H,M15:Q}[k];
  if(!x)return k+' · Waiting for data';
  const zone=x.zones.at(-1),f=n=>n.toFixed(places(p));
  return k+' · '+(k==='M15'?'Entry chart':side(x.dir))+' · closed '+day(x.stamp+span)+' '+clock(x.stamp+span)+(zone?'\n   '+side(zone.d)+' '+zone.kind.toLowerCase()+' '+f(zone.lo)+'–'+f(zone.hi):'');
 }).join('\n');
}
function intelligence(p,k,x,why,span,mode,t,guard){
 if(mode==='off'||!x.lines.length||t-x.stamp-span>3*M)return '';
 if(mode==='higher'&&span<FOUR)return '';
 if(span===Q&&!why)return '';
 const label=span===DAY?'🟣':span===FOUR?'🟠':span===H?'🔵':'⚪';
 return [label+' <b>'+p+' · '+k+' · Watch only</b>',day(x.stamp+span)+' · '+clock(x.stamp+span)+' Kabul'+(why?' · Near '+why:''),
 ...x.lines.slice(0,9).map(l=>'• '+l),...(x.lines.length>9?['Additional overlapping zones omitted.']:[]),'<i>'+guard+' No entry signal from this notice.</i>'].join('\n');
}
function higherAgrees(ctx){
 return !!ctx.D1?.dir&&ctx.D1.dir===ctx.H4?.dir;
}
function entry(p,b,h,q,now,where,ctx,span){
 const hourly=span===H;
 if(hourly&&!higherAgrees(ctx))return null;
 const candidate=setup(p,b,h,q,now,where,span);
 if(!candidate||hourly&&candidate.watch.d!==ctx.D1.dir)return null;
 const aligned=higherAgrees(ctx)&&ctx.D1.dir===candidate.watch.d&&ctx.H1?.dir===candidate.watch.d;
 const note=hourly?'D1 and H4 agree · H1 trigger':aligned?'D1, H4 and H1 agree · M15 trigger':'Original H1 → M15 rules · higher alignment unconfirmed';
 candidate.text=candidate.text.replace('<b>Why this triggered</b>','<b>'+note+'</b>\n'+describe(p,ctx)+'\n\n<b>Why this triggered</b>');
 return candidate;
}


function candles(r,symbol,span,t,n){
 const end=Math.floor(t/span)*span;
 ok(r.symbol===symbol&&r.interval===interval(span)&&Array.isArray(r.bars),'symbol or interval');
 const out=[];
 for(const v of r.bars){
 const stamp=Date.parse(v.openTime);
 ok(stamp%span===0&&stamp<=end,'time');
 if(stamp===end)continue;
 ok(v.isOpen===false&&[v.open,v.close,v.high,v.low].every(x=>Number.isFinite(x)&&x>0)&&
 v.high>=Math.max(v.open,v.close)&&v.low<=Math.min(v.open,v.close),'OHLC');
 const gap=(out.at(-1)?.stamp??end)-stamp;
 const weekend=span===H&&gap>=36*H&&gap<=75*H&&new Date(stamp).getUTCDay()===5&&[0,1].includes(new Date(stamp+gap).getUTCDay());
 const rollover=span===H&&symbol==='XAUUSD'&&gap===2*H&&[19,20,21].includes(new Date(stamp).getUTCHours());
 const higherWeekend=span>=4*H&&gap>span&&gap<=span+72*H&&gap%span===0&&[5,6].includes(new Date(stamp).getUTCDay())&&[0,1].includes(new Date(stamp+gap).getUTCDay());
 ok(gap===span||higherWeekend||(out.length>0&&(weekend||rollover)),'stale or missing bars');
 out.push({...v,stamp});
 if(out.length===n)return out;
 }
 throw Error('Insufficient bars');
}
async function series(p,span,t,n){
 return candles(await request('https://biquote.io/api/'+p+'/ohlc?interval='+interval(span)+'&limit='+(n+2)),p,span,t,n);
}
function checkQuote(q,p,t){
 const age=t-Date.parse(q.timestamp);
 ok(q.symbol===p&&q.stale===false&&String(q.marketState).toLowerCase()==='open'&&
 age>=-5000&&age<=90000&&Number.isFinite(q.ask)&&Number.isFinite(q.bid)&&q.bid>0&&q.ask>=q.bid,'stale or closed');
}
function setup(p,b,h,q,t,where,span=Q){
 checkQuote(q,p,t);
 const avg=n=>h.slice(0,n).reduce((x,y)=>x+y.close,0)/n;
 const digits=p==='XAUUSD'?2:p.endsWith('JPY')?3:5;
 const tick=10**-digits,plan={},d=Detect(b,0,...(Array.isArray(h)?[avg(20),avg(50),h[0].close]:[h.a,h.z,h.c]),tick,plan);
 if(!d)return null;
 const mid=(q.bid+q.ask)/2,spread=q.ask-q.bid,ref=d>0?q.ask:q.bid;
 if(spread>0.15*plan.atr||Math.abs(mid-b[0].close)>0.2*plan.atr||
 (d>0?mid<=plan.hi:mid>=plan.lo))return null;
 const round=x=>Math.round(x/tick)*tick;
 const stop=round(plan.edge-d*(0.2*plan.atr+spread/2)),risk=d*(ref-stop),target=round(ref+d*2*risk);
 if(risk<Math.max(4*spread,3*tick)||risk>3*plan.atr||stop<=0||target<=0)return null;
 const f=x=>x.toFixed(digits);
 const why=(span===H?'H4':'H1')+(d>0?' trend is up. Price dipped below recent lows, recovered and broke above ':' trend is down. Price rose above recent highs, reversed and broke below ');
 const text=['<b>'+(d>0?'🟢 LONG':'🔴 SHORT')+' · '+p+'</b> · Paper setup',
 frame(span)+' · '+where+' · '+day(t)+' · '+clock(t)+' Kabul','',
 '<b>Reference</b>  <code>'+f(ref)+'</code>',
 '<b>Stop</b>  <code>'+f(stop)+'</code>',
 '<b>Target (2R)</b>  <code>'+f(target)+'</code>','',
 '<b>Why this triggered</b>',why+f(plan.shift)+'. On the first return to the gap ('+f(plan.lo)+'–'+f(plan.hi)+'), the '+(span===H?'hourly':'15-minute')+' candle closed '+(d>0?'above':'below')+' it.',
 'Order block · '+f(plan.obLo)+'–'+f(plan.obHi),
 '<b>Skip if</b> price '+(d>0?'falls below ':'rises above ')+f(plan.edge)+' or the quote has moved away.','',
 '<a href="https://www.tradingview.com/chart/?symbol=OANDA%3A'+p+'&amp;interval='+(span===H?'60':'15')+'">Open TradingView</a> · Spread '+f(spread),
 '<i>Biquote estimate. Check your price and news. No order placed.</i>'].join('\n');
 return {text,watch:{d,ref,risk,stop,target,spread,span,start:Math.floor(t/span)*span}};
}
// Forward paper journal. The first minute precedes the alert. Ambiguous
// touches during that first candle are excluded rather than credited.
function settle(w,b){
 const seq=b.filter(x=>x.stamp>=w.start).reverse().slice(0,12);
 if(!seq.length)return null;
 const {d,ref,risk,spread,stop,target}=w;
 for(let i=0;i<seq.length;i++){
 const bar=seq[i],adj=d*spread/2;
 if(bar.stamp!==w.start+i*(w.span||Q))return 'unknown';
 const hit=d>0?bar.low-adj<=stop:bar.high-adj>=stop;
 const won=d>0?bar.high-adj>=target:bar.low-adj<=target;
 if(i===0&&(hit||won))return 'unknown';
 if(hit)return Math.min(-1,d*(bar.open-adj-ref)/risk);
 if(won)return d*(target-ref)/risk;
 if(i===11)return d*(bar.close-adj-ref)/risk;
 }
 return null;
}
function stats(s,p){
 const all=s.history.filter(x=>x.p===p),r=all.filter(x=>Number.isFinite(x.r));
 let total=0,peak=0,dd=0;
 for(const x of r){total+=x.r;peak=Math.max(total,peak);dd=Math.max(dd,peak-total)}
 const n=r.length;
 return '<b>'+p+'</b> · '+n+' resolved · '+(all.length-n)+' unknown'+(n?'\nWin rate '+(100*r.filter(x=>x.r>0).length/n).toFixed(1)+'% · Net '+total.toFixed(2)+'R\nAverage '+(total/n).toFixed(2)+'R · Max drawdown '+dd.toFixed(2)+'R':'');
}
function journal(s,p,result,t){
 if(result===null)return;
 s.history.push({p,r:result,t});s.history=s.history.slice(-300);delete s.pending[p];
}
async function run(env,t,slot){
 console.log('FX Watch 5.0 scheduled check');
 if(!env.STATE?.get||!env.STATE?.put)throw Error('Missing Workers KV binding named STATE');
 if(!env.BOT_TOKEN?.trim())throw Error('Missing BOT_TOKEN secret');
 const s=(await env.STATE.get('fx4','json'))||{offset:0,sent:{},pending:{},history:[],status:{},cool:{}};
 const messages=[];
 let first=false,command='',reply=null;
 const code=(env.PAIR_CODE||'').trim();
 const configured=/^[a-zA-Z0-9_-]{20,80}$/.test(code);
 if(!s.owner&&!configured)console.error('PAIR_CODE missing or invalid. Use 24 random letters and digits.');
 try{
 const updates=await tg(env,'getUpdates',{offset:s.offset,limit:100,timeout:0,allowed_updates:['message']});
 for(const u of updates){
 s.offset=Math.max(s.offset,u.update_id+1);
 const m=u.message;
 if(m?.chat?.type!=='private'||m.from?.is_bot||m.from?.id!==m.chat.id||typeof m.text!=='string')continue;
 const line=m.text.trim();
 const match=line.match(/^\/pair(?:@\w+)?\s+(.+)$/i);
 if(!s.owner&&match&&configured&&match[1].trim()===code){
 if(Math.abs(t-m.date*1000)<30*M){s.owner=m.chat.id;first=true;}
 else{console.warn('Pair message expired');reply={chat_id:m.chat.id,text:'That pairing message expired. Send a fresh /pair with your code.'};}
 }else if(!s.owner&&/^\/pair/i.test(line)){
 console.warn('Pairing rejected: check PAIR_CODE and command format');
 if(!reply)reply={chat_id:m.chat.id,text:'Pairing failed. Check PAIR_CODE in Cloudflare. Send /pair then a space and the exact code. Never use your bot token.'};
 }
 if(s.owner===m.chat.id){
 if(/^\/pair/i.test(line)&&!first)command='/status';
 if(['/status','/stats','/news','/help','/context','/alerts all','/alerts higher','/alerts off'].includes(line))command=line;
 }
 }
 }catch{if(!s.owner)throw Error('Pairing poll failed. See Telegram error above.');console.warn('Telegram polling unavailable');}
 if(!s.owner){
 if(reply)await tg(env,'sendMessage',reply);
 if(s.offset)await env.STATE.put('fx4',JSON.stringify(s));
 console.log('Waiting for private /pair message');return;
 }
 if(first){
 await tg(env,'sendMessage',{chat_id:s.owner,text:'FX Watch paired. Telegram is connected. Market data checks run separately. Send /status.'});
 await env.STATE.put('fx4',JSON.stringify(s));
 console.log('Pairing complete');return;
 }
 const list=symbols(env),entries=[];
 const once=(k,duration,msg)=>{if((s.sent[k]||0)<=t){messages.push(msg);s.sent[k]=t+duration}};
 for(const k in s.sent)if(s.sent[k]<t)delete s.sent[k];
 
 const scan=slot%15===1,where=session(t);
 if(first||scan||!s.cal||t-s.cal.stamp>35*M){
 try{
 const currencies=[...new Set(list.flatMap(p=>[p.slice(0,3),p.slice(3)]).filter(x=>x!=='XAU'))];
 const raw=await request('https://showmytrades.com/api/public/calendar/v1?currency='+currencies.join(',')+'&impact=all&days=7');
 s.cal=parseCalendar(raw,t);
 s.cal.events=s.cal.events.filter(e=>e.at<t+36*H);
 }catch{s.cal=null;}
 }
 if(!s.cal){
   if(command==='/news')messages.push('⚠️ <b>Calendar unavailable</b>\nNews and setup alerts are paused. Retrying automatically.');
   else once('missing',4*H,'⚠️ <b>Calendar unavailable or stale</b>\nNews and setup alerts are paused. Retrying automatically.');
 }else{
   const due=[];
   for(const e of s.cal.events){
     if(!list.some(p=>relevant(p,e))||e.at<=t||e.at-t>H)continue;
     const key='news:'+e.ccy+e.at+e.title;
     if((s.sent[key]||0)<=t){due.push(e);s.sent[key]=t+2*DAY}
   }
   const groups=groupNews(due,list,t);
   if(groups.length)messages.push(...pack([newsHeading(true),...groups.map(g=>card(g,list,t,true))]));
   if(command==='/news'){
     const upcoming=groupNews(s.cal.events,list,t).filter(g=>!groups.some(x=>x.at===g.at&&x.ccy===g.ccy&&!!x.uncertain===!!g.uncertain));
     if(upcoming.length||!groups.length)messages.push(renderNews(upcoming.slice(0,6),list,t,false));
   }
 }
 s.context??={};
 if(command.startsWith('/alerts ')){
  s.mode=command.split(' ')[1];
  messages.push('<b>Market notices · '+s.mode+'</b>\nPaper entries and news settings are unchanged.');
 }
 const mode=s.mode||'all';
 const info=[];
 if(scan)for(const p of list){
  const ctx=s.context[p]??={},barsets={},missing=[],observed=[];
  s.reactions??={};s.reactions[p]??={};
  for(const [id,seen] of Object.entries(s.reactions[p]))if(t-seen.at>26*DAY)delete s.reactions[p][id];
  const oldParents=[['D1',ctx.D1],['H4',ctx.H4]];
  const guard=!s.cal?'Calendar offline.':paused(s.cal.events,t,p)?'News pause.':!where?'Outside sessions.':'Market observation.';
  const spans=[DAY,FOUR,H,Q];
  const end=span=>Math.floor(t/span)*span;
  const results=await Promise.allSettled(spans.map(span=>{
   const old=ctx[frame(span)];
   if(span>=FOUR&&old?.stamp+span===end(span))return null;
   return series(p,span,t,span===Q?19:50);
  }));
  for(let i=0;i<spans.length;i++){
   const span=spans[i],k=frame(span),result=results[i];
   if(result.status==='rejected'){delete ctx[k];missing.push(k);continue}
   const b=result.value;
   if(!b)continue;
   barsets[k]=b;
   if(ctx[k]?.stamp>=b[0].stamp)continue;
   const x=inspect(p,b,span,ctx[k]);
   const why=span===Q?parentNotice(b[0],[...oldParents,...[['D1',ctx.D1],['H4',ctx.H4]]].filter(([tf,c])=>c&&t-c.stamp<=(tf==='D1'?2*DAY:2*FOUR)+3*M),p,s.reactions[p],x):'';
   const notice=intelligence(p,k,x,why,span,mode,t,guard);
   if(notice)observed.push(notice);
   if(span===FOUR){
    const avg=n=>b.slice(0,n).reduce((sum,r)=>sum+r.close,0)/n;
    x.trend={a:avg(20),z:avg(50),c:b[0].close};
   }
   delete x.lines;ctx[k]=x;
  }
  info.push(...observed);
  // Separate journal slots keep H1 watches from blocking the original M15 lane.
  for(const span of [Q,H]){
   const id=span===H?p+' H1':p,b=barsets[frame(span)],w=s.pending[id];
   if(!w)continue;
   if(t-w.start>(span===Q?19:50)*span)journal(s,id,'unknown',t);
   else if(b)journal(s,id,settle(w,b),t);
  }
  const mReady=barsets.M15&&barsets.H1&&!s.pending[p]&&!(s.cool[p]>t);
  const hourID=p+' H1';
  const hReady=slot%60===1&&barsets.H1&&higherAgrees(ctx)&&!s.pending[hourID]&&!(s.cool[hourID]>t);
  let state=!where?'Outside sessions':!s.cal?'Calendar paused':paused(s.cal.events,t,p)?'News pause':'';
  if(!state&&(mReady||hReady)){
   try{
    const q=await request('https://biquote.io/api/'+p+'?allowStale=false');
    const now=Date.now();
    checkQuote(q,p,now);
    if(now-t>45000||paused(s.cal.events,now,p))state='Delayed or news pause';
    else{
     // Detect uses only the 20/50 averages and last close of its trend frame.
     const targets=[];
     if(mReady)targets.push([p,Q,barsets.M15,barsets.H1]);
     if(hReady)targets.push([hourID,H,barsets.H1,ctx.H4.trend]);
     for(const [id,span,b,trend] of targets){
      const candidate=entry(p,b,trend,q,now,where,ctx,span);
      if(!candidate)continue;
      entries.push(candidate.text);s.pending[id]=candidate.watch;
      s.cool[id]=candidate.watch.start+12*span;
     }
     state='Data checked '+date(t);
    }
   }catch{missing.push('quote');state='Quote unavailable'}
  }
  if(!state)state=s.pending[p]||s.cool[p]>t?'M15 paper review / cooldown':'Monitoring';
  s.status[p]=state+(missing.length?' · Missing '+missing.join(', '):'');
  if(where&&missing.length)once('data:'+p,6*H,p+' · '+missing.join(', ')+' skipped. Missing or stale Biquote data. Other valid timeframes continue.');
 }
 messages.push(...info);
 if(command==='/context')messages.push('🧭 <b>Last completed candles · Kabul</b>\nOnly the latest active zone per chart is shown.\n\n'+list.map(p=>summary(p,s)).join('\n\n'));

 if(first||command==='/status'||slot===421)messages.push('🛰 <b>FX Watch</b> · '+day(t)+' · '+clock(t)+' Kabul\n'+(where||'Outside sessions')+' · Notices '+mode+'\n'+(s.cal?'Calendar updated '+day(s.cal.stamp)+' · '+clock(s.cal.stamp):'Calendar paused')+'\n\n'+list.map(p=>'<b>'+p+'</b> · '+esc(s.status[p]||'Waiting for scan')).join('\n'));
 if(command==='/help')messages.push('<b>FX Watch</b>\n/status  Check the feeds\n/news  Upcoming releases\n/stats  Paper results\n/context  Trends and zones\n/alerts all  All filtered notices\n/alerts higher  D1 and H4 notices\n/alerts off  Mute notices only\n\nAlerts only. No automatic trades.');
 if(command==='/stats')messages.push('📊 <b>Paper results</b>\n\n'+list.flatMap(p=>[stats(s,p).replace(p+'</b>',p+' M15</b>'),stats(s,p+' H1')]).join('\n\n')+'\n\n<i>Last 300 outcomes across symbols. Fixed initial spread, fees excluded. 1R is the initial risk.</i>');
 const pages=[...pack(entries),...pack(messages)];
 for(let i=0;i<pages.length;i++){
   if(i)await new Promise(resolve=>setTimeout(resolve,1100));
   const text=pages[i];
   await tg(env,'sendMessage',{chat_id:s.owner,text,parse_mode:'HTML',link_preview_options:{is_disabled:true}});
 }
 await env.STATE.put('fx4',JSON.stringify(s));
}
export default {
 fetch(){return new Response('FX Watch. Private scheduled worker. Use Telegram /status to verify feeds.',{headers:{'Cache-Control':'no-store'}})},
 async scheduled(event,env){
 const t=Date.now();
 if(Math.abs(t-event.scheduledTime)>55000)console.warn('Delayed run: checking Telegram only outside regular scan slot');
 try{await run(env,t,Math.abs(t-event.scheduledTime)>55000?-1:Math.floor(event.scheduledTime/M)%1440)}
 catch(e){const msg=['Missing Workers KV binding named STATE','Missing BOT_TOKEN secret','SYMBOLS','Pairing poll failed. See Telegram error above.'].includes(e.message)?e.message:'Check KV, Telegram and Worker limits';throw Error('FX Watch: '+msg)}
 }
};



