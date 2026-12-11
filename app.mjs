import {openLocal,classify} from './local-voice.mjs';
import {createSpeechInput} from './speech.mjs';
import {zones, english, arrows, modes, difficultyLabels, usesDifficulty, formatDifficulty,
  id, createGame, stats, score, winners, turn, shoot, undo, validZone, latestGenericHit, createSeries, nextSeriesGame, seriesTotals} from './game.mjs';

const key = 'ms31-shooting-challenge-v1';
const defaults = {
  profiles:[{id:'p1',name:'Mo'},{id:'p2',name:'Papa'}], selected:['p1','p2'],
  settings:{mode:'hits',limit:8,difficulty:'normal',voice:false,sound:false},
  game:null, history:[], series:null
};
const app = document.querySelector('#app');
const nav = document.querySelector('#nav');
const menu = document.querySelector('#menu');
const status = document.querySelector('#status');
const goal = document.querySelector('#goal').content.firstElementChild.cloneNode(true);
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
let data = defaults;
let storageError = false;
let offlineReady = false;
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (saved && Array.isArray(saved.profiles) && Array.isArray(saved.history)) data = saved;
} catch {
  storageError = true;
}
function ensureDefaultPlayers(data) {
  if(data.defaultPlayersV1)return;
  for(const [name,placeholder,aliases] of [['Mo','Spieler 1',['mo','moritz']],['Papa','Spieler 2',['papa']]]){
    let p=data.profiles.find(p=>aliases.includes(p.name.trim().toLocaleLowerCase('de-DE')));
    if(!p){p=data.profiles.find(p=>p.name===placeholder);if(p)p.name=name;else{p={id:id(),name};data.profiles.push(p);}}
    if(!data.selected.includes(p.id))data.selected.push(p.id);
  }
  data.defaultPlayersV1=true;
}
ensureDefaultPlayers(data);
try{localStorage.setItem(key,JSON.stringify(data));}catch{storageError=true;}
const activeModes=['hits','sides','classic','target','speed','sniper'];
if(!activeModes.includes(data.settings.mode))data.settings.mode='classic';
let screen = data.game ? 'game' : 'setup';
try {
  if (sessionStorage.getItem(key + ':view') === 'setup') screen = 'setup';
} catch {}
let edit = '';
let message = '';
let effects;
let audioContext;
let lastShot = -1;
let lastCorrect = false;
let shotTimer;

try { sessionStorage.removeItem(key+':tv'); } catch {}
const mic = document.querySelector('#mic');
const micStatus = document.querySelector('#mic-status');
const voiceControls = document.querySelector('#voice-controls');
let voiceRenderPending=false;
const browserSpeech = createSpeechInput({
  onStatus: message => { micStatus.textContent = message; },
  onToggle: active => {
    mic.textContent = active ? 'Mikrofon aus' : 'Mikrofon starten';
    mic.setAttribute('aria-pressed',String(active));
  },
  onShot: bookVoice
});
function bookVoice(zone) {
    if (screen !== 'game' || data.game?.mode !== 'hits' || !turn(data.game)) return false;
    if (document.querySelector('dialog[open]')) return false;
    dispatch('shot',{shot:String(zone),source:'voice'});
    return true;
}
let localClose=null,localStarting=false,localEpoch=0;
let voiceTest=false,testTimer,testResults=[];
const speech={get active(){return browserSpeech.active||!!localClose||localStarting;},clearRepeatGuard(){browserSpeech.clearRepeatGuard();},stop(){clearTimeout(testTimer);voiceTest=false;localEpoch++;localStarting=false;if(localClose){localClose();localClose=null;}browserSpeech.stop();},toggle(){if(this.active){this.stop();return;}if(!localChoice.checked){browserSpeech.toggle();return;}startLocal();}};
const localChoice=document.createElement('input');localChoice.type='checkbox';const localLabel=document.createElement('label');localLabel.append(localChoice,' Lokal (experimentell)');localChoice.checked=false;localLabel.hidden=true;voiceControls.append(localLabel);
const testButton=document.createElement('button');testButton.textContent='Sprachtest';voiceControls.append(testButton);
const exportVoice=document.createElement('button');exportVoice.textContent='Sprachtest exportieren';voiceControls.append(exportVoice);
exportVoice.textContent='Testergebnisse anzeigen';
exportVoice.onclick=()=>{try{
 const raw=localStorage.getItem(key+':voice-test');
 if(!raw){micStatus.textContent='Kein abgeschlossener Sprachtest gespeichert.';return;}
 const report=JSON.parse(raw);
 const panel=document.createElement('dialog');
 const heading=document.createElement('h2');heading.textContent='Gespeicherter Sprachtest';
 const field=document.createElement('textarea');field.value=JSON.stringify(report,null,2);field.readOnly=true;field.rows=12;field.style.width='100%';
 const copy=document.createElement('button');copy.textContent='Ergebnisse kopieren';
 copy.onclick=async()=>{field.focus();field.select();try{await navigator.clipboard.writeText(field.value);copy.textContent='Kopiert – in Chat einfügen';}catch{copy.textContent='Text markiert – manuell kopieren';}};
 const close=document.createElement('button');close.textContent='Schließen';close.onclick=()=>panel.close();panel.onclose=()=>panel.remove();
 panel.append(heading,field,copy,close);document.body.append(panel);panel.showModal();
 }catch{micStatus.textContent='Testergebnisse konnten nicht gelesen werden.';}};
