'use strict';
const Membership=(()=>{
 const URL_BASE='https://fffaamfsgngohtoudcwt.supabase.co';
 const PUBLIC_KEY='sb_publishable_ucOWzB5j49xGwgZBWC2LhQ_Xw3Ulsyc';
 const SESSION_KEY='dobae-member-v17-session';
 const $=id=>document.getElementById(id);
 const ROLE={admin:'관리자',foreman:'반장',employee:'일반 직원'};
 const allowedTabs=role=>role==='admin'?['attendance','calendar','support','workers','expenses','settlement','receivables','members']:role==='foreman'?['attendance','calendar','support','workers','expenses','settlement','receivables']:role==='employee'?['attendance','calendar','support','workers']:[];
 const hasFinance=role=>role==='admin'||role==='foreman';
 const coreKeys=['id','name','workers','attendance','guestWorkers','support'];
 const financeKeys=['id','contract','expenses','payments','plans','incomingSupport'];
 const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
 const split=(db,role)=>({core:{version:1,selected:db.selected,sites:db.sites.map(s=>pick(s,coreKeys))},finance:hasFinance(role)?{sites:db.sites.map(s=>pick(s,financeKeys)),receivables:db.receivables||[]}:null});
 const combine=(core,finance,role)=>{
   if(core==null)return null;
   if(!Array.isArray(core.sites))throw Error('저장된 현장 데이터 형식이 올바르지 않습니다.');
   const fs=hasFinance(role)&&Array.isArray(finance?.sites)?finance.sites:[];
   return {version:1,selected:core.selected,sites:core.sites.map(s=>({...{workers:[],attendance:[],guestWorkers:[],support:[],contract:0,expenses:[],payments:[],plans:[]},...pick(s,coreKeys),...(fs.find(f=>f.id===s.id)?pick(fs.find(f=>f.id===s.id),financeKeys):{})})),receivables:hasFinance(role)?finance?.receivables||[]:[]};
 };
 let session=null,profile=null,refreshing=null,started=false,guard=()=>false,locked=false,checkRunning=false,rememberLogin=false;
 function authError(message,details={}){return Object.assign(Error(message),details)}
 const message=e=>e?.message||'서버 연결을 확인해주세요.';
 async function request(path,method='GET',body,token){
   const headers={apikey:PUBLIC_KEY,Accept:'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   if(body!==undefined)headers['Content-Type']='application/json';
   let response;
   try{response=await fetch(URL_BASE+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(20000)})}catch{throw authError('인터넷 연결 또는 서버 주소를 확인해주세요.',{network:true})}
   const raw=await response.text();let result=null;try{result=raw?JSON.parse(raw):null}catch{}
   if(!response.ok)throw authError(result?.msg||result?.message||result?.error_description||'서버 요청 실패 ('+response.status+')',{status:response.status,code:result?.code||result?.error_code});
   return result;
 }
 function remember(data){
   if(!data?.access_token||!data?.refresh_token||!(data.user?.id||session?.user?.id))throw Error('로그인 정보가 올바르지 않습니다.');
   session={access_token:data.access_token,refresh_token:data.refresh_token,user:{id:data.user?.id||session.user.id},expires_at:Date.now()+Number(data.expires_in||3600)*1000};
   try{sessionStorage.setItem(SESSION_KEY,JSON.stringify(session))}catch{}
   try{if(rememberLogin)localStorage.setItem(SESSION_KEY,JSON.stringify(session));else localStorage.removeItem(SESSION_KEY)}catch{}
 }
 function clear(){session=null;try{sessionStorage.removeItem(SESSION_KEY)}catch{}try{localStorage.removeItem(SESSION_KEY)}catch{}}
 async function refresh(){
   if(!session)throw Error('다시 로그인해주세요.');
   if(!refreshing)refreshing=request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh_token}).then(remember).finally(()=>refreshing=null);
   await refreshing;
 }
 async function api(path,method='GET',body){
   if(!session)throw Error('로그인해주세요.');
   if(session.expires_at<Date.now()+60000)await refresh();
   try{return await request(path,method,body,session.access_token)}
   catch(e){if(e.status!==401)throw e;await refresh();return request(path,method,body,session.access_token)}
 }
 function rpc(name,params={}){return api('/rest/v1/rpc/'+name,'POST',params)}
 async function getProfile(){
   const rows=await api('/rest/v1/dobae_members?select=id,email,display_name,role,status&id=eq.'+encodeURIComponent(session.user.id));
   if(!Array.isArray(rows)||rows.length!==1)throw Error('회원 정보가 없습니다. 관리자에게 문의해주세요.');
   return rows[0];
 }
 const setNotice=(msg,ok=false)=>{$('loginNotice').textContent=msg;$('loginNotice').className='member-notice '+(ok?'ok':'error');$('loginNotice').hidden=false};
 function showLogin(msg){
   $('otpForm').hidden=true;$('loginForm').hidden=false;$('switchAuth').hidden=false;$('openOtp').hidden=false;
   $('loginArea').hidden=false;$('waitArea').hidden=true;$('workspace').hidden=true;$('accountBar').hidden=true;
   if(msg)setNotice(msg);
 }
 function waitScreen(msg,pending=true){
   $('loginArea').hidden=true;$('workspace').hidden=true;$('accountBar').hidden=true;$('waitArea').hidden=false;$('waitTitle').textContent=pending?'승인 대기':'사용 중지';$('waitMessage').textContent=msg;
   document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 }
 function lock(msg){locked=true;waitScreen(msg,false);$('waitRefresh').textContent='다시 로그인 / 확인';}
 async function openWorkspace(){
   profile=await getProfile();
   if(profile.status!=='approved'||!ROLE[profile.role]){waitScreen(profile.status==='blocked'?'관리자가 사용을 중지했습니다. 관리자에게 문의해주세요.':'관리자가 승인하면 이용할 수 있습니다.',profile.status!=='blocked');return}
   const record=await rpc('dobae_load_workspace');
   if(!record||!Number.isSafeInteger(Number(record.revision)))throw Error('서버 저장 설정을 확인해주세요.');
   const data=combine(record.core,record.finance,profile.role);
   if(started){location.reload();return}
   startApp(data,profile.role,Number(record.revision));
   started=true;locked=false;$('loginArea').hidden=true;$('waitArea').hidden=true;$('workspace').hidden=false;$('accountBar').hidden=false;
   $('memberName').textContent=profile.display_name||profile.email;$('memberRole').textContent=ROLE[profile.role];
   if(profile.role==='admin')$('memberAdminTab').hidden=false;
 }
 async function confirmAccess(){
   if(!started||locked||checkRunning)return;
   checkRunning=true;
   try{const next=await getProfile();if(next.status!=='approved'||next.role!==profile.role)lock('사용 권한이 변경되었습니다. 다시 로그인해주세요.')}
   catch(e){if(!e.network)lock('회원 권한을 다시 확인해야 합니다.')}
   finally{checkRunning=false}
 }
 async function signOut(){
   if(guard()&&!confirm('서버에 저장되지 않은 변경사항이 있어요. 백업하지 않고 종료할까요?'))return;
   const old=session?.access_token;clear();if(old)try{await request('/auth/v1/logout?scope=local','POST',undefined,old)}catch{}
   location.reload();
 }
 function bind(){
   let signup=false,otpBusy=false,lastSend=0,lastEmail='';
   const hash=new URLSearchParams(location.hash.slice(1));
   if(hash.has('access_token')||hash.has('refresh_token')||hash.has('error_code')){
     try{history.replaceState(null,'',location.pathname+location.search)}catch{}
     clear();
     if(hash.has('error_code'))setNotice('인증 링크가 만료됐거나 사용할 수 없습니다. 이메일 인증번호를 다시 받아주세요.');
     else if(hash.get('type')==='signup')setNotice('이메일 인증을 마쳤습니다. 가입한 이메일과 비밀번호로 로그인해주세요.',true);
   }
   const otpNotice=(msg,ok=false)=>{$('otpNotice').textContent=msg;$('otpNotice').className='member-notice '+(ok?'ok':'error');$('otpNotice').hidden=false};
   function mode(isSignup){
     signup=isSignup;$('loginForm').hidden=false;$('otpForm').hidden=true;$('switchAuth').hidden=false;$('openOtp').hidden=false;
     $('authNameField').hidden=!signup;$('loginTitle').textContent=signup?'사용 권한 신청':'로그인';
     $('loginSubmit').textContent=signup?'회원가입 / 인증번호 발송':'로그인';
     $('switchAuth').textContent=signup?'이미 가입했어요 · 로그인':'처음 이용해요 · 회원가입';
     $('authPassword').autocomplete=signup?'new-password':'current-password';
     $('loginNotice').hidden=true;
   }
   function showOtp(email,sent=false){
     $('loginForm').hidden=true;$('switchAuth').hidden=true;$('openOtp').hidden=true;$('loginNotice').hidden=true;
     $('otpForm').hidden=false;$('loginTitle').textContent='이메일 인증';$('otpEmail').value=email||'';$('otpCode').value='';$('otpNotice').hidden=true;
     if(sent)otpNotice('인증번호를 보냈습니다. 받은메일함 또는 스팸메일함에 있는 최신 인증번호를 입력해주세요.',true);
     else otpNotice('가입할 때 입력한 이메일을 확인하고 인증번호를 다시 받아주세요.',true);
   }
   function sentNow(email){lastEmail=email.toLowerCase();lastSend=Date.now()}
   function busy(v){otpBusy=v;$('verifyOtp').disabled=v;$('resendOtp').disabled=v;$('backLogin').disabled=v}
   $('switchAuth').onclick=()=>mode(!signup);
   $('openOtp').onclick=()=>{rememberLogin=$('rememberLogin').checked;showOtp($('authEmail').value.trim())};
   $('backLogin').onclick=()=>{$('authEmail').value=$('otpEmail').value.trim();mode(false)};
   $('resendOtp').onclick=async()=>{
     if(otpBusy)return;
     const email=$('otpEmail').value.trim();
     if(!email||!$('otpEmail').checkValidity()){otpNotice('올바른 이메일 주소를 입력해주세요.');return}
     const remaining=Math.ceil((60000-(Date.now()-lastSend))/1000);
     if(email.toLowerCase()===lastEmail&&remaining>0){otpNotice(remaining+'초 후에 다시 요청해주세요.');return}
     busy(true);
     try{
       await request('/auth/v1/resend','POST',{type:'signup',email});
       sentNow(email);$('otpCode').value='';
       otpNotice('가입한 미인증 계정이라면 새 인증번호가 발송됩니다. 스팸메일함도 확인해주세요. 이미 인증했다면 로그인하세요.',true);
     }catch(e){otpNotice(e.status===429||e.code==='over_email_send_rate_limit'?'메일 발송 요청이 많습니다. 잠시 후 다시 시도해주세요.':'인증번호를 보내지 못했습니다. '+message(e))}
     finally{busy(false)}
   };
   $('otpForm').onsubmit=async e=>{
     e.preventDefault();if(otpBusy)return;
     const email=$('otpEmail').value.trim(),token=$('otpCode').value.trim();
     if(!email||!$('otpEmail').checkValidity()||!/^\d{6,8}$/.test(token)){otpNotice('이메일 주소와 6~8자리 인증번호를 확인해주세요.');return}
     busy(true);$('otpNotice').hidden=true;
     try{
       const data=await request('/auth/v1/verify','POST',{email,token,type:'email'});
       if(!data?.access_token)throw Error('인증 결과를 읽지 못했습니다. 로그인에서 다시 확인해주세요.');
       remember(data);$('otpCode').value='';
       await openWorkspace();
     }catch(e){
       if(e.status===400||e.status===403||e.code==='otp_expired')otpNotice('인증번호가 맞지 않거나 만료되었습니다. 최신 메일의 번호를 확인하거나 다시 받으세요.');
       else if(e.status===429)otpNotice('인증 시도가 많습니다. 잠시 후 다시 시도해주세요.');
       else otpNotice(message(e));
     }finally{busy(false)}
   };
   $('loginForm').onsubmit=async e=>{
     e.preventDefault();const email=$('authEmail').value.trim(),password=$('authPassword').value,display_name=$('authName').value.trim();
     if(!email||!password||signup&&!display_name){setNotice('필수 정보를 입력해주세요.');return}
     if(signup&&password.length<8){setNotice('비밀번호는 8자 이상으로 입력해주세요.');return}
     $('loginSubmit').disabled=true;$('loginNotice').hidden=true;rememberLogin=$('rememberLogin').checked;
     try{
       if(signup){
         const data=await request('/auth/v1/signup','POST',{email,password,data:{display_name}});
         $('authPassword').value='';
         if(data?.access_token){remember(data);await openWorkspace()}
         else {sentNow(email);showOtp(email,true)}
       }else{
         remember(await request('/auth/v1/token?grant_type=password','POST',{email,password}));
         $('authPassword').value='';await openWorkspace();
       }
     }catch(e){
       if(!signup&&(e.code==='email_not_confirmed'||/email not confirmed/i.test(message(e)))){
         $('authPassword').value='';showOtp(email);
       }else if(!signup&&e.status===400)setNotice('이메일 또는 비밀번호를 확인해주세요. 이메일 미인증이라면 아래 인증번호 받기를 눌러주세요.');
       else if(e.status===429)setNotice('요청이 너무 많습니다. 잠시 후 다시 시도해주세요.');
       else setNotice(message(e));
     }finally{$('loginSubmit').disabled=false}
   };
   $('accountLogout').onclick=signOut;$('waitLogout').onclick=signOut;
   $('waitRefresh').onclick=async()=>{if(started){if(guard()&&!confirm('저장되지 않은 변경사항이 있어요. 새로 열까요?'))return;location.reload();return}try{await openWorkspace()}catch(e){$('waitMessage').textContent=message(e)}};
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)confirmAccess()});
   window.addEventListener('focus',confirmAccess);setInterval(confirmAccess,45000);
   try{const persisted=localStorage.getItem(SESSION_KEY);const tab=sessionStorage.getItem(SESSION_KEY);rememberLogin=!!persisted;session=JSON.parse(persisted||tab||'null');if(!session?.access_token)session=null;$('rememberLogin').checked=rememberLogin}catch{session=null}
   window.addEventListener('storage',e=>{if(e.key!==SESSION_KEY||!rememberLogin)return;if(!e.newValue){session=null;if(started)lock('다른 창에서 로그아웃했습니다. 다시 로그인해주세요.');return}try{const next=JSON.parse(e.newValue);if(session?.user?.id===next.user?.id)session=next;else if(started)lock('다른 창에서 로그인 계정이 변경되었습니다.')}catch{}});
   if(session)openWorkspace().catch(e=>{clear();showLogin(message(e))});
 }
 async function save(db,rev,role){
   if(locked||profile?.status!=='approved'||profile?.role!==role)throw Error('사용 권한을 확인해주세요.');
   const payload=split(db,role);
   return rpc('dobae_save_workspace',{expected_revision:rev,core_data:payload.core,finance_data:payload.finance});
 }
 return {bind,allowedTabs,hasFinance,split,combine,save,rpc,api,confirmAccess,setGuard:fn=>guard=fn,roleLabel:r=>ROLE[r]||r};
})();

