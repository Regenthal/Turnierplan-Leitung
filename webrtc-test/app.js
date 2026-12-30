'use strict';
const $ = id=>document.getElementById(id);
const RTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
const PREFIX='TSW2', PART_PREFIX='TSWQ2', MAX_CODE=65000, CHUNK=320, STORE_KEY='turnierstudio-webrtc-test-03:'+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'')+'/', MAX_ROWS=2000;
const links=new Map();
const state={slot:1,known:[1],qrCycle:null,role:null,pc:null,dc:null,session:null,stage:'start',outgoing:null,parts:[],partIndex:0,incoming:null,rows:new Map(),sequence:0,log:[],candidateKinds:{},duplicates:0,sendCount:0,connectedOnce:false,pings:new Map(),scannerGeneration:0,stream:null,scanTimer:null,busy:false,run:null,storeBlocked:false,storageOK:false,keepAwake:false,wake:null,wakeBusy:false,wakeRetryAt:0,generation:0,lastSeen:0,lastProbe:0,awaitingResume:false,healthy:false};
function id(){return Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('')}
function log(msg){state.log.push(new Date().toLocaleTimeString('de-DE')+' · '+msg);if(state.log.length>150)state.log.shift();$('eventLog').textContent=state.log.join('\n')}
function notice(msg,ok=false){$('pairMessage').textContent=msg;$('pairMessage').classList.toggle('ok',ok);$('pairMessage').hidden=false}
function textStatus(msg){$('statusText').textContent=msg}
function openChannel(){return state.dc?.readyState==='open'}
function transportReady(link=state){return !!(link.dc?.readyState==='open'&&link.pc&&!['failed','disconnected','closed'].includes(link.pc.iceConnectionState)&&!['failed','disconnected','closed'].includes(link.pc.connectionState))}
function resultNotice(msg,ok=true){const el=$('resultNotice');el.textContent=msg;el.classList.toggle('ok',ok);el.hidden=false}
function storageStatus(ok,msg){state.storageOK=ok;for(const k of ['storageStatus','storageStart'])$(k).textContent=msg;}
function snapshot(){return {v:2,slot:state.slot,known:state.known,role:state.role,run:state.run,rows:[...state.rows.values()],sequence:state.sequence,duplicates:state.duplicates,keepAwake:state.keepAwake};}
function persist(){if(state.storeBlocked){storageStatus(false,'Gespeicherte Testdaten konnten nicht gelesen werden. Bitte erst sichern oder bewusst einen neuen Test beginnen.');return false}try{localStorage.setItem(STORE_KEY,JSON.stringify(snapshot()));storageStatus(true,'Testdaten lokal gespeichert.');return true}catch{storageStatus(false,'Lokales Speichern fehlgeschlagen. Keine neue Meldung wird ohne Sicherung bestätigt.');return false}}
function restore(){try{const raw=localStorage.getItem(STORE_KEY);if(!raw){localStorage.setItem(STORE_KEY+':probe','1');localStorage.removeItem(STORE_KEY+':probe');storageStatus(true,'Lokaler Datenspeicher verfügbar.');return false}const d=JSON.parse(raw);if(d.v!==2||!['lead','field'].includes(d.role)||!(d.run===null||/^[a-f0-9]{16}$/.test(d.run))||!Array.isArray(d.rows)||d.rows.length>MAX_ROWS||!d.rows.every(validResult)||(!d.run&&d.rows.length))throw Error('invalid');const rows=new Map(d.rows.map(r=>[r.id,{slot:r.slot,id:r.id,match:r.match,a:r.a,b:r.b,sent:!!r.sent,ack:!!r.ack,ackSent:!!r.ackSent}]));if(rows.size!==d.rows.length)throw Error('duplicate');state.slot=d.slot;state.known=d.known;if(!validSlot(d.slot)||!Array.isArray(d.known)||!d.known.every(validSlot)||!d.known.includes(d.slot))throw Error('slot');state.role=d.role;state.run=d.run;state.rows=rows;state.sequence=Math.max(0,...d.rows.map(r=>r.match),Number.isInteger(d.sequence)&&d.sequence<=99999?d.sequence:0);state.duplicates=Number.isSafeInteger(d.duplicates)&&d.duplicates>=0?d.duplicates:0;state.keepAwake=!!d.keepAwake;storageStatus(true,'Gespeicherte Testdaten wiederhergestellt.');return true}catch{state.storeBlocked=true;storageStatus(false,'Lokale Testdaten nicht verfügbar oder beschädigt. Bitte nicht weiterarbeiten, bevor der Speicher geprüft wurde.');return false}}
async function updateWake(){if(!state.keepAwake||document.hidden){if(state.wake){const w=state.wake;state.wake=null;try{await w.release()}catch{}}$('wakeStatus').textContent=state.keepAwake?'Wird beim Öffnen erneut angefordert.':'Aus';return}if(state.wake&&!state.wake.released)return;if(state.wakeBusy||Date.now()<state.wakeRetryAt)return;if(!navigator.wakeLock?.request){$('wakeStatus').textContent='Auf diesem Browser nicht verfügbar.';return}state.wakeBusy=true;state.wakeRetryAt=Date.now()+30000;try{const w=await navigator.wakeLock.request('screen');if(!state.keepAwake||document.hidden){await w.release();return}state.wake=w;$('wakeStatus').textContent='Aktiv';w.addEventListener('release',()=>{if(state.wake===w){state.wake=null;state.wakeRetryAt=0;$('wakeStatus').textContent='Bildschirmschutz freigegeben.'}})}catch{$('wakeStatus').textContent='Nicht aktiviert (Browser-/Geräteeinstellung).'}finally{state.wakeBusy=false}}
function markMessage(link){link.probed=false;if(link!==state){link.lastSeen=Date.now();link.healthy=true;renderFields();return}state.lastSeen=Date.now();const recovering=state.awaitingResume||!state.healthy;state.awaitingResume=false;state.healthy=true;if(recovering){log('Gegenstelle wieder erreichbar.');updateConnection();queueMicrotask(flush)}}
function checkLink(force=false){for(const link of links.values())probeOther(link,force);if(!state.pc){renderFields();return}repairChannel(state);if(!transportReady()){state.healthy=false;state.awaitingResume=state.connectedOnce;updateConnection();return}if(force||Date.now()-state.lastSeen>12000){state.awaitingResume=true;state.healthy=false}if(force||Date.now()-state.lastProbe>=4500){state.lastProbe=Date.now();safeSend({v:2,kind:'ping',session:state.session,id:'auto-'+id()})}updateConnection();if(!state.awaitingResume)flush();readStats();}
function to64(bytes){let s='';for(let i=0;i<bytes.length;i+=4096)s+=String.fromCharCode(...bytes.subarray(i,i+4096));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'')}
function from64(s){if(!/^[A-Za-z0-9_-]+$/.test(s)||s.length>MAX_CODE)throw Error('Ungültiger Kopplungscode.');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))}
async function gzip(bytes,mode){const Klass=mode==='c'?window.CompressionStream:window.DecompressionStream;if(!Klass)throw Error('Komprimierung auf diesem Browser nicht verfügbar. Bitte den unkomprimierten Datei-Code verwenden.');const stream=new Blob([bytes]).stream().pipeThrough(new Klass('gzip'));return new Uint8Array(await new Response(stream).arrayBuffer())}
async function encodePacket(packet,compress=true){let bytes=new TextEncoder().encode(JSON.stringify(packet));let type='r';if(compress&&window.CompressionStream&&window.DecompressionStream){try{let packed=await gzip(bytes,'c');if(packed.length<bytes.length){bytes=packed;type='g'}}catch{}}return PREFIX+':'+type+':'+to64(bytes)}
async function decodePacket(code){code=String(code).trim();if(code.length>MAX_CODE)throw Error('Kopplungscode zu groß.');let m=code.match(/^TSW2:([rg]):([A-Za-z0-9_-]+)$/);if(!m)throw Error('Kein Direktverbindungs-Code. Bitte den Test-Code verwenden.');let bytes=from64(m[2]);if(m[1]==='g')bytes=await gzip(bytes,'d');if(bytes.length>80000)throw Error('Kopplungsdaten zu groß.');let p;try{p=JSON.parse(new TextDecoder().decode(bytes))}catch{throw Error('Code beschädigt.')}if(p?.v!==2||!(/^[a-f0-9]{16}$/).test(p.run)||!['offer','answer'].includes(p.kind)||!(/^[a-f0-9]{16}$/).test(p.session)||typeof p.sdp!=='string'||p.sdp.length>60000||!/^v=0\r?\n/.test(p.sdp)||!p.sdp.includes('m=application'))throw Error('Ungültige Kopplungsdaten.');return p}
function splitCode(code,session,kind){let n=Math.ceil(code.length/CHUNK),out=[];if(n>100)throw Error('Kopplungscode zu groß für QR; versuche die Datei.');for(let i=0;i<n;i++)out.push([PART_PREFIX,session,kind==='offer'?'O':'A',i+1,n,code.slice(i*CHUNK,(i+1)*CHUNK)].join(':'));return out}
function readPart(str,collection){
 let m=String(str).trim().match(/^TSWQ2:([a-f0-9]{16}):([OA]):(\d{1,3}):(\d{1,3}):([A-Za-z0-9_:\-]+)$/);
 if(!m)throw Error('Kein Kopplungs-QR dieses Tests.');
 let [,session,kind,i,n,segment]=m;i=Number(i);n=Number(n);
 if(n<1||n>100||i<1||i>n||segment.length>CHUNK)throw Error('QR-Teil ungültig.');
 if(collection&&(collection.session!==session||collection.kind!==kind||collection.n!==n))throw Error('Dieser QR-Teil gehört zu einer anderen Kopplung.');
 let c=collection||{session,kind,n,parts:new Map()},duplicate=c.parts.has(i);if(c.parts.has(i)&&c.parts.get(i)!==segment)throw Error('QR-Teile widersprechen sich. Bitte neu starten.');
 c.parts.set(i,segment);
 return {collection:c,complete:c.parts.size===n?Array.from({length:n},(_,j)=>c.parts.get(j+1)).join(''):null,count:c.parts.size,n,session,kind,index:i,duplicate};
}
function drawQR(code){let qr=new window.QRCode(-1,0);qr.addData(code);qr.make();let n=qr.getModuleCount(),cell=5,canvas=$('qr');canvas.width=canvas.height=(n+8)*cell;let ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))ctx.fillRect((c+4)*cell,(r+4)*cell,cell,cell)}
function stopQrCycle(){clearInterval(state.qrCycle);state.qrCycle=null}
function syncQrCycle(){stopQrCycle();if(!$('qrAuto').checked||state.parts.length<2||$('pairing').hidden||document.hidden)return;state.qrCycle=setInterval(()=>{if($('pairing').hidden||document.hidden){stopQrCycle();return}state.partIndex=(state.partIndex+1)%state.parts.length;showQR()},3000)}
function showQR(){if(!state.parts.length)return;drawQR(state.parts[state.partIndex]);$('qrCount').textContent='QR '+(state.partIndex+1)+' / '+state.parts.length;$('prev').disabled=state.partIndex===0;$('next').disabled=state.partIndex===state.parts.length-1}
async function showOutgoing(kind,desc){const packet={v:2,slot:state.slot,kind,run:state.run,session:state.session,sdp:desc.sdp};let code=await encodePacket(packet);if(state.session!==packet.session||state.run!==packet.run)return;state.outgoing={packet,code};state.partIndex=0;$('outgoingTitle').textContent=kind==='offer'?'Einladung für Feld '+state.slot:'Antwort von Feld '+state.slot;$('outgoing').hidden=false;try{state.parts=splitCode(code,state.session,kind);showQR();$('qrBox').hidden=false;$('qrNavigation').hidden=state.parts.length<2;$('qrAutoRow').hidden=state.parts.length<2;syncQrCycle()}catch{$('qrBox').hidden=true;$('qrNavigation').hidden=true;$('qrAutoRow').hidden=true;stopQrCycle();notice('QR-Code nicht verfügbar. Bitte Kopplungsdatei verwenden.')}log(kind==='offer'?'Einladung erstellt.':'Antwort erstellt.');}
function updateMetrics(){
  renderFields();
  let rows=[...state.rows.values()];$('sent').textContent=state.role==='field'?rows.filter(r=>r.sent).length:0;$('received').textContent=state.role==='lead'?rows.length:0;$('confirmed').textContent=state.role==='field'?rows.filter(r=>r.ack).length:rows.filter(r=>r.ackSent).length;$('pending').textContent=state.role==='field'?rows.filter(r=>!r.ack).length:rows.filter(r=>!r.ackSent).length;
  $('results').replaceChildren();if(!rows.length){let tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=3;td.textContent='Noch keine Test-Ergebnisse';tr.append(td);$('results').append(tr)}
  for(let r of rows.slice(-40).reverse()){let tr=document.createElement('tr'),status=state.role==='field'?(r.ack?'Empfang bestätigt':r.sent?'Bestätigung offen':'Wartet auf Verbindung'):(r.ackSent?'Empfang bestätigt':'Empfangen');for(let [i,val] of ['F'+r.slot+' · '+r.match,r.a+' : '+r.b,status].entries()){let td=document.createElement('td');td.textContent=val;if(i===2)td.className=(r.ack||r.ackSent)?'oktext':'waittext';tr.append(td)}$('results').append(tr)}
  $('resend').disabled=state.role!=='field'||!rows.length||!transportReady();$('ping').disabled=!transportReady();$('sendResult').disabled=$('sendFive').disabled=state.role!=='field'||!state.run||state.storeBlocked;$('dupStatus').textContent=state.role==='lead'?'Doppelte Meldungen erkannt: '+state.duplicates:'';$('sessionStatus').textContent=state.run?'Test '+state.run.slice(0,6).toUpperCase()+' · '+rows.length+' gespeicherte Ergebnisse':'Noch keinem Test zugeordnet.';
}
function updateConnection(){
 renderFields();
 let pc=state.pc,ice=pc?.iceConnectionState||'–',conn=pc?.connectionState||ice,ready=transportReady(),badge=$('state');$('iceState').textContent=conn+' / ICE: '+ice;
 let kinds=Object.entries(state.candidateKinds).map(([k,n])=>n+' '+k);$('candidateCount').textContent=kinds.length?kinds.join(', '):'0 (bisher)';
 const hard=['failed','closed'].includes(conn)||['failed','closed'].includes(ice)||state.dc?.readyState==='closed';
 if(ready&&!state.awaitingResume){badge.textContent='Direkt verbunden';badge.className='badge good';textStatus(state.role==='lead'?'Empfang aktiv. Test-Ergebnisse werden gespeichert und bestätigt.':'Verbindung steht. Test-Ergebnisse können jetzt gesendet werden.');}
 else if(state.connectedOnce||state.stage==='connected'){badge.textContent=hard?'Verbindung fehlgeschlagen':'Warte auf Wiederverbindung';badge.className=hard?'badge bad':'badge warn';textStatus(hard?'Der Datenkanal ist ausgefallen. Ergebnisse bleiben gespeichert. Falls keine Erholung: auf beiden Geräten neu koppeln.':'Verbindung wird überprüft. Ausstehende Meldungen bleiben gespeichert und werden bei Wiederverbindung gesendet.');}
 else if(hard){badge.textContent='Verbindung fehlgeschlagen';badge.className='badge bad';textStatus('Keine Direktverbindung. Beide Geräte im selben WLAN? Auf beiden Geräten neu koppeln.');}
 else if(state.stage==='connecting'){badge.textContent='Verbindung wird aufgebaut';badge.className='badge warn';textStatus('Warte auf direkten Datenkanal. Wenn dies länger als 30 Sekunden dauert, WLAN prüfen.');}
 else {badge.textContent=state.stage==='waiting-offer'?'Einladung erwartet':'Kopplung läuft';badge.className='badge';}
 updateMetrics();
}
function safeSend(obj,link=state){if(!transportReady(link))return false;try{link.dc.send(JSON.stringify(obj));return true}catch{log('Senden momentan nicht möglich.');return false}}
function sendRow(r){if(!transportReady())return false;if(!state.storageOK&&!persist())return false;const wasSent=r.sent;r.sent=true;if(!persist()){r.sent=wasSent;return false}if(safeSend({v:2,kind:'result',session:state.session,id:r.id,match:r.match,a:r.a,b:r.b})){Object.defineProperty(r,'lastAttempt',{value:Date.now(),configurable:true});state.sendCount++;updateMetrics();return true}r.sent=wasSent;persist();return false}
function flush(){
 if(state.role!=='field'||!transportReady()||state.awaitingResume)return;
 let budget=24;
 for(const r of state.rows.values()){
  if(r.ack||Date.now()-(r.lastAttempt||0)<3000)continue;
  if(!sendRow(r)||--budget===0)break
 }
}
function validResult(m){return typeof m.id==='string'&&/^[a-f0-9]{16}$/.test(m.id)&&Number.isInteger(m.match)&&m.match>=1&&m.match<=99999&&[m.a,m.b].every(v=>Number.isInteger(v)&&v>=0&&v<=999)}
function processMessage(raw,link=state){
 if(typeof raw!=='string'||raw.length>4096)return;
 let m;try{m=JSON.parse(raw)}catch{return}if(m?.v!==2||m.session!==link.session)return;
 if(m.kind==='result'&&state.role==='lead'&&validResult(m)){
  markMessage(link);let previous=state.rows.get(m.id);if(previous&&(previous.slot!==link.slot||previous.a!==m.a||previous.b!==m.b||previous.match!==m.match)){log('Abweichende Wiederholung abgelehnt.');resultNotice('Widersprüchliche Wiederholung abgelehnt.',false);return}
  if(!previous){if(state.rows.size>=MAX_ROWS){resultNotice('Testlimit erreicht. Keine weitere Meldung übernommen.',false);return}state.rows.set(m.id,{slot:link.slot,id:m.id,match:m.match,a:m.a,b:m.b});if(!persist()){state.rows.delete(m.id);updateMetrics();resultNotice('Ergebnis nicht bestätigt: lokaler Speicher nicht verfügbar.',false);return}log('Feld '+link.slot+' · Spiel '+m.match+' empfangen.');}
  else{state.duplicates++;if(!persist())return;log('Duplikat Spiel '+m.match+' erkannt.');resultNotice('Spiel '+m.match+' bereits vorhanden – nicht doppelt übernommen.');}
  let r=state.rows.get(m.id);if(safeSend({v:2,kind:'ack',session:link.session,id:m.id},link)){r.ackSent=true;persist();log('Empfang Spiel '+m.match+' bestätigt.')}updateMetrics();
 }else if(m.kind==='ack'&&state.role==='field'){let r=state.rows.get(m.id);if(r&&r.sent){markMessage(link);if(!r.ack){r.ack=true;if(!persist()){r.ack=false;resultNotice('Bestätigung konnte nicht lokal gespeichert werden.',false);return}log('Bestätigung Spiel '+r.match+' empfangen.');}else{resultNotice('Empfang für Spiel '+r.match+' erneut bestätigt.');}updateMetrics()}}
 else if(m.kind==='ping'&&typeof m.id==='string'&&m.id.length<=32){markMessage(link);safeSend({v:2,kind:'pong',session:link.session,id:m.id},link)}
 else if(m.kind==='pong'&&typeof m.id==='string'){markMessage(link);if(link===state&&state.pings.has(m.id)){$('pingResult').textContent='Antwort nach '+Math.round(performance.now()-state.pings.get(m.id))+' ms.';log('Ping erfolgreich.');state.pings.delete(m.id)}}
}
function hookChannel(dc,pc){
 if(state.pc!==pc)return;state.dc=dc;
 dc.onopen=()=>{if(state.pc!==pc||state.dc!==dc)return;state.connectedOnce=true;state.stage='connected';state.lastSeen=Date.now();state.lastProbe=0;state.awaitingResume=false;state.healthy=true;state.probed=false;for(const r of state.rows.values())delete r.lastAttempt;$('resultNotice').hidden=true;stopQrCycle();$('pairing').hidden=true;$('tests').hidden=false;log('Feld '+state.slot+' · Datenkanal geöffnet.');$('status').scrollIntoView?.({block:'start'});updateConnection();flush();readStats()};
 dc.onclose=()=>{if(state.pc!==pc||state.dc!==dc)return;state.healthy=false;state.awaitingResume=true;log('Datenkanal geschlossen.');updateConnection()};
 dc.onerror=()=>{if(state.pc!==pc||state.dc!==dc)return;state.healthy=false;state.awaitingResume=true;log('Datenkanal-Fehler.');updateConnection()};
 dc.onmessage=e=>{if(state.pc===pc&&state.dc===dc)processMessage(e.data)};
 if(dc.readyState==='open')dc.onopen();
}
function newPeer(){
 if(!RTC)throw Error('WebRTC wird von diesem Browser nicht unterstützt.');
 const pc=new RTC({iceServers:[],iceTransportPolicy:'all',bundlePolicy:'max-bundle'});state.pc=pc;state.candidateKinds={};
 pc.onicecandidate=e=>{if(state.pc!==pc)return;if(e.candidate){let kind=e.candidate.type||e.candidate.candidate.match(/ typ (\w+)/)?.[1]||'unbekannt';state.candidateKinds[kind]=(state.candidateKinds[kind]||0)+1;updateConnection()}};
 pc.oniceconnectionstatechange=pc.onconnectionstatechange=()=>{if(state.pc!==pc)return;log('Verbindung: '+(pc.connectionState||'–')+' / ICE: '+pc.iceConnectionState);if(state.connectedOnce)checkLink(true);else updateConnection()};
 pc.ondatachannel=e=>{if(state.pc===pc){if(state.role==='lead'||e.channel.label!=='turnierstudio-test'){e.channel.close();return}hookChannel(e.channel,pc)}};
 return pc;
}
async function gathered(pc){
 if(pc.iceGatheringState!=='complete'){
  const completed=await new Promise(resolve=>{let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);resolve(ok)},changed=()=>{if(pc.iceGatheringState==='complete')finish(true)},timer=setTimeout(()=>finish(false),12000);pc.addEventListener('icegatheringstatechange',changed);changed()});
  if(!completed)log('ICE-Sammlung noch nicht vollständig (12 s). Vorhandene Kandidaten werden verwendet.');
 }
 if(state.pc!==pc)throw Error('Kopplung abgebrochen.');const d=pc.localDescription;if(!d?.sdp)throw Error('Keine lokale Beschreibung verfügbar.');if(!d.sdp.includes('a=candidate:'))log('Keine lokalen ICE-Kandidaten in der Kopplungsbeschreibung. Direktverbindung möglicherweise blockiert. Kamera-Freigabe bzw. WLAN prüfen.');
 return d;
}
function setupUI(role){
 state.role=role;$('roles').hidden=true;$('status').hidden=false;$('pairing').hidden=false;$('roleTitle').textContent=role==='lead'?'Leitung · Feld '+state.slot:state.run||state.session?'Spielfeld '+state.slot:'Spielfeld';$('pairInstruction').textContent=role==='lead'?'Zeige die Einladung dem Spielfeld. Scanne danach dessen Antwort oder öffne die Antwortdatei.':'Scanne die Einladung der Leitung oder öffne die Einladungsdatei. Zeige anschließend deine Antwort der Leitung.';
 $('incomingTitle').textContent=role==='lead'?'Antwort vom Spielfeld einlesen':'Einladung der Leitung einlesen';$('incoming').hidden=role==='lead';$('tests').hidden=false;$('sendPanel').hidden=role!=='field';$('receivePanel').hidden=role!=='lead';$('keepAwake').checked=state.keepAwake;updateMetrics();
}
function detachPeer(){stopQrCycle();stopScanner();let pc=state.pc;state.pc=null;state.dc=null;state.generation++;state.connectedOnce=false;state.healthy=false;state.awaitingResume=false;state.lastSeen=0;state.lastProbe=0;state.repairAt=0;state.probed=false;state.pings.clear();state.session=null;state.incoming=null;state.outgoing=null;state.parts=[];state.partIndex=0;state.candidateKinds={};state.busy=false;if(pc)try{pc.close()}catch{}$('outgoing').hidden=true;$('pairMessage').hidden=true;$('partsStatus').textContent='';$('scanInfo').textContent='';$('transport').textContent='–';$('pingResult').textContent='';}
async function beginPair(){
 if(!state.role)return;if(!RTC){$('rtcSupport').textContent='Nicht verfügbar';resultNotice('Dieser Browser unterstützt keine WebRTC-Direktverbindung.',false);return}
 detachPeer();let generation=state.generation;state.stage='start';$('resultNotice').hidden=true;$('code').value='';setupUI(state.role);updateConnection();
 if(state.role==='lead'&&!state.run){state.run=id();}if(!persist()){resultNotice('Lokale Sicherung nicht verfügbar. Kopplung gestoppt.',false);return}updateMetrics();
 try{if(state.role==='lead'){state.stage='gathering';state.busy=true;state.session=id();textStatus('Einladung wird erstellt …');let pc=newPeer();hookChannel(pc.createDataChannel('turnierstudio-test',{ordered:true}),pc);await pc.setLocalDescription(await pc.createOffer());let desc=await gathered(pc);if(state.generation!==generation)return;await showOutgoing('offer',desc);if(state.generation!==generation)return;state.stage='waiting-answer';$('incoming').hidden=false;textStatus('Einladung bereit. Warte auf die Antwort des Spielfelds.');updateConnection()}
 else{state.stage='waiting-offer';textStatus('Warte auf die Einladung der Leitung.');updateConnection();}
 }catch(e){if(state.generation===generation){notice('Kopplung nicht möglich: '+(e.message||e));log('Kopplungsfehler: '+(e.name||'Fehler'))}}finally{if(state.generation===generation)state.busy=false}
}
async function startRole(role){if(state.role)return;if(state.storeBlocked){alert('Lokalen Speicher prüfen oder bewusst einen neuen Test beginnen.');return}state.role=role;await beginPair()}
async function consume(code){
 let packet=await decodePacket(code);if(!validSlot(packet.slot))throw Error('Bitte auf beiden Geräten Version 0.3 öffnen.');
 if(state.role==='field'&&state.stage==='waiting-offer'&&packet.kind==='offer'){
   if(state.run&&state.run!==packet.run)throw Error('Einladung gehört zu einem anderen Test. Für diesen zuerst auf beiden Geräten bewusst einen neuen Test beginnen.');
   if(state.run&&state.slot!==packet.slot)throw Error('Dieses Gerät gehört zu Feld '+state.slot+'. Bitte dort „Neu koppeln“ wählen.');
   state.slot=packet.slot;state.known=[packet.slot];setupUI('field');let oldRun=state.run;state.run=packet.run;$('roleTitle').textContent='Spielfeld '+state.slot;if(!persist()){state.run=oldRun;throw Error('Lokaler Speicher nicht verfügbar. Kopplung nicht übernommen.')}state.stage='gathering';state.session=packet.session;state.incoming=null;state.busy=true;let generation=state.generation;
   try{let pc=newPeer();textStatus('Einladung gelesen. Antwort wird erstellt …');await pc.setRemoteDescription({type:'offer',sdp:packet.sdp});await pc.setLocalDescription(await pc.createAnswer());let desc=await gathered(pc);if(state.generation!==generation)return;await showOutgoing('answer',desc);if(state.generation!==generation)return;if(!openChannel())state.stage='connecting';$('incoming').hidden=true;notice('Antwort bereit. Die Leitung muss sie noch einlesen.',true);updateConnection()}
   catch(e){if(state.generation===generation){detachPeer();state.stage='waiting-offer';$('incoming').hidden=false;updateConnection();throw e}}finally{if(state.generation===generation)state.busy=false}
 }else if(state.role==='lead'&&state.stage==='waiting-answer'&&packet.kind==='answer'&&packet.slot===state.slot&&packet.session===state.session&&packet.run===state.run){
   let generation=state.generation;state.busy=true;try{state.stage='connecting';await state.pc.setRemoteDescription({type:'answer',sdp:packet.sdp});if(state.generation!==generation)return;$('incoming').hidden=true;notice('Antwort gelesen. Direktverbindung wird aufgebaut.',true);updateConnection()}catch(e){if(state.generation===generation){state.stage='waiting-answer';throw e}}finally{if(state.generation===generation)state.busy=false}
 }else throw Error('Code passt nicht zur Rolle oder zur aktuellen Kopplung. Bitte die passende Einladung bzw. Antwort verwenden.');
}
async function acceptText(value){
 if(state.busy) return false;let code=String(value).trim();
 if(code.startsWith(PART_PREFIX+':')){
  let part=readPart(code,state.incoming);if((state.role==='lead'&&(part.kind!=='A'||part.session!==state.session))||(state.role==='field'&&part.kind!=='O'))throw Error('QR ist für die andere Rolle oder für eine ältere Kopplung.');
  state.incoming=part.collection;let msg='Teil '+part.index+(part.duplicate?' bereits gelesen':' gelesen')+' · '+part.count+' / '+part.n;$('partsStatus').textContent=msg;$('scanInfo').textContent=msg+'. '+(part.complete?'Vollständig.':'Nächsten Teil zeigen.');$('scanInfo').classList.add('scan-ok');
  if(!part.complete)return false;code=part.complete;state.incoming=null;
 }
 stopScanner();await consume(code);return true;
}
async function tryAccept(value){try{return await acceptText(value)}catch(e){notice(e.message||'Kopplung fehlgeschlagen.');if($('scanner').open){$('scanInfo').classList.remove('scan-ok');$('scanInfo').textContent=e.message;}log('Kopplungsdaten nicht übernommen.');return false}}
function stopScanner(){state.scannerGeneration++;clearInterval(state.scanTimer);state.scanTimer=null;if(state.stream){state.stream.getTracks().forEach(t=>t.stop());state.stream=null}let video=$('video');video.srcObject=null;let d=$('scanner');if(d.open)d.close()}
async function scan(){
 if(!navigator.mediaDevices?.getUserMedia){notice('Kamera nicht verfügbar. Bitte die HTTPS-Adresse benutzen oder Kopplungsdatei öffnen.');return}
 stopScanner();let generation=state.scannerGeneration,dialog=$('scanner'),video=$('video');dialog.showModal();$('scanInfo').classList.remove('scan-ok');$('scanInfo').textContent='Kamera wird aktiviert …';
 try{let stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:1280}},audio:false});if(generation!==state.scannerGeneration){stream.getTracks().forEach(t=>t.stop());return}state.stream=stream;video.srcObject=stream;await video.play();if(generation!==state.scannerGeneration)return;$('scanInfo').textContent='QR-Code vollständig im Rahmen zeigen.';let detector=null;try{if(window.BarcodeDetector)detector=new BarcodeDetector({formats:['qr_code']})}catch{}
 let canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true}),busy=false,last='',lastAt=0;const scanFrame=async()=>{if(busy||generation!==state.scannerGeneration||!video.videoWidth)return;busy=true;try{let code=null;if(detector){try{let found=await detector.detect(video);code=found[0]?.rawValue}catch{}}if(generation!==state.scannerGeneration)return;if(!code){let w=video.videoWidth,h=video.videoHeight,side=Math.min(w,h),factor=Math.min(1,1150/side);canvas.width=canvas.height=Math.round(side*factor);ctx.drawImage(video,(w-side)/2,(h-side)/2,side,side,0,0,canvas.width,canvas.height);code=decodeQRImageV5(ctx.getImageData(0,0,canvas.width,canvas.height));if(!code&&w!==h){factor=Math.min(1,1200/Math.max(w,h));canvas.width=Math.round(w*factor);canvas.height=Math.round(h*factor);ctx.drawImage(video,0,0,canvas.width,canvas.height);code=decodeQRImageV5(ctx.getImageData(0,0,canvas.width,canvas.height))}}if(generation!==state.scannerGeneration)return;if(code&&(code!==last||Date.now()-lastAt>2500)){last=code;lastAt=Date.now();await tryAccept(code)}}catch{}finally{busy=false}};state.scanTimer=setInterval(scanFrame,270);scanFrame()
 }catch(e){if(generation===state.scannerGeneration){stopScanner();notice('Kamerazugriff nicht möglich: '+(e.name||'Fehler')+'. Bitte Datei oder Textcode nutzen.');log('Kamera nicht verfügbar.')}}
}
function downloadFile(filename,body,type='text/plain'){let blob=new Blob([body],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function filePayload(){if(!state.outgoing)throw Error('Noch keine Kopplungsdaten.');const {packet}=state.outgoing;const code=PREFIX+':r:'+to64(new TextEncoder().encode(JSON.stringify(packet)));return {name:'TS-Direkt-'+(packet.kind==='offer'?'Einladung':'Antwort')+'-'+packet.session.slice(0,6)+'.json',body:JSON.stringify({kind:'turnierstudio-webrtc-pairing',code})}}
async function copyText(s){try{await navigator.clipboard.writeText(s);return}catch{}let area=document.createElement('textarea');area.value=s;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();let ok=document.execCommand('copy');area.remove();if(!ok)throw Error('Kopieren nicht möglich. Bitte Datei verwenden.')}
function addResult(a,b){if(state.role!=='field'||!state.run)return;if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>999||b>999){resultNotice('Bitte zwei ganze Zahlen von 0 bis 999 eingeben.',false);return}if(state.rows.size>=MAX_ROWS||state.sequence>=99999){resultNotice('Testlimit erreicht.',false);return}const r={slot:state.slot,id:id(),match:++state.sequence,a,b,sent:false,ack:false};state.rows.set(r.id,r);if(!persist()){state.rows.delete(r.id);state.sequence--;resultNotice('Ergebnis nicht übernommen: lokaler Speicher fehlt.',false);updateMetrics();return}log('Spiel '+r.match+' lokal erfasst.');if(!state.awaitingResume&&transportReady())sendRow(r);else resultNotice('Spiel '+r.match+' gespeichert. Wird bei Verbindung gesendet.');updateMetrics()}
async function readStats(){let pc=state.pc;if(!pc?.getStats)return;try{let stats=await pc.getStats(),pair=null;for(let r of stats.values())if(r.type==='transport'&&r.selectedCandidatePairId)pair=stats.get(r.selectedCandidatePairId);if(!pair)for(let r of stats.values())if(r.type==='candidate-pair'&&r.state==='succeeded'&&(r.nominated||r.selected)){pair=r;break}if(state.pc!==pc)return;if(pair){let local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId);$('transport').textContent=[local?.protocol?.toUpperCase(),local?.candidateType&&remote?.candidateType?local.candidateType+' ↔ '+remote.candidateType:''].filter(Boolean).join(' · ')||'Direkter Datenkanal'}else if(openChannel())$('transport').textContent='Datenkanal offen (Details nicht verfügbar)'}catch{}}
function report(){return ['Feldübersicht '+state.known.map(n=>{const l=n===state.slot?state:links.get(n);return n+' '+(usable(l)?'verbunden':l?.pc?.connectionState||'getrennt')+' ('+[...state.rows.values()].filter(r=>r.slot===n).length+' Spiele)'}).join(', '),'Turnierstudio · WebRTC-Test 0.3','Rolle: '+(state.role||'–'),'Browser: '+navigator.userAgent,'Lokaler Offline-Speicher: '+$('offline').textContent,'Status: '+$('state').textContent,'Verbindung: '+$('iceState').textContent,'Kandidaten: '+$('candidateCount').textContent,'Transport: '+$('transport').textContent,'Gesendet: '+$('sent').textContent+' · Empfangen: '+$('received').textContent+' · Bestätigt: '+$('confirmed').textContent+' · Ausstehend: '+$('pending').textContent,'Lokale Datensicherung: '+(state.storageOK?'OK':'Fehler')+' · gespeicherte Ergebnisse: '+state.rows.size,'Duplikate: '+state.duplicates,'Keine SDP-Codes oder IP-Adressen im Protokoll.','',...state.log].join('\n')}
async function initOffline(){
 if(!('serviceWorker'in navigator)||!window.isSecureContext){$('offline').textContent='Offline-Speicher nicht verfügbar';return}
 try{let reg=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}),key='turnierstudio-webrtc-test-03:'+reg.scope,assets=['./index.html','./style.css?v=03','./app.js?v=03','./qr.js?v=03','./qr-reader.js?v=03','./logo.png','./manifest.webmanifest?v=03'];for(let i=0;i<80;i++){if(reg.active?.state==='activated'&&(await caches.keys()).includes(key)){let cache=await caches.open(key),cached=await Promise.all(assets.map(path=>cache.match(path)));if(cached.every(Boolean)){$('offline').textContent='Offline bereit';return}}await new Promise(r=>setTimeout(r,150))}$('offline').textContent='Offline-Speicher unvollständig – online erneut öffnen';}
 catch{$('offline').textContent='Offline-Speicher nicht verfügbar'}
}
async function prepareCamera(){let stream;try{$('prepareCamera').disabled=true;if(!navigator.mediaDevices?.getUserMedia)throw Error('Kamera nicht verfügbar');stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});$('cameraCheck').textContent='Kamerazugriff erlaubt. Kamera wieder ausgeschaltet.';log('Kamerafreigabe geprüft.')}catch{$('cameraCheck').textContent='Kamera nicht freigegeben. Kopplungsdatei oder Textcode nutzen.';log('Kamerafreigabe nicht verfügbar.')}finally{stream?.getTracks().forEach(t=>t.stop());$('prepareCamera').disabled=false}}
function bindUI(){
 $('addField').onclick=()=>chooseField(state.known.length+1);
 $('recover').onclick=()=>retry(state.slot);
 $('prepareCamera').onclick=prepareCamera;
 $('lead').onclick=()=>startRole('lead');$('field').onclick=()=>startRole('field');$('reset').onclick=()=>{if(confirm('Verbindung neu aufbauen? Alle gespeicherten Test-Ergebnisse bleiben erhalten. Bitte auf beiden Geräten neu koppeln.'))beginPair()};$('clearTest').onclick=()=>{if(confirm('Alle gespeicherten Testdaten dieses Gerätes löschen und einen neuen Test beginnen? Nur für einen bewusst neuen Test auf beiden Geräten verwenden.')){try{localStorage.removeItem(STORE_KEY)}catch{alert('Speicher konnte nicht gelöscht werden.');return}detachPeer();location.reload()}};$('keepAwake').onchange=()=>{state.keepAwake=$('keepAwake').checked;state.wakeRetryAt=0;persist();updateWake()};$('resetParts').onclick=()=>{state.incoming=null;$('partsStatus').textContent='QR-Teile zurückgesetzt.';$('scanInfo').textContent='Bitte Einladung bzw. Antwort erneut zeigen.'};
 $('qrAuto').onchange=syncQrCycle;$('prev').onclick=()=>{state.partIndex=Math.max(0,state.partIndex-1);showQR()};$('next').onclick=()=>{state.partIndex=Math.min(state.parts.length-1,state.partIndex+1);showQR()};
 $('scan').onclick=scan;$('closeScanner').onclick=stopScanner;$('scanner').addEventListener('cancel',e=>{e.preventDefault();stopScanner()});
 $('apply').onclick=()=>tryAccept($('code').value);$('file').onchange=async e=>{try{let f=e.target.files[0];if(!f)return;if(f.size>100000)throw Error('Keine passende Kopplungsdatei.');let raw=await f.text();let data;try{data=JSON.parse(raw)}catch{}if(data?.kind==='turnierstudio-webrtc-pairing')await tryAccept(data.code);else await tryAccept(raw)}catch(err){notice(err.message)}finally{e.target.value=''}};
 $('download').onclick=async()=>{try{let p=filePayload();downloadFile(p.name,p.body,'application/json')}catch(e){notice(e.message)}};
 $('share').onclick=async()=>{try{if(!state.outgoing)throw Error('Noch keine Kopplungsdaten.');let p=filePayload(),f=new File([p.body],p.name,{type:'application/json'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[f]}))){await navigator.share({files:[f],title:'Turnierstudio Direktverbindung'})}else{downloadFile(p.name,p.body,'application/json');notice('Direktes Teilen nicht verfügbar. Datei gespeichert; bitte aus Dateien teilen.',true)}}catch(e){if(e.name!=='AbortError')notice('Teilen nicht möglich. Bitte Datei speichern.')}};
 $('copy').onclick=async()=>{try{let p=filePayload();await copyText(JSON.parse(p.body).code);notice('Kopplungscode kopiert.',true)}catch(e){notice(e.message)}};
 $('sendResult').onclick=()=>addResult($('a').valueAsNumber,$('b').valueAsNumber);$('sendFive').onclick=()=>{for(let i=0;i<5;i++)addResult(15+i,10+i)};$('resend').onclick=()=>{let r=[...state.rows.values()].at(-1);if(r){if(sendRow(r))resultNotice('Spiel '+r.match+' erneut gesendet – warte auf Bestätigung.');else resultNotice('Erneutes Senden momentan nicht möglich.',false)}};
 $('ping').onclick=()=>{let n=id();state.pings.set(n,performance.now());if(safeSend({v:2,kind:'ping',session:state.session,id:n})){$('pingResult').textContent='Warte auf Antwort …';setTimeout(()=>{if(state.pings.delete(n))$('pingResult').textContent='Keine Antwort innerhalb von 5 Sekunden.'},5000)}else{state.pings.delete(n);$('pingResult').textContent='Nicht verbunden.'}};
 $('report').onclick=async()=>{try{await copyText(report());$('report').textContent='Protokoll kopiert';setTimeout(()=>$('report').textContent='Testprotokoll kopieren',1800)}catch(e){alert(e.message)}};
 $('reportFile').onclick=()=>downloadFile('TS-Direkt-Testprotokoll-'+(state.role||'start')+'.txt',report());
 document.addEventListener('visibilitychange',()=>{log(document.hidden?'Fenster im Hintergrund.':'Fenster wieder sichtbar.');syncQrCycle();if(!document.hidden)state.wakeRetryAt=0;updateWake();if(!document.hidden)checkLink(true)});
 window.addEventListener('pageshow',()=>{if(!document.hidden){state.wakeRetryAt=0;updateWake();checkLink(true)}});window.addEventListener('online',()=>{log('Browser meldet Netz verfügbar.');checkLink(true)});window.addEventListener('offline',()=>{log('Browser meldet Netz nicht verfügbar.');checkLink(true)});
 setInterval(()=>{if(!document.hidden){if(state.keepAwake&&!state.wake)updateWake();checkLink()}},1500);
 $('rtcSupport').textContent=RTC?'Verfügbar':'Nicht verfügbar';$('camSupport').textContent=window.isSecureContext&&navigator.mediaDevices?.getUserMedia?'HTTPS / Kamera-API verfügbar':'Kamera-API nicht verfügbar';initOffline();log('Test bereit.');if(restore()){setupUI(state.role);$('pairing').hidden=true;state.stage='restore';renderFields();resultNotice('Testdaten wiederhergestellt. Die alte Browser-Verbindung ist nach Aktualisierung nicht mehr verfügbar. Neu koppeln.');$('state').textContent='Neu koppeln erforderlich';$('state').className='badge warn';textStatus('Alle gespeicherten Testergebnisse bleiben erhalten. Auf beiden Geräten neu koppeln.');updateWake()}
}
function validSlot(n){return Number.isInteger(n)&&n>=1&&n<=9}
function hardFailure(l){
 return l.pc&&(['failed','closed'].includes(l.pc.connectionState)||['failed','closed'].includes(l.pc.iceConnectionState)||l.dc?.readyState==='closed')
}
function usable(l){return !!(l&&transportReady(l)&&l.healthy&&Date.now()-l.lastSeen<12000)}
function renderFields(){
 const lead=state.role==='lead';
 $('fieldList').hidden=!lead;
 $('recover').hidden=lead||!state.role||!(hardFailure(state)||state.stage==='restore'||(state.connectedOnce&&!usable(state)));
 $('recover').textContent=hardFailure(state)||state.stage==='restore'||state.probed?'Neu koppeln':'Erneut verbinden';
 $('reset').hidden=lead||!$('recover').hidden;
 if(!lead)return;
 const grid=$('fieldGrid');
 const items=state.known.map(n=>{
  const l=n===state.slot?state:links.get(n);
  const label=usable(l)?'Verbunden':!l||hardFailure(l)||l.stage==='restore'?'Neu koppeln':l.connectedOnce?'Unterbrochen':'Kopplung läuft';
  return {n,label,probed:l?.probed,count:[...state.rows.values()].filter(r=>r.slot===n).length}
 });
 $('addField').hidden=items.length>=9||!state.connectedOnce;
 const key=JSON.stringify([state.slot,items]);
 if(grid.renderKey===key)return;
 grid.renderKey=key;grid.replaceChildren();
 for(const {n,label,count,probed} of items){
  const card=document.createElement('div'),name=document.createElement('b'),info=document.createElement('span'),btn=document.createElement('button');
  name.textContent='Feld '+n+' · '+count+' Spiele';
  info.textContent=label;info.className=label==='Verbunden'?'oktext':'waittext';
  btn.className='small';btn.textContent=label==='Unterbrochen'&&!probed?'Erneut verbinden':'Neu koppeln';
  btn.onclick=()=>retry(n);
  card.append(name,info,btn);grid.append(card)
 }
}
function attachOther(l,dc){
 l.dc=dc;
 const active=()=>links.get(l.slot)===l&&dc===l.dc;
 dc.onmessage=e=>{if(active())processMessage(e.data,l)};
 dc.onopen=()=>{if(active()){l.lastSeen=Date.now();l.healthy=true;probeOther(l,true)}};
 dc.onerror=dc.onclose=()=>{if(active()){l.healthy=false;renderFields()}};
}
function repairChannel(l){
 if(state.role!=='lead'||!l.connectedOnce||l.dc?.readyState!=='closed'||l.pc?.connectionState!=='connected'||Date.now()<(l.repairAt||0))return;
 l.repairAt=Date.now()+5000;
 try{
  const dc=l.pc.createDataChannel('turnierstudio-test',{ordered:true});
  if(l===state)hookChannel(dc,l.pc);else attachOther(l,dc);
  log('Feld '+l.slot+' · Neuer Datenkanal angefordert.');
 }catch{log('Feld '+l.slot+' · Datenkanal derzeit nicht verfügbar.')}
}
function probeOther(l,force){
 repairChannel(l);
 if(!transportReady(l)){l.healthy=false;renderFields();return}
 if(force||Date.now()-l.lastProbe>=4500){
  l.lastProbe=Date.now();
  safeSend({v:2,kind:'ping',session:l.session,id:'auto-'+id()},l)
 }
 renderFields()
}
function parkCurrent(){
 if(!state.pc||!state.connectedOnce)return;
 const {pc,dc,session,slot,lastSeen,lastProbe,healthy,connectedOnce}=state;
 const link={pc,dc,session,slot,lastSeen,lastProbe,healthy,connectedOnce};
 links.set(slot,link);state.pc=null;state.dc=null;
 pc.ondatachannel=e=>e.channel.close();
 pc.onicecandidate=null;
 pc.onconnectionstatechange=pc.oniceconnectionstatechange=()=>{
  if(links.get(slot)!==link)return;
  log('Feld '+slot+' · '+pc.connectionState);probeOther(link,true)
 };
 attachOther(link,dc)
}
async function chooseField(n){
 if(!validSlot(n)||state.role!=='lead'||state.busy)return;
 if(n!==state.slot){
  if(!state.known.includes(n)){
   if(n!==state.known.length+1||!state.connectedOnce)return;
   state.known.push(n)
  }
  parkCurrent();
  const old=links.get(n);links.delete(n);old?.pc.close();state.slot=n
 }
 await beginPair();
 if(!$('pairing').hidden)$('pairing').scrollIntoView?.({block:'start'});
}
const retries=new Map();
function retry(n){
 if(state.busy){resultNotice('Bitte warten, die Kopplung wird vorbereitet.',false);return}
 const l=n===state.slot?state:links.get(n);
 if(l&&l.connectedOnce&&!usable(l)&&!hardFailure(l)&&!l.probed&&!retries.has(n)){
  l.probed=true;$('fieldGrid').renderKey=null;const expected=l.session;checkLink(true);
  resultNotice('Feld '+n+' wird geprüft. Beide Geräte im selben WLAN lassen.');
  retries.set(n,setTimeout(()=>{
   retries.delete(n);
   const current=n===state.slot?state:links.get(n);
   if(current?.session===expected)resultNotice(usable(current)?'Feld '+n+' wieder verbunden.':'Feld '+n+' antwortet nicht. Bitte auf beiden Geräten neu koppeln.',usable(current));
  },5000));
  return
 }
 if(l?.pc&&!hardFailure(l)&&!confirm('Feld '+n+' neu koppeln? Gespeicherte Ergebnisse bleiben erhalten.'))return;
 if(state.role==='lead')return chooseField(n);
 return beginPair().then(()=>$('pairing').scrollIntoView?.({block:'start'}))
}
if(typeof window!=='undefined'&&!window.__TS_TEST_NO_UI)bindUI();
