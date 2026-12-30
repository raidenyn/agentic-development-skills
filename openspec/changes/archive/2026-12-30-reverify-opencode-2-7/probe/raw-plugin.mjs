import { appendFileSync } from "node:fs"
const LOG = process.env.RAWLOG
const log=(kind,v)=>{let t;try{t=JSON.stringify({t:Date.now(),kind,v},(k,x)=>typeof x==="string"&&x.length>3000?x.slice(0,3000)+"…":typeof x==="function"?"[fn]":x)}catch(e){t=JSON.stringify({kind,err:String(e)})}appendFileSync(LOG,t+"\n")}
export default {id:"raw",async setup(ctx){
 log("setup",{keys:Object.keys(ctx),tool:Object.keys(ctx.tool??{}),session:Object.keys(ctx.session??{}),loc:ctx.location})
 for(const h of ["execute.before","execute.after"]) await ctx.tool.hook(h,i=>{log(h,{...i,info:undefined}); if(h==="execute.before"&&JSON.stringify(i.input??{}).includes("HARNESS_DENY")) throw new Error("denied-by-raw")})
 for(const h of ["prompt","context"]) await ctx.session.hook(h,i=>log("session."+h,h==="context"?{sessionID:i.sessionID,system:(i.system??[]).length}:i))
 const c=new AbortController()
 ;(async()=>{for await(const e of ctx.event.subscribe({signal:c.signal})) if(!/delta|session\.(text|step|tool|reasoning)/.test(e.type)) log("event",e)})().catch(e=>log("stream-error",String(e)))
 return async()=>c.abort()}}
