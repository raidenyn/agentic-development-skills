// Scripted OpenAI-compatible model: a user message "SCRIPT:[...]ENDSCRIPT" gives the steps.
import http from "node:http"; import {appendFileSync,readFileSync} from "node:fs"
const txt=c=>typeof c==="string"?c:(c??[]).map(p=>p.text??"").join("\n")
let n=0
http.createServer((q,r)=>{let b="";q.on("data",d=>b+=d);q.on("end",()=>{
 if(!q.url.includes("chat/completions")){appendFileSync(process.env.MLOG,JSON.stringify({url:q.url})+"\n");r.end(JSON.stringify({object:"list",data:[{id:"m"}]}));return}
 const j=JSON.parse(b);const ms=j.messages;let at=-1,script=[]
 ms.forEach((m,i)=>{if(m.role==="user"){const t=txt(m.content);const k=t.indexOf("SCRIPT:");if(k>=0&&!t.includes("<background-result")){try{script=t[k+7]==="@"?JSON.parse(readFileSync(process.env.SDIR+"/"+t.slice(k+8).match(/^\w+/)[0]+".json")):JSON.parse(t.slice(k+7).split("ENDSCRIPT")[0]);at=i}catch(e){}}}})
 const done=at<0?0:ms.slice(at+1).filter(m=>m.role==="assistant"&&m.tool_calls?.length).length
 const lastText=txt(ms.at(-1).content);const step=/MUST summarize the conversation|required summary template/.test(lastText)?{text:"## Objective\n- probe\n\n## Requirements\n- (none)\n\n## Decisions\n- (none)\n\n## Work State\n### Completed\n- (none)\n\n### Active\n- (none)\n\n### Blocked\n- (none)\n\n## Next Move\n1. (none)\n\n## Relevant Files\n(none)\n\n## Important Context\n- (none)"}:j.tools?.length?(script[done]??{text:"done"}):{text:"summary: goal and progress recorded"}
 appendFileSync(process.env.MLOG,JSON.stringify({t:Date.now(),done,step,tools:(j.tools??[]).map(t=>t.function.name),messages:ms,defs:j.tools})+"\n")
 r.writeHead(200,{"content-type":"text/event-stream"})
 const s=o=>r.write("data: "+JSON.stringify({id:"c"+(++n),object:"chat.completion.chunk",created:1,model:"m",...o})+"\n\n")
 if(step.tool||step.tools){const calls=(step.tools??[step]).map((c,i)=>({index:i,id:"call_"+Date.now()+"_"+n+"_"+i,type:"function",function:{name:c.tool,arguments:JSON.stringify(c.args)}}));s({choices:[{index:0,delta:{role:"assistant",tool_calls:calls},finish_reason:null}]});s({choices:[{index:0,delta:{},finish_reason:"tool_calls"}]})}
 else{s({choices:[{index:0,delta:{role:"assistant",content:step.text},finish_reason:null}]});s({choices:[{index:0,delta:{},finish_reason:"stop"}]})}
 s({choices:[],usage:{prompt_tokens:100,completion_tokens:5,total_tokens:105}});r.write("data: [DONE]\n\n");r.end()})}).listen(8791,"127.0.0.1")