function startApp(initial,role,revision){
'use strict';
const $=id=>document.getElementById(id), canFinance=Membership.hasFinance(role), allowed=Membership.allowedTabs(role);
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
const today=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day};
const num=v=>Number(v)||0, money=v=>Math.round(v).toLocaleString('ko-KR')+'원', count=v=>Number(v.toFixed(2)).toLocaleString('ko-KR');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const makeSite=name=>({id:uid(),name,workers:[],attendance:[],guestWorkers:[],support:[],plans:[],expenses:[],payments:[],contract:0});
const fresh=()=>{const s=makeSite('새 현장');return {version:1,selected:s.id,sites:[s],receivables:[]}};
let db=initial?normalize(initial):fresh();if(!valid(db))throw Error('서버 현장 데이터 형식이 올바르지 않습니다. 기존 데이터를 보호하기 위해 열지 않았습니다.');
function normalize(v){v.receivables??=[];v.sites.forEach(s=>{s.support??=[];s.guestWorkers??=[];s.support.forEach(x=>{x.received??=false;if(x.settled===true&&x.received!==true)x.settled=false})});return v}
let managedSupportTeam=null,editSave=null;
let paymentEditing=null,paymentDeleting=null;
let site=()=>db.sites.find(s=>s.id===db.selected)||db.sites[0], currentTab='attendance', timer, editHandler;
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,2400)}
let pending=null,saving=null;
Membership.setGuard(()=>!!pending||!!saving);
window.addEventListener('beforeunload',e=>{if(pending||saving){e.preventDefault();e.returnValue='';}});
function persist(){
 pending=JSON.parse(JSON.stringify(db));
 $('saveStatus').textContent='서버 저장 중';$('syncWarning').hidden=true;
 if(!saving)saving=flush().finally(()=>saving=null);
 return saving;
}
async function flush(){
 while(pending){
   const snapshot=pending;pending=null;
   try{revision=Number(await Membership.save(snapshot,revision,role));if(!Number.isSafeInteger(revision))throw Error('저장 결과가 올바르지 않습니다.')}
   catch(e){
     if(!pending)pending=snapshot;
     $('saveStatus').textContent='미저장';$('syncWarning').hidden=false;
     $('syncMessage').textContent=e.code==='40001'?'다른 기기에서 데이터가 변경됐습니다. 현재 내역을 백업한 뒤 다시 로그인해주세요.':'서버 저장 실패: '+(e.message||'연결을 확인해주세요.')+' · 백업 또는 재시도해주세요.';
     if(e.code==='40001')$('retrySave').disabled=true;
     Membership.confirmAccess();return false;
   }
 }
 $('saveStatus').textContent='서버 저장 완료';$('syncWarning').hidden=true;return true;
}
$('retrySave').onclick=()=>{if(!saving&&pending){$('saveStatus').textContent='서버 저장 중';saving=flush().finally(()=>saving=null)}};
function save(msg){render();const done=persist();if(msg)done.then(ok=>{if(ok)toast(msg)});return done}
const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0), wages=a=>sum(a,x=>Math.round(x.rate*x.units));
const calc=s=>{const labor=wages(s.attendance)+guestTotal(s.guestWorkers||[]),expenses=sum(s.expenses,x=>x.amount),paid=sum(s.payments,x=>x.amount),units=sum(s.attendance,x=>x.units),total=sum(s.plans,x=>x.total),done=sum(s.plans,x=>x.done),planAmount=sum(s.plans,x=>x.total*x.price);return {labor,expenses,paid,units,total,done,planAmount,profit:s.contract-labor-expenses,remaining:s.contract-paid}};
function guestTotal(rows){return sum(rows,x=>x.amount)}
function guestTeamLabel(x){return typeof x.team==='string'&&x.team.trim()?x.team.trim():'팀 미지정'}
function validGuest(date,name,amount){return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&typeof name==='string'&&!!name.trim()&&Number.isSafeInteger(amount)&&amount>=0}
const supportIncome=s=>wages(s.support||[]);
const supportReceived=s=>wages((s.support||[]).filter(x=>x.received===true));
const supportDue=s=>supportIncome(s)-supportReceived(s);
function supportStatus(rows){const paid=rows.filter(x=>x.received===true).length;return paid===rows.length?'<span class="support-status received">받음</span>':paid===0?'<span class="support-status">미수</span>':'<span class="support-status partial">일부 받음</span>'}

