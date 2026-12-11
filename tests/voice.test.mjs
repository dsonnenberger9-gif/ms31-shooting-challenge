import assert from 'node:assert/strict';
import {classify,segmenter,features} from '../local-voice.mjs';
import {createSpeechInput} from '../speech.mjs';
const a=[[1,2],[2,3]],b=[[8,9],[9,10]];
assert.equal(classify(a,{7:[a],4:[b],0:[]}),7);
assert.equal(classify(b,{7:[a],4:[b],0:[]}),4);
assert.equal(classify(a,{7:[a],4:[a],0:[]}),null);
assert.equal(classify(a,{7:[a],4:[b],0:[a]}),null);
let segments=0;const feed=segmenter(16000,()=>segments++);
for(let i=0;i<1000;i++){for(let j=0;j<8;j++)feed(new Float32Array(512).fill(.1));for(let j=0;j<3;j++)feed(new Float32Array(512));}
assert.equal(segments,1000);
for(let i=0;i<1000;i++){feed(new Float32Array(512).fill(.2));for(let j=0;j<4;j++)feed(new Float32Array(512));}
assert.equal(segments,1000);
let session,shots=0,clock=0;class R{constructor(){session=this}start(){}abort(){}}
const mic=createSpeechInput({onStatus(){},onToggle(){},onShot(){shots++;return true;}},{SpeechRecognition:R,performance:{now:()=>clock}});
mic.toggle();const results=[];
for(let i=0;i<10800;i++){clock+=500;const a=[{transcript:i%2?'Treffer':'Daneben'}];a.isFinal=false;results.push(a);session.onresult({resultIndex:i,results});a.isFinal=true;session.onresult({resultIndex:i,results});}
assert.equal(shots,10800);mic.stop();console.log('90 simulated minutes, 10800 commands, 1000 segments, 1000 short impulses rejected');