const calibrate=document.createElement('button');calibrate.textContent='Stimme kalibrieren';calibrate.hidden=true;voiceControls.append(calibrate);
let templates={7:[],4:[],0:[]};try{templates=JSON.parse(localStorage.getItem(key+':voice-templates'))||templates;}catch{}
async function startLocal(){if(![7,4,0].every(z=>templates[z]?.length>=3)){micStatus.textContent='Zuerst Stimme kalibrieren.';return;}const epoch=++localEpoch;localStarting=true;try{const close=await openLocal(x=>{if(epoch!==localEpoch||!localClose)return;const z=classify(x,templates);if(z!==null&&bookVoice(z))micStatus.textContent=z===7?'Treffer gebucht · lokal':'Daneben gebucht · lokal';});if(epoch!==localEpoch){close();return;}localClose=close;mic.textContent='Mikrofon aus';mic.setAttribute('aria-pressed','true');micStatus.textContent='Lokale Erkennung bereit';}catch{if(epoch===localEpoch){localStarting=false;browserSpeech.toggle();}}finally{if(epoch===localEpoch)localStarting=false;}}
calibrate.onclick=async()=>{if(speech.active)speech.stop();const epoch=++localEpoch;localStarting=true;const next={7:[],4:[],0:[]};let close;const labels={7:'Treffer',4:'Daneben',0:'Störgeräusch über mindestens 0,2 Sekunden (z. B. mehrere Puckschläge)'};let z=7;try{micStatus.textContent='Kalibrierung: '+labels[z]+' (1/3)';close=await openLocal(x=>{if(epoch!==localEpoch)return;next[z].push(x);if(next[z].length===3){if(z===0){templates=next;try{localStorage.setItem(key+':voice-templates',JSON.stringify(next));}catch{}speech.stop();micStatus.textContent='Kalibrierung gespeichert';localChoice.checked=false;return;}z=z===7?4:0;}micStatus.textContent='Kalibrierung: '+labels[z]+' ('+(next[z].length+1)+'/3)';});if(epoch!==localEpoch){close();return;}localClose=close;mic.textContent='Mikrofon aus';}catch{micStatus.textContent='Kalibrierung nicht verfügbar';}finally{if(epoch===localEpoch)localStarting=false;}};
testButton.onclick=()=>{
 speech.stop();
 const expected=Array.from({length:20},(_,i)=>i%4===3?4:7);
 const results=[],events=[];
 let tester,done=false,timer;
 const panel=document.createElement('dialog');
 const heading=document.createElement('h2');heading.textContent='Browser-Sprachtest';
 const prompt=document.createElement('p');prompt.textContent='Sprich 5-mal: Treffer Treffer Treffer Daneben – ohne künstliche Pausen.';
 const count=document.createElement('p');count.textContent='0/20 erkannt';
 const finish=document.createElement('button');finish.textContent='Test beenden und speichern';
 function complete(){if(done)return;done=true;clearTimeout(timer);tester?.stop();
 const actual=results.map(x=>x.actual);
 const dp=Array.from({length:expected.length+1},(_,i)=>Array.from({length:actual.length+1},(_,j)=>i===0?j:j===0?i:0));
 for(let i=1;i<=expected.length;i++)for(let j=1;j<=actual.length;j++)dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(expected[i-1]===actual[j-1]?0:1));
 const report={date:new Date().toISOString(),engine:'browser',expected,actual,editDistance:dp[expected.length][actual.length],results,events};
 try{localStorage.setItem(key+':voice-test',JSON.stringify(report));micStatus.textContent='Browser-Test gespeichert: '+actual.length+'/20 Befehle';}catch{micStatus.textContent='Speichern fehlgeschlagen';}
 panel.close();}
 finish.onclick=complete;panel.oncancel=e=>{e.preventDefault();complete();};panel.onclose=()=>panel.remove();panel.append(heading,prompt,count,finish);document.body.append(panel);panel.showModal();
 tester=createSpeechInput({onStatus(message){events.push({ms:performance.now(),message});},onToggle(){},onShot(zone){results.push({actual:zone,ms:performance.now()});count.textContent=results.length+'/20 erkannt';return true;}});
 timer=setTimeout(complete,60000);tester.toggle();
};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&speech.active)speech.stop();});
mic.onclick = () => {if(!speech.active){try{const Audio=window.AudioContext||window.webkitAudioContext;if(Audio){audioContext??=new Audio();audioContext.resume().catch(()=>{});}}catch{}}speech.toggle();};

