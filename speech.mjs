export function shotCommand(transcript) {
  const words = transcript.toLocaleLowerCase('de-DE')
    .replace(/[^a-zäöüß\s]/g,' ').replace(/\s+/g,' ').trim();
  if (/^treffer$/.test(words)) return 7;
  if (/^daneben$/.test(words)) return 4;
  return null;
}

export function createSpeechInput({onStatus,onToggle,onShot}, env = globalThis) {
  const Recognition = env.SpeechRecognition || env.webkitSpeechRecognition;
  let active = false;
  let recognition, restart, recovery;
  let failures = 0;
  let lastShot;
  let localReady=false;
  if(Recognition?.available) { try { Promise.resolve(Recognition.available({langs:['de-DE'],processLocally:true})).then(v=>{localReady=v==='available';}).catch(()=>{}); } catch {} }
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
    const session = new Recognition();
    recognition = session;
    session.lang = 'de-DE';
    if(localReady && 'processLocally' in session) session.processLocally=true;
    session.continuous = true;
    session.interimResults = true;
    session.maxAlternatives = 1;
    const current = () => active && recognition === session;
    const handled = new Set();
    let noSpeech = false;
    let speechEndedAt=null;
    session.onspeechstart=()=>{speechEndedAt=null;};
    session.onspeechend=()=>{speechEndedAt=now();};
    session.onaudiostart = () => {
      if (!current()) return;
      clearTimeout(recovery);
      onStatus(session.processLocally?'Mikrofon bereit · lokal':'Mikrofon bereit');
    };
    session.onaudioend = () => {
      if (!current()) return;
      clearTimeout(recovery);
      recovery = setTimeout(() => {
        if (!current()) return;
        recognition = null;
        try { session.abort(); } catch {}
        listen();
      },2000);
    };
    session.onresult = ({resultIndex,results}) => {
      if (!current()) return;
      for (let index = resultIndex; index < results.length; index++) {
        if (handled.has(index)) continue;
        const result = results[index];
        const zone = shotCommand(result[0].transcript);
        if (zone === null) {
          if (result.isFinal) onStatus('Sag Treffer oder Daneben.');
          continue;
        }
        failures = 0;
        const time = now();
        if (lastShot?.session !== session && lastShot?.zone === zone && time - lastShot.time < 250) {
          handled.add(index);
          onStatus(zone === 7 ? 'Treffer bereits gebucht' : 'Daneben bereits gebucht');
        } else if (onShot(zone)) {
          handled.add(index);
          lastShot = {zone,time,session};
          onStatus((zone === 7 ? '✓ Treffer gebucht' : '✕ Daneben gebucht')+(speechEndedAt===null?' · direkt':' · '+Math.max(0,Math.round(time-speechEndedAt))+' ms nach Sprachende'));
        }
      }
    };
    session.onerror = ({error}) => {
      if (!current()) return;
      if(session.processLocally && ['language-not-supported','network','service-not-allowed'].includes(error)){localReady=false;return;}
      if (error === 'no-speech') noSpeech = true;
      else if (error === 'network' && ++failures < 3) onStatus('Mikrofon verbindet sich erneut …');
      else if (error !== 'aborted') stop(
        error === 'not-allowed' || error === 'service-not-allowed'
          ? 'Bitte erlaube den Mikrofonzugriff.'
          : 'Spracherkennung unterbrochen. Mikrofon erneut starten.'
      );
    };
    session.onend = () => {
      if (!current()) return;
      clearTimeout(recovery);
      recognition = null;
      restart = setTimeout(listen,failures ? 500 : noSpeech ? 150 : 0);
    };
    try { session.start(); } catch { stop('Mikrofon konnte nicht gestartet werden.'); }
  }

  env.document?.addEventListener('visibilitychange',() => {
    if (env.document.hidden && active) stop();
  });
  return {
    get active() { return active; },
    stop,
    clearRepeatGuard() { lastShot = null; },
    toggle() {
      if (active) return stop();
      if (!Recognition) return onStatus('Dieses Gerät bietet keine Spracherkennung im Browser.');
      active = true;
      failures = 0;
      lastShot = null;
      onToggle(true);
      onStatus('Mikrofon startet …');
      listen();
    }
  };
}