function metric(label,value,color=''){return '<div class="metric"><div class="lbl">'+esc(label)+'</div><strong class="'+color+'">'+esc(value)+'</strong></div>'}
function empty(t){return '<div class="empty">'+esc(t)+'</div>'}
function btn(action,id,label='수정',cls='small'){return '<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>'}
function render(){
 const s=site(),c=calc(s);$('siteSelect').innerHTML=db.sites.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===s.id?' selected':'')+'>'+esc(x.name)+'</option>').join('');$('siteCount').textContent=db.sites.length+'개 현장';$('currentSite').textContent=s.name;
 $('metrics').innerHTML=canFinance?metric('누적 인건비 (지원 온 작업자 포함)',money(c.labor),'blue')+metric('누적 경비',money(c.expenses))+metric('누적 총금액',money(c.labor+c.expenses),'blue'):metric('누적 인건비',money(c.labor),'blue');
 $('supportOverview').innerHTML=canFinance?metric('총공사비',money(s.contract),'blue')+metric('받은기성',money(c.paid),'green')+metric('남은기성',money(c.remaining),c.remaining>0?'red':'green')+metric('현장 순수익',money(c.paid-c.labor-c.expenses),c.paid-c.labor-c.expenses>=0?'blue':'red'):'';
 renderAttendance();renderSupport();renderWorkers();renderCalendar();if(canFinance){renderExpenses();renderMeals();renderSettlement();renderReceivables();}
}
function showTab(tab){if(!allowed.includes(tab))return;currentTab=tab;document.querySelectorAll('.panel').forEach(p=>p.hidden=p.id!==tab);document.querySelectorAll('#tabs button').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-pressed',b.dataset.tab===tab)});if(tab==='members')loadMembers();}
function renderAttendance(){
 const s=site(),date=$('attDate').value||today(),old=s.attendance.filter(a=>a.date===date);
 const workers=s.workers.filter(w=>!w.archived||old.some(a=>a.workerId===w.id));
 $('attRows').innerHTML=workers.length?'<div class="attendance-row" style="color:var(--muted);font-size:13px;font-weight:600"><span>작업자</span><span>공수</span><span style="text-align:right">인건비</span></div>'+workers.map(w=>{const a=old.find(x=>x.workerId===w.id),rate=a?a.rate:w.rate;return '<div class="attendance-row"><label for="att-'+esc(w.id)+'">'+esc(w.name)+'<br><small style="font-weight:400;color:var(--muted)">'+money(rate)+'/공수</small></label><input aria-label="'+esc(w.name)+' 공수" id="att-'+esc(w.id)+'" data-worker="'+esc(w.id)+'" data-rate="'+rate+'" type="number" min="0" max="24" step="0.01" inputmode="decimal" value="'+(a&&a.units>0?a.units:'')+'"><strong data-wage="'+esc(w.id)+'">0원</strong></div>'}).join(''):empty('먼저 작업자를 등록해주세요.');
 $('saveAttendance').disabled=!workers.length;$('allOne').disabled=!workers.length;$('allZero').disabled=!workers.length;updateAttPreview();
 const month=$('attMonth').value||'all',months=[...new Set([...s.attendance,...s.guestWorkers].map(a=>a.date.slice(0,7)))].sort().reverse();
 $('attMonth').innerHTML='<option value="all">전체 기간</option>'+months.map(m=>'<option value="'+m+'">'+m.replace('-','년 ')+'월</option>').join('');$('attMonth').value=months.includes(month)?month:'all';renderGuestDay();renderHistory();
}
// 출역 달력: 기존 출역 데이터에서 표시만 파생; 별도 저장 자료를 만들지 않음.
let calDate=today(),calMonth=calDate.slice(0,7);
const calHues=[214,151,17,279,338,43,187,102,251,4,164,310,65,198,130,31];
function calHue(h){return '--worker-bg:hsl('+h+' 76% 90%);--worker-ink:hsl('+h+' 70% 24%);--worker-accent:hsl('+h+' 58% 46%)'}
function calColor(s,workerId){
 const index=s.workers.findIndex(w=>w.id===workerId);
 const n=Math.max(0,index),h=n<calHues.length?calHues[n]:Math.round((n*137.508)%360);
 return calHue(h);
}
function calSupportColor(s,name){
 const named=s.workers.filter(w=>w.name.trim()===name.trim());
 if(named.length===1)return calColor(s,named[0].id);
 // Support records store the worker name, not a registered worker ID.
 // A unique historical attendance identity can also preserve the same color after a rename.
 const historical=[...new Set(s.attendance.filter(a=>a.name.trim()===name.trim()).map(a=>a.workerId))];
 if(named.length===0&&historical.length===1)return calColor(s,historical[0]);
 let hash=0;for(const char of name.trim())hash=(Math.imul(hash,31)+char.codePointAt(0))>>>0;
 return calHue(hash%360);
}
function calTeamColor(team){let hash=0;for(const char of team.trim())hash=(Math.imul(hash,31)+char.codePointAt(0))>>>0;return calHue(hash%360)}
function calDateKey(year,month,day){return String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0')}
function calRows(s,date){return s.attendance.filter(a=>a.date===date&&a.units>0)}
function calSupportRows(s,date){return s.support.filter(a=>a.date===date&&a.units>0)}
function renderCalendar(){
 const s=site(),[year,month]=calMonth.split('-').map(Number);
 const offset=new Date(Date.UTC(year,month-1,1)).getUTCDay(),last=new Date(Date.UTC(year,month,0)).getUTCDate();
 const byDay=new Map(),supportByDay=new Map(),guestByDay=new Map();
 for(const a of s.attendance){if(a.units<=0||a.date.slice(0,7)!==calMonth)continue;if(!byDay.has(a.date))byDay.set(a.date,[]);byDay.get(a.date).push(a)}
 for(const a of s.support){if(a.units<=0||a.date.slice(0,7)!==calMonth)continue;if(!supportByDay.has(a.date))supportByDay.set(a.date,[]);supportByDay.get(a.date).push(a)}
 for(const a of s.guestWorkers){if(a.date.slice(0,7)!==calMonth)continue;if(!guestByDay.has(a.date))guestByDay.set(a.date,[]);guestByDay.get(a.date).push(a)}
 $('calMonthTitle').textContent=year+'년 '+month+'월';
 const cells=Array.from({length:offset},()=>'<div class="cal-empty" aria-hidden="true"></div>');
 const now=today();
 for(let day=1;day<=last;day++){
  const d=calDateKey(year,month,day),rows=byDay.get(d)||[],support=supportByDay.get(d)||[],guests=guestByDay.get(d)||[],week=(offset+day-1)%7;
  const teams=[...new Set(support.map(a=>a.team.trim()))].sort((a,b)=>a.localeCompare(b,'ko'));
  const guestTeams=[...new Set(guests.map(guestTeamLabel))].sort((a,b)=>a.localeCompare(b,'ko'));
  const label=d+(rows.length?' · 현장 '+rows.map(a=>a.name).join(', '):'')+(teams.length?' · 지원 반장 '+teams.join(', '):'')+(guestTeams.length?' · 지원 온 팀 '+guestTeams.join(', '):'')+(!rows.length&&!teams.length&&!guestTeams.length?' · 기록 없음':'');
  const ownTags=rows.map(a=>'<span class="cal-name" style="'+calColor(s,a.workerId)+'" title="'+esc(a.name)+'">'+esc(a.name)+'</span>').join('');
  const supportTags=teams.map(team=>'<span class="cal-name cal-support" style="'+calTeamColor(team)+'" title="'+esc('지원 반장 · '+team)+'">'+esc(team)+'</span>').join('');
  const guestTags=guestTeams.map(team=>'<span class="cal-name cal-guest" title="'+esc('지원 온 팀 · '+team)+'">'+esc(team)+'</span>').join('');
  cells.push('<button type="button" class="cal-day'+(week===0?' sun':week===6?' sat':'')+(d===now?' is-today':'')+'" data-cal-date="'+d+'" aria-label="'+esc(label)+'" aria-pressed="'+String(d===calDate)+'"'+(d===now?' aria-current="date"':'')+'><span class="cal-num">'+day+'</span>'+ownTags+supportTags+guestTags+'</button>');
 }
 while(cells.length%7)cells.push('<div class="cal-empty" aria-hidden="true"></div>');
 $('calGrid').innerHTML=cells.join('');
 renderCalDetail();
}
function renderCalDetail(){
 const s=site(),rows=calRows(s,calDate),support=calSupportRows(s,calDate),guests=s.guestWorkers.filter(a=>a.date===calDate);
 const ownCount=new Set(rows.map(a=>a.workerId)).size,supportCount=new Set(support.map(a=>a.name)).size;
 $('calDetailTitle').textContent=mealDateLabel(calDate)+' · 현장 '+ownCount+'명 · 지원 '+supportCount+'명'+(guests.length?' · 지원 온 '+guests.length+'명':'');
 const ownHtml=rows.length?'<h4 class="cal-detail-group-title">우리 현장 출역</h4>'+rows.map(a=>'<div class="cal-details-row"><span class="cal-person" style="'+calColor(s,a.workerId)+'">'+esc(a.name)+'</span><span>'+count(a.units)+'공수 · <strong>'+money(Math.round(a.rate*a.units))+'</strong></span></div>').join(''):'';
 const supportHtml=support.length?'<h4 class="cal-detail-group-title">타팀 지원</h4>'+renderCalSupportGroups(s,support):'';
 const guestHtml=guests.length?'<h4 class="cal-detail-group-title">지원 온 작업자</h4>'+guests.map(a=>'<div class="cal-details-row"><div><span class="cal-person cal-guest" style="--worker-bg:#fff0da;--worker-ink:#874609;--worker-accent:#d89038">'+esc(a.name)+'</span><p class="muted" style="margin:4px 0 0;overflow-wrap:anywhere">'+esc(guestTeamLabel(a)+(a.memo?' · '+a.memo:''))+'</p></div><strong>'+money(a.amount)+'</strong></div>').join(''):'';
 $('calDetailRows').innerHTML=ownHtml+supportHtml+guestHtml||empty('등록된 출역 및 타팀 지원 기록이 없습니다.');
}
// 달력에서 선택한 현장·날짜·팀의 기록만 표시하고 수정한다.
function renderCalSupportGroups(s,rows){
 const groups=new Map();for(const a of rows){if(!groups.has(a.team))groups.set(a.team,[]);groups.get(a.team).push(a)}
 return [...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],'ko')).map(([team,records])=>{
  const eligible=records.filter(a=>!supportIsSettled(a)&&a.received!==true);
  const canHalf=eligible.some(a=>a.units!==0.5),canFull=eligible.some(a=>a.units!==1);
  const prefix=eligible.length===records.length?'전원':'미수 전원';
  const tools=canFinance&&eligible.length?'<div class="row cal-support-tools">'+(canHalf?btn('calSupportHalf',team,prefix+' 반공수','small secondary'):'')+(canFull?btn('calSupportFull',team,prefix+' 1공수','small secondary'):'')+'</div>':'';
  return '<div class="cal-support-group"><div class="cal-support-group-head"><div><b>'+esc(team)+'</b><p class="muted" style="margin:3px 0 0">'+new Set(records.map(a=>a.name)).size+'명 · '+count(sum(records,a=>a.units))+'공수</p></div><strong>'+money(wages(records))+'</strong></div>'+tools+records.map(a=>'<div class="cal-details-row"><div><span class="cal-person" style="'+calSupportColor(s,a.name)+'">'+esc(a.name)+'</span><p class="muted" style="margin:4px 0 0;overflow-wrap:anywhere">'+count(a.units)+'공수</p></div><div class="cal-support-info"><strong>'+money(Math.round(a.rate*a.units))+'</strong>'+supportStatus([a])+(supportIsSettled(a)?'<span class="muted">정산 완료</span>':btn('editSupport',a.id,'수정','small secondary'))+'</div></div>').join('')+'</div>';
 }).join('');
}
function changeCalSupportUnits(team,units){
 if(!canFinance||$('workspace').hidden||currentTab!=='calendar'||![0.5,1].includes(units))return;
 const rows=calSupportRows(site(),calDate).filter(a=>a.team===team&&!supportIsSettled(a)&&a.received!==true);
 const changed=rows.filter(a=>a.units!==units);if(!changed.length)return;
 const previous=wages(rows),next=sum(rows,a=>Math.round(a.rate*units));
 if(!confirm(calDate+' · '+team+'\n미수 기록 '+changed.length+'건을 '+count(units)+'공수로 변경할까요?\n미수 지원비 '+money(previous)+' → '+money(next)+'\n받음 처리·정산 완료 기록과 다른 날짜/팀은 변경하지 않습니다.'))return;
 changed.forEach(a=>a.units=units);save(calDate+' · '+team+' '+count(units)+'공수로 변경했습니다.');
}
function shiftCalMonth(delta){
 const [y,m]=calMonth.split('-').map(Number),next=new Date(Date.UTC(y,m-1+delta,1));
 calMonth=calDateKey(next.getUTCFullYear(),next.getUTCMonth()+1,1).slice(0,7);
 calDate=today().startsWith(calMonth+'-')?today():calMonth+'-01';
 renderCalendar();
}
$('calPrev').onclick=()=>shiftCalMonth(-1);
$('calNext').onclick=()=>shiftCalMonth(1);
$('calToday').onclick=()=>{calDate=today();calMonth=calDate.slice(0,7);renderCalendar()};
$('calGrid').addEventListener('click',e=>{const b=e.target.closest('button[data-cal-date]');if(!b)return;calDate=b.dataset.calDate;renderCalendar();$('calGrid').querySelector?.('[data-cal-date="'+calDate+'"]')?.focus({preventScroll:true})});
$('calEditDay').onclick=()=>{$('attDate').value=calDate;renderAttendance();showTab('attendance');$('attendance').scrollIntoView({behavior:'smooth',block:'start'})};
$('calSupportDay').onclick=()=>{$('supportDate').value=calDate;showTab('support');$('support').scrollIntoView({behavior:'smooth',block:'start'})};
function updateAttPreview(){let t=0;document.querySelectorAll('#attRows input[data-worker]').forEach(i=>{let wage=Math.round(Math.max(0,num(i.value))*num(i.dataset.rate));t+=wage;document.querySelector('[data-wage="'+CSS.escape(i.dataset.worker)+'"]').textContent=money(wage)});$('attPreview').textContent='직원 당일 '+money(t)}
function renderGuestDay(){
 const date=$('attDate').value||today(),rows=site().guestWorkers.filter(x=>x.date===date);
 $('guestDateLabel').textContent=date;
 $('guestTeamList').innerHTML=[...new Set(site().guestWorkers.filter(x=>typeof x.team==='string'&&x.team.trim()).map(x=>x.team.trim()))].sort((a,b)=>a.localeCompare(b,'ko')).map(t=>'<option value="'+esc(t)+'"></option>').join('');
 $('guestTotal').textContent=money(guestTotal(rows));
 $('guestList').innerHTML=rows.length?rows.map(x=>'<div class="record"><div><b>'+esc(x.name)+'</b><p>'+esc(guestTeamLabel(x)+(x.memo?' · '+x.memo:''))+'</p></div><div class="right"><strong>'+money(x.amount)+'</strong><div class="inlineedit">'+btn('editGuest',x.id)+btn('deleteGuest',x.id,'삭제','small danger')+'</div></div></div>').join(''):empty('등록된 지원 온 작업자가 없습니다.');
}
function saveGuest(msg){
 const previous=new Map([...document.querySelectorAll('#attRows input[data-worker]')].map(i=>[i.dataset.worker,i.value]));
 save(msg);
 document.querySelectorAll('#attRows input[data-worker]').forEach(i=>{if(previous.has(i.dataset.worker))i.value=previous.get(i.dataset.worker)});
 updateAttPreview();
}
function renderHistory(){
 const s=site(),m=$('attMonth').value,arr=s.attendance.filter(a=>m==='all'||a.date.startsWith(m)),guests=s.guestWorkers.filter(a=>m==='all'||a.date.startsWith(m));
 $('attTotals').innerHTML=metric('조회 인건비',money(wages(arr)+guestTotal(guests)),'blue');
 const dates=[...new Set([...arr,...guests].map(a=>a.date))].sort().reverse();
 $('attHistory').innerHTML=dates.length?dates.map(d=>{
  const rows=arr.filter(a=>a.date===d),g=guests.filter(a=>a.date===d);
  return '<div class="record"><div><b>'+d+'</b>'+(rows.length?'<p>'+esc(rows.map(a=>a.name+' '+count(a.units)+'공수').join(' · '))+'</p>':'')+(g.length?'<p><b style="color:#874609;font-size:13px">지원 온</b> '+esc(g.map(a=>guestTeamLabel(a)+' / '+a.name+' '+money(a.amount)).join(' · '))+'</p>':'')+'</div><div class="right"><strong>'+money(wages(rows)+guestTotal(g))+'</strong><div class="inlineedit">'+btn('editDay',d,'보기 / 수정')+(rows.length?btn('deleteDay',d,g.length?'직원기록 삭제':'삭제','small danger'):'')+'</div></div></div>';
 }).join(''):empty('등록된 출역 기록이 없습니다.');
}
function validReceivable(date,name,amount){return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&typeof name==='string'&&!!name.trim()&&Number.isSafeInteger(amount)&&amount>0}
function renderReceivables(){
 const all=db.receivables,unpaid=sum(all.filter(x=>!x.received),x=>x.amount),paid=sum(all.filter(x=>x.received),x=>x.amount),f=$('receivableFilter').value||'all';
 $('receivableTotals').innerHTML=metric('미수금 합계',money(unpaid),unpaid?'red':'green')+metric('받은 금액',money(paid),'green');
 $('receivableNames').innerHTML=[...new Set(all.map(x=>x.name))].sort((a,b)=>a.localeCompare(b,'ko')).map(x=>'<option value="'+esc(x)+'"></option>').join('');
 const rows=all.filter(x=>f==='all'||(f==='paid'?x.received:!x.received)).sort((a,b)=>Number(a.received)-Number(b.received)||b.date.localeCompare(a.date));
 $('receivableList').innerHTML=rows.length?rows.map(x=>'<div class="record receivable-row'+(x.received?' is-paid':'')+'"><div><b>'+esc(x.name)+'</b> '+(x.received?'<span class="support-status received">받음</span>':'<span class="support-status">미수</span>')+'<p class="record-date">'+esc(x.date)+'</p>'+(x.memo?'<p style="white-space:pre-wrap">'+esc(x.memo)+'</p>':'')+'</div><div class="right"><strong class="'+(x.received?'green':'red')+'">'+money(x.amount)+'</strong><div class="inlineedit">'+btn('toggleReceivable',x.id,x.received?'미수 변경':'받음 체크','small secondary')+btn('editReceivable',x.id)+btn('deleteReceivable',x.id,'삭제','small danger')+'</div></div></div>').join(''):empty('표시할 받을 돈 기록이 없습니다.');
}
function receivableFeedback(message,success=false){
 const status=$('receivableFeedback');status.textContent=message;status.className=success?'receivable-feedback success':'receivable-feedback error';status.hidden=false;
}
function parseReceivableAmount(value){
 const raw=String(value).trim();
 if(!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(raw))return NaN;
 return Number(raw.replace(/,/g,''));
}
$('receivableDate').value=today();
$('receivableFilter').onchange=renderReceivables;
for(const id of ['receivableDate','receivableName','receivableAmount','receivableMemo'])$(id).addEventListener('input',()=>{$('receivableFeedback').hidden=true});
form('receivableForm',()=>{if(!canFinance)return;
 const date=$('receivableDate').value,name=$('receivableName').value.trim(),amount=parseReceivableAmount($('receivableAmount').value);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){receivableFeedback('날짜를 선택해주세요.');return}
 if(!name){receivableFeedback('받을 사람 또는 업체명을 입력해주세요.');return}
 if(!validReceivable(date,name,amount)){receivableFeedback('금액을 숫자로 입력해주세요. 예: 250000 또는 250,000');return}
 const record={id:uid(),date,name,amount,memo:$('receivableMemo').value.trim(),received:false};
 db.receivables.push(record);
 $('receivableName').value='';$('receivableAmount').value='';$('receivableMemo').value='';
 $('receivableFilter').value='all';renderReceivables();
 receivableFeedback('서버에 등록 중입니다.',true);
 persist().then(ok=>receivableFeedback(ok?name+' · '+money(amount)+' 등록 완료':'등록 내역이 아직 서버에 저장되지 않았습니다. 위의 재시도 버튼을 확인해주세요.',ok));

});
function supportPreview(){$('supportPreview').textContent=money(Math.round(Math.max(0,num($('supportRate').value))*num($('supportUnits').value||1)))}
function supportUnitOptions(value=1){
 const choices=[1,0.5];if(!choices.includes(value)&&Number.isFinite(value)&&value>0)choices.push(value);
 return choices.map(u=>'<option value="'+u+'"'+(u===value?' selected':'')+'>'+count(u)+'공수</option>').join('');
}
function renderSupport(){const s=site(),m=$('supportMonth').value||'all',months=[...new Set(s.support.map(x=>x.date.slice(0,7)))].sort().reverse();$('supportTeamList').innerHTML=[...new Set(s.support.map(x=>x.team))].sort((a,b)=>a.localeCompare(b,'ko')).map(t=>'<option value="'+esc(t)+'"></option>').join('');$('supportWorkerList').innerHTML=s.workers.filter(x=>!x.archived).map(w=>'<option value="'+esc(w.name)+'"></option>').join('');$('supportMonth').innerHTML='<option value="all">전체 기간</option>'+months.map(x=>'<option value="'+esc(x)+'">'+esc(x.replace('-','년 ')+'월')+'</option>').join('');$('supportMonth').value=months.includes(m)?m:'all';renderSupportHistory();supportPreview()}
// 정산 완료는 지원 기록의 표시 상태만 변경한다. 출역과 원래 금액은 보존한다.
function supportIsSettled(x){return x.settled===true&&x.received===true}
function supportViewingSettled(){return $('supportView').value==='settled'}
function supportViewRows(team=null,settled=supportViewingSettled()){
 const m=$('supportMonth').value||'all';
 return site().support.filter(x=>(team===null||x.team===team)&&(m==='all'||x.date.startsWith(m))&&supportIsSettled(x)===settled);
}
function supportPeriodLabel(){const m=$('supportMonth').value||'all';return m==='all'?'전체 기간':m.replace('-','년 ')+'월'}
function supportSettleButton(team,rows,settled=supportViewingSettled()){
 if(!canFinance)return '';
 if(settled)return btn('restoreSettledTeam',team,'진행 목록으로 복원','small secondary');
 if(rows.length&&rows.every(x=>x.received===true))return btn('settleTeam',team,'정산 완료 · 숨기기','small support-settle-button');
 return '<button type="button" class="small support-settle-button" disabled title="전체 받음 처리 후 숨길 수 있습니다">정산 완료 · 숨기기</button>';
}
function changeSupportSettlement(team,settled){
 if(!canFinance||$('workspace').hidden||supportViewingSettled()===settled)return;
 const rows=supportViewRows(team,!settled);
 if(!rows.length)return;
 if(settled&&rows.some(x=>x.received!==true)){toast('전체 받음 처리 후 정산 완료를 눌러주세요.');return}
 const verb=settled?'정산 완료로 숨길까요?':'진행 목록으로 복원할까요?';
 if(!confirm(team+' · '+supportPeriodLabel()+'\n'+rows.length+'건 / '+money(wages(rows))+'\n'+verb+'\n지원 기록과 출역달력은 유지됩니다.'))return;
 rows.forEach(x=>x.settled=settled);
 if($('supportManageDialog').open)$('supportManageDialog').close();
 save(settled?'정산 완료 목록으로 이동했습니다.':'진행 목록으로 복원했습니다.');
}
function renderSupportHistory(){
 const arr=supportViewRows().sort((a,b)=>b.date.localeCompare(a.date)),settled=supportViewingSettled(),all=wages(arr),received=wages(arr.filter(x=>x.received===true));
 const completed=supportViewRows(null,true);
 $('supportViewActive').classList.toggle('active',!settled);$('supportViewSettled').classList.toggle('active',settled);
 $('supportViewActive').setAttribute('aria-pressed',String(!settled));$('supportViewSettled').setAttribute('aria-pressed',String(settled));
 $('supportViewSettled').textContent='정산 완료 ('+new Set(completed.map(x=>x.team)).size+')';
 $('supportTotals').innerHTML=metric(settled?'정산 완료 합계':'지원비 합계',money(all),'blue')+metric('받은 금액',money(received),'green')+metric('미수금',money(all-received),all-received>0?'red':'green');
 renderSupportTeams(arr);if($('supportManageDialog').open)renderSupportManage();
}
function renderSupportManage(){
 const settled=supportViewingSettled(),arr=supportViewRows(managedSupportTeam).sort((a,b)=>b.date.localeCompare(a.date));
 $('supportManageTitle').textContent=managedSupportTeam+(settled?' 정산 완료 기록':' 지원 기록 관리');
 $('supportManageActions').innerHTML=arr.length&&canFinance?'<span class="muted">'+esc(supportPeriodLabel())+' · '+arr.length+'건</span>'+(!settled?btn('receiveTeam',managedSupportTeam,'전체 받음','small secondary'):'')+supportSettleButton(managedSupportTeam,arr,settled):'';
 $('supportHistory').innerHTML=arr.length?arr.map(x=>'<div class="record"><div><b>'+esc(x.team)+' · '+esc(x.name)+'</b><p>'+esc(x.date)+' · '+count(x.units)+'공수'+(x.memo?' · '+esc(x.memo):'')+'</p></div><div class="right"><strong>'+money(Math.round(x.rate*x.units))+'</strong>'+supportStatus([x])+(!settled?'<div class="inlineedit">'+btn('toggleSupport',x.id,x.received?'미수로 변경':'받음 표시',x.received?'small danger':'small secondary')+btn('editSupport',x.id)+btn('deleteSupport',x.id,'삭제','small danger')+'</div>':'')+'</div></div>').join(''):empty('등록된 타팀 지원 기록이 없습니다.');
}
function setSupportView(settled){$('supportView').value=settled?'settled':'active';renderSupportHistory()}
$('supportViewActive').onclick=()=>setSupportView(false);
$('supportViewSettled').onclick=()=>setSupportView(true);
/* 반장별 정산표: 조회기간과 현재 현장에 한정된 이미지, 저장 데이터 변경 없음 */
let supportShareFiles=[],supportShareUrls=[],supportShareGeneration=0;
function supportShareData(team){
 const m=$('supportMonth').value||'all';
 const rows=supportViewRows(team);
 if(!rows.length)return null;
 const dates=rows.map(x=>x.date).sort(),people=new Map();
 for(const x of rows){if(!people.has(x.name))people.set(x.name,[]);people.get(x.name).push(x)}
 const entries=[...people.entries()].sort((a,b)=>a[0].localeCompare(b[0],'ko')).map(([name,records])=>({name,units:sum(records,x=>x.units),total:wages(records),due:wages(records.filter(x=>x.received!==true))}));
 const total=wages(rows),received=wages(rows.filter(x=>x.received===true));
 return {team,siteName:site().name,period:supportPeriodLabel()+(supportViewingSettled()?' · 정산 완료':' · 진행 목록'),from:dates[0],to:dates.at(-1),days:new Set(dates).size,count:entries.length,entries,total,received,due:total-received};
}
function supportShareCanvas(data,entries,page,pages){
 const c=document.createElement('canvas');c.width=1000;
 const ctx=c.getContext('2d');if(!ctx)throw Error('이미지를 만들 수 없습니다.');
 const isWorker=data.kind==='worker';
 const font=(size,bold=false)=>(bold?'700 ':'400 ')+size+'px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
 function wrap(value,max){
  const out=[];let line='';for(const char of String(value).replace(/[\r\n]/g,' ')){if(line&&ctx.measureText(line+char).width>max){out.push(line);line=char}else line+=char}out.push(line);return out;
 }
 ctx.font=font(26,true);
 const layout=entries.map(x=>{const lines=wrap(x.name,isWorker?410:240);if(lines.length>100)throw Error('작업자 이름이 너무 깁니다.');return {...x,lines,height:Math.max(70,lines.length*34+28)}});
 c.height=440+layout.reduce((n,x)=>n+x.height,0);
 if(c.height>12000)throw Error('내역이 너무 깁니다. 조회 월을 선택해 주세요.');
 const fill=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
 function label(value,x,y,size,color='#172c43',bold=false,align='left',width){ctx.font=font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';if(width)ctx.fillText(String(value),x,y,width);else ctx.fillText(String(value),x,y)}
 fill(0,0,1000,c.height,'#ffffff');fill(0,0,1000,166,'#17365a');
 label(isWorker?'작업자 인건비 정산서':'타팀 지원 정산서',40,36,25,'#c8d9ed',true);
 label(data.team,40,89,45,'#ffffff',true,'left',920);
 label(data.siteName+'  ·  '+data.period,40,136,25,'#e1eaf5',false,'left',920);
 label(isWorker?(data.from?'출역 기록  '+data.from+' ~ '+data.to:'출역 기록 없음'):'지원 기록  '+data.from+' ~ '+data.to,40,194,25,'#425c73',false,'left',920);
 label(isWorker?(data.count+'명 · 등록 작업자 인건비'):data.days+'일  ·  작업자 '+data.count+'명',40,230,24,'#425c73',false);
 if(pages>1)label(page+' / '+pages,960,230,24,'#425c73',true,'right');
 const metrics=[['총 지원비',data.total,'#eaf2fc','#245ca6'],['받은 금액',data.received,'#e8f5ee','#14724d'],['미수금',data.due,'#fff0ef','#b22f34']];
 if(isWorker){
  fill(40,256,920,102,'#eaf2fc');label('누적 인건비 합계',60,280,23,'#41566c');label(money(data.total),60,325,36,'#245ca6',true,'left',880);
 }else metrics.forEach(([name,value,bg,ink],i)=>{const x=40+i*312;fill(x,256,296,102,bg);label(name,x+16,280,23,'#41566c');label(money(value),x+16,325,30,ink,true,'left',264)});
 fill(40,380,920,48,'#edf2f7');
 label('작업자',56,404,24,'#43566b',true);
 if(isWorker){label('출역일',568,404,24,'#43566b',true,'center');label('인건비',944,404,24,'#43566b',true,'right')}
 else{label('공수',368,404,24,'#43566b',true,'center');label('금액',688,404,24,'#43566b',true,'right');label('미수금',944,404,24,'#43566b',true,'right')}
 let y=428;
 for(const row of layout){
  fill(40,y,920,row.height,'#fff');fill(40,y+row.height-1,920,1,'#dce4ed');
  const center=y+row.height/2;
  row.lines.forEach((line,i)=>label(line,56,center+(i-(row.lines.length-1)/2)*34,26,'#172c43',true,'left',isWorker?410:240));
  if(isWorker){label(row.days+'일',568,center,25,'#172c43',false,'center',130);label(money(row.total),944,center,29,'#172c43',true,'right',290)}
  else{label(count(row.units)+'공수',368,center,25,'#172c43',false,'center',108);label(money(row.total),688,center,27,'#172c43',true,'right',258);label(money(row.due),944,center,27,row.due>0?'#b22f34':'#14724d',false,'right',242)}
  y+=row.height;
 }
 return c;
}
function clearSupportShare(){
 supportShareGeneration++;
 supportShareUrls.forEach(x=>URL.revokeObjectURL(x));supportShareUrls=[];supportShareFiles=[];
 $('supportShareImages').replaceChildren();$('sendSupportShare').disabled=true;
}
$('closeSupportShare').onclick=()=>$('supportShareDialog').close();
$('supportShareDialog').addEventListener('close',clearSupportShare);
async function openSupportShare(team){
 if(!canFinance||$('workspace').hidden)return;
 const data=supportShareData(team);if(!data){toast('공유할 지원 기록이 없습니다.');return}
 return openShareSheet(data);
}
async function openShareSheet(data){
 if(!canFinance||$('workspace').hidden)return;
 const team=data.team,isWorker=data.kind==='worker',isMeal=data.kind==='meal';
 clearSupportShare();const generation=supportShareGeneration,dialog=$('supportShareDialog');
 $('supportShareTitle').textContent=team+(isWorker?' 인건비 정산표':' 정산표');$('supportShareMessage').textContent='이미지를 만드는 중입니다.';
 if(!dialog.open)dialog.showModal();
 try{
  const chunks=[],pageSize=isMeal?31:30;for(let i=0;i<data.entries.length;i+=pageSize)chunks.push(data.entries.slice(i,i+pageSize));
  for(let i=0;i<chunks.length;i++){
   const canvas=isMeal?mealShareCanvas(data,chunks[i],i+1,chunks.length):supportShareCanvas(data,chunks[i],i+1,chunks.length);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   canvas.width=canvas.height=1;
   if(generation!==supportShareGeneration||!dialog.open||$('workspace').hidden)return;
   if(!blob)throw Error('이미지 생성에 실패했습니다.');
   const safeTeam=team.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,50)||'반장';
   const filename=safeTeam+'_'+(data.from||today())+'_'+(data.to||today())+(chunks.length>1?'_'+(i+1):'')+(isMeal?'_식대정산.png':isWorker?'_인건비정산.png':'_지원정산.png');
   const file=new File([blob],filename,{type:'image/png'}),url=URL.createObjectURL(file);
   supportShareFiles.push(file);supportShareUrls.push(url);
   const image=document.createElement('img');image.src=url;image.alt=team+' 정산표 '+(i+1);
   const download=document.createElement('a');download.href=url;download.download=filename;download.className='support-share-download';download.textContent='이미지 저장'+(chunks.length>1?' ('+(i+1)+'/'+chunks.length+')':'');
   const section=document.createElement('div');section.className='support-share-page';section.append(image,download);$('supportShareImages').append(section);
  }
  const canShare=!!navigator.share&&!!navigator.canShare&&navigator.canShare({files:supportShareFiles});
  $('sendSupportShare').hidden=!canShare;$('sendSupportShare').disabled=!canShare;
  $('supportShareMessage').textContent=(isWorker&&data.all?'전체 작업자 인건비가 포함됩니다. 받는 사람을 확인하세요. ':'')+(canShare?'보낼 내역을 확인하고 공유 버튼을 눌러 카카오톡을 선택하세요.':'이미지를 저장한 후 카카오톡으로 보내세요.');
 }catch(e){if(generation!==supportShareGeneration||!dialog.open)return;clearSupportShare();$('supportShareMessage').textContent=e.message||'이미지를 만들지 못했습니다. 다시 시도해 주세요.'}
}
$('sendSupportShare').onclick=async()=>{
 if(!canFinance||$('workspace').hidden||!$('supportShareDialog').open||!supportShareFiles.length)return;
 try{await navigator.share({files:supportShareFiles});}
 catch(e){if(e.name!=='AbortError')$('supportShareMessage').textContent='직접 공유할 수 없습니다. 이미지 저장 후 카카오톡으로 보내주세요.'}
};

