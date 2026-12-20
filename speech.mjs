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
    // Recover complete repeated commands followed by an unfinished repetition.
    const partial=word.match(/^((?:treffer|trefer|treffa|daneben)+)(?:tre|tref|treff|treffe|da|dan|dane|daneb|danebe)$/);
    if(partial){for(const token of partial[1].match(/treffer|trefer|treffa|daneben/g))out.push(shotCommand(token));continue;}
    // A documented phonetic variant is accepted only in a command-only phrase.
    if(word==='töff'&&words.some(w=>shotCommand(w)!==null)&&words.every(w=>w==='töff'||shotCommand(w)!==null)){out.push(7);continue;}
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
  let recognition, restart, recovery, renewal, watchdog;
  let failures = 0;
  let useBias=true;
  const now = () => env.performance?.now() ?? performance.now();

  function stop(message = 'Mikrofon aus') {
    active = false;
    clearTimeout(restart);
    clearTimeout(recovery);clearTimeout(renewal);clearTimeout(watchdog);
    const previous = recognition;
    recognition = null;
    onToggle(false);
    onStatus(message);
    try { previous?.abort(); } catch {}
  }

  function listen() {
    if (!active) return;
    clearTimeout(renewal);clearTimeout(watchdog);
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
    if(useBias && env.SpeechRecognitionPhrase && 'phrases' in session){try{session.phrases=['Treffer','Daneben'].map(word=>new env.SpeechRecognitionPhrase(word,10));}catch{}}
    let audioEnded=false;
    function recoverAfter(ms){clearTimeout(recovery);recovery=setTimeout(()=>{if(!current())return;recognition=null;try{session.abort();}catch{}listen();},ms);}
    let speechEndedAt=null;
    let lastResultAt=now();
    let blockedSince=null;
    function recycle(reason){if(!current())return;clearTimeout(renewal);clearTimeout(watchdog);clearTimeout(recovery);onDiagnostic?.({type:'restart',ms:now(),reason});onStatus('Mikrofon verbindet sich erneut …');recognition=null;try{session.abort();}catch{}restart=setTimeout(listen,100);}
    function armWatchdog(){clearTimeout(watchdog);watchdog=setTimeout(()=>recycle('no-results'),8000);}
    let accepted=0;
    function renewWhenQuiet(){clearTimeout(renewal);if(accepted<20&&blockedSince===null)return;renewal=setTimeout(()=>{if(!current())return;if(now()-lastResultAt<900){renewWhenQuiet();return;}recycle('quiet-renewal');},1000);}

    
    session.onspeechstart=()=>{speechEndedAt=null;};
    session.onspeechend=()=>{speechEndedAt=now();};
    session.onaudiostart = () => {
      if (!current()) return;
      audioEnded=false;
      armWatchdog();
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
      lastResultAt=now();armWatchdog();
      if(audioEnded)recoverAfter(1200);
      renewWhenQuiet();
      // Retain booked interim positions until finalization, even if an interim result disappears.
      for (let index = resultIndex; index < results.length; index++) {
        if(!current())break;
        if(index<=finalizedThrough)continue;
        const result=results[index];
        onDiagnostic?.({ms:now(),index,final:result.isFinal,transcripts:Array.from(result).map(a=>a.transcript)});
        const booked=handled.get(index)||[];
        const negative=/(?:\bnicht\b|\bkein\w*\b)/i;
        const parse=raw=>negative.test(raw)?[]:parseCommands(raw);
        let commands=parse(result[0].transcript);
        // Unknown interior words retain their positions. Never shift a booked miss
        // into a new shot merely because an earlier word was corrected.
        if(result.isFinal && !negative.test(result[0].transcript)){
          const alternatives=Array.from(result).slice(1).map(a=>parse(a.transcript));
          if(alternatives.length>=2 && alternatives.every(a=>a.length&&a.every(z=>z!==null)&&a.join(',')===alternatives[0].join(',')) &&
             booked.every((z,i)=>z===null||alternatives[0][i]===z))commands=alternatives[0];
        }
        // Commit only a contiguous, understood prefix. A conflicting revision
        // cannot create a duplicate; an unresolved gap is reported at finalization.
        let conflict=false;
        for(let i=0;i<booked.length;i++){
          if(i<commands.length&&commands[i]!==null&&commands[i]!==booked[i])conflict=true;
        }
        if(conflict){
          if(blockedSince===null){blockedSince=now();onDiagnostic?.({type:'conflict',ms:now(),index,booked:booked.slice(),commands});}
          if(now()-blockedSince>=900){recycle('persistent-revision');return;}
          renewWhenQuiet();
        }else{
          blockedSince=null;
          for(let i=booked.length;i<commands.length&&current();i++){
            const zone=commands[i];
            if(zone===null)break;
            if(!onShot(zone)){booked.push(zone);continue;}
            booked.push(zone);
            accepted++;renewWhenQuiet();
            failures=0;
            onStatus((zone===7?'✓ Treffer gebucht':'✕ Daneben gebucht')+(speechEndedAt===null?' · direkt':' · '+Math.max(0,Math.round(now()-speechEndedAt))+' ms nach Sprachende'));
          }
          handled.set(index,booked);
        }
        if(result.isFinal&&(conflict||commands.slice(booked.length).includes(null))){
          onStatus('Sprachfolge unklar – Spielstand prüfen.');
          onDiagnostic?.({type:'uncertain',ms:now(),index,booked:booked.slice(),commands});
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
      clearTimeout(renewal);clearTimeout(watchdog);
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
