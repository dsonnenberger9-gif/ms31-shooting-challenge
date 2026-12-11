export function shotCommand(transcript) {
  const words = transcript.toLocaleLowerCase('de-DE')
    .replace(/[^a-zäöüß\s]/g,' ').replace(/\s+/g,' ').trim();
  if (/^(treffer|trefer|treffa|treff er|treff a|treff)$/.test(words)) return 7;
  if (/^daneben$/.test(words)) return 4;
  return null;
}

export function parseCommands(raw) {
  const words=raw.toLocaleLowerCase('de-DE').replace(/[^a-zäöüß\s]/g,' ').trim().split(/\s+/);
  const out=[];
  for(let i=0;i<words.length;i++){
    const pair=words[i]+' '+(words[i+1]||'');
    if(pair==='treff er'||pair==='treff a'){out.push(7);i++;continue;}
    const word=words[i];
    // Split concatenated complete commands, never infer missing repetitions.
    if(/^(?:treffer|trefer|treffa|daneben){2,}$/.test(word)){
      for(const token of word.match(/treffer|trefer|treffa|daneben/g))out.push(shotCommand(token));
    }else out.push(shotCommand(word));
  }
  return out;
}

export function createSpeechInput({onStatus,onToggle,onShot,onDiagnostic}, env = globalThis) {
  const Recognition = env.SpeechRecognition || env.webkitSpeechRecognition;
  let active = false;
  let recognition, restart, recovery;
  let failures = 0;
  let useBias=true;
  const now = () => env.performance?.now() ?? performance.now();

  function stop(message = 'Mikrofon aus') {
    active = false;
    clearTimeout(restart);
    clearTimeout(recovery);
    const previous = recognition;
    recognition = null;
    onToggle(false);
    onStatus(message);
    try { previous?.abort(); } catch {}
  }

  function listen() {
    if (!active) return;
    let session;
    try { session = new Recognition(); } catch { stop('Spracherkennung konnte nicht initialisiert werden.'); return; }
    recognition = session;
    session.lang = 'de-DE';
    // Browser recognition is the default recovery path.
    session.continuous = true;
    session.interimResults = true;
    session.maxAlternatives = 3;
    const current = () => active && recognition === session;
    const handled = new Map();
    let finalizedThrough=-1;
    if(useBias && env.SpeechRecognitionPhrase && 'phrases' in session){try{session.phrases=['Treffer','Daneben'].map(word=>new env.SpeechRecognitionPhrase(word,word==='Treffer'?10:5));}catch{}}
    let audioEnded=false;
    function recoverAfter(ms){clearTimeout(recovery);recovery=setTimeout(()=>{if(!current())return;recognition=null;try{session.abort();}catch{}listen();},ms);}
    let speechEndedAt=null;
    
    session.onspeechstart=()=>{speechEndedAt=null;};
    session.onspeechend=()=>{speechEndedAt=now();};
    session.onaudiostart = () => {
      if (!current()) return;
      audioEnded=false;
      clearTimeout(recovery);
      onStatus(session.processLocally?'Mikrofon bereit · lokal':'Mikrofon bereit');
    };
    session.onaudioend = () => {
      if (!current()) return;
      audioEnded=true;
      onStatus('Mikrofon verbindet sich erneut …');
      recoverAfter(1200);
    };
    session.onresult = ({resultIndex,results}) => {
      if (!current()) return;
      if(audioEnded)recoverAfter(1200);
      // Retain booked interim positions until finalization, even if an interim result disappears.
      for (let index = resultIndex; index < results.length; index++) {
        if(!current())break;
        if(index<=finalizedThrough)continue;
        const result=results[index];
        onDiagnostic?.({ms:now(),index,final:result.isFinal,transcripts:Array.from(result).map(a=>a.transcript)});
        const parse=parseCommands;
        let commands=parse(result[0].transcript);
        if(result.isFinal&&commands.every(z=>z===null)&&!/(?:\bnicht\b|\bkein\w*\b)/i.test(result[0].transcript)){
          const alternatives=Array.from(result).slice(1).map(a=>parse(a.transcript)).filter(a=>a.length&&a.every(z=>z!==null));
          if(alternatives.length>=2&&alternatives.every(a=>a.join(',')===alternatives[0].join(',')))commands=alternatives[0];
        }
        // Commit a clean prefix immediately, even when the next word is unfinished.
        if(!result.isFinal&&!/(?:\bnicht\b|\bkein\w*\b)/i.test(result[0].transcript)){
          const unknown=commands.indexOf(null);
          if(unknown>0&&commands.slice(unknown).every(z=>z===null))commands=commands.slice(0,unknown);
        }
        if(/(?:\bnicht\b|\bkein\w*\b)/i.test(result[0].transcript))commands=[];
        else commands=commands.filter(z=>z!==null);
        if(!commands.length||commands.some(z=>z===null)){if(result.isFinal){handled.delete(index);finalizedThrough=index;onStatus('Sag Treffer oder Daneben.');}continue;}
        const booked=handled.get(index)||[];
        // Prefer a final alternative only when it preserves every already booked
        // command and two independent alternatives agree on the complete sequence.
        if(result.isFinal && booked.some((z,i)=>commands[i]!==z)){
          const candidates=Array.from(result).slice(1).map(a=>parse(a.transcript))
            .filter(a=>a.every(z=>z!==null)&&a.length>=booked.length&&booked.every((z,i)=>a[i]===z));
          if(candidates.length>=2&&candidates.every(a=>a.join(',')===candidates[0].join(',')))commands=candidates[0];
        }
        if(booked.some((z,i)=>i<commands.length&&commands[i]!==z)){
          onDiagnostic?.({type:'revision',ms:now(),index,booked:booked.slice(),hypothesis:commands.slice(),final:result.isFinal});
        }
        // Already booked positions remain immutable; process newly appended positions.
        // A revised earlier hypothesis must not block later commands.
        for(let i=booked.length;i<commands.length&&current();i++){
          const zone=commands[i],time=now();

          if(!onShot(zone)){handled.set(index,commands.slice());break;}
          booked.push(zone);handled.set(index,booked);
          failures=0;
          onStatus((zone===7?'✓ Treffer gebucht':'✕ Daneben gebucht')+(speechEndedAt===null?' · direkt':' · '+Math.max(0,Math.round(time-speechEndedAt))+' ms nach Sprachende'));
        }
        if(result.isFinal){handled.delete(index);finalizedThrough=index;}
      }
    };
    session.onerror = ({error}) => {
      if (!current()) return;
      if(error==='phrases-not-supported'){useBias=false;recoverAfter(250);return;}
      
      if (error === 'no-speech') {recoverAfter(600);}
      else if (error === 'network' && ++failures < 6) {onStatus('Mikrofon verbindet sich erneut …');recoverAfter(Math.min(1500,250*failures));}
      else if (error === 'aborted') {recoverAfter(600);}
      else stop(
        error === 'not-allowed' || error === 'service-not-allowed'
          ? 'Bitte erlaube den Mikrofonzugriff.'
          : 'Spracherkennung unterbrochen. Mikrofon erneut starten.'
      );
    };
    session.onend = () => {
      if (!current()) return;
      clearTimeout(recovery);
      recognition = null;
      restart = setTimeout(listen,failures ? Math.min(1500,100*failures) : 0);
    };
    try { session.start(); } catch { if(++failures<6)recoverAfter(250*failures);else stop('Mikrofon konnte nicht gestartet werden.'); }
  }

  const onVisibility=()=>{if(env.document.hidden&&active)stop();};
  env.document?.addEventListener('visibilitychange',onVisibility);
  return {
    dispose() { stop(); env.document?.removeEventListener('visibilitychange',onVisibility); },
    get active() { return active; },
    stop,
    clearRepeatGuard() {},
    toggle() {
      if (active) return stop();
      if (!Recognition) return onStatus('Dieses Gerät bietet keine Spracherkennung im Browser.');
      active = true;
      failures = 0;
      onToggle(true);
      onStatus('Mikrofon startet …');
      listen();
    }
  };
}
