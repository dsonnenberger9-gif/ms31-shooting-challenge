import assert from 'node:assert/strict';
import {createSpeechInput,parseCommands} from '../speech.mjs';
let session,shots=[];class R{constructor(){session=this}start(){}abort(){}}
const mic=createSpeechInput({onStatus(){},onToggle(){},onShot(z){shots.push(z);return true;}},{SpeechRecognition:R,performance:{now:()=>0}});
mic.toggle();const results=[];
function emit(i,t,final){const a=t.map(transcript=>({transcript}));a.isFinal=final;results[i]=a;session.onresult({resultIndex:i,results});}
for(let i=0;i<1000;i++){emit(i,['Treffer'],false);emit(i,['Treffertreffer','Treffer Treffer','Treffer Treffer'],false);emit(i,['Treffer Treffer daneben'],true);emit(i,['Treffer Treffer daneben'],true);}
assert.equal(shots.length,3000);assert.ok(shots.every((z,i)=>z===(i%3===2?4:7)));
emit(1000,['nicht Treffer'],true);assert.equal(shots.length,3000);
emit(1001,['Treffer','Treffer Treffer','Treffer Treffer'],false);emit(1001,['Treffer Treffer'],true);assert.equal(shots.length,3002);
mic.stop();