function renderSupportTeams(arr){const teams=new Map();for(const x of arr){if(!teams.has(x.team))teams.set(x.team,[]);teams.get(x.team).push(x)}$('supportTeamSummary').innerHTML=teams.size?[...teams.entries()].sort((a,b)=>a[0].localeCompare(b[0],'ko')).map(([team,rows])=>{const people=new Map();for(const x of rows){if(!people.has(x.name))people.set(x.name,[]);people.get(x.name).push(x)}const all=wages(rows),paid=wages(rows.filter(x=>x.received===true));return '<div class="support-group"><div class="support-group-head"><div><b>'+esc(team)+'</b> '+supportStatus(rows)+'<p class="muted" style="margin:3px 0 0">'+new Set(rows.map(x=>x.date)).size+'일 · '+people.size+'명</p><p class="muted" style="margin:3px 0 0">받음 '+money(paid)+' · 미수 '+money(all-paid)+'</p></div><strong>'+money(all)+'</strong></div><div class="history"><table><thead><tr><th>직원</th><th>공수</th><th>금액</th><th>미수금</th></tr></thead><tbody>'+[...people.entries()].sort((a,b)=>a[0].localeCompare(b[0],'ko')).map(([name,records])=>{const total=wages(records),due=wages(records.filter(x=>!x.received));return '<tr><td>'+esc(name)+'<br>'+supportStatus(records)+'</td><td>'+count(sum(records,x=>x.units))+'공수</td><td><strong>'+money(total)+'</strong></td><td class="'+(due>0?'red':'green')+'">'+money(due)+'</td></tr>'}).join('')+'</tbody></table></div><div class="support-group-actions"><span class="muted">조회기간 전체</span>'+(!supportViewingSettled()?btn('receiveTeam',team,'전체 받음','small secondary')+btn('unreceiveTeam',team,'전체 미수','small danger'):'')+btn('manageTeam',team,supportViewingSettled()?'기록 보기':'기록 수정','small')+supportSettleButton(team,rows)+(canFinance?btn('shareTeam',team,'정산표 공유','small support-share-button'):'')+'</div></div>'}).join(''):empty(supportViewingSettled()?'정산 완료된 지원 기록이 없습니다.':'진행 중인 지원 기록이 없습니다.')}
function workerSummaryRows(){
 const s=site();
 return s.workers.map(w=>({id:w.id,name:w.name,archived:w.archived,arr:s.attendance.filter(a=>a.workerId===w.id)})).filter(w=>!w.archived||w.arr.length).map(w=>({...w,days:new Set(w.arr.map(a=>a.date)).size,total:wages(w.arr),label:w.name+(w.archived?' (퇴사)':'')}));
}
function workerShareData(id,all=false){
 const selected=workerSummaryRows().filter(w=>all||w.id===id);
 if(!selected.length)return null;
 const dates=selected.flatMap(w=>w.arr.map(a=>a.date)).sort();
 return {kind:'worker',all,team:all?'전체 작업자':selected[0].label,siteName:site().name,period:'전체 기간',from:dates[0]||'',to:dates.at(-1)||'',count:selected.length,total:sum(selected,w=>w.total),entries:selected.map(w=>({name:w.label,days:w.days,total:w.total}))};
}
function openWorkerShare(id,all=false){
 if(!canFinance||$('workspace').hidden)return;
 const data=workerShareData(id,all);if(!data){toast('공유할 작업자가 없습니다.');return}
 return openShareSheet(data);
}
function renderWorkers(){
 const s=site(),active=s.workers.filter(w=>!w.archived);
 $('workerList').innerHTML=active.length?active.map(w=>'<div class="record"><div><b>'+esc(w.name)+'</b><p>1공수 '+money(w.rate)+'</p></div><div class="right">'+btn('editWorker',w.id)+btn('deleteWorker',w.id,'삭제','small danger')+'</div></div>').join(''):empty('등록된 작업자가 없습니다.');
 const records=workerSummaryRows();
 $('shareWorkersAll').hidden=!canFinance;$('shareWorkersAll').disabled=!records.length||!canFinance;
 $('workerSummary').innerHTML=records.length?'<table><thead><tr><th>이름</th><th>출역일</th><th>인건비</th>'+(canFinance?'<th class="worker-share-cell">공유</th>':'')+'</tr></thead><tbody>'+records.map(w=>'<tr><td>'+esc(w.label)+'</td><td>'+w.days+'일</td><td>'+money(w.total)+'</td>'+(canFinance?'<td class="worker-share-cell">'+btn('shareWorker',w.id,'개별 공유','small support-share-button')+'</td>':'')+'</tr>').join('')+'</tbody></table>':empty('아직 집계할 작업자가 없습니다.');
}
$('shareWorkersAll').onclick=()=>{if(canFinance)openWorkerShare(null,true)};

