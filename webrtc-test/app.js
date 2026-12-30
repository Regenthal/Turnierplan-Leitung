'use strict';
const $ = id=>document.getElementById(id);
const RTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
const PREFIX='TSW1', PART_PREFIX='TSWQ1', MAX_CODE=65000, CHUNK=380;
const state={role:null,pc:null,dc:null,session:null,stage:'start',outgoing:null,parts:[],partIndex:0,incoming:null,rows:new Map(),sequence:0,log:[],candidateKinds:{},duplicates:0,sendCount:0,connectedOnce:false,pings:new Map(),scannerGeneration:0,stream:null,scanTimer:null,busy:false};
function id(){return Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('')}
function log(msg){state.log.push(new Date().toLocaleTimeString('de-DE')+' · '+msg);if(state.log.length>150)state.log.shift();$('eventLog').textContent=state.log.join('\n')}
function notice(msg,ok=false){$('pairMessage').textContent=msg;$('pairMessage').classList.toggle('ok',ok);$('pairMessage').hidden=false}
function textStatus(msg){$('statusText').textContent=msg}
function openChannel(){return state.dc?.readyState==='open'}
function to64(bytes){let s='';for(let i=0;i<bytes.length;i+=4096)s+=String.fromCharCode(...bytes.subarray(i,i+4096));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'')}
function from64(s){if(!/^[A-Za-z0-9_-]+$/.test(s)||s.length>MAX_CODE)throw Error('Ungültiger Kopplungscode.');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))}
async function gzip(bytes,mode){const Klass=mode==='c'?window.CompressionStream:window.DecompressionStream;if(!Klass)throw Error('Komprimierung auf diesem Browser nicht verfügbar. Bitte den unkomprimierten Datei-Code verwenden.');const stream=new Blob([bytes]).stream().pipeThrough(new Klass('gzip'));return new Uint8Array(await new Response(stream).arrayBuffer())}
async function encodePacket(packet,compress=true){let bytes=new TextEncoder().encode(JSON.stringify(packet));let type='r';if(compress&&window.CompressionStream&&window.DecompressionStream){try{let packed=await gzip(bytes,'c');if(packed.length<bytes.length){bytes=packed;type='g'}}catch{}}return PREFIX+':'+type+':'+to64(bytes)}
async function decodePacket(code){code=String(code).trim();if(code.length>MAX_CODE)throw Error('Kopplungscode zu groß.');let m=code.match(/^TSW1:([rg]):([A-Za-z0-9_-]+)$/);if(!m)throw Error('Kein Direktverbindungs-Code. Bitte den Test-Code verwenden.');let bytes=from64(m[2]);if(m[1]==='g')bytes=await gzip(bytes,'d');if(bytes.length>80000)throw Error('Kopplungsdaten zu groß.');let p;try{p=JSON.parse(new TextDecoder().decode(bytes))}catch{throw Error('Code beschädigt.')}if(p?.v!==1||!['offer','answer'].includes(p.kind)||!(/^[a-f0-9]{16}$/).test(p.session)||typeof p.sdp!=='string'||p.sdp.length>60000||!/^v=0\r?\n/.test(p.sdp)||!p.sdp.includes('m=application'))throw Error('Ungültige Kopplungsdaten.');return p}
function splitCode(code,session,kind){let n=Math.ceil(code.length/CHUNK),out=[];if(n>100)throw Error('Kopplungscode zu groß für QR; versuche die Datei.');for(let i=0;i<n;i++)out.push([PART_PREFIX,session,kind==='offer'?'O':'A',i+1,n,code.slice(i*CHUNK,(i+1)*CHUNK)].join(':'));return out}
function readPart(str,collection){
 let m=String(str).trim().match(/^TSWQ1:([a-f0-9]{16}):([OA]):(\d{1,3}):(\d{1,3}):([A-Za-z0-9_:\-]+)$/);
 if(!m)throw Error('Kein Kopplungs-QR dieses Tests.');
 let [,session,kind,i,n,segment]=m;i=Number(i);n=Number(n);
 if(n<1||n>100||i<1||i>n||segment.length>CHUNK)throw Error('QR-Teil ungültig.');
 if(collection&&(collection.session!==session||collection.kind!==kind||collection.n!==n))throw Error('Dieser QR-Teil gehört zu einer anderen Kopplung.');
 let c=collection||{session,kind,n,parts:new Map()};if(c.parts.has(i)&&c.parts.get(i)!==segment)throw Error('QR-Teile widersprechen sich. Bitte neu starten.');
 c.parts.set(i,segment);
 return {collection:c,complete:c.parts.size===n?Array.from({length:n},(_,j)=>c.parts.get(j+1)).join(''):null,count:c.parts.size,n,session,kind};
}
function drawQR(code){let qr=new window.QRCode(-1,0);qr.addData(code);qr.make();let n=qr.getModuleCount(),cell=5,canvas=$('qr');canvas.width=canvas.height=(n+8)*cell;let ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))ctx.fillRect((c+4)*cell,(r+4)*cell,cell,cell)}
function showQR(){if(!state.parts.length)return;drawQR(state.parts[state.partIndex]);$('qrCount').textContent='QR '+(state.partIndex+1)+' / '+state.parts.length;$('prev').disabled=state.partIndex===0;$('next').disabled=state.partIndex===state.parts.length-1}
async function showOutgoing(kind,desc){const packet={v:1,kind,session:state.session,sdp:desc.sdp};let code=await encodePacket(packet);state.outgoing={packet,code};state.partIndex=0;$('outgoingTitle').textContent=kind==='offer'?'Einladung für das Spielfeld':'Antwort für die Leitung';$('outgoing').hidden=false;try{state.parts=splitCode(code,state.session,kind);showQR();$('qrBox').hidden=false;$('qrNavigation').hidden=false}catch{$('qrBox').hidden=true;$('qrNavigation').hidden=true;notice('QR-Code nicht verfügbar. Bitte Kopplungsdatei verwenden.')}log(kind==='offer'?'Einladung erstellt.':'Antwort erstellt.');}
function updateMetrics(){
  let rows=[...state.rows.values()];$('sent').textContent=state.role==='field'?rows.filter(r=>r.sent).length:0;$('received').textContent=state.role==='lead'?rows.length:0;$('confirmed').textContent=state.role==='field'?rows.filter(r=>r.ack).length:rows.filter(r=>r.ackSent).length;$('pending').textContent=state.role==='field'?rows.filter(r=>!r.ack).length:0;
  $('results').replaceChildren();if(!rows.length){let tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=3;td.textContent='Noch keine Test-Ergebnisse';tr.append(td);$('results').append(tr)}
  for(let r of rows.slice(-40).reverse()){let tr=document.createElement('tr'),status=state.role==='field'?(r.ack?'Empfang bestätigt':r.sent?'Bestätigung offen':'Wartet auf Verbindung'):(r.ackSent?'Empfang bestätigt':'Empfangen');for(let [i,val] of [r.match,r.a+' : '+r.b,status].entries()){let td=document.createElement('td');td.textContent=val;if(i===2)td.className=(r.ack||r.ackSent)?'oktext':'waittext';tr.append(td)}$('results').append(tr)}
  $('resend').disabled=state.role!=='field'||!rows.length||!openChannel();$('ping').disabled=!openChannel();
}
function updateConnection(){
  if(!state.pc)return;
  let pc=state.pc,ice=pc.iceConnectionState||'–',conn=pc.connectionState||ice,ready=openChannel(),badge=$('state');$('iceState').textContent=conn+' / ICE: '+ice;
  let kinds=Object.entries(state.candidateKinds).map(([k,n])=>n+' '+k);$('candidateCount').textContent=kinds.length?kinds.join(', '):'0 (bisher)';
  if(ready&&['failed','disconnected','closed'].includes(conn)){badge.textContent='Verbindung unterbrochen';badge.className='badge warn';textStatus('Warte auf Wiederverbindung. Bei anhaltendem Fehler neu koppeln.');}
  else if(ready){badge.textContent='Direkt verbunden';badge.className='badge good';textStatus(state.role==='lead'?'Empfang aktiv. Test-Ergebnisse werden automatisch bestätigt.':'Verbindung steht. Test-Ergebnisse können jetzt gesendet werden.');}
  else if(['failed','closed'].includes(conn)||['failed','closed'].includes(ice)){badge.textContent='Verbindung fehlgeschlagen';badge.className='badge bad';textStatus('Keine Direktverbindung. Prüfe dass beide Geräte im selben WLAN sind und das Netz Geräteverbindungen erlaubt. Neu koppeln.');}
  else if(state.connectedOnce){badge.textContent='Verbindung unterbrochen';badge.className='badge warn';textStatus('Verbindung unterbrochen. Offene Meldungen bleiben in diesem Fenster.');}
  else if(state.stage==='connecting'){badge.textContent='Verbindung wird aufgebaut';badge.className='badge warn';textStatus('Warte auf direkten Datenkanal. Wenn nach 30 Sekunden nichts passiert, WLAN prüfen und neu koppeln.');}
  else{badge.textContent='Kopplung läuft';badge.className='badge';}
  updateMetrics();
}
function safeSend(obj){if(!openChannel())return false;try{state.dc.send(JSON.stringify(obj));return true}catch{log('Senden momentan nicht möglich.');return false}}
function sendRow(r){if(safeSend({v:1,kind:'result',session:state.session,id:r.id,match:r.match,a:r.a,b:r.b})){r.sent=true;state.sendCount++;updateMetrics();return true}return false}
function flush(){if(!openChannel())return;for(let r of state.rows.values())if(state.role==='field'&&!r.ack)sendRow(r)}
function validResult(m){return typeof m.id==='string'&&/^[a-f0-9]{16}$/.test(m.id)&&Number.isInteger(m.match)&&m.match>=1&&m.match<=99999&&[m.a,m.b].every(v=>Number.isInteger(v)&&v>=0&&v<=999)}
function processMessage(raw){
 if(typeof raw!=='string'||raw.length>4096)return;
 let m;try{m=JSON.parse(raw)}catch{return}if(m?.v!==1||m.session!==state.session)return;
 if(m.kind==='result'&&state.role==='lead'&&validResult(m)){let previous=state.rows.get(m.id);if(previous&&(previous.a!==m.a||previous.b!==m.b||previous.match!==m.match)){log('Abweichende Wiederholung abgelehnt.');return}if(!previous){state.rows.set(m.id,{id:m.id,match:m.match,a:m.a,b:m.b});log('Spiel '+m.match+' empfangen.')}else{state.duplicates++;log('Duplikat Spiel '+m.match+' erkannt.')}let r=state.rows.get(m.id);if(safeSend({v:1,kind:'ack',session:state.session,id:m.id})){r.ackSent=true;log('Empfang Spiel '+m.match+' bestätigt.')}updateMetrics();}
 else if(m.kind==='ack'&&state.role==='field'){let r=state.rows.get(m.id);if(r&&r.sent&&!r.ack){r.ack=true;log('Bestätigung Spiel '+r.match+' empfangen.');updateMetrics()}}
 else if(m.kind==='ping'&&typeof m.id==='string'&&m.id.length<=32)safeSend({v:1,kind:'pong',session:state.session,id:m.id});
 else if(m.kind==='pong'&&state.pings.has(m.id)){$('pingResult').textContent='Antwort nach '+Math.round(performance.now()-state.pings.get(m.id))+' ms.';log('Ping erfolgreich.');state.pings.delete(m.id)}
}
function hookChannel(dc,pc){
 if(state.pc!==pc)return;state.dc=dc;
 dc.onopen=()=>{if(state.pc!==pc)return;state.connectedOnce=true;state.stage='connected';$('pairing').hidden=true;$('tests').hidden=false;$('sendPanel').hidden=state.role!=='field';$('receivePanel').hidden=state.role!=='lead';log('Datenkanal geöffnet.');updateConnection();flush();readStats()};
 dc.onclose=()=>{if(state.pc!==pc)return;log('Datenkanal geschlossen.');updateConnection()};
 dc.onerror=()=>{if(state.pc!==pc)return;log('Datenkanal-Fehler.');updateConnection()};
 dc.onmessage=e=>{if(state.pc===pc)processMessage(e.data)};
 if(dc.readyState==='open')dc.onopen();
}
function newPeer(){
 if(!RTC)throw Error('WebRTC wird von diesem Browser nicht unterstützt.');
 const pc=new RTC({iceServers:[],iceTransportPolicy:'all',bundlePolicy:'max-bundle'});state.pc=pc;state.candidateKinds={};
 pc.onicecandidate=e=>{if(state.pc!==pc)return;if(e.candidate){let kind=e.candidate.type||e.candidate.candidate.match(/ typ (\w+)/)?.[1]||'unbekannt';state.candidateKinds[kind]=(state.candidateKinds[kind]||0)+1;updateConnection()}};
 pc.oniceconnectionstatechange=pc.onconnectionstatechange=()=>{if(state.pc!==pc)return;log('Verbindung: '+(pc.connectionState||'–')+' / ICE: '+pc.iceConnectionState);updateConnection();if(openChannel()&&!['disconnected','failed','closed'].includes(pc.iceConnectionState)){flush();readStats()}};
 pc.ondatachannel=e=>{if(state.pc===pc){if(e.channel.label!=='turnierstudio-test'){e.channel.close();return}hookChannel(e.channel,pc)}};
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
 state.role=role;$('roles').hidden=true;$('status').hidden=false;$('pairing').hidden=false;$('roleTitle').textContent=role==='lead'?'Leitung · Gerät 1':'Spielfeld · Gerät 2';$('pairInstruction').textContent=role==='lead'?'Zeige die Einladung dem Spielfeld. Scanne danach dessen Antwort oder öffne die Antwortdatei.':'Scanne die Einladung der Leitung oder öffne die Einladungsdatei. Zeige anschließend deine Antwort der Leitung.';
 $('incomingTitle').textContent=role==='lead'?'Antwort vom Spielfeld einlesen':'Einladung der Leitung einlesen';$('incoming').hidden=role==='lead';$('tests').hidden=true;updateMetrics();
}
async function startRole(role){
 if(state.role)return;if(!RTC){$('rtcSupport').textContent='Nicht verfügbar';alert('Dieser Browser unterstützt keine WebRTC-Direktverbindung.');return}
 setupUI(role);
 try{if(role==='lead'){state.stage='gathering';state.session=id();textStatus('Einladung wird erstellt …');let pc=newPeer();hookChannel(pc.createDataChannel('turnierstudio-test',{ordered:true}),pc);await pc.setLocalDescription(await pc.createOffer());let desc=await gathered(pc);await showOutgoing('offer',desc);state.stage='waiting-answer';$('incoming').hidden=false;textStatus('Einladung bereit. Warte auf die Antwort des Spielfelds.');updateConnection()}
 else{state.stage='waiting-offer';textStatus('Warte auf die Einladung der Leitung.');$('state').textContent='Kopplung wartet';}
 }catch(e){notice('Kopplung nicht möglich: '+(e.message||e));log('Kopplungsfehler: '+(e.name||'Fehler'))}
}
async function consume(code){
 let packet=await decodePacket(code);
 if(state.role==='field'&&state.stage==='waiting-offer'&&packet.kind==='offer'){
   state.stage='gathering';state.session=packet.session;state.incoming=null;state.busy=true;
   try{let pc=newPeer();textStatus('Einladung gelesen. Antwort wird erstellt …');await pc.setRemoteDescription({type:'offer',sdp:packet.sdp});await pc.setLocalDescription(await pc.createAnswer());let desc=await gathered(pc);await showOutgoing('answer',desc);if(!openChannel())state.stage='connecting';$('incoming').hidden=true;notice('Antwort bereit. Die Leitung muss sie noch einlesen.',true);updateConnection()}
   catch(e){if(state.pc)state.pc.close();state.pc=null;state.dc=null;state.session=null;state.stage='waiting-offer';throw e}finally{state.busy=false}
 }else if(state.role==='lead'&&state.stage==='waiting-answer'&&packet.kind==='answer'&&packet.session===state.session){
   state.busy=true;try{state.stage='connecting';await state.pc.setRemoteDescription({type:'answer',sdp:packet.sdp});$('incoming').hidden=true;notice('Antwort gelesen. Direktverbindung wird aufgebaut.',true);updateConnection()}catch(e){state.stage='waiting-answer';throw e}finally{state.busy=false}
 }else throw Error('Code passt nicht zur Rolle oder zur aktuellen Kopplung. Bitte die passende Einladung bzw. Antwort verwenden.');
}
async function acceptText(value){
 if(state.busy) return false;let code=String(value).trim();
 if(code.startsWith(PART_PREFIX+':')){
  let part=readPart(code,state.incoming);if((state.role==='lead'&&(part.kind!=='A'||part.session!==state.session))||(state.role==='field'&&part.kind!=='O'))throw Error('QR ist für die andere Rolle oder für eine ältere Kopplung.');
  state.incoming=part.collection;$('partsStatus').textContent=part.count+' von '+part.n+' QR-Teilen gelesen.';$('scanInfo').textContent=part.count+' von '+part.n+' QR-Teilen gelesen. '+(part.complete?'Vollständig.':'Nächsten Teil zeigen.');
  if(!part.complete)return false;code=part.complete;state.incoming=null;
 }
 stopScanner();await consume(code);return true;
}
async function tryAccept(value){try{return await acceptText(value)}catch(e){notice(e.message||'Kopplung fehlgeschlagen.');if($('scanner').open)$('scanInfo').textContent=e.message;log('Kopplungsdaten nicht übernommen.');return false}}
function stopScanner(){state.scannerGeneration++;clearInterval(state.scanTimer);state.scanTimer=null;if(state.stream){state.stream.getTracks().forEach(t=>t.stop());state.stream=null}let video=$('video');video.srcObject=null;let d=$('scanner');if(d.open)d.close()}
async function scan(){
 if(!navigator.mediaDevices?.getUserMedia){notice('Kamera nicht verfügbar. Bitte die HTTPS-Adresse benutzen oder Kopplungsdatei öffnen.');return}
 stopScanner();let generation=state.scannerGeneration,dialog=$('scanner'),video=$('video');dialog.showModal();$('scanInfo').textContent='Kamera wird aktiviert …';
 try{let stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});if(generation!==state.scannerGeneration){stream.getTracks().forEach(t=>t.stop());return}state.stream=stream;video.srcObject=stream;await video.play();if(generation!==state.scannerGeneration)return;$('scanInfo').textContent='QR-Code in die Kamera halten.';let detector=null;try{if(window.BarcodeDetector)detector=new BarcodeDetector({formats:['qr_code']})}catch{}
 let canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true}),busy=false,last='',lastAt=0;state.scanTimer=setInterval(async()=>{if(busy||generation!==state.scannerGeneration||!video.videoWidth)return;busy=true;try{let code=null;if(detector){try{let found=await detector.detect(video);code=found[0]?.rawValue}catch{}}if(generation!==state.scannerGeneration)return;if(!code){let factor=Math.min(1,1100/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.round(video.videoWidth*factor);canvas.height=Math.round(video.videoHeight*factor);ctx.drawImage(video,0,0,canvas.width,canvas.height);code=decodeQRImageV5(ctx.getImageData(0,0,canvas.width,canvas.height))}if(code&&(code!==last||Date.now()-lastAt>2500)){last=code;lastAt=Date.now();await tryAccept(code)}}catch{}finally{busy=false}},400)
 }catch(e){if(generation===state.scannerGeneration){stopScanner();notice('Kamerazugriff nicht möglich: '+(e.name||'Fehler')+'. Bitte Datei oder Textcode nutzen.');log('Kamera nicht verfügbar.')}}
}
function downloadFile(filename,body,type='text/plain'){let blob=new Blob([body],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function filePayload(){if(!state.outgoing)throw Error('Noch keine Kopplungsdaten.');const {packet}=state.outgoing;const code=PREFIX+':r:'+to64(new TextEncoder().encode(JSON.stringify(packet)));return {name:'TS-Direkt-'+(packet.kind==='offer'?'Einladung':'Antwort')+'-'+packet.session.slice(0,6)+'.json',body:JSON.stringify({kind:'turnierstudio-webrtc-pairing',code})}}
async function copyText(s){try{await navigator.clipboard.writeText(s);return}catch{}let area=document.createElement('textarea');area.value=s;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();let ok=document.execCommand('copy');area.remove();if(!ok)throw Error('Kopieren nicht möglich. Bitte Datei verwenden.')}
function addResult(a,b){if(state.role!=='field')return;if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>999||b>999){$('pingResult').textContent='Bitte zwei ganze Zahlen von 0 bis 999 eingeben.';return}const r={id:id(),match:++state.sequence,a,b,sent:false,ack:false};state.rows.set(r.id,r);log('Spiel '+r.match+' lokal erfasst.');sendRow(r);updateMetrics()}
async function readStats(){let pc=state.pc;if(!pc?.getStats)return;try{let stats=await pc.getStats(),pair=null;for(let r of stats.values())if(r.type==='transport'&&r.selectedCandidatePairId)pair=stats.get(r.selectedCandidatePairId);if(!pair)for(let r of stats.values())if(r.type==='candidate-pair'&&r.state==='succeeded'&&(r.nominated||r.selected)){pair=r;break}if(state.pc!==pc)return;if(pair){let local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId);$('transport').textContent=[local?.protocol?.toUpperCase(),local?.candidateType&&remote?.candidateType?local.candidateType+' ↔ '+remote.candidateType:''].filter(Boolean).join(' · ')||'Direkter Datenkanal'}else if(openChannel())$('transport').textContent='Datenkanal offen (Details nicht verfügbar)'}catch{}}
function report(){return ['Turnierstudio · WebRTC-Test 0.1','Rolle: '+(state.role||'–'),'Browser: '+navigator.userAgent,'Lokaler Offline-Speicher: '+$('offline').textContent,'Status: '+$('state').textContent,'Verbindung: '+$('iceState').textContent,'Kandidaten: '+$('candidateCount').textContent,'Transport: '+$('transport').textContent,'Gesendet: '+$('sent').textContent+' · Empfangen: '+$('received').textContent+' · Bestätigt: '+$('confirmed').textContent+' · Ausstehend: '+$('pending').textContent,'Duplikate: '+state.duplicates,'Keine SDP-Codes oder IP-Adressen im Protokoll.','',...state.log].join('\n')}
async function initOffline(){
 if(!('serviceWorker'in navigator)||!window.isSecureContext){$('offline').textContent='Offline-Speicher nicht verfügbar';return}
 try{let reg=await navigator.serviceWorker.register('./sw.js');for(let i=0;i<80&&reg.active?.state!=='activated';i++)await new Promise(r=>setTimeout(r,150));if(reg.active?.state!=='activated')throw Error('Offline-Speicher nicht aktiviert');let cache=await caches.open('turnierstudio-webrtc-test-01');let cached=await Promise.all(['./index.html','./style.css','./app.js','./qr.js','./qr-reader.js','./logo.png','./manifest.webmanifest'].map(path=>cache.match(path)));$('offline').textContent=cached.every(Boolean)?'Offline bereit':'Offline-Speicher unvollständig';}
 catch{$('offline').textContent='Offline-Speicher nicht verfügbar'}
}
async function prepareCamera(){let stream;try{$('prepareCamera').disabled=true;if(!navigator.mediaDevices?.getUserMedia)throw Error('Kamera nicht verfügbar');stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});$('cameraCheck').textContent='Kamerazugriff erlaubt. Kamera wieder ausgeschaltet.';log('Kamerafreigabe geprüft.')}catch{$('cameraCheck').textContent='Kamera nicht freigegeben. Kopplungsdatei oder Textcode nutzen.';log('Kamerafreigabe nicht verfügbar.')}finally{stream?.getTracks().forEach(t=>t.stop());$('prepareCamera').disabled=false}}
function bindUI(){
 $('prepareCamera').onclick=prepareCamera;
 $('lead').onclick=()=>startRole('lead');$('field').onclick=()=>startRole('field');$('reset').onclick=()=>{if(confirm('Test-Kopplung und Test-Ergebnisse in diesem Fenster verwerfen?')){stopScanner();if(state.pc)state.pc.close();location.reload()}};
 $('prev').onclick=()=>{state.partIndex=Math.max(0,state.partIndex-1);showQR()};$('next').onclick=()=>{state.partIndex=Math.min(state.parts.length-1,state.partIndex+1);showQR()};
 $('scan').onclick=scan;$('closeScanner').onclick=stopScanner;$('scanner').addEventListener('cancel',e=>{e.preventDefault();stopScanner()});
 $('apply').onclick=()=>tryAccept($('code').value);$('file').onchange=async e=>{try{let f=e.target.files[0];if(!f)return;if(f.size>100000)throw Error('Keine passende Kopplungsdatei.');let raw=await f.text();let data;try{data=JSON.parse(raw)}catch{}if(data?.kind==='turnierstudio-webrtc-pairing')await tryAccept(data.code);else await tryAccept(raw)}catch(err){notice(err.message)}finally{e.target.value=''}};
 $('download').onclick=async()=>{try{let p=filePayload();downloadFile(p.name,p.body,'application/json')}catch(e){notice(e.message)}};
 $('share').onclick=async()=>{try{if(!state.outgoing)throw Error('Noch keine Kopplungsdaten.');let p=filePayload(),f=new File([p.body],p.name,{type:'application/json'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[f]}))){await navigator.share({files:[f],title:'Turnierstudio Direktverbindung'})}else{downloadFile(p.name,p.body,'application/json');notice('Direktes Teilen nicht verfügbar. Datei gespeichert; bitte aus Dateien teilen.',true)}}catch(e){if(e.name!=='AbortError')notice('Teilen nicht möglich. Bitte Datei speichern.')}};
 $('copy').onclick=async()=>{try{let p=filePayload();await copyText(JSON.parse(p.body).code);notice('Kopplungscode kopiert.',true)}catch(e){notice(e.message)}};
 $('sendResult').onclick=()=>addResult($('a').valueAsNumber,$('b').valueAsNumber);$('sendFive').onclick=()=>{for(let i=0;i<5;i++)addResult(15+i,10+i)};$('resend').onclick=()=>{let r=[...state.rows.values()].at(-1);if(r)sendRow(r)};
 $('ping').onclick=()=>{let n=id();state.pings.set(n,performance.now());if(safeSend({v:1,kind:'ping',session:state.session,id:n})){$('pingResult').textContent='Warte auf Antwort …';setTimeout(()=>{if(state.pings.delete(n))$('pingResult').textContent='Keine Antwort innerhalb von 5 Sekunden.'},5000)}else{state.pings.delete(n);$('pingResult').textContent='Nicht verbunden.'}};
 $('report').onclick=async()=>{try{await copyText(report());$('report').textContent='Protokoll kopiert';setTimeout(()=>$('report').textContent='Testprotokoll kopieren',1800)}catch(e){alert(e.message)}};
 $('reportFile').onclick=()=>downloadFile('TS-Direkt-Testprotokoll-'+(state.role||'start')+'.txt',report());
 document.addEventListener('visibilitychange',()=>{log(document.hidden?'Fenster im Hintergrund.':'Fenster wieder sichtbar.');if(!document.hidden){updateConnection();flush();readStats()}});
 window.addEventListener('online',()=>{log('Browser meldet Netz verfügbar.');updateConnection();flush()});window.addEventListener('offline',()=>{log('Browser meldet Netz nicht verfügbar.');updateConnection()});
 setInterval(()=>{if(state.pc&&openChannel()){flush();readStats()}},3500);
 $('rtcSupport').textContent=RTC?'Verfügbar':'Nicht verfügbar';$('camSupport').textContent=window.isSecureContext&&navigator.mediaDevices?.getUserMedia?'HTTPS / Kamera-API verfügbar':'Kamera-API nicht verfügbar';initOffline();log('Test bereit.');
}
if(typeof window!=='undefined'&&!window.__TS_TEST_NO_UI)bindUI();
