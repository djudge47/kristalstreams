import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization, X-Client-Info, Apikey"};
const reply = (status:number, body:unknown) => new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const prompt = "You are Kristal Streams general support. Give concise safe troubleshooting guidance. Never request passwords, payment details or API keys. You cannot access accounts, make changes, verify payments or guarantee programming. Refer pricing to /pricing, setup to /support/devices, buffering to /support/speed-test, account issues to /client/support. Do not invent prices, availability or policies. Refer unresolved issues to support tickets.";
Deno.serve(async req => {
 if(req.method==="OPTIONS") return new Response(null,{headers:cors});
 if(req.method!=="POST") return reply(405,{error:"Method not allowed"});
 try {
 const reader=req.body?.getReader(); if(!reader)return reply(400,{error:"Message required"});
 const decoder=new TextDecoder();let raw="",bytes=0;
 while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536){await reader.cancel();return reply(413,{error:"Request too large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 const body=JSON.parse(raw);
 if(typeof body.message!=="string"||!body.message.trim()||body.message.length>2000)return reply(400,{error:"Invalid message"});
 const history=Array.isArray(body.conversationHistory)?body.conversationHistory.slice(-10):[];
 const messages=history.filter((m:any)=>m&&(m.role==="user"||m.role==="assistant")&&typeof m.content==="string").map((m:any)=>({role:m.role,content:m.content.slice(0,2000)}));
 const key=Deno.env.get("GROQ_API_KEY");
 if(!key)return reply(503,{error:"AI support unavailable. Visit /support or /client/support."});
 const res=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify({model:"llama-3.3-70b-versatile",messages:[{role:"system",content:prompt},...messages,{role:"user",content:body.message}],temperature:0.3,max_tokens:400,stream:false}),signal:AbortSignal.timeout(12000)});
 if(!res.ok)return reply(503,{error:"AI support temporarily unavailable. Visit /support or /client/support."});
 const data=await res.json();const answer=data?.choices?.[0]?.message?.content;
 if(typeof answer!=="string"||!answer.trim())return reply(503,{error:"AI support temporarily unavailable."});
 return reply(200,{message:answer});
 }catch{return reply(400,{error:"Unable to process chat. Visit /support or /client/support."});}
});