let pendingSave;
function saveSoon() {
  clearTimeout(pendingSave);
  pendingSave = setTimeout(save,80);
}
window.addEventListener('pagehide', () => { if (pendingSave !== undefined) save(); });
document.addEventListener('visibilitychange',()=>{if(document.hidden&&pendingSave!==undefined)save();});
function save() {
  clearTimeout(pendingSave);
  pendingSave = undefined;
  try {
    localStorage.setItem(key, JSON.stringify(data));
    storageError = false;
  } catch {
    storageError = true;
  }
  showStatus();
}
function showStatus() {
  status.textContent = storageError ? 'Lokales Speichern fehlgeschlagen' : offlineReady ? 'Offline bereit' : '';
}
function speak(text, next) {
  if (!data.settings.voice || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  for (const phrase of [...text, ...(next ? [next] : [])]) {
    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.lang = 'en-US';
    const localVoice = speechSynthesis.getVoices().find(voice => voice.localService && voice.lang === 'en-US');
    if (localVoice) utterance.voice = localVoice;
    speechSynthesis.speak(utterance);
  }
}
function playTone(correct, force=false) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (speech.active || (!data.settings.sound && !force) || !Audio) return;
  try {
    audioContext ??= new Audio();
    const context = audioContext;
    context.resume().then(() => {
      const tone = context.createOscillator(), gain = context.createGain();
      tone.frequency.value = correct ? 660 : 220;
      gain.gain.setValueAtTime(.08, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .07);
      tone.connect(gain).connect(context.destination);
      tone.start();
      tone.stop(context.currentTime + .07);
    }).catch(() => {});
  } catch {}
}
function announce(awards = []) {
  const game = data.game;
  const active = game && turn(game);
  const target = active && !active.playoff && ['target','reaction'].includes(game.mode) && game.sequence[active.shots.length];
  if(speech.active)return;
  speak(awards, Number.isInteger(target) ? english[target] : '');
}
function table(headers, rows) {
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(row => `<tr>${row.map((cell, i) => i === 0 ? '<th scope="row">' + cell + '</th>' : '<td>' + cell + '</td>').join('')}</tr>`).join('')}</tbody></table></div>`;
}
function profileEditor() {
  return `<div class="profiles">${data.profiles.map(person => `<div class="profile">
    <label><input type="checkbox" data-select="${person.id}" ${data.selected.includes(person.id) ? 'checked' : ''}> ${escape(person.name)}</label>
    <button class="compact" data-action="edit" data-id="${person.id}" aria-label="${escape(person.name)} bearbeiten">✎</button></div>`).join('')}</div>
    <form id="profile-form" class="inline"><label class="sr" for="player-name">${edit ? 'Spielername bearbeiten' : 'Neuer Spielername'}</label>
    <input id="player-name" name="name" maxlength="40" required placeholder="Neuer Spielername" value="${escape(data.profiles.find(p => p.id === edit)?.name ?? '')}">
    <button>${edit ? 'Speichern' : 'Hinzufügen'}</button>
    ${edit ? '<button type="button" data-action="cancel-edit">Abbrechen</button><button type="button" data-action="delete">Löschen</button>' : ''}</form>
    <p id="profile-message" class="form-message" role="status">${escape(message)}</p>`;
}
function renderSetup() {
  const {mode,limit,difficulty,voice,sound} = data.settings;
  app.innerHTML = `<div class="setup-heading"><h1>Schusstraining</h1><p>Erfasse jeden Schuss direkt am Tor.</p></div>
  ${data.game ? `<div class="resume"><button data-action="resume">${data.game.finishedAt ? 'Ergebnis ansehen' : 'Training fortsetzen'}</button>
    ${data.game.finishedAt ? '' : '<button data-action="discard">Runde verwerfen</button>'}</div>` : ''}
  <div class="setup-grid"><section class="panel"><h2>Spielmodus</h2><div class="modes">
  ${Object.entries(modes).filter(([code])=>activeModes.includes(code)).map(([code,[name,description]]) => `<button data-action="mode" data-mode="${code}" aria-pressed="${code === mode}">
    <strong>${name}</strong><span>${description}</span></button>`).join('')}</div></section>
  <section class="panel settings"><h2>Spieler</h2>${profileEditor()}
    ${mode==='rapid'?`<label>Zeitlimit <select id="duration">${[30,60,120].map(n=>`<option value="${n}" ${n===(data.settings.duration||60)?'selected':''}>${n} Sekunden</option>`).join('')}</select></label>`:''}<h2>Pucks pro Spieler</h2><div class="inline presets">${[5,8,10,12,20].map(n => `<button data-action="limit" data-value="${n}" aria-pressed="${limit === n}">${n}</button>`).join('')}
    <label class="custom"><span>Eigene</span><input id="limit" type="number" min="1" max="100" step="1" inputmode="numeric" value="${limit}"></label></div>
    ${usesDifficulty(mode) ? `<label class="difficulty">Schwierigkeit <select id="difficulty">
      ${Object.entries(difficultyLabels).map(([value,label]) => `<option value="${value}" ${value === difficulty ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <p class="muted small">${mode === 'memory' ? 'Merke dir je nach Stufe 2, 3 oder 5 Ziele am Stück.' : 'Leicht mit zwei Ecken, Normal mit vier, Schwer mit kurz sichtbarer Markierung.'}</p>` : ''}
    <label class="difficulty">Partien (0 = endlos) <input id="rounds" type="number" min="0" max="1000" value="${data.settings.rounds ?? 1}"></label>
    <div class="inline presets">${[1,3,5,10,0].map(n=>`<button data-action="rounds" data-value="${n}">${n || 'Endlos'}</button>`).join('')}</div>
    <label class="difficulty">Spielerwechsel <select id="alternating"><option value="turn">Nacheinander – ganzer Zug</option><option value="shot" ${data.settings.alternating?'selected':''}>Abwechselnd – jeder Schuss</option></select></label>
    <div class="audio"><label><input id="voice" type="checkbox" ${voice ? 'checked' : ''}> Englische Ansagen</label>
    <label><input id="sound" type="checkbox" ${sound ? 'checked' : ''}> Schuss-Sound</label></div>
    <button class="primary start" data-action="start" ${!data.selected.length ? 'disabled' : ''}>${data.game ? 'Neues Training starten' : 'Training starten'} <span aria-hidden="true">→</span></button>
  </section></div>`;
}
function dataRows(game) {
  return game.players.map(player => ({...player,...stats(player.shots, game.limit, game.mode),score:['classic','speed'].includes(game.mode)?stats(player.shots,game.limit).unique:score(game,player.shots)}));
}
function previousBest(player, game) {
  const comparable = data.history.filter(round => round.id !== game.id && round.limit === game.limit && round.mode === 'record');
  const results = comparable.flatMap(round => round.players.filter(p => p.id === player.id).map(p => stats(p.shots,round.limit).hits));
  return results.length ? Math.max(...results) : null;
}
function seriesPanel() {
  const series=data.series;
  if(!series)return '';
  const totals=seriesTotals(series,data.game);
  const completed=series.rounds.length;
  const final=series.ended || (series.limit && completed>=series.limit);
  const leaders=totals.filter(p=>p.shots && (series.settings.mode==='classic'?p.wins===totals[0].wins&&p.fields===totals[0].fields&&p.shots===totals[0].shots:p.wins===totals[0].wins&&p.points===totals[0].points&&(series.settings.mode!=='speed'||p.time===totals[0].time)&&p.rate===totals[0].rate));
  return `<section class="panel series-summary"><h2>${final?'Serienergebnis':'Serienwertung'} · ${completed}/${series.limit||'∞'} Partien</h2>
  ${final && leaders.length?'<p class="gold">BEST SHOOTER: '+leaders.map(p=>escape(p.name)).join(' / ')+'</p>':''}
  ${table(['Spieler','Schüsse','Treffer','Fehl','Quote','Siege','Pkt.','Sniper'],totals.map(p=>[escape(p.name),p.shots,p.hits,p.misses,p.rate.toFixed(1)+'%',p.wins,p.points,p.snipers]))}</section>`;
}
function updateGameView(markup) {
  const view = document.createElement('template');
  view.innerHTML = markup;
  if (!app.querySelector('#goal-slot')) {
    app.replaceChildren(view.content);
    return;
  }
  // Keep the rink, live regions, clock and physical controls mounted between shots.
  const currentRink = app.querySelector('.rink');
  const nextRink = view.content.querySelector('.rink');
  currentRink.querySelector('.instruction').textContent = nextRink.querySelector('.instruction').textContent;
  const memory = currentRink.querySelector('.memory');
  const nextMemory = nextRink.querySelector('.memory');
  if (memory && !nextMemory) memory.remove();
  else if (memory && nextMemory && memory.outerHTML !== nextMemory.outerHTML) memory.replaceWith(nextMemory);
  else if (!memory && nextMemory) currentRink.querySelector('.instruction').after(nextMemory);
  for (const selector of ['.game-heading','.game-actions','.scoreboard']) {
    const current = app.querySelector(selector);
    const next = view.content.querySelector(selector);
    if (current.outerHTML !== next.outerHTML) current.replaceWith(next);
  }
  const currentSeries = app.querySelector('.series-summary');
  const nextSeries = view.content.querySelector('.series-summary');
  if (currentSeries && nextSeries && currentSeries.outerHTML !== nextSeries.outerHTML) currentSeries.replaceWith(nextSeries);
  else if (currentSeries && !nextSeries) currentSeries.remove();
  else if (!currentSeries && nextSeries) app.append(nextSeries);
}
function renderGame() {
  const game = data.game;
  const current = turn(game);
  if(current && ['speed','rapid'].includes(game.mode)&&!current.playoff)game.players[current.index].startedAt??=Date.now();
  const leaders = winners(game);
  const rows = dataRows(game);
  const index = current?.index ?? game.players.length - 1;
  const player = rows[index];
  const shots = player.shots;
  const target = current && !current.playoff && ['target','reaction'].includes(game.mode) ? game.sequence[shots.length] : -1;
  const result = leaders.length > 1 ? 'Gleichstand' : rows.length === 1 ? 'Training beendet' : leaders.length ? 'Sieger: ' + rows[leaders[0]].name : '';
  const best = game.mode === 'record' ? previousBest(player,game) : null;
  let instruction = 'Getroffene Platte oder Daneben antippen.';
  if (game.mode === 'classic') instruction = game.alternating
    ? 'Nach jedem Schuss wechselt der Spieler. Vier verschiedene Ecken beenden deinen Zug.'
    : 'Triff alle vier unterschiedlichen Felder. Danach wechselt der Spieler.';
  const lastHit = null; // No side assignment controls in the two-command mode.
  if (game.mode === 'hits') instruction = 'Vier Treffer oder Pucklimit. Sag „Treffer“ oder „Daneben“. · '+(game.alternating?'Wechsel nach jedem Schuss':'Wechsel nach dem ganzen Zug');
  if (game.mode === 'sides') instruction = 'Tippe auf „Links“, „Rechts“ oder „Daneben“.';
  if (game.mode === 'sniper') {
    const times = rows.filter((_,i) => i !== index).map(entry => entry.fourAt).filter(Boolean);
    instruction = times.length
      ? 'Bestmarke: ' + Math.min(...times) + ' Pucks für vier Ecken.'
      : 'Triff alle vier Ecken. Mit der vierten Ecke endet dein Zug.';
  }
  if (current?.playoff) instruction = 'Stechen · Ein Puck pro Spieler. Jede Platte zählt.';
  if (current?.reveal) instruction = 'Zielreihenfolge einprägen und dann auf Bereit tippen.';
  else if (game.mode === 'memory') instruction = 'Ziele in der gemerkten Reihenfolge treffen.';
  if (target >= 0) instruction = 'Nächstes Ziel · ' + (game.difficulty === 'hard' ? 'Präge dir die aufleuchtende Ecke ein.' : zones[target]);
  const markup = `<div class="game-heading"><div><p class="eyebrow">${modes[game.mode][0]}${formatDifficulty(game)}</p>
    <h1>${escape(current ? player.name : result)}</h1></div>
    ${current ? `<span class="turn-count">${index + 1} / ${game.players.length}</span>` : ''}</div>
    <div class="game-grid"><section class="rink" aria-label="Schusserfassung"><p class="instruction" aria-live="polite">${current ? instruction : 'Die Runde wurde lokal gespeichert.'}</p>
    ${current?.reveal ? `<div class="memory"><span aria-label="${current.memory.map(z => zones[z]).join(', ')}">${current.memory.map(z => arrows[z]).join(' ')}</span><button class="primary" data-action="ready">Bereit</button></div>` : ''}
    ${['speed','rapid'].includes(game.mode)?'<p id="training-clock"></p>':''}<div id="goal-slot"></div>
    <div class="game-actions">${lastHit ? `<div class="hit-side-edit"><span>Letzter Treffer · ${escape(lastHit.player.name)}</span>
      <button data-action="hit-side" data-side="0" aria-pressed="${lastHit.shot.side === 0}">Links zuordnen</button>
      <button data-action="hit-side" data-side="1" aria-pressed="${lastHit.shot.side === 1}">Rechts zuordnen</button></div>` : ''}<button data-action="undo" ${rows.some(p => p.shots.length) ? '' : 'disabled'}>↶ Korrigieren</button>
    ${!current && leaders.length > 1 ? '<button class="primary" data-action="playoff">Stechen starten</button>' : ''}
    ${!current ? (data.series && !data.series.ended && (!data.series.limit || data.series.rounds.length<data.series.limit) ? '<button class="primary" data-action="next-series">Nächste Partie →</button><button data-action="end-series">Serie beenden</button>' : '<button data-action="new">Neues Training</button>') : '<button data-action="setup">Training pausieren</button>'}</div></section>
    <section class="panel scoreboard"><h2>Live-Tabelle</h2><div class="metrics">
      <div><strong>${current?.playoff ? 1 : current ? game.limit - shots.length : 0}</strong><span>Pucks übrig</span></div>
      <div><strong>${player.hits}</strong><span>Treffer</span></div><div><strong>${player.rate}%</strong><span>Quote</span></div></div>
    ${table(['Spieler','Schüsse','Treffer','Fehl','Quote','Pkt.'],rows.map((entry,i) => [`${i === current?.index ? '<span aria-label="Am Zug">▸ </span>' : ''}${escape(entry.name)}`,`${entry.shots.length}/${game.limit}`,entry.hits,entry.misses,entry.rate+'%',game.mode==='hits'?entry.hits:entry.score]))}
    ${game.tiebreak.length ? '<h3>Stechen</h3>' + table(['Runde','Treffer','Daneben'],game.tiebreak.map((round,i) => [i+1,...[true,false].map(hit => round.players.filter((_,k) => round.shots[k] !== undefined && (round.shots[k] !== 4) === hit).map(j => escape(rows[j].name)).join(', ') || '–')])) : ''}
    ${game.mode === 'record' ? '<p>' + (best === null ? 'Erste Runde für deinen Rekord.' : 'Persönlicher Rekord: ' + best + ' Treffer' + (!current && player.hits > best ? ' · Neuer Rekord!' : '')) + '</p>' : ''}
    <div class="puck-strip" aria-label="Schussfolge">${Array.from({length:game.limit},(_,j) => `<span title="Puck ${j+1}: ${shots[j] ? (shots[j].correct ? 'Punkt' : 'Ohne Punkt') : 'Offen'}" class="${shots[j] ? (shots[j].correct ? 'good' : 'bad') : ''}"></span>`).join('')}</div>
    ${!current ? rows.map(entry => entry.awards.length ? `<p class="gold"><strong>${escape(entry.name)}</strong> · ${entry.awards.join(' · ')}</p>` : '').join('') : ''}
    </section></div>${seriesPanel()}`;
  updateGameView(markup);
  const slot = app.querySelector('#goal-slot');
  if (goal.parentNode !== slot) slot.append(goal);
  const sideMode = game.mode === 'sides';
  goal.querySelector('.goal').classList.toggle('side-goal',sideMode);
  goal.querySelector('.goal').classList.toggle('voice-goal',game.mode==='hits');
  const buttons = goal.querySelectorAll('[data-shot]');
  buttons.forEach(button => {
    const z = Number(button.dataset.shot);
    button.hidden = game.mode==='hits' ? z===5||z===6||z===7 : !validZone(game,z);
    button.disabled = button.hidden || !current || !!current.reveal;
    button.classList.toggle('last-hit', z === lastShot && lastCorrect);
    button.classList.toggle('hit-held',game.mode==='hits'&&z<4&&z<Math.min(4,player.hits));
    button.classList.toggle('last-miss', z === lastShot && !lastCorrect);
    if (z >= 5) {
      const count = z === 7 ? player.hits : player.sides[z - 5];
      button.querySelector('strong').textContent = count;
      button.setAttribute('aria-label',(z === 7 ? 'Treffer erfassen' : z === 5 ? 'Links' : 'Rechts') + ', ' + count + ' Treffer');
      return;
    }
    if (z === 4) return;
    if(game.mode==='hits'){button.classList.remove('marked','brief');if(button.textContent!=='✓')button.textContent='✓';button.setAttribute('aria-label','Treffer erfassen – symbolischer Zielkreis');return;}
    button.setAttribute('aria-label', zones[z] + (z === target ? ', Ziel' : '') + ', ' + player.corners[z] + ' Treffer');
    button.classList.toggle('marked', z === target);
    button.classList.toggle('brief', game.difficulty === 'hard' && z === target);
    if (!button.firstElementChild) button.innerHTML = `<span></span><small class="voice-number">${z+1}</small>`;
    button.firstElementChild.textContent = player.corners[z];
  });
}
function renderStatistics() {
  const settings = data.settings;
  const comparable = data.history.filter(game => game.mode === settings.mode && (game.mode==='rapid'?game.duration===(settings.duration||60):game.limit === settings.limit) && (!usesDifficulty(game.mode) || game.difficulty === settings.difficulty));
  const totals = new Map(), ranking = new Map();
  for (const game of data.history) {
    for (const player of dataRows(game)) {
      const currentName = data.profiles.find(p => p.id === player.id)?.name ?? player.name;
      const total = totals.get(player.id) ?? {name:currentName,hits:0,shots:0,best:0,wins:0,corners:[0,0,0,0],sides:[0,0],awards:{}};
      total.hits += player.hits;
      total.shots += player.shots.length;
      total.best = Math.max(total.best,player.best);
      if (game.players.length > 1 && winners(game).length === 1 && game.players[winners(game)[0]].id === player.id) total.wins++;
      player.corners.forEach((count,i) => total.corners[i] += count);
      player.sides.forEach((count,i) => total.sides[i] += count);
      player.awards.forEach(name => total.awards[name] = (total.awards[name] ?? 0) + 1);
      totals.set(player.id,total);
    }
  }
  for (const game of comparable) {
    for (const player of dataRows(game)) {
      const record = ranking.get(player.id);
      const rankScore=score(game,player.shots);
      if (!record || rankScore > record.rankScore) ranking.set(player.id,{name:totals.get(player.id).name,score:player.score,rankScore,pucks:player.shots.length,time:player.fourAt?player.shots[player.fourAt-1].elapsed:null,date:game.finishedAt});
    }
  }
  const formatDate = date => new Date(date).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'});
  const rank = [...ranking.values()].sort((a,b) => b.rankScore - a.rankScore || a.date.localeCompare(b.date));
  app.innerHTML = `<h1>Statistik</h1><div class="statistics"><section class="panel"><h2>Bestenliste</h2>
  <p>${modes[settings.mode][0]}${formatDifficulty(settings)} · ${settings.limit} Pucks</p>
  ${rank.length ? table(['Rang','Spieler','Rekord','Datum'],rank.map((entry,i) => [rank.findIndex(item => item.rankScore === rank[i].rankScore)+1,escape(entry.name),settings.mode==='speed'?entry.score+' Felder'+(entry.time!=null?' / '+(entry.time/1000).toFixed(2)+' s':''):settings.mode==='classic'?entry.score+' Felder / '+entry.pucks+' Pucks':entry.score,formatDate(entry.date)])) : '<p class="muted">Für diese Einstellungen gibt es noch keine Ergebnisse.</p>'}
  </section><section class="panel"><h2>Gesamtbilanz</h2>
  ${totals.size ? table(['Spieler','Treffer / Pucks','Quote','Serie','Siege'],[...totals.values()].map(t => [escape(t.name),t.hits+' / '+t.shots,(t.shots?Math.round(100*t.hits/t.shots):0)+'%',t.best,t.wins])) : '<p class="muted">Noch keine abgeschlossenen Trainings.</p>'}
  ${[...totals.values()].map(t => `<details><summary>${escape(t.name)} · Eckentreffer und Auszeichnungen</summary><p>${t.corners.map((n,i) => zones[i] + ' ' + n).join(' · ')}</p>${t.sides.some(Boolean) ? '<p>Zugeordnete Seitentreffer · Links ' + t.sides[0] + ' · Rechts ' + t.sides[1] + '</p>' : ''}<p class="gold">${Object.entries(t.awards).map(([name,n]) => name + ' × ' + n).join(' · ')}</p></details>`).join('')}
  </section><section class="panel"><h2>Verlauf</h2>
  ${data.history.slice().reverse().map(game => `<details><summary>${formatDate(game.finishedAt)} · ${modes[game.mode][0]}${formatDifficulty(game)} · ${game.limit} Pucks</summary>
  ${table(['Spieler','Treffer','Quote','Punkte','Auszeichnungen'],dataRows(game).map(p => [escape(p.name),p.hits,p.rate+'%',p.score,p.awards.join(' · ') || '–']))}</details>`).join('') || '<p class="muted">Noch keine abgeschlossenen Trainings.</p>'}
  </section></div>`;
}
let autoNextTimer;
let pausedAt=null;
function render(action, details = {}) {
  if(data.game&&['speed','rapid'].includes(data.game.mode)){if(screen!=='game')pausedAt??=Date.now();else if(pausedAt!==null){const p=data.game.players[turn(data.game)?.index];if(p?.startedAt)p.startedAt+=Date.now()-pausedAt;pausedAt=null;save();}}else pausedAt=null;
  clearTimeout(autoNextTimer);
  if(screen==='game' && data.game?.finishedAt && winners(data.game).length===1 && data.series && !data.series.ended && (!data.series.limit || data.series.rounds.length<data.series.limit)){
    const completedId=data.game.id;
    autoNextTimer=setTimeout(()=>{
      if(screen==='game' && data.game?.id===completedId && data.game.finishedAt && !data.series.ended){
        actions['next-series']();render();
      }
    },3000);
  }
  const voiceGame = screen === 'game' && data.game?.mode === 'hits';
  voiceControls.hidden = !voiceGame;
  if (!voiceGame && speech.active) speech.stop();
  mic.disabled = voiceGame && !turn(data.game) && !speech.active;
  menu.hidden = screen === 'setup';
  try {
    sessionStorage.setItem(key + ':view', screen);
  } catch {}
  nav.textContent = screen === 'statistics' ? 'Zum Training' : 'Statistik';
  nav.dataset.action = screen === 'statistics' ? 'return' : 'statistics';
  if (screen === 'game') renderGame();
  else if (screen === 'statistics') renderStatistics();
  else renderSetup();
  if (action && details.source!=='voice') {
    const selector = action === 'shot' ? `[data-shot="${details.shot}"]` : `[data-action="${action}"]`;
    const matching = [...app.querySelectorAll(selector)].find(el => Object.entries(details).every(([key,value]) => el.dataset[key] === value));
    matching?.focus({preventScroll:true});
  }
}
function persistResult(deferred = false) {
  const game = data.game;
  if(deferred&&!game.finishedAt&&turn(game)){saveSoon();return;}
  data.history = data.history.filter(previous => previous.id !== game.id);
  if (!turn(game)) {
    game.finishedAt ??= new Date().toISOString();
    data.history.push(JSON.parse(JSON.stringify(game)));
  } else game.finishedAt = null;
  if(data.series){
    data.series.rounds=data.series.rounds.filter(r=>r.id!==game.id);
    if(game.finishedAt)data.series.rounds.push(JSON.parse(JSON.stringify(game)));
    else data.series.ended=false;
  }
  if (deferred && !game.finishedAt) saveSoon();
  else save();
}
function clearEffect() {
  clearTimeout(effects);
  goal.classList.remove('celebrate');
  goal.querySelector('.award').textContent = '';
}
function setLimit(value) {
  data.settings.limit = Math.min(100, Math.max(1, Math.trunc(Number(value) || 8)));
}
const actions = {
  setup() { screen = 'setup'; },
  statistics() { screen = 'statistics'; },
  return() { screen = data.game ? 'game' : 'setup'; },
  resume() { screen = 'game'; announce(); },
  mode({mode}) { data.settings.mode = mode; save(); },
  limit({value}) { setLimit(value); save(); },
  edit({id}) { edit = id; message = ''; },
  'cancel-edit'() { edit = ''; message = ''; },
  delete() {
    if (!confirm('Spielerprofil löschen? Bisherige Ergebnisse bleiben im Verlauf erhalten.')) return;
    data.profiles = data.profiles.filter(p => p.id !== edit);
    data.selected = data.selected.filter(value => value !== edit);
    edit = ''; message = ''; save();
  },
  rounds({value}) {data.settings.rounds=Number(value);save();},
  'next-series'() {
    if(!data.game.finishedAt || !data.series)return;
    const next=nextSeriesGame(data.series);
    if(next){data.game=next;clearEffect();lastShot=-1;save();announce();}
  },
  'end-series'() {data.series.ended=true;save();},
  start() {
    if (!data.selected.length) return;
    if (data.game && !data.game.finishedAt && !confirm('Laufende Runde beenden und neues Training starten?')) return;
    const input = document.querySelector('#limit');
    setLimit(input.value);
    const players = data.profiles.filter(p => data.selected.includes(p.id));
    data.settings.rounds=Math.max(0,Math.min(1000,Math.trunc(Number(document.querySelector('#rounds').value)||0)));
    data.settings.duration=Number(document.querySelector('#duration')?.value||60);
    if(data.settings.mode==='rapid')data.settings.limit=100;
    data.settings.alternating=document.querySelector('#alternating').value==='shot';
    data.series=createSeries(data.settings,players);
    data.game=nextSeriesGame(data.series);
    pausedAt=null;screen = 'game'; clearEffect(); save(); announce();
  },
  discard() {
    if (!data.game.finishedAt && !confirm('Laufende Runde verwerfen?')) return;
    data.game = null; data.series=null; clearEffect(); save();
  },
  new() { data.series=null; data.game = null; clearEffect(); screen = 'setup'; save(); },
  ready() {
    const active = turn(data.game);
    data.game.players[active.index].revealed.push(active.chunk);
    save();
  },
  'hit-side'({side}) {
    const lastHit = latestGenericHit(data.game);
    if (!lastHit) return;
    const value = Number(side);
    lastHit.shot.side = lastHit.shot.side === value ? null : value;
    persistResult();
  },
  shot({shot,source}) {
    const active = turn(data.game);
    if (!active || active.reveal) return;
    if(data.game.mode==='rapid'&&!active.playoff&&Date.now()-data.game.players[active.index].startedAt>=data.game.duration*1000){data.game.players[active.index].timedOut=true;persistResult();return;}
    const requested = Number(shot);
    const zone = data.game.mode==='hits'&&requested>=0&&requested<4?7:requested;
    if (!validZone(data.game,zone)) return;
    if (source !== 'voice') speech.clearRepeatGuard();
    goal.querySelectorAll('.last-hit,.last-miss').forEach(b=>b.classList.remove('last-hit','last-miss'));
    const visualZone=zone===7?stats(active.shots,data.game.limit,data.game.mode).hits%4:zone;
    goal.querySelector('[data-shot="'+visualZone+'"]')?.classList.add(zone!==4?'last-hit':'last-miss');
    const awards = shoot(data.game,zone);
    lastShot = visualZone;
    if(zone===4){const miss=goal.querySelector('[data-shot="4"]');miss.classList.remove('miss-flash');void miss.offsetWidth;miss.classList.add('miss-flash');}
    lastCorrect = zone !== 4;
    clearTimeout(shotTimer);
    shotTimer = setTimeout(() => {
      lastShot = -1;
      goal.querySelectorAll('.last-hit,.last-miss').forEach(button => button.classList.remove('last-hit','last-miss'));
    },650);
    playTone(zone !== 4,source==='voice');
    persistResult(true);
    if (awards.length) {
      clearEffect();
      const following = turn(data.game);
      const handoff = following && following.index !== active.index
        ? ' · Jetzt dran: ' + data.game.players[following.index].name
        : '';
      goal.querySelector('.award').textContent = awards.join(' · ') + handoff;
      if (awards.includes('YOU ARE A SNIPER!')&&!speech.active) goal.classList.add('celebrate');
      navigator.vibrate?.(60);
      effects = setTimeout(clearEffect,2100);
    }
    announce(awards);
    
  },
  undo() { speech.clearRepeatGuard(); clearEffect(); lastShot = -1; undo(data.game); persistResult(); announce(); },
  playoff() {
    clearEffect();
    data.game.tiebreak.push({players:winners(data.game),shots:[]});
    persistResult();
  }
};
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const {action,...details} = button.dataset;
  dispatch(action,details);
});
function dispatch(action,details) {
  actions[action]?.(details);
  render(action,details);
  if (action === 'edit') document.querySelector('#player-name')?.focus();
  if (action === 'ready') goal.querySelector('button')?.focus();
}
app.addEventListener('change', event => {
  const field = event.target;
  if (field.dataset.select) {
    data.selected = data.selected.filter(id => id !== field.dataset.select);
    if (field.checked) data.selected.push(field.dataset.select);
    app.querySelector('.start').disabled = !data.selected.length;
  }
  if (field.id === 'limit') {
    setLimit(field.value);
    field.value = data.settings.limit;
    app.querySelectorAll('[data-action="limit"]').forEach(button => button.setAttribute('aria-pressed', Number(button.dataset.value) === data.settings.limit));
  }
  if(field.id==='rounds')data.settings.rounds=Math.max(0,Math.min(1000,Math.trunc(Number(field.value)||0)));
  if(field.id==='alternating')data.settings.alternating=field.value==='shot';
  if(field.id==='duration')data.settings.duration=Number(field.value);
  if (field.id === 'difficulty') data.settings.difficulty = field.value;
  if (field.id === 'voice' || field.id === 'sound') data.settings[field.id] = field.checked;
  save();
});
app.addEventListener('submit', event => {
  event.preventDefault();
  const field = event.target.elements.name;
  const name = field.value.trim();
  if (!name || data.profiles.some(p => p.id !== edit && p.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'))) {
    message = name ? 'Diesen Namen gibt es bereits.' : 'Bitte einen Namen eingeben.';
    document.querySelector('#profile-message').textContent = message;
    field.focus();
    return;
  }
  const person = data.profiles.find(p => p.id === edit);
  if (person) person.name = name;
  else {
    const playerId = id();
    data.profiles.push({id:playerId,name});
    data.selected.push(playerId);
  }
  edit = ''; message = ''; save(); render();
  document.querySelector('#player-name').focus({preventScroll:true});
});
if (data.game && !data.game.finishedAt && !turn(data.game)) persistResult();
render();
setInterval(()=>{
 if(screen!=='game'||!data.game||!['speed','rapid'].includes(data.game.mode))return;
 const g=data.game,t=turn(g);if(!t||t.playoff)return;
 const p=g.players[t.index];p.startedAt??=Date.now();
 const elapsed=Math.max(0,Date.now()-p.startedAt),clock=document.querySelector('#training-clock');
 if(clock)clock.textContent=g.mode==='rapid'?'Noch '+Math.max(0,Math.ceil(g.duration-elapsed/1000))+' Sekunden':(elapsed/1000).toFixed(1)+' Sekunden';
 if(g.mode==='rapid'&&elapsed>=g.duration*1000){p.timedOut=true;persistResult();render();}
},100);
showStatus();
if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  let controller = workers.controller;
  workers.addEventListener('controllerchange', () => {
    if (controller && workers.controller !== controller && !storageError && !speech.active) location.reload();
    controller = workers.controller;
  });
  const registration = workers.register('./sw.js',{updateViaCache:'none'});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      registration.then(worker => worker.update()).catch(() => {});
    }
  });
  registration.then(() => workers.ready)
    .then(() => { offlineReady = true; showStatus(); })
    .catch(() => { if (!storageError) status.textContent = 'Offline-Modus nicht verfügbar'; });
}
