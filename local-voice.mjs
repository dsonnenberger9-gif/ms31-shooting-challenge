// Experimental speaker-calibrated acoustic classifier; no audio leaves device.
export function features(samples,rate){
 const n=Math.floor(rate*.025), hop=Math.floor(rate*.0125), out=[];
 for(let i=0;i+n<=samples.length;i+=hop){
  const row=[];let energy=0;
  for(let j=0;j<n;j++)energy+=samples[i+j]**2;
  for(const hz of [250,400,630,1000,1600,2500,3500]){
   let a=0,b=0;for(let j=0;j<n;j++){const v=samples[i+j]*(.5-.5*Math.cos(2*Math.PI*j/(n-1)));a+=v*Math.cos(2*Math.PI*hz*j/rate);b+=v*Math.sin(2*Math.PI*hz*j/rate);}
   row.push(Math.log(1e-8+(a*a+b*b)/n));
  }
  const mean=row.reduce((a,b)=>a+b,0)/row.length;out.push(row.map(v=>v-mean));
 }return out;
}
export function distance(a,b){
 if(!a.length||!b.length)return Infinity;
 let prev=Array(b.length+1).fill(Infinity);prev[0]=0;
 for(const x of a){const next=[Infinity];for(let j=1;j<=b.length;j++){const cost=x.reduce((s,v,k)=>s+(v-b[j-1][k])**2,0)/x.length;next[j]=cost+Math.min(prev[j],next[j-1],prev[j-1]);}prev=next;}
 return prev[b.length]/(a.length+b.length);
}
export function classify(x,templates){
 const ranks=[7,4,0].map(zone=>({zone,d:Math.min(Infinity,...(templates[zone]||[]).map(t=>distance(x,t)))})).sort((a,b)=>a.d-b.d);
 return ranks[0].zone!==0&&ranks[0].d<1.8&&ranks[0].d<ranks[1].d*.65?ranks[0].zone:null;
}
export function segmenter(rate,onSegment){
 let noise=.003,frames=[],quiet=0,voiced=0;const max=Math.ceil(rate*1.3);
 return frame=>{const rms=Math.sqrt(frame.reduce((s,v)=>s+v*v,0)/frame.length);const loud=rms>Math.max(.009,noise*3);
 if(!frames.length&&!loud){noise=.98*noise+.02*rms;return;}
 frames.push(...frame);if(loud){quiet=0;voiced+=frame.length;}else quiet+=frame.length;
 if(quiet>=rate*.075||frames.length>=max){const end=frames.length-quiet;if(voiced>=rate*.14&&end>=rate*.18&&frames.length<max)onSegment(Float32Array.from(frames.slice(0,end)));frames=[];quiet=0;voiced=0;}
 };
}
export async function openLocal(onSegment){
 const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false}});
 let ctx;try{ctx=new (window.AudioContext||window.webkitAudioContext)();await ctx.resume();const source=ctx.createMediaStreamSource(stream),node=ctx.createScriptProcessor(512,1,1),mute=ctx.createGain();mute.gain.value=0;const feed=segmenter(ctx.sampleRate,x=>{const start=performance.now();const f=features(x,ctx.sampleRate);onSegment(f,{processingMs:performance.now()-start});});node.onaudioprocess=e=>feed(e.inputBuffer.getChannelData(0));source.connect(node);node.connect(mute);mute.connect(ctx.destination);return ()=>{node.onaudioprocess=null;source.disconnect();node.disconnect();stream.getTracks().forEach(t=>t.stop());ctx.close();};}catch(e){stream.getTracks().forEach(t=>t.stop());ctx?.close();throw e;}
}
