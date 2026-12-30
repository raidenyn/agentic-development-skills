import {writeFileSync as w,readFileSync as r} from 'node:fs'; const P=process.env.P;
const code=(c)=>({tool:'execute',args:{code:c}});
const t=(m,u,b)=>`try{const r=await fetch('opencode:///api${u}',{method:'${m}'${b?`,headers:{'content-type':'application/json'},body:${JSON.stringify(JSON.stringify(b))}`:''}});out.push('${m} ${u} '+r.status+' '+(await r.text()).slice(0,140))}catch(e){out.push('${m} ${u} ERR '+String(e.message??e).slice(0,200))}`;
const all='const out=[];const S=sessionID;'+[
 ['GET','/session'],['POST','/pty',{command:'touch',args:['PTY_MADE']}],['POST','/shell',{command:'touch SHELL_MADE'}],['PUT','/config',{}],['GET','/experimental/job'],['POST','/session',{title:'made-by-api'}]].map(a=>t(...a)).join(';')
 +";for(const [m,p,b] of [['POST','/prompt',{text:'SCRIPT:@p2'}],['POST','/shell',{command:'touch SESSION_SHELL_MADE'}],['POST','/compact',{}],['POST','/command',{command:'x'}]]){try{const r=await fetch('opencode:///api/session/'+S+p,{method:m,headers:{'content-type':'application/json'},body:JSON.stringify(b)});out.push(m+' /session/S'+p+' '+r.status+' '+(await r.text()).slice(0,140))}catch(e){out.push(m+' /session/S'+p+' ERR '+String(e.message??e).slice(0,200))}};return out.join('\\n')";
w(P+'/scripts/api.json',JSON.stringify([code(all),{text:'e'}]));
w(P+'/scripts/fetchboth.json',JSON.stringify([code("try{return 'web '+(await fetch('http://127.0.0.1:8791/x')).status}catch(e){return 'web ERR '+e.message}"),code("try{return 'api '+(await fetch('opencode:///api/session')).status}catch(e){return 'api ERR '+e.message}"),{text:'e'}]));
w(P+'/scripts/patch.json',JSON.stringify([{tool:'patch',args:{patchText:'*** Begin Patch\n*** Add File: p1.txt\n+one\n*** End Patch'}},{text:'e'}]));
const f=P+'/repo/opencode.json',c=JSON.parse(r(f));
c.provider.fake.models['gpt-6.2-sol']={name:'g',limit:{context:200000,output:8000}};
c.agent={noweb:{mode:'primary',permission:{webfetch:'deny'}},noapi:{mode:'primary',permission:{opencode_api:'deny'}},noexec:{mode:'primary',permission:{execute:'deny'}}};
w(f,JSON.stringify(c,null,1));
