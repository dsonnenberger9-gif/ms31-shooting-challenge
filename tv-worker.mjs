// Deploy as a Cloudflare Worker with a Durable Object binding ROOMS.
// Room ID and writer token are independent 128-bit capabilities.
export default {async fetch(req,env){
 const u=new URL(req.url), m=u.pathname.match(/^\/room\/([a-f0-9]{32})$/);
 const origin=req.headers.get('Origin');
 const cors={'Access-Control-Allow-Origin':env.APP_ORIGIN,'Access-Control-Allow-Methods':'GET,PUT,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Cache-Control':'no-store'};
 if(origin && origin!==env.APP_ORIGIN)return new Response('Forbidden',{status:403});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(!m)return new Response('Not found',{status:404,headers:cors});
 const r=await env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
 return new Response(r.body,{status:r.status,headers:{...cors,'Content-Type':'application/json'}});
}};
export class Room {
 constructor(ctx){this.ctx=ctx;}
 async fetch(req){
 const reply=(v,status=200)=>Response.json(v,{status});
 const old=await this.ctx.storage.get('room');
 if(req.method==='GET')return old && old.expires>Date.now()?reply({state:old.state,updated:old.updated}):reply({},404);
 if(req.method!=='PUT')return reply({},405);
 const token=req.headers.get('Authorization')?.replace(/^Bearer /,'');
 if(!/^[a-f0-9]{32}$/.test(token||''))return reply({},401);
 const raw=await req.text();if(raw.length>16000)return reply({},413);
 let state;try{state=JSON.parse(raw);}catch{return reply({},400);}
 if(!state || !Array.isArray(state.players) || state.players.length>50)return reply({},400);
 return this.ctx.storage.transaction(async tx=>{
 const current=await tx.get('room');
 if(current && current.token!==token)return reply({},403);
 const updated=Date.now(),expires=updated+3600000;
 await tx.put('room',{token,state,updated,expires});
 await tx.setAlarm(expires);
 return reply({updated});
 });
 }
 async alarm(){const room=await this.ctx.storage.get('room');if(room && room.expires<=Date.now())await this.ctx.storage.deleteAll();else if(room)await this.ctx.storage.setAlarm(room.expires);}
}