function renderExpenses(){const s=site();$('expenseFoldCount').textContent=s.expenses.length+'건';$('expenseTotal').textContent=money(sum(s.expenses,x=>x.amount));const cats=[...new Set(s.expenses.map(x=>x.category))];$('expenseBreakdown').innerHTML=cats.map(c=>metric(c,money(sum(s.expenses.filter(x=>x.category===c),x=>x.amount)))).join('');$('expenseList').innerHTML=s.expenses.length?s.expenses.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(x=>'<div class="record"><div><b>'+esc(x.category)+'</b><p>'+esc(x.date)+(mealKnown(x)?' · '+x.mealCount+'개 × '+money(x.mealUnitPrice):'')+(x.memo?' · '+esc(x.memo):'')+'</p></div><div class="right"><strong>'+money(x.amount)+'</strong><div class="inlineedit">'+btn('editExpense',x.id)+btn('deleteExpense',x.id,'삭제','small danger')+'</div></div></div>').join(''):empty('등록된 경비가 없습니다.')}
function mealKnown(x){return Number.isInteger(x.mealCount)&&x.mealCount>0&&Number.isInteger(x.mealUnitPrice)&&x.mealUnitPrice>0&&x.amount===x.mealCount*x.mealUnitPrice}
function mealParts(items){const prices=new Map();let unknown=0,n=0;for(const x of items){if(mealKnown(x)){prices.set(x.mealUnitPrice,(prices.get(x.mealUnitPrice)||0)+x.mealCount);n+=x.mealCount}else unknown+=x.amount}return {n,unknown,detail:[...prices.entries()].sort((a,b)=>a[0]-b[0]).map(([price,qty])=>qty+'개 × '+money(price)).concat(unknown?['개수 미기록 '+money(unknown)]:[]).join(' + ')}}
function updateExpenseMeal(){const isMeal=$('expenseCategory').value==='식대',qty=$('expenseMealCount'),unit=$('expenseMealUnit'),amt=$('expenseAmount');$('mealCountField').hidden=!isMeal;$('mealUnitField').hidden=!isMeal;qty.required=isMeal;unit.required=isMeal;amt.readOnly=isMeal;if(isMeal){amt.value=qty.value&&unit.value?num(qty.value)*num(unit.value):''}else if(amt.dataset.auto==='true'){amt.value=''}amt.dataset.auto=String(isMeal)}
function mealRows(){const m=$('mealMonth').value||'all',records=site().expenses.filter(x=>x.category==='식대'&&(m==='all'||x.date.startsWith(m)));const days=new Map();for(const x of records){if(!days.has(x.date))days.set(x.date,[]);days.get(x.date).push(x)}return [...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,items])=>({date,amount:sum(items,x=>x.amount),memos:items.map(x=>x.memo).filter(Boolean),...mealParts(items)}))}
function mealDateLabel(date){const d=new Date(date+'T12:00:00+09:00'),weekday=new Intl.DateTimeFormat('ko-KR',{weekday:'short',timeZone:'Asia/Seoul'}).format(d);return date.replace(/-/g,'.')+' ('+weekday+')'}
function renderMeals(){const m=$('mealMonth').value||'all',months=[...new Set(site().expenses.filter(x=>x.category==='식대').map(x=>x.date.slice(0,7)))].sort().reverse();$('mealMonth').innerHTML='<option value="all">전체 기간</option>'+months.map(x=>'<option value="'+esc(x)+'">'+esc(x.replace('-','년 ')+'월')+'</option>').join('');$('mealMonth').value=months.includes(m)?m:'all';renderMealHistory()}
function renderMealHistory(){$('mealCopyText').hidden=true;const rows=mealRows(),total=sum(rows,x=>x.amount),qty=sum(rows,x=>x.n),unknown=rows.some(x=>x.unknown>0);$('mealFoldCount').textContent=rows.length+'일';$('mealTotals').innerHTML=metric('식사 일수',rows.length+'일')+metric('총 식사 개수',qty+'개'+(unknown?' + 미기록':''))+metric('식대 합계',money(total),'blue');$('mealHistory').innerHTML=rows.length?'<table><thead><tr><th>날짜</th><th>개수 · 단가</th><th style="text-align:right">식대</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(mealDateLabel(x.date))+(x.memos.length?'<br><small style="color:var(--muted);white-space:normal">'+esc(x.memos.join(' · '))+'</small>':'')+'</td><td style="white-space:normal;overflow-wrap:anywhere">'+esc(x.detail||'개수 미기록')+'</td><td><strong>'+money(x.amount)+'</strong></td></tr>').join('')+'<tr style="background:#eaf1fb;font-weight:700"><td>합계 ('+rows.length+'일)</td><td>'+qty+'개'+(unknown?' + 미기록':'')+'</td><td>'+money(total)+'</td></tr></tbody></table>':empty('등록된 식대 내역이 없습니다.');$('copyMeals').disabled=!rows.length;$('shareMeals').disabled=!rows.length;$('shareMealImage').disabled=!rows.length}
function mealShareData(){
 const rows=mealRows();if(!rows.length)return null;
 const m=$('mealMonth').value||'all',period=m==='all'?'전체 기간':m.replace('-','년 ')+'월';
 return {kind:'meal',team:period+' 식대',siteName:site().name,period,from:rows[0].date,to:rows.at(-1).date,days:rows.length,qty:sum(rows,x=>x.n),unknown:rows.some(x=>x.unknown>0),total:sum(rows,x=>x.amount),entries:rows};
}
function mealShareCanvas(data,rows,page,pages){
 const canvas=document.createElement('canvas');canvas.width=1000;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('이미지를 만들 수 없습니다.');
 const font=(size,bold=false)=>(bold?'700 ':'400 ')+size+'px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
 function wrap(value,max){
  let line='',out=[];for(const ch of String(value).replace(/[\r\n]/g,' ')){
   if(line&&ctx.measureText(line+ch).width>max){out.push(line);line=ch}else line+=ch;
  }out.push(line);return out;
 }
 ctx.font=font(25);
 const layout=rows.map(x=>{const lines=wrap(x.detail||'개수 미기록',400),memos=x.memos.length?wrap(x.memos.join(' · '),400):[];const height=Math.max(64,24+lines.length*32+memos.length*28);return {...x,lines,memos,height}});
 canvas.height=405+sum(layout,x=>x.height);
 if(canvas.height>12000)throw Error('정산 내역이 너무 깁니다. 조회 기간 또는 메모를 확인해주세요.');
 const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
 const txt=(value,x,y,size=25,color='#172c43',bold=false,align='left',width)=>{ctx.font=font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';if(width)ctx.fillText(String(value),x,y,width);else ctx.fillText(String(value),x,y)};
 rect(0,0,1000,canvas.height,'#fff');rect(0,0,1000,148,'#17365a');
 txt('식대 정산표',40,43,30,'#d8e7f6',true);txt(data.siteName,40,98,40,'#ffffff',true,'left',920);
 txt(data.period+'  ·  '+data.from+' ~ '+data.to,40,180,24,'#425c73',false,'left',920);
 if(pages>1)txt(page+' / '+pages,960,210,23,'#425c73',true,'right');
 const metrics=[['식사 일수',data.days+'일','#edf3fb','#245ca6'],['식사 개수',data.qty+'개'+(data.unknown?' + 미기록':''),'#edf3fb','#245ca6'],['식대 합계',money(data.total),'#e8f5ee','#14724d']];
 metrics.forEach(([name,value,bg,ink],i)=>{const x=40+i*312;rect(x,230,296,90,bg);txt(name,x+16,252,22,'#41566c');txt(value,x+16,288,30,ink,true,'left',264)});
 rect(40,344,920,48,'#edf2f7');txt('날짜',56,368,24,'#43566b',true);txt('개수 · 단가',336,368,24,'#43566b',true);txt('식대',944,368,24,'#43566b',true,'right');
 let y=392;
 for(const row of layout){
  rect(40,y,920,row.height,'#ffffff');rect(40,y+row.height-1,920,1,'#dce4ed');
  const middle=y+row.height/2;txt(mealDateLabel(row.date),56,middle,23,'#172c43',false,'left',260);
  const top=y+(row.height-row.lines.length*32-row.memos.length*28)/2;
  row.lines.forEach((line,i)=>txt(line,336,top+16+i*32,25,'#172c43',false,'left',400));
  row.memos.forEach((line,i)=>txt(line,336,top+row.lines.length*32+14+i*28,21,'#607185',false,'left',400));
  txt(money(row.amount),944,middle,26,'#172c43',true,'right',190);y+=row.height;
 }
 return canvas;
}
function shareMealImage(){if(!canFinance)return;const data=mealShareData();if(!data){toast('공유할 식대 내역이 없습니다.');return}return openShareSheet(data)}
function mealText(){const rows=mealRows(),m=$('mealMonth').value,period=m==='all'?'전체 기간':m.replace('-','년 ')+'월';return '[식대 정산] '+site().name+'\n기간: '+period+'\n\n'+rows.map(x=>mealDateLabel(x.date)+'  '+x.detail+' = '+money(x.amount)+(x.memos.length?' / '+x.memos.join(' · '):'')).join('\n')+'\n\n총 식사 일수: '+rows.length+'일\n총 식사 개수: '+sum(rows,x=>x.n)+'개'+(rows.some(x=>x.unknown>0)?' + 미기록':'')+'\n식대 합계: '+money(sum(rows,x=>x.amount))}
async function copyMealText(){if(!canFinance||$('workspace').hidden||!mealRows().length)return;const value=mealText();try{if(!navigator.clipboard||!navigator.clipboard.writeText)throw Error();await navigator.clipboard.writeText(value);toast('식대 내역을 복사했습니다. 카톡에 붙여 넣으세요.')}catch{const t=document.createElement('textarea');t.value=value;t.style.cssText='position:fixed;left:0;bottom:0;opacity:0';document.body.append(t);t.select();let copied=false;try{copied=document.execCommand('copy')}catch{}t.remove();if(copied)toast('식대 내역을 복사했습니다.');else{const v=$('mealCopyText');v.hidden=false;v.value=value;v.focus();v.select();toast('텍스트를 직접 복사해주세요.')}}}
function renderSettlement(){const s=site();$('contractAmount').value=s.contract||'';$('paymentList').innerHTML=s.payments.length?s.payments.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(renderPaymentRecord).join(''):empty('등록된 입금 내역이 없습니다.')}
function renderPaymentRecord(x){const id=esc(x.id);let html='<div class="payment-item"><div class="record"><div><b>'+esc(x.date)+'</b><p>'+esc(x.memo||'입금')+'</p></div><div class="right"><strong class="green">'+money(x.amount)+'</strong><div class="inlineedit">'+btn('editPayment',x.id)+btn('deletePayment',x.id,'삭제','small danger')+'</div></div></div>';if(paymentEditing===x.id)html+='<form class="formbox" data-payment-edit="'+id+'"><h3>입금 내역 수정</h3><div class="grid"><div class="field"><label for="pay-edit-date">입금 날짜</label><input id="pay-edit-date" name="date" type="date" value="'+esc(x.date)+'" required></div><div class="field"><label for="pay-edit-amount">입금 금액 (원)</label><input id="pay-edit-amount" name="amount" type="number" min="1" step="1" inputmode="numeric" value="'+x.amount+'" required></div><div class="field span2"><label for="pay-edit-memo">내용</label><input id="pay-edit-memo" name="memo" value="'+esc(x.memo)+'"></div></div><div class="row"><button type="submit" class="primary">수정 저장</button>'+btn('cancelPaymentEdit',x.id,'취소')+'</div></form>';if(paymentDeleting===x.id)html+='<div class="formbox"><b>'+esc(x.memo||'입금')+' '+money(x.amount)+'을 삭제할까요?</b><div class="row">'+btn('confirmPaymentDelete',x.id,'삭제 확인','danger')+btn('cancelPaymentDelete',x.id,'취소')+'</div></div>';return html+'</div>'}

function form(id,fn){$(id).addEventListener('submit',e=>{e.preventDefault();fn(e.target)})}
function field(id,label,type,value,extra=''){return '<div class="field"><label for="edit-'+id+'">'+esc(label)+'</label><input id="edit-'+id+'" name="'+id+'" type="'+type+'" value="'+esc(value)+'" '+extra+' required></div>'}
function modal(title,fields,onSave,saveFn=save){$('editTitle').textContent=title;$('editFields').innerHTML=fields;editHandler=onSave;editSave=saveFn;$('editDialog').showModal()}
$('closeSupportManage').onclick=()=>$('supportManageDialog').close();
$('cancelEdit').onclick=()=>$('editDialog').close();
form('editForm',f=>{const data=Object.fromEntries(new FormData(f));if(editHandler(data)!==false){$('editDialog').close();(editSave||save)('수정되었습니다.')}});
form('addSiteForm',f=>{const name=$('siteName').value.trim();if(!name)return;const s=makeSite(name);db.sites.push(s);db.selected=s.id;f.reset();save('현장을 추가했습니다.')});
$('siteSelect').onchange=e=>{db.selected=e.target.value;$('supportView').value='active';save()};
$('renameSite').onclick=()=>modal('현장 이름 변경',field('name','현장 이름','text',site().name),d=>{if(!d.name.trim())return false;site().name=d.name.trim()});
$('deleteSite').onclick=()=>{if(!confirm('"'+site().name+'" 현장의 모든 기록을 삭제할까요?'))return;db.sites=db.sites.filter(s=>s.id!==site().id);if(!db.sites.length)db.sites.push(makeSite('새 현장'));db.selected=db.sites[0].id;save('현장을 삭제했습니다.')};
$('attDate').value=today();$('supportDate').value=today();$('expenseDate').value=today();$('paymentDate').value=today();
$('attDate').onchange=renderAttendance;$('attMonth').onchange=renderHistory;$('attRows').addEventListener('input',updateAttPreview);
$('allOne').onclick=()=>{document.querySelectorAll('#attRows input[data-worker]').forEach(i=>i.value=1);updateAttPreview()};
$('allZero').onclick=()=>{document.querySelectorAll('#attRows input[data-worker]').forEach(i=>i.value='');updateAttPreview()};
$('saveAttendance').onclick=()=>{const s=site(),date=$('attDate').value;if(!date){toast('날짜를 입력해주세요.');return}const inputs=[...document.querySelectorAll('#attRows input[data-worker]')];if(inputs.some(i=>!i.checkValidity())){toast('공수 입력값을 확인해주세요.');return}const newRecords=inputs.filter(i=>num(i.value)>0).map(i=>({id:uid(),workerId:i.dataset.worker,name:s.workers.find(w=>w.id===i.dataset.worker).name,date,units:num(i.value),rate:num(i.dataset.rate)}));if(!newRecords.length&&s.attendance.some(x=>x.date===date)&&!confirm('이 날짜의 출역 기록을 모두 지울까요?'))return;s.attendance=s.attendance.filter(a=>a.date!==date).concat(newRecords);save('출역 기록을 저장했습니다.')};
form('guestForm',()=>{
 const date=$('attDate').value||today(),team=$('guestTeam').value.trim(),name=$('guestName').value.trim(),amount=Number($('guestAmount').value);
 if(!team||!validGuest(date,name,amount)||$('guestAmount').value===''){toast('팀 이름, 이름과 금액을 확인해주세요.');return}
 if(!$('attDate').value)$('attDate').value=date;
 site().guestWorkers.push({id:uid(),date,team,name,amount,memo:$('guestMemo').value.trim()});
 $('guestName').value='';$('guestAmount').value='';$('guestMemo').value='';
 saveGuest('지원 온 작업자를 등록했습니다.');
});
$('supportMonth').onchange=renderSupportHistory;
$('supportRate').oninput=supportPreview;$('supportUnits').onchange=supportPreview;
$('supportWorker').onchange=()=>{const w=site().workers.find(x=>!x.archived&&x.name===$('supportWorker').value.trim());if(w&&!$('supportRate').value){$('supportRate').value=w.rate;supportPreview()}};
form('supportForm',()=>{const team=$('supportTeam').value.trim(),name=$('supportWorker').value.trim();const units=Number($('supportUnits').value),rate=Number($('supportRate').value);if(![1,0.5].includes(units)||$('supportRate').value===''||!Number.isSafeInteger(rate)||rate<0){toast('공수와 1공수 지원비를 확인해주세요.');return}if(!team||!name){toast('지원팀과 작업자 이름을 입력해주세요.');return}site().support.push({id:uid(),date:$('supportDate').value,team,name,units,rate,received:$('supportReceived').value==='true',memo:$('supportMemo').value.trim()});$('supportWorker').value='';$('supportReceived').value='false';$('supportRate').value='';$('supportUnits').value='1';$('supportMemo').value='';$('supportView').value='active';save('타팀 지원을 등록했습니다.')});
form('workerForm',f=>{const name=$('workerName').value.trim();if(!name)return;site().workers.push({id:uid(),name,rate:num($('workerRate').value),archived:false});f.reset();save('작업자를 추가했습니다.')});
$('expenseCategory').onchange=updateExpenseMeal;$('expenseMealCount').oninput=updateExpenseMeal;$('expenseMealUnit').oninput=updateExpenseMeal;updateExpenseMeal();
form('expenseForm',f=>{if(!canFinance)return;const category=$('expenseCategory').value,isMeal=category==='식대',qty=num($('expenseMealCount').value),unit=num($('expenseMealUnit').value);const amount=isMeal?qty*unit:num($('expenseAmount').value);if(!Number.isSafeInteger(amount)||amount<=0){toast('금액 또는 식사 개수와 단가를 확인해주세요.');return}const x={id:uid(),date:$('expenseDate').value,category,amount,memo:$('expenseMemo').value.trim()};if(isMeal){x.mealCount=qty;x.mealUnitPrice=unit}site().expenses.push(x);$('expenseAmount').value='';$('expenseMealCount').value='';$('expenseMemo').value='';updateExpenseMeal();save('경비를 등록했습니다.')});
$('mealMonth').onchange=()=>{$('mealCopyText').hidden=true;renderMealHistory()};
$('copyMeals').onclick=copyMealText;
$('shareMealImage').onclick=shareMealImage;
$('shareMeals').onclick=async()=>{if(!canFinance||$('workspace').hidden||!mealRows().length)return;if(navigator.share){try{await navigator.share({title:'식대 정산',text:mealText()});return}catch(e){if(e.name==='AbortError')return}}await copyMealText()};
form('contractForm',()=>{if(!canFinance)return;site().contract=num($('contractAmount').value);save('계약금액을 저장했습니다.')});
$('paymentList').addEventListener('submit',e=>{if(!canFinance)return;const f=e.target.closest('form[data-payment-edit]');if(!f)return;e.preventDefault();const x=site().payments.find(x=>x.id===f.dataset.paymentEdit);if(!x){toast('수정할 입금 내역이 없습니다.');return}const d=Object.fromEntries(new FormData(f));if(!f.checkValidity()||!d.date||num(d.amount)<=0)return;Object.assign(x,{date:d.date,amount:num(d.amount),memo:d.memo.trim()});paymentEditing=null;paymentDeleting=null;save('입금 내역을 수정했습니다.')});
form('paymentForm',()=>{if(!canFinance)return;site().payments.push({id:uid(),date:$('paymentDate').value,amount:num($('paymentAmount').value),memo:$('paymentMemo').value.trim()});$('paymentAmount').value='';$('paymentMemo').value='';save('입금 내역을 등록했습니다.')});
$('printBtn').onclick=()=>window.print();
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.tab||b.dataset.go){showTab(b.dataset.tab||b.dataset.go);return}const id=b.dataset.id,action=b.dataset.action;if(!action)return;if(!canFinance&&/Expense|Payment|Receivable/.test(action))return;const s=site();
 if(action==='editDay'){$('attDate').value=id;renderAttendance();showTab('attendance');$('attendance').scrollIntoView({behavior:'smooth',block:'start'});return}
 if(action==='deleteDay'){if(confirm(id+' 출역 기록을 삭제할까요?')){s.attendance=s.attendance.filter(a=>a.date!==id);save('삭제했습니다.')}return}
 if(action==='calSupportHalf'||action==='calSupportFull'){changeCalSupportUnits(id,action==='calSupportHalf'?0.5:1);return}
 if(action==='shareTeam'){if(canFinance)openSupportShare(id);return}
 if(action==='shareWorker'){if(canFinance)openWorkerShare(id);return}
 if(action==='settleTeam'||action==='restoreSettledTeam'){if(canFinance)changeSupportSettlement(id,action==='settleTeam');return}
 if(action==='manageTeam'){managedSupportTeam=id;renderSupportManage();$('supportManageDialog').showModal();return}
 if(action==='toggleSupport'){const x=s.support.find(x=>x.id===id);if(!x||supportIsSettled(x))return;x.received=!x.received;save(x.received?'받음으로 표시했습니다.':'미수로 표시했습니다.');return}
 if(action==='receiveTeam'||action==='unreceiveTeam'){if(supportViewingSettled())return;supportViewRows(id,false).forEach(x=>x.received=action==='receiveTeam');save(action==='receiveTeam'?'반장 지원비를 받음으로 표시했습니다.':'반장 지원비를 미수로 표시했습니다.');return}
 if(action==='editSupport'){const x=s.support.find(x=>x.id===id);if(!x||supportIsSettled(x))return;if($('supportManageDialog').open)$('supportManageDialog').close();modal('타팀 지원 수정',field('date','지원 날짜','date',x.date)+field('team','지원 반장 / 팀 이름','text',x.team)+field('name','지원 작업자','text',x.name)+field('rate','1공수 지원비 (원)','number',x.rate,'min="0" step="any"')+'<div class="field"><label for="edit-units">공수</label><select id="edit-units" name="units">'+supportUnitOptions(x.units)+'</select></div><p class="muted">지원비 합계 <strong id="editSupportTotal">'+money(Math.round(x.rate*x.units))+'</strong></p>'+'<div class="field"><label for="edit-received">입금 여부</label><select id="edit-received" name="received"><option value="false"'+(!x.received?' selected':'')+'>미수 (안 받음)</option><option value="true"'+(x.received?' selected':'')+'>받음</option></select></div><div class="field"><label for="edit-memo">메모</label><input id="edit-memo" name="memo" value="'+esc(x.memo)+'"></div>',d=>{if(!d.name.trim()||!d.team.trim()){toast('지원팀과 작업자 이름을 확인해주세요.');return false}const units=Number(d.units),rate=Number(d.rate);if(d.rate===''||!Number.isFinite(rate)||rate<0||![0.5,1,x.units].includes(units)){toast('공수와 1공수 지원비를 확인해주세요.');return false}Object.assign(x,{date:d.date,team:d.team.trim(),name:d.name.trim(),units,rate,received:d.received==='true',memo:d.memo.trim()})});const update=()=>{$('editSupportTotal').textContent=money(Math.round(Math.max(0,num($('edit-rate').value))*num($('edit-units').value)))};$('edit-rate').oninput=update;$('edit-units').onchange=update;return}
 if(action==='toggleReceivable'||action==='editReceivable'||action==='deleteReceivable'){
  const x=db.receivables.find(x=>x.id===id);if(!x)return;
  if(action==='toggleReceivable'){x.received=!x.received;save(x.received?'받음으로 표시했습니다.':'미수로 표시했습니다.');return}
  if(action==='deleteReceivable'){if(confirm('받을 돈 메모를 삭제할까요?')){db.receivables=db.receivables.filter(a=>a.id!==id);save('삭제했습니다.')}return}
  modal('받을 돈 수정',field('date','날짜','date',x.date)+field('name','받을 사람 / 업체명','text',x.name)+field('amount','금액 (원)','number',x.amount,'min="1" step="1"')+'<div class="field"><label for="edit-memo">메모</label><textarea id="edit-memo" name="memo" style="width:100%;min-height:64px;border:1px solid #cdd7e3;border-radius:9px;padding:10px;font:inherit">'+esc(x.memo)+'</textarea></div>',d=>{
   const name=d.name.trim(),amount=Number(d.amount);
   if(!validReceivable(d.date,name,amount)){toast('날짜, 이름과 금액을 확인해주세요.');return false}
   Object.assign(x,{date:d.date,name,amount,memo:d.memo.trim()});
  });return
 }
 if(action==='editGuest'||action==='deleteGuest'){
  const x=s.guestWorkers.find(x=>x.id===id);if(!x)return;
  if(action==='deleteGuest'){if(confirm('지원 온 작업자 기록을 삭제할까요?')){s.guestWorkers=s.guestWorkers.filter(a=>a.id!==id);saveGuest('삭제했습니다.')}return}
  modal('지원 온 작업자 수정',field('date','작업 날짜','date',x.date)+field('team','팀 이름','text',x.team||'')+field('name','이름','text',x.name)+field('amount','금액 (원)','number',x.amount,'min="0" step="1"')+'<div class="field"><label for="edit-memo">메모</label><input id="edit-memo" name="memo" value="'+esc(x.memo)+'"></div>',d=>{
   const team=d.team.trim(),name=d.name.trim(),amount=Number(d.amount);
   if(!team||!validGuest(d.date,name,amount)||d.amount===''){toast('날짜, 팀 이름, 이름과 금액을 확인해주세요.');return false}
   Object.assign(x,{date:d.date,team,name,amount,memo:d.memo.trim()});
  },saveGuest);return
 }
 if(action==='editWorker'){const w=s.workers.find(x=>x.id===id);modal('작업자 수정',field('name','이름','text',w.name)+field('rate','1공수 일당 (원)','number',w.rate,'min="0" step="1"'),d=>{if(!d.name.trim())return false;w.name=d.name.trim();w.rate=num(d.rate)});return}
 if(action==='deleteWorker'){let w=s.workers.find(x=>x.id===id);if(confirm(w.name+' 작업자를 목록에서 제외할까요? 기존 출역 기록은 유지됩니다.')){w.archived=true;save('작업자를 제외했습니다.')}return}
 if(action==='editPayment'){paymentEditing=id;paymentDeleting=null;renderSettlement();$('pay-edit-amount')?.focus();return}
 if(action==='deletePayment'){paymentDeleting=id;paymentEditing=null;renderSettlement();return}
 if(action==='cancelPaymentEdit'||action==='cancelPaymentDelete'){paymentEditing=null;paymentDeleting=null;renderSettlement();return}
 if(action==='confirmPaymentDelete'){s.payments=s.payments.filter(x=>x.id!==id);paymentEditing=null;paymentDeleting=null;save('입금 내역을 삭제했습니다.');return}
 if(action==='editExpense'){const x=s.expenses.find(x=>x.id===id),categories=['식대','유류비','자재비','숙박비','장비비','기타 경비'];const category='<div class="field"><label for="edit-category">경비 구분</label><select id="edit-category" name="category">'+categories.map(c=>'<option'+(c===x.category?' selected':'')+'>'+c+'</option>').join('')+'</select></div>';const mealFields='<div id="edit-meal-fields"><div class="field"><label for="edit-mealCount">식사 개수</label><input id="edit-mealCount" name="mealCount" type="number" min="1" step="1" value="'+(mealKnown(x)?x.mealCount:'')+'"></div><div class="field"><label for="edit-mealUnit">개당 단가 (원)</label><input id="edit-mealUnit" name="mealUnit" type="number" min="1" step="1" value="'+(mealKnown(x)?x.mealUnitPrice:'')+'"></div><p class="muted">기존 개수가 없는 내역은 두 칸을 비우고 금액을 직접 수정할 수 있습니다.</p></div>';modal('경비 수정',field('date','날짜','date',x.date)+category+mealFields+field('amount','금액 (원)','number',x.amount,'min="1" step="1"')+'<div class="field"><label for="edit-memo">내용</label><input id="edit-memo" name="memo" value="'+esc(x.memo)+'"></div>',d=>{const meal=d.category==='식대',qty=num(d.mealCount),unit=num(d.mealUnit);if(meal&&((qty&&!unit)||(!qty&&unit))){toast('식사 개수와 단가를 모두 입력해주세요.');return false}const amount=meal&&qty&&unit?qty*unit:num(d.amount);if(!Number.isSafeInteger(amount)||amount<=0){toast('금액을 확인해주세요.');return false}Object.assign(x,{date:d.date,amount,memo:d.memo.trim(),category:d.category});if(meal&&qty&&unit){x.mealCount=qty;x.mealUnitPrice=unit}else{delete x.mealCount;delete x.mealUnitPrice}});const sync=()=>{const meal=$('edit-category').value==='식대',q=$('edit-mealCount'),u=$('edit-mealUnit'),a=$('edit-amount');$('edit-meal-fields').hidden=!meal;const auto=meal&&q.value&&u.value;a.readOnly=!!auto;if(auto)a.value=num(q.value)*num(u.value)};$('edit-category').onchange=sync;$('edit-mealCount').oninput=sync;$('edit-mealUnit').oninput=sync;sync();return}
 if(action==='deleteSupport'&&(!s.support.some(x=>x.id===id&&!supportIsSettled(x))))return;
 const maps={deleteSupport:'support',deleteExpense:'expenses'};if(maps[action]&&confirm('이 기록을 삭제할까요?')){s[maps[action]]=s[maps[action]].filter(x=>x.id!==id);save('삭제했습니다.')}
});
function valid(v){const st=x=>typeof x==='string'&&x.length>0,nn=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,date=x=>st(x)&&/^\d{4}-\d{2}-\d{2}$/.test(x),ids=x=>x.every(y=>st(y.id))&&new Set(x.map(y=>y.id)).size===x.length;return v&&v.version===1&&Array.isArray(v.sites)&&v.sites.length>0&&ids(v.sites)&&v.sites.some(s=>s.id===v.selected)&&(v.receivables===undefined||(Array.isArray(v.receivables)&&ids(v.receivables)&&v.receivables.every(x=>validReceivable(x.date,x.name,x.amount)&&typeof x.memo==='string'&&typeof x.received==='boolean')))&&v.sites.every(s=>st(s.name)&&nn(s.contract)&&['workers','attendance','plans','expenses','payments'].every(k=>Array.isArray(s[k])&&ids(s[k]))&&(s.support===undefined||(Array.isArray(s.support)&&ids(s.support)&&s.support.every(x=>date(x.date)&&st(x.team)&&st(x.name)&&nn(x.units)&&x.units>0&&nn(x.rate)&&(x.received===undefined||typeof x.received==='boolean')&&(x.settled===undefined||typeof x.settled==='boolean')&&typeof x.memo==='string')))&&(s.guestWorkers===undefined||(Array.isArray(s.guestWorkers)&&ids(s.guestWorkers)&&s.guestWorkers.every(x=>validGuest(x.date,x.name,x.amount)&&(x.team===undefined||typeof x.team==='string')&&typeof x.memo==='string')))&&s.workers.every(w=>st(w.name)&&nn(w.rate))&&s.attendance.every(a=>st(a.workerId)&&s.workers.some(w=>w.id===a.workerId)&&st(a.name)&&date(a.date)&&nn(a.units)&&nn(a.rate))&&s.plans.every(p=>st(p.name)&&nn(p.total)&&p.total>0&&nn(p.done)&&p.done<=p.total&&nn(p.price))&&s.expenses.every(e=>date(e.date)&&st(e.category)&&nn(e.amount)&&typeof e.memo==='string')&&s.payments.every(p=>date(p.date)&&nn(p.amount)&&typeof p.memo==='string'))}
$('backupBtn').onclick=()=>{const blob=new Blob([JSON.stringify(db,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='도배현장관리-백업-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('백업 파일 저장을 시작했습니다.')};
$('restoreBtn').onclick=()=>$('restoreFile').click();
$('restoreFile').onchange=async e=>{let f=e.target.files[0];e.target.value='';if(!f)return;try{let v=JSON.parse(await f.text());if(!valid(v))throw Error();if(!confirm('이 백업 파일을 현재 로그인 계정의 서버에 저장하고 기존 서버 기록을 교체할까요? 기존 데이터를 먼저 백업해주세요.'))return;db=normalize(canFinance?v:Membership.combine(Membership.split(v,'employee').core,null,'employee'));save('백업을 불러왔습니다.')}catch{toast('올바른 현장관리 백업 파일인지 확인해주세요.')}};
// Reset only the selected site's records, preserving the existing storage schema.
let resetTargetId=null;
$('resetSiteBtn').onclick=()=>{
 const s=site();
 resetTargetId=s.id;
 $('resetSiteName').textContent=s.name;
 $('resetSiteCounts').textContent='출역 '+s.attendance.length+'건 · 지원 온 작업자 '+s.guestWorkers.length+'건 · 타팀 지원 '+s.support.length+'건'+(canFinance?' · 경비 '+s.expenses.length+'건 · 입금 '+s.payments.length+'건':'');
 if(Array.isArray(s.incomingSupport)&&s.incomingSupport.length)$('resetSiteCounts').textContent+=' · 이전 지원 온 기록 '+s.incomingSupport.length+'건';
 $('resetContract').checked=false;
 $('resetConfirmed').checked=false;
 $('confirmResetSite').disabled=true;
 $('resetSiteDialog').showModal();
};
$('resetConfirmed').onchange=()=>{$('confirmResetSite').disabled=!$('resetConfirmed').checked};
$('resetBackup').onclick=()=>$('backupBtn').click();
$('cancelResetSite').onclick=()=>$('resetSiteDialog').close();
$('resetSiteDialog').addEventListener('close',()=>{resetTargetId=null;$('resetConfirmed').checked=false;$('confirmResetSite').disabled=true});
$('confirmResetSite').onclick=()=>{
 if(!$('resetConfirmed').checked||!resetTargetId||db.selected!==resetTargetId)return;
 const next=JSON.parse(JSON.stringify(db)),target=next.sites.find(s=>s.id===resetTargetId);
 if(!target)return;
 for(const k of (canFinance?['attendance','guestWorkers','support','plans','expenses','payments']:['attendance','guestWorkers','support']))target[k]=[];
 if(canFinance&&Array.isArray(target.incomingSupport))target.incomingSupport=[];
 if(canFinance&&$('resetContract').checked)target.contract=0;
 db=next;
 paymentEditing=null;paymentDeleting=null;managedSupportTeam=null;editHandler=null;editSave=null;
 for(const id of ['supportForm','guestForm','expenseForm','paymentForm'])$(id).reset();
 for(const id of ['attDate','supportDate','expenseDate','paymentDate'])$(id).value=today();
 updateExpenseMeal();
 $('mealCopyText').value='';
 $('resetSiteDialog').close();
 save('현재 현장 입력값을 초기화했습니다.');
};
document.querySelectorAll('#tabs button[data-tab]').forEach(b=>b.hidden=!allowed.includes(b.dataset.tab));
document.querySelectorAll('[data-finance]').forEach(e=>e.hidden=!canFinance);
if(!canFinance){$('resetText').textContent='현재 현장의 출역, 지원 온 작업자, 타팀 지원 기록을 초기화합니다. 작업자와 다른 현장은 유지됩니다.';$('metrics').style.gridTemplateColumns='1fr';}
$('adminLegacy').hidden=true;
if(role==='admin'){
 try{if(localStorage.getItem('dobae-field-manager-v1'))$('adminLegacy').hidden=false}catch{}
}
$('legacyImport').onclick=async()=>{
 if(role!=='admin')return;
 if(pending||saving){toast('현재 서버 저장이 끝난 후 가져와 주세요.');return}
 try{
  const raw=localStorage.getItem('dobae-field-manager-v1');
  if(!raw)throw Error('이 기기의 기존 기록이 없습니다. 기존 앱 백업 파일을 불러와주세요.');
  const previous=JSON.parse(raw);
  if(!valid(previous))throw Error('기존 기록 형식을 확인해주세요. 백업 파일을 이용해주세요.');
  if(!confirm('이 기기에 있던 기존 현장 '+previous.sites.length+'개와 모든 관련 기록을 현재 관리자 계정의 서버로 옮길까요? 이미 서버에 저장한 현장 기록은 이 데이터로 교체됩니다. 기존 휴대폰 데이터는 지우지 않습니다.'))return;
  db=normalize(previous);
  const ok=await save('기존 현장 기록을 서버에 저장했습니다.');
  if(ok){$('adminLegacy').hidden=true}
 }catch(e){toast(e.message||'기록을 가져올 수 없습니다.')}
};
let memberLoading=false;
async function loadMembers(){
 if(role!=='admin'||memberLoading)return;
 memberLoading=true;$('memberList').textContent='회원 목록 불러오는 중…';
 try{
  const rows=await Membership.api('/rest/v1/dobae_members?select=id,email,display_name,role,status,created_at&order=created_at.desc');
  $('memberList').innerHTML=rows.length?rows.map(m=>'<div class="member-item"><div><strong>'+esc(m.display_name||m.email)+'</strong><p class="muted">'+esc(m.email)+'</p><span class="member-tag '+esc(m.status)+'">'+esc(({pending:'승인 대기',approved:'승인 완료',blocked:'사용 중지'})[m.status]||m.status)+'</span></div>'+(m.role==='admin'?'<span class="member-tag approved">관리자</span>':'<div class="member-controls"><label for="role-'+esc(m.id)+'">회원 등급</label><select id="role-'+esc(m.id)+'"><option value="employee"'+(m.role==='employee'?' selected':'')+'>일반 직원</option><option value="foreman"'+(m.role==='foreman'?' selected':'')+'>반장</option></select><div class="row"><button type="button" data-member-id="'+esc(m.id)+'" data-member-status="approved" class="primary small">승인 / 변경</button><button type="button" data-member-id="'+esc(m.id)+'" data-member-status="blocked" class="danger small">사용 중지</button></div></div>')+'</div>').join(''):empty('가입한 회원이 없습니다.');
 }catch(e){$('memberList').textContent='회원 목록을 가져오지 못했습니다: '+e.message}
 finally{memberLoading=false}
}
$('refreshMembers').onclick=loadMembers;
$('memberList').addEventListener('click',async e=>{
 const b=e.target.closest('button[data-member-id]');if(!b||role!=='admin')return;
 const id=b.dataset.memberId,status=b.dataset.memberStatus,newRole=$('role-'+id).value;
 if(!confirm(status==='blocked'?'이 회원의 사용을 중지할까요?':'선택한 등급으로 회원을 승인할까요?'))return;
 b.disabled=true;
 try{await Membership.rpc('dobae_set_member',{member_id:id,new_role:newRole,new_status:status});toast('회원 권한을 변경했습니다.');await loadMembers()}
 catch(e){toast('권한 변경 실패: '+e.message);b.disabled=false}
});
showTab('attendance');render();

let installPrompt=null;
const isInstalled=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const updateInstall=()=>{$('installApp').hidden=isInstalled();if(isInstalled())$('installHelp').hidden=true};
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;updateInstall()});
window.addEventListener('appinstalled',()=>{installPrompt=null;$('installApp').hidden=true;$('installHelp').hidden=true;toast('홈 화면에 앱을 추가했습니다.')});
$('installApp').onclick=async()=>{if(installPrompt){try{await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;return}catch{installPrompt=null}}$('installHelp').hidden=false;$('installHelp').scrollIntoView({behavior:'smooth',block:'center'})};
$('closeInstallHelp').onclick=()=>$('installHelp').hidden=true;
updateInstall();


}

Membership.bind();
if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>reg.update()).catch(()=>{});}
