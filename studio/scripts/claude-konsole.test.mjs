// node scripts/claude-konsole.test.mjs — all CLI traffic and credentials are synthetic.
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
const require = createRequire(import.meta.url)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { PassThrough } = require('node:stream')
const { EventEmitter } = require('node:events')
const ts = require('typescript')
const root = fileURLToPath(new URL('../', import.meta.url))
function compiled(file) {
  const result = ts.transpileModule(fs.readFileSync(root+'/'+file,'utf8'), { fileName:file, reportDiagnostics:true, compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true} })
  assert.equal(result.diagnostics?.length, 0, file+' syntax')
  return result.outputText
}
const serverCode=compiled('lib/server/claude-konsole.ts')
const contractCode=compiled('lib/studio/claude-konsole-contract.ts')
compiled('components/studio/claude-konsole.tsx')
const secret='sk-ant-test-fallback-0123456789'
const keyFile='/mock/.config/ki-studio/anthropic-api-key'
const ledgerFile='/mock/.config/ki-studio/claude-konsole.json'
const input={aktion:'senden',prompt:'Originalauftrag Blender',modell:'claude-sonnet-5-5',effort:'medium',ordner:'/home/hendrik/ki-studio'}
class MockSicherungsFehler extends Error {}
function rig(plans, options={}) {
  const files=new Map()
  if(options.key !== false) files.set(keyFile,secret)
  // Festes Budget 100 USD: options.budget = verbleibende USD, also bereits verbraucht = 100 - budget.
  if(options.budget !== undefined) files.set(ledgerFile,JSON.stringify({spent_usd:Math.max(0,100-options.budget),budget_eur:100,rate:1,entries:[]}))
  const fstat={isFile:()=>true,isDirectory:()=>true,isSymbolicLink:()=>false}
  const mockFs={
    async open(file) { if(!files.has(file)) throw Object.assign(new Error('missing'),{code:'ENOENT'}); return {stat:async()=>fstat,chmod:async()=>{},readFile:async()=>files.get(file),close:async()=>{}} },
    realpath:async p=>p,stat:async()=>fstat,lstat:async()=>fstat,mkdir:async()=>{},chmod:async()=>{},
    writeFile:async(p,v)=>files.set(p,v),rename:async(a,b)=>{files.set(b,files.get(a));files.delete(a)},unlink:async p=>files.delete(p),readdir:async()=>[]
  }
  const calls=[]
  const dateiCalls={gezielt:0,voll:0,vor:[]}
  let now=1795050000000
  const timeouts=[]
  class Clock extends Date {static now(){return now}}
  const context=vm.createContext({exports:{},Buffer,Map,Promise,Date:Clock,setTimeout:(fn,ms)=>{timeouts.push(ms);return setTimeout(fn,ms)},clearTimeout,process:{env:{ANTHROPIC_API_KEY:'ambient-key',ANTHROPIC_AUTH_TOKEN:'ambient-token',ANTHROPIC_BASE_URL:'https://wrong',CLAUDE_CODE_USE_BEDROCK:'1'},kill(){}}})
  const contract={exports:{}}
  vm.runInNewContext(contractCode,contract)
  context.require=name=>{
    if(name==='./claude-konsole-agent') return {startAgentProzess(args,env,cwd,cli){
      const child=context.require('node:child_process').spawn(cli,args,{env,cwd})
      calls.at(-1).sdk=true
      return child
    }}
    if(name==='./claude-konsole-chats') return { sessionId:v=>typeof v==='string' && /^[a-f0-9-]{36}$/i.test(v), studioChats:async()=>options.studioChats??[], konsoleChats:async(file)=>JSON.parse(files.get(file)??'[]') }
    if(name==='./claude-konsole-dateien') return { SicherungsFehler:MockSicherungsFehler,
      sichernGezielt:async()=>{dateiCalls.gezielt++;if(options.gezieltError)throw options.gezieltError;return {}},
      vollSichern:async()=>{dateiCalls.voll++;if(options.snapshotError)throw options.snapshotError},
      vorDateiaenderung:async(_s,datei)=>{dateiCalls.vor.push(datei);return options.vorher?options.vorher(datei):{art:'ok'}},
      aenderungen:async()=>[], verlaufSpeichern:async()=>{}, verlaufLaden:async()=>null, verlaufListe:async()=>[] }
    if(name==='./claude-konsole-vorschau') return { vorschauFuer:async()=>({url:'http://127.0.0.1:1/x/',seiten:[]}) }
    if(name==='../studio/claude-konsole-contract') return contract.exports
    if(name==='node:fs/promises') return mockFs
    if(name==='node:os') return {homedir:()=>'/mock'}
    if(name==='node:child_process') return {spawn(cli,args,opts){
      const plan=plans[calls.length]; assert.ok(plan,'unexpected extra CLI call')
      const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>true
      const sid=args.includes('--fork-session') ? require('node:crypto').randomUUID() : args[args.indexOf(args.includes('--resume')?'--resume':'--session-id')+1]
      calls.push({args,opts,child,sid})
      const call=calls.at(-1);call.frames=[]
      require('node:readline').createInterface({input:child.stdin}).on('line',line=>{
        const frame=JSON.parse(line);call.frames.push(frame)
        if(frame.type==='control_request' && frame.request.subtype==='initialize') {
          child.stdout.write(JSON.stringify({type:'control_response',response:{subtype:'success',request_id:frame.request_id,response:{hook_on_failure_supported:true,hooks_applied:true}}})+'\n')
          return
        }
        if(frame.type!=='user')return
        setImmediate(()=>{
          if(plan.hold) return
          if(plan.init !== false)child.stdout.write(JSON.stringify({type:'system',subtype:'init',session_id:sid})+'\n')
          for(const event of plan.events??[])child.stdout.write(JSON.stringify({...event,...(plan.session !== false?{session_id:sid}:{})})+'\n')
          if(plan.stderr)child.stderr.write(plan.stderr)
          if(plan.error)child.emit('error',new Error('start'))
          if(plan.wait)return
          child.stdout.end();child.stderr.end()
          setImmediate(()=>child.emit('close',plan.code??0))
        })
      })
      return child
    }}
    return require(name)
  }
  vm.runInContext(serverCode,context)
  const api=context.exports.konsoleAktion
  const tick=()=>new Promise(r=>setImmediate(r))
  async function start(extra={}) {return api({...input,...extra})}
  async function finish(id){for(let i=0;i<100;i++){await tick();const j=await api({aktion:'status',id});if(j.status!=='laeuft'){await tick();return j}}throw new Error('job hung')}
  return {api,calls,dateiCalls,context,files,timeouts,start,finish,tick,advance(ms){now+=ms},get state(){return context.claudeKonsole},now:()=>now}
}
const ok=(cost=9)=>({type:'result',subtype:'success',total_cost_usd:cost,result:'fertig'})
const bad={type:'result',subtype:'error_during_execution',is_error:true,total_cost_usd:0,errors:['request failed']}
const limit=(reset)=>({type:'rate_limit_event',rate_limit_info:{status:'rejected',...(reset?{resetsAt:reset}:{})}})
;(async()=>{
let count=0
async function test(name,fn){await fn();count++;console.log('OK '+name)}
// Hilfen für Werkzeug-Hooks im simulierten CLI-Steuerkanal.
const hookEvent=(id,tool_name,tool_input)=>({type:'control_request',request_id:id,request:{subtype:'hook_callback',callback_id:'hausregeln',input:{tool_name,tool_input}}})
const toolEvent=(id,tool_name,input)=>({type:'control_request',request_id:id,request:{subtype:'can_use_tool',tool_name,input}})
async function antwortAuf(r,id,callIndex=0){
 for(let i=0;i<30;i++){await r.tick();const f=r.calls[callIndex].frames.find(x=>x.type==='control_response'&&x.response?.request_id===id);if(f)return f.response.response}
 return undefined
}
async function beenden(r,started,callIndex=0){
 const c=r.calls[callIndex];c.child.stdout.write(JSON.stringify({...ok(),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',0)
 return r.finish(started.id)
}
const snapErr=new MockSicherungsFehler('Der gewählte Projektordner enthält mehr als 10.000 Dateien. Bitte Studio-Code wählen.')
await test('Explizit unbegrenzter Auftrag erhält keinen pauschalen 30-Minuten-Abbruch',async()=>{
 const r=rig([{events:[ok()]}]);await r.finish((await r.start({timeout_minutes:0})).id)
 assert.ok(!r.timeouts.includes(1800000))
 const normal=rig([{events:[ok()]}]);await normal.finish((await normal.start()).id);assert.ok(normal.timeouts.includes(1800000))
 for(const timeout_minutes of [-1,'0',Infinity,241]){const bad=rig([]);await assert.rejects(bad.start({timeout_minutes}));assert.equal(bad.calls.length,0)}
})
await test('Einzelauftrag begrenzt SDK-Budget zusätzlich zum Restbudget',async()=>{
 const r=rig([{events:[ok(0.01)]}]);await r.api({aktion:'api-modus',aktiv:true})
 await r.finish((await r.start({max_budget_usd:5})).id)
 const args=r.calls[0].args;assert.equal(args[args.indexOf('--max-budget-usd')+1],'5.00')
 for(const max_budget_usd of [0,-1,'5',Infinity]){
  const invalid=rig([]);await assert.rejects(invalid.start({max_budget_usd}));assert.equal(invalid.calls.length,0)
 }
})
await test('API-Guthaben läuft über Agent SDK; Abo bleibt beim eigenen CLI-Zugang',async()=>{
 const api=rig([{events:[ok(0.01)]}]);await api.api({aktion:'api-modus',aktiv:true})
 assert.equal((await api.finish((await api.start()).id)).status,'fertig')
 assert.equal(api.calls[0].sdk,true,'API branch must start the official SDK adapter')
 assert.equal(api.calls[0].opts.env.ANTHROPIC_API_KEY,secret)
 const abo=rig([{events:[ok()]}]);await abo.finish((await abo.start()).id)
 assert.notEqual(abo.calls[0].sdk,true);assert.equal(abo.calls[0].opts.env.ANTHROPIC_API_KEY,undefined)
})
await test('Normales Chatten braucht keine Projektsicherung, auch wenn der Ordner riesig ist',async()=>{
 const r=rig([{events:[ok()]}],{snapshotError:snapErr})
 const j=await r.finish((await r.start()).id)
 assert.equal(j.status,'fertig');assert.equal(j.modus,'chat');assert.equal(r.calls.length,1)
 assert.equal(r.dateiCalls.gezielt,0);assert.equal(r.dateiCalls.voll,0)
 assert.ok(!j.ereignisse.some(e=>e.text.includes('10.000')||e.text.includes('Sichere den Projektstand')))
 assert.ok(j.ereignisse.some(e=>e.text.includes('Chat-Modus')))
})
await test('Chat-Modus sperrt Schreib- und Shell-Werkzeuge technisch (Optionen, Hook, Rückfrage)',async()=>{
 const tools=[['Bash',{command:'echo x > datei.txt'}],['Write',{file_path:'a.txt'}],['Edit',{file_path:'a.txt'}],['NotebookEdit',{notebook_path:'n.ipynb'}]]
 const r=rig([{events:[...tools.map(([n,i],k)=>hookEvent('h'+k,n,i)),toolEvent('t1','Bash',{command:'rm -rf x'}),toolEvent('t2','mcp__fremd__schreiben',{})],wait:true}])
 const started=await r.start()
 const args=r.calls[0].args,pick=name=>args[args.indexOf(name)+1]
 assert.equal(pick('--tools'),'Read,Glob,Grep,WebSearch,WebFetch,AskUserQuestion')
 for(const w of ['Bash','PowerShell','Edit','Write','MultiEdit','NotebookEdit'])assert.ok(pick('--disallowed-tools').split(',').includes(w))
 assert.ok(args.includes('--strict-mcp-config'));assert.equal(pick('--permission-mode'),'default')
 assert.ok(args.some(a=>a.includes('Chat-Modus')))
 for(let k=0;k<tools.length;k++){const a=await antwortAuf(r,'h'+k);assert.equal(a.hookSpecificOutput.permissionDecision,'deny')}
 for(const id of ['t1','t2']){const a=await antwortAuf(r,id);assert.equal(a.behavior,'deny')}
 const j=await beenden(r,started);assert.equal(j.freigaben.length,0);assert.equal(r.dateiCalls.vor.length,0);assert.equal(r.dateiCalls.voll,0)
})
await test('Chat-Modus fragt für Lesen und Web weiterhin Hendrik',async()=>{
 const r=rig([{events:[toolEvent('w1','WebFetch',{url:'https://example.org'})],wait:true}])
 const started=await r.start();let j
 for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 assert.equal(j.freigaben.length,1);await r.api({aktion:'freigabe',id:started.id,anfrage:'w1',erlauben:false})
 assert.equal((await antwortAuf(r,'w1')).behavior,'deny');await beenden(r,started)
})
await test('Bearbeiten-Modus legt nur den Sicherungsordner an; kein Vollscan vor der Anfrage',async()=>{
 const r=rig([{events:[ok()]}],{snapshotError:snapErr})
 const j=await r.finish((await r.start({modus:'bearbeiten'})).id)
 assert.equal(j.status,'fertig');assert.equal(j.modus,'bearbeiten');assert.equal(r.dateiCalls.gezielt,1);assert.equal(r.dateiCalls.voll,0)
 const args=r.calls[0].args;assert.ok(!args.includes('--tools'));assert.equal(args[args.indexOf('--permission-mode')+1],'acceptEdits')
 assert.equal(r.calls.length,1)
})
await test('Bearbeiten: Dateiwerkzeuge werden vor der Änderung einzeln gesichert; fehlende Sicherung blockiert',async()=>{
 const r=rig([{events:[hookEvent('e1','Edit',{file_path:'/home/hendrik/ki-studio/a.ts'}),hookEvent('e2','Write',{file_path:'groß.bin'}),hookEvent('e3','NotebookEdit',{notebook_path:'n.ipynb'}),hookEvent('e4','Write',{file_path:'/etc/passwd'})],wait:true}],
  {vorher:d=>d==='groß.bin'?{art:'abgelehnt',grund:'Diese Datei ist über 8 MB. Ohne zuverlässige Sicherung wurde nichts geändert.'}:d==='/etc/passwd'?{art:'extern',grund:'außerhalb'}:{art:'ok'}})
 const started=await r.start({modus:'bearbeiten'})
 assert.deepEqual(await antwortAuf(r,'e1'),{});assert.equal((await antwortAuf(r,'e2')).hookSpecificOutput.permissionDecision,'deny')
 assert.deepEqual(await antwortAuf(r,'e3'),{})
 assert.deepEqual(r.dateiCalls.vor.slice(0,3),['/home/hendrik/ki-studio/a.ts','groß.bin','n.ipynb'])
 // Außerhalb/ungesichert: nur nach ausdrücklicher Freigabe.
 let j;for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 assert.match(j.freigaben[0].werkzeug,/ohne automatische Sicherung/)
 await r.api({aktion:'freigabe',id:started.id,anfrage:'e4',erlauben:false});assert.equal((await antwortAuf(r,'e4')).hookSpecificOutput.permissionDecision,'deny')
 await beenden(r,started)
})
await test('Bearbeiten: Shell-Befehl braucht Vollsicherung; zu großer Ordner blockiert ihn, nie ungeschützt',async()=>{
 const r=rig([{events:[hookEvent('s1','Bash',{command:'sed -i s/a/b/ datei.txt'}),hookEvent('s2','Bash',{command:'ls -la'}),hookEvent('s3','Bash',{command:'cat a.txt > b.txt'})],wait:true}],{snapshotError:snapErr})
 const started=await r.start({modus:'bearbeiten'})
 const a1=await antwortAuf(r,'s1');assert.equal(a1.hookSpecificOutput.permissionDecision,'deny')
 assert.match(a1.hookSpecificOutput.permissionDecisionReason,/10\.000 Dateien/);assert.match(a1.hookSpecificOutput.permissionDecisionReason,/nicht ausgeführt/)
 assert.deepEqual(await antwortAuf(r,'s2'),{})
 assert.equal((await antwortAuf(r,'s3')).hookSpecificOutput.permissionDecision,'deny')
 assert.equal(r.dateiCalls.voll,2)
 await beenden(r,started)
})
await test('Bearbeiten: Shell-Befehl läuft nach erfolgreicher Vollsicherung; sensible Befehle fragen zuerst',async()=>{
 const r=rig([{events:[hookEvent('b1','Bash',{command:'python3 skript.py'}),hookEvent('b2','Bash',{command:'curl https://example.org'})],wait:true}])
 const started=await r.start({modus:'bearbeiten'})
 assert.deepEqual(await antwortAuf(r,'b1'),{});assert.equal(r.dateiCalls.voll,1)
 let j;for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 assert.equal(j.freigaben.length,1);assert.equal(r.dateiCalls.voll,1)
 await r.api({aktion:'freigabe',id:started.id,anfrage:'b2',erlauben:true})
 assert.equal((await antwortAuf(r,'b2')).hookSpecificOutput.permissionDecision,'allow');assert.equal(r.dateiCalls.voll,2)
 await beenden(r,started)
})
await test('Unbekannter Sicherungsfehler vor dem Shell-Befehl offenbart keine Rohdaten',async()=>{
 const r=rig([{events:[hookEvent('u1','Bash',{command:'touch x'})],wait:true}],{snapshotError:new Error('EACCES '+secret+' private-data')})
 const started=await r.start({modus:'bearbeiten'});const a=await antwortAuf(r,'u1')
 assert.equal(a.hookSpecificOutput.permissionDecision,'deny');const text=JSON.stringify(a)
 assert.ok(!text.includes(secret)&&!text.includes('private-data'));assert.match(text,/Vollsicherung/)
 await beenden(r,started)
})
await test('Fehlender Sicherungsordner stoppt den Bearbeiten-Modus vor dem Claude-Start',async()=>{
 const r=rig([],{gezieltError:new Error('EACCES '+secret)})
 const j=await r.finish((await r.start({modus:'bearbeiten'})).id)
 assert.equal(j.status,'fehler');assert.equal(r.calls.length,0);const text=j.ereignisse.map(e=>e.text).join(' ')
 assert.match(text,/Claude wurde nicht gestartet/);assert.ok(!text.includes(secret))
})
await test('Ungültiger Modus startet keine CLI; ohne Angabe gilt Chat',async()=>{
 const r=rig([{events:[ok()]}]);for(const modus of ['admin','',null,5])await assert.rejects(r.start({modus}))
 assert.equal(r.calls.length,0);assert.equal((await r.finish((await r.start()).id)).modus,'chat')
})
await test('Nur eindeutig lesende Einzelbefehle gelten als ändernd-frei',async()=>{
 const f=r=>r
 const lesen=rig([]).context.exports.nurLesend
 for(const c of ['ls -la','cat a.txt','grep -rn "foo" src','git status','git log --oneline','find . -name "*.py"','pwd'])assert.equal(lesen(c),true,c)
 for(const c of ['rm a','ls > x','ls; rm a','cat a | tee b','find . -delete','find . -exec rm {} +','git checkout .','git diff --output=x','sed -i s/a/b/ f','echo $(rm a)','ls `rm a`','python3 x.py','cat a\nrm b',''])assert.equal(lesen(c),false,c)
 f(0)
})
await test('Externe Projektpfade werden nur nach expliziter Übernahme benutzt und gespeichert',async()=>{
 const r=rig([])
 await assert.rejects(r.api({aktion:'senden',...input,ordner:'/home/hendrik/mein-projekt'}))
 const selected=await r.api({aktion:'projektordner',ordner:' ~/mein-projekt '})
 assert.equal(selected.ordner,'/mock/mein-projekt')
 const external=await r.api({aktion:'projektordner',ordner:'/home/hendrik/mein-projekt'})
 assert.equal(external.ordner,'/home/hendrik/mein-projekt')
 assert.ok((await r.api({aktion:'stand'})).ordner.includes(external.ordner))
 for(const value of ['/','/mock','/etc','/mock/.ssh','/home/hendrik/.config/test','relativer/pfad','bad\npath'])
  await assert.rejects(r.api({aktion:'projektordner',ordner:value}))
 assert.equal(r.calls.length,0)
})
await test('Neuer Chat startet mit Standardname, wird einmal benannt und behält seinen Namen',async()=>{
 const r=rig([{hold:true},{events:[ok()]}])
 const {id}=await r.start({prompt:'  Blender\n  Kamera ausrichten  '});await r.tick()
 assert.equal((await r.api({aktion:'status',id})).chat_titel,'Neuer Chat')
 const c=r.calls[0]
 c.child.stdout.write(JSON.stringify({type:'system',subtype:'init',session_id:c.sid})+'\n')
 c.child.stdout.write(JSON.stringify({...ok(),session_id:c.sid})+'\n')
 c.child.stdout.end();c.child.emit('close',0)
 let j=await r.finish(id);assert.equal(j.chat_titel,'Blender Kamera ausrichten')
 j=await r.finish((await r.start({session:j.session,prompt:'Zweite völlig andere Anfrage'})).id)
 assert.equal(j.chat_titel,'Blender Kamera ausrichten')
 const list=await r.api({aktion:'chats'});assert.equal(list.konsole[0].titel,'Blender Kamera ausrichten')
})
await test('Abo ohne Key und bei API-Budget 0; keine API-Kosten',async()=>{
 const r=rig([{events:[ok()]}],{key:false,budget:0});const j=await r.finish((await r.start()).id)
 assert.equal(j.status,'fertig');assert.equal(j.zugang,'abo');assert.equal(j.kosten_usd,0)
 assert.equal(r.calls[0].opts.env.ANTHROPIC_API_KEY,undefined);assert.equal(r.calls[0].opts.env.ANTHROPIC_AUTH_TOKEN,undefined);assert.equal(r.calls[0].opts.env.CLAUDE_CODE_USE_BEDROCK,undefined)
 assert.ok(!r.calls[0].args.includes('--max-budget-usd'));assert.equal(JSON.parse(r.files.get(ledgerFile)).spent_usd,100) // unverändert: nichts gebucht
})
await test('rejected -> API --resume derselben Sitzung; nur API gebucht',async()=>{
 const r=rig([{events:[limit(1795053600),bad],code:1},{events:[ok(1.25)]}]);const j=await r.finish((await r.start()).id)
 assert.equal(j.status,'fertig');assert.equal(j.zugang,'api');assert.equal(j.abo_reset,1795053600)
 assert.equal(r.calls.length,2);assert.equal(r.calls[1].opts.env.ANTHROPIC_API_KEY,secret);assert.equal(r.calls[1].sid,r.calls[0].sid)
 assert.ok(r.calls[1].args.includes('--resume'));assert.ok(!r.calls[1].args.includes(input.prompt));assert.equal(j.kosten_usd,1.25)
 assert.equal(JSON.parse(r.files.get(ledgerFile)).spent_usd,1.25)
})
await test('bis resetsAt API, danach Abo im selben Chat',async()=>{
 const r=rig([{events:[limit(1795053600),bad],code:1},{events:[ok(1)]},{events:[ok(2)]},{events:[ok(99)]}]);let j=await r.finish((await r.start()).id)
 j=await r.finish((await r.start({session:j.session,prompt:'weiter'})).id);assert.equal(j.zugang,'api');assert.equal(r.calls[2].opts.env.ANTHROPIC_API_KEY,secret)
 r.advance(3600000);j=await r.finish((await r.start({session:j.session,prompt:'weiter nach Reset'})).id)
 assert.equal(j.zugang,'abo');assert.equal(j.abo_reset,undefined);assert.equal(r.calls[3].opts.env.ANTHROPIC_API_KEY,undefined);assert.ok(r.calls[3].args.includes('--resume'))
 assert.equal(JSON.parse(r.files.get(ledgerFile)).spent_usd,3)
})
for(const [name,events,stderr] of [
 ['Netzwerkfehler',[bad],'ECONNRESET'],['Warnung',[{type:'rate_limit_event',rate_limit_info:{status:'allowed_warning'}},bad],''],
 ['normaler 429 ohne rejected',[{type:'assistant',error:'rate_limit',message:{content:[]}},bad],'429 rate limit'],
 ['Anmeldefehler',[{type:'assistant',error:'authentication_failed',message:{content:[]}},bad],'401']
]) await test(name+' löst keinen Fallback aus',async()=>{
 const r=rig([{events,stderr,code:1}]);const j=await r.finish((await r.start()).id);assert.equal(j.status,'fehler');assert.equal(r.calls.length,1)
})
await test('rejected ohne Reset erfindet keine Rückkehrzeit',async()=>{
 const r=rig([{events:[limit(),bad],code:1},{events:[ok(1)]},{events:[ok()]}]);let j=await r.finish((await r.start()).id);assert.equal(j.abo_reset,undefined)
 j=await r.finish((await r.start({session:j.session})).id);assert.equal(j.zugang,'abo')
})
await test('rejected ohne bestätigte Sitzung startet keinen neuen API-Chat',async()=>{
 const r=rig([{init:false,session:false,events:[limit(),bad],code:1}]);const j=await r.finish((await r.start()).id);assert.equal(j.status,'fehler');assert.equal(r.calls.length,1)
})
await test('fehlender Key blockiert nur Fallback',async()=>{
 const r=rig([{events:[limit(),bad],code:1}],{key:false});const j=await r.finish((await r.start()).id);assert.equal(j.status,'fehler');assert.equal(r.calls.length,1)
})
await test('API-Budget 0 blockiert Fallback',async()=>{
 const r=rig([{events:[limit(),bad],code:1}],{budget:0});const j=await r.finish((await r.start()).id);assert.equal(j.status,'fehler');assert.equal(r.calls.length,1)
})
await test('API-Netzwerkfehler ohne Kosten sperrt weitere API, Abo bleibt nutzbar',async()=>{
 const r=rig([{events:[limit(),bad],code:1},{events:[],code:1,stderr:'network'},{events:[ok()]}]);let j=await r.finish((await r.start()).id);assert.equal(j.status,'fehler');assert.equal(r.state.ledgerFault,true)
 j=await r.finish((await r.start({session:j.session})).id);assert.equal(j.zugang,'abo');assert.equal(j.status,'fertig')
})
await test('Stopp vor Prozessende verhindert Fallback',async()=>{
 const r=rig([{hold:true}]);const {id}=await r.start();await r.tick();await r.api({aktion:'stopp',id})
 const c=r.calls[0];c.child.stdout.write(JSON.stringify({...limit(),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',1)
 const j=await r.finish(id);assert.equal(j.status,'gestoppt');assert.equal(r.calls.length,1)
})
await test('Schlüsselmaskierung über Streaming-Grenzen bleibt erhalten',async()=>{
 const part=text=>({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text}}})
 const r=rig([{events:[part('Antwort sk-'),part('ant-test-fallback-'),part('0123456789 Ende'),ok()]}]);const j=await r.finish((await r.start()).id)
 const text=j.ereignisse.map(e=>e.text).join('');assert.ok(!text.includes(secret));assert.ok(!text.includes('sk-ant-'));assert.ok(text.includes('[Schlüssel entfernt]'))
})
await test('Desktop-Chat wird einmalig geforkt; nur Kopie wird fortgesetzt',async()=>{
 const source='12345678-1234-1234-1234-123456789abc'
 const r=rig([{events:[ok()]},{events:[ok()]}],{studioChats:[{id:source}]})
 let j=await r.finish((await r.start({session:source,quelle:'studio'})).id)
 assert.equal(j.kopie,true);assert.notEqual(j.session,source);assert.ok(r.calls[0].args.includes('--fork-session'));assert.ok(r.calls[0].args.includes(source))
 j=await r.finish((await r.start({session:j.session})).id)
 assert.ok(!r.calls[1].args.includes('--fork-session'));assert.equal(r.calls[1].sid,j.session)
 assert.ok(r.calls[0].args.includes('--append-system-prompt'));assert.ok(r.calls[0].args.some(v=>v.includes('freie Blender-Tests nur auf der CPU')))
})
await test('Freigabe antwortet einmalig über den CLI-Steuerkanal',async()=>{
 const id='permission-1',input={command:'sudo beispiel'}
 const r=rig([{events:[{type:'control_request',request_id:id,request:{subtype:'can_use_tool',tool_name:'Bash',input}}],wait:true}])
 const started=await r.start({modus:'bearbeiten'});let j
 for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 assert.equal(j.freigaben.length,1);assert.equal(j.freigaben[0].befehl,input.command)
 await r.api({aktion:'freigabe',id:started.id,anfrage:id,erlauben:true})
 const reply=r.calls[0].frames.find(f=>f.type==='control_response');assert.equal(reply.response.response.behavior,'allow');assert.deepEqual(reply.response.response.updatedInput,input)
 await assert.rejects(r.api({aktion:'freigabe',id:started.id,anfrage:id,erlauben:true}))
 const c=r.calls[0];c.child.stdout.write(JSON.stringify({...ok(),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',0)
 assert.equal((await r.finish(started.id)).status,'fertig')
})
await test('Rückfrage (AskUserQuestion) erscheint als Fragebox, auch im Chat-Modus, und liefert answers zurück',async()=>{
 const id='frage-1',input={questions:[{question:'Welche Farbe?',header:'Farbe',multiSelect:false,options:[{label:'Rot',description:'warm'},{label:'Blau'}]}]}
 const r=rig([{events:[toolEvent(id,'AskUserQuestion',input)],wait:true}])
 const started=await r.start();let j
 for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 assert.equal(j.freigaben.length,1);assert.equal(j.freigaben[0].werkzeug,'AskUserQuestion')
 assert.deepEqual(JSON.parse(JSON.stringify(j.freigaben[0].fragen)),[{frage:'Welche Farbe?',kopf:'Farbe',mehrfach:false,optionen:[{label:'Rot',beschreibung:'warm'},{label:'Blau'}]}])
 await r.api({aktion:'freigabe',id:started.id,anfrage:id,erlauben:true,antworten:{'Welche Farbe?':'Blau','Fremde Frage':'x'}})
 const reply=r.calls[0].frames.find(f=>f.type==='control_response'&&f.response.request_id===id)
 assert.equal(reply.response.response.behavior,'allow');assert.deepEqual(JSON.parse(JSON.stringify(reply.response.response.updatedInput)),{...input,answers:{'Welche Farbe?':'Blau'}})
 const c=r.calls[0];c.child.stdout.write(JSON.stringify({...ok(),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',0)
 assert.equal((await r.finish(started.id)).status,'fertig')
})
await test('Übersprungene Rückfrage wird abgelehnt statt leer beantwortet',async()=>{
 const id='frage-2',input={questions:[{question:'Weiter?',multiSelect:false,options:[{label:'Ja'},{label:'Nein'}]}]}
 const r=rig([{events:[toolEvent(id,'AskUserQuestion',input)],wait:true}])
 const started=await r.start();let j
 for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 await r.api({aktion:'freigabe',id:started.id,anfrage:id,erlauben:false})
 const reply=r.calls[0].frames.find(f=>f.type==='control_response'&&f.response.request_id===id)
 assert.equal(reply.response.response.behavior,'deny')
 const c=r.calls[0];c.child.stdout.write(JSON.stringify({...ok(),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',0)
 assert.equal((await r.finish(started.id)).status,'fertig')
})
await test('Kiste-Hook wartet auf Nein und umgeht keine Freigabe',async()=>{
 const id='hook-1',input={command:'ssh kiste rechnen'}
 const r=rig([{events:[{type:'control_request',request_id:id,request:{subtype:'hook_callback',callback_id:'hausregeln',input:{tool_name:'Bash',tool_input:input}}}],wait:true}])
 const started=await r.start({modus:'bearbeiten'});let j
 for(let i=0;i<10;i++){await r.tick();j=await r.api({aktion:'status',id:started.id});if(j.freigaben.length)break}
 assert.equal(j.freigaben.length,1)
 await r.api({aktion:'freigabe',id:started.id,anfrage:id,erlauben:false})
 const reply=r.calls[0].frames.find(f=>f.type==='control_response');assert.equal(reply.response.response.hookSpecificOutput.permissionDecision,'deny')
 const c=r.calls[0];c.child.stdout.write(JSON.stringify({...ok(),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',0)
 await r.finish(started.id)
})
await test('Doppelte Ergebnisereignisse buchen API-Kosten nur einmal',async()=>{
 const r=rig([{events:[limit(),bad],code:1},{events:[ok(0.25),ok(999)]}])
 const j=await r.finish((await r.start()).id);assert.equal(j.kosten_usd,0.25);assert.equal(JSON.parse(r.files.get(ledgerFile)).spent_usd,0.25)
})
await test('Mehrere SDK-Ergebnisse buchen den letzten kumulativen Stand einmal; doppelte UUID wird ignoriert',async()=>{
 const r=rig([{events:[{...ok(0.01),uuid:'turn-1'},{...ok(0.02),uuid:'turn-2'},{...ok(0.03),uuid:'turn-3'},{...ok(999),uuid:'turn-3'}]}])
 await r.api({aktion:'api-modus',aktiv:true})
 const j=await r.finish((await r.start()).id)
 assert.equal(j.kosten_usd,0.03)
 const ledger=JSON.parse(r.files.get(ledgerFile));assert.equal(ledger.spent_usd,0.03);assert.equal(ledger.entries.length,1)
})
await test('Ungültige Ordner, Modelle und Bildpfade starten keine CLI',async()=>{
 const r=rig([])
 for(const data of [{ordner:'/etc'},{modell:'unbekannt'},{bilder:['../../etc/passwd']}]) await assert.rejects(r.start(data))
 assert.equal(r.calls.length,0)
})
await test('API-Route weist fremde Herkunft und ungültiges JSON zurück',async()=>{
 const context={exports:{},Buffer,require:name=>name==='next/server'?{NextResponse:{json:(value,init)=>Response.json(value,init)}}:{KonsoleFehler:class extends Error{},konsoleAktion:async data=>data}}
 vm.runInNewContext(compiled('app/api/claude-konsole/route.ts'),context)
 const POST=context.exports.POST
 const req=(body,extra={})=>new Request('http://localhost/api/claude-konsole',{method:'POST',headers:{host:'localhost','content-type':'application/json',...extra},body})
 assert.equal((await POST(req('{}',{origin:'https://fremd.example'}))).status,403)
 assert.equal((await POST(req('{}',{'sec-fetch-site':'cross-site'}))).status,403)
 assert.equal((await POST(req('{'))).status,400)
 assert.equal((await POST(req('{"aktion":"stand"}'))).status,200)
})
await test('API vorzeitig nutzt sofort eigenen Key und kehrt auf Wunsch zum Abo zurück',async()=>{
 const r=rig([{events:[ok(0.5)]},{events:[ok(99)]}])
 let stand=await r.api({aktion:'api-modus',aktiv:true});assert.equal(stand.api_vorzeitig,true);assert.equal(r.calls.length,0)
 let j=await r.finish((await r.start()).id);assert.equal(j.zugang,'api');assert.equal(r.calls[0].opts.env.ANTHROPIC_API_KEY,secret)
 const session=j.session
 stand=await r.api({aktion:'api-modus',aktiv:false});assert.equal(stand.api_vorzeitig,false)
 j=await r.finish((await r.start({session})).id);assert.equal(j.zugang,'abo');assert.equal(r.calls[1].opts.env.ANTHROPIC_API_KEY,undefined);assert.equal(r.calls[1].sid,session)
 assert.equal(JSON.parse(r.files.get(ledgerFile)).spent_usd,0.5)
})
await test('Früher API-Modus braucht einen Key und verfügbares Budget',async()=>{
 for(const options of [{key:false},{budget:0}]){
  const r=rig([],options);await assert.rejects(r.api({aktion:'api-modus',aktiv:true}));assert.equal((await r.api({aktion:'stand'})).api_vorzeitig,false);assert.equal(r.calls.length,0)
 }
 const r=rig([]);await assert.rejects(r.api({aktion:'api-modus',aktiv:'true'}))
 r.state.ledgerFault=true;await assert.rejects(r.api({aktion:'api-modus',aktiv:true}))
})
await test('Manueller Wechsel wartet auf Abschluss laufender Schritte',async()=>{
 const r=rig([{hold:true}]);await r.api({aktion:'api-modus',aktiv:true});const {id}=await r.start();await r.tick()
 await assert.rejects(r.api({aktion:'api-modus',aktiv:false}))
 const c=r.calls[0];c.child.stdout.write(JSON.stringify({...ok(0.2),session_id:c.sid})+'\n');c.child.stdout.end();c.child.emit('close',0)
 await r.finish(id);await r.api({aktion:'api-modus',aktiv:false})
})
await test('99 Prozent stammen aus Abo-Ereignissen; API-Auslastung überschreibt sie nicht',async()=>{
 const reported={type:'rate_limit_event',rate_limit_info:{status:'allowed_warning',utilization:0.99,resetsAt:1795053600}}
 const r=rig([{events:[reported,ok()]},{events:[{type:'rate_limit_event',rate_limit_info:{status:'allowed',utilization:0.1}},ok(0.1)]}])
 await r.finish((await r.start()).id)
 let stand=await r.api({aktion:'stand'});assert.equal(stand.abo_nutzung[input.modell].auslastung,0.99);assert.equal(stand.abo_nutzung[input.modell].reset,1795053600);assert.equal(typeof stand.abo_nutzung[input.modell].gemeldet,'string')
 await r.api({aktion:'api-modus',aktiv:true});await r.finish((await r.start()).id)
 stand=await r.api({aktion:'stand'});assert.equal(stand.abo_nutzung[input.modell].auslastung,0.99)
})
await test('Ohne gültige Client-Meldung wird keine Auslastung erfunden',async()=>{
 const r=rig([{events:[{type:'rate_limit_event',rate_limit_info:{status:'allowed',utilization:99}},ok()]}]);await r.finish((await r.start()).id)
 assert.equal(Object.keys((await r.api({aktion:'stand'})).abo_nutzung).length,0)
})
await test('Schlüssel entfernen setzt vorzeitigen API-Modus zurück',async()=>{
 const r=rig([]);await r.api({aktion:'api-modus',aktiv:true});const stand=await r.api({aktion:'schluessel-weg'});assert.equal(stand.api_vorzeitig,false);assert.equal(stand.schluessel,false)
})
await test('Manueller API-Modus kopiert Desktop-Sitzung ohne Abo-Aufruf',async()=>{
 const source='32345678-1234-1234-1234-123456789abc'
 const r=rig([{events:[ok(0.1)]}],{studioChats:[{id:source}]});await r.api({aktion:'api-modus',aktiv:true})
 const j=await r.finish((await r.start({session:source,quelle:'studio'})).id);assert.equal(r.calls.length,1);assert.equal(j.zugang,'api');assert.ok(r.calls[0].args.includes('--fork-session'));assert.notEqual(j.session,source)
})
console.log(count+' Szenarien bestanden; keine echten CLI-/API-Aufrufe.')
})().catch(e=>{console.error(e);process.exitCode=1})

// Filesystem behavior is checked only in a fresh synthetic temporary directory.
async function filesystemChecks() {
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
async function load(file, home) {
 const source=await fs.readFile(root+'/'+file,'utf8')
 const {outputText,diagnostics}=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}})
 assert.equal(diagnostics?.length,0)
 const context={exports:{},Buffer,require:name=>name==='node:os'?{homedir:()=>home}:require(name)}
 vm.runInNewContext(outputText,context)
 return context.exports
}
await (async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'konsole-ausbau-'))
 try {
  const project=path.join(temp,'projekt');await fs.mkdir(project)
  await fs.writeFile(path.join(project,'a.ts'),'vorher')
  await fs.writeFile(path.join(project,'c.ts'),'gelöscht')
  await fs.writeFile(path.join(project,'.env.test'),'synthetic-private-marker')
  await fs.mkdir(path.join(project,'labor-privat'));await fs.writeFile(path.join(project,'labor-privat','geheim'),'private-marker')
  await fs.mkdir(path.join(project,'unter'));await fs.writeFile(path.join(project,'unter','weg.ts'),'unterordner')
  await fs.symlink(temp,path.join(project,'ausbruch'))
  const m=await load('lib/server/claude-konsole-dateien.ts',temp)
  const snapshot=await m.sichern(project,require('node:crypto').randomUUID())
  assert.ok(![...snapshot.before.keys()].some(f=>f.includes('.env')||f.includes('labor')||f.includes('ausbruch')))
  await fs.writeFile(path.join(project,'a.ts'),'nachher')
  await fs.writeFile(path.join(project,'b.ts'),'neu')
  await fs.unlink(path.join(project,'c.ts'))
  await fs.rm(path.join(project,'unter'),{recursive:true})
  const changes=await m.aenderungen(snapshot);assert.equal(changes.length,4)
  const a=changes.find(f=>f.pfad==='a.ts'),b=changes.find(f=>f.pfad==='b.ts'),c=changes.find(f=>f.pfad==='c.ts'),sub=changes.find(f=>f.pfad==='unter/weg.ts')
  const diff=await m.vergleich(snapshot,a.id);assert.equal(diff.vorher,'vorher');assert.equal(diff.nachher,'nachher')
  await fs.writeFile(path.join(project,'a.ts'),'neuere Arbeit')
  await assert.rejects(m.rueckgaengig(snapshot,a.id),/inzwischen verändert/)
  await fs.writeFile(path.join(project,'a.ts'),'nachher');await m.rueckgaengig(snapshot,a.id)
  assert.equal(await fs.readFile(path.join(project,'a.ts'),'utf8'),'vorher')
  await m.rueckgaengig(snapshot,b.id);await assert.rejects(fs.stat(path.join(project,'b.ts')))
  await m.rueckgaengig(snapshot,c.id);assert.equal(await fs.readFile(path.join(project,'c.ts'),'utf8'),'gelöscht')
  await m.rueckgaengig(snapshot,sub.id);assert.equal(await fs.readFile(path.join(project,'unter','weg.ts'),'utf8'),'unterordner')
  await assert.rejects(m.rueckgaengig(snapshot,'unbekannt'))
  console.log('OK Sicherung, private Ausschlüsse, Vergleich, konkurrierende Änderungen und Rücknahme einschließlich gelöschtem Unterordner')
  const bigCode=compiled('lib/server/claude-konsole-dateien.ts')
  let fileReads=0,fileWrites=0
  const bigContext={exports:{},Buffer,require:name=>{
   if(name==='node:os')return {homedir:()=>'/synthetic'}
   if(name==='node:fs/promises')return {
    mkdir:async()=>{},lstat:async()=>({isSymbolicLink:()=>false}),
    readdir:async()=>Array.from({length:10001},(_,i)=>({name:`file-${i}.ts`,isSymbolicLink:()=>false,isDirectory:()=>false,isFile:()=>true})),
    stat:async()=>{fileReads++;throw Error('No file reads expected')},
    open:async()=>{fileReads++;throw Error('No file reads expected')},
    writeFile:async()=>{fileWrites++}
   }
   return require(name)
  }}
  vm.runInNewContext(bigCode,bigContext)
  await assert.rejects(bigContext.exports.sichern('/synthetic/project','count-check'),error=>error instanceof bigContext.exports.SicherungsFehler&&error.message.includes('10.000 Dateien'))
  assert.equal(fileReads,0);assert.equal(fileWrites,0)
  console.log('OK Sicherungslimit prüft 10.001 synthetische Dateien vor jedem Lesen oder Kopieren')

  // Gezielte Sicherung: nur Dateien, die geändert werden, werden unmittelbar davor kopiert.
  {
   const proj=path.join(temp,'gezielt');await fs.mkdir(path.join(proj,'sub'),{recursive:true})
   await fs.writeFile(path.join(proj,'a.ts'),'alt-a');await fs.writeFile(path.join(proj,'sub','b.ts'),'alt-b');await fs.writeFile(path.join(proj,'unberuehrt.ts'),'bleibt')
   await fs.writeFile(path.join(proj,'.env.x'),'privat');await fs.writeFile(path.join(proj,'gross.bin'),Buffer.alloc(9*1024*1024,1))
   await fs.symlink(temp,path.join(proj,'link'));await fs.symlink(path.join(proj,'a.ts'),path.join(proj,'linkdatei.ts'))
   const g=await load('lib/server/claude-konsole-dateien.ts',temp)
   const snap=await g.sichernGezielt(proj,require('node:crypto').randomUUID())
   assert.equal(snap.before.size,0)
   assert.equal((await fs.readdir(snap.dir)).filter(n=>n!=='manifest.json').length,0)
   assert.equal((await g.vorDateiaenderung(snap,path.join(proj,'a.ts'))).art,'ok')
   assert.equal((await g.vorDateiaenderung(snap,'a.ts')).art,'ok')
   assert.equal((await fs.readdir(snap.dir)).filter(n=>n!=='manifest.json').length,1)
   assert.equal((await g.vorDateiaenderung(snap,'sub/neu/c.ts')).art,'ok')
   assert.equal((await g.vorDateiaenderung(snap,'.env.x')).art,'extern')
   assert.equal((await g.vorDateiaenderung(snap,path.join(temp,'ausserhalb.txt'))).art,'extern')
   assert.equal((await g.vorDateiaenderung(snap,'../x')).art,'extern')
   assert.equal((await g.vorDateiaenderung(snap,'link/x.txt')).art,'abgelehnt')
   assert.equal((await g.vorDateiaenderung(snap,'linkdatei.ts')).art,'abgelehnt')
   assert.equal((await g.vorDateiaenderung(snap,'gross.bin')).art,'abgelehnt')
   assert.equal((await g.vorDateiaenderung(snap,'sub')).art,'abgelehnt')
   assert.equal((await g.vorDateiaenderung(snap,'')).art,'abgelehnt')
   // Änderungen durch die Dateiwerkzeuge
   await fs.writeFile(path.join(proj,'a.ts'),'neu-a')
   await fs.mkdir(path.join(proj,'sub','neu'),{recursive:true});await fs.writeFile(path.join(proj,'sub','neu','c.ts'),'neue Datei')
   await fs.writeFile(path.join(proj,'unberuehrt.ts'),'heimlich')
   let list=await g.aenderungen(snap)
   assert.equal(JSON.stringify(list.map(f=>f.pfad).sort()),JSON.stringify(['a.ts','sub/neu/c.ts']))
   const a=list.find(f=>f.pfad==='a.ts'),c=list.find(f=>f.pfad==='sub/neu/c.ts')
   assert.equal(a.art,'geaendert');assert.equal(c.art,'neu');assert.ok(a.rueckgaengig&&c.rueckgaengig)
   await g.rueckgaengig(snap,a.id);assert.equal(await fs.readFile(path.join(proj,'a.ts'),'utf8'),'alt-a')
   await g.rueckgaengig(snap,c.id);await assert.rejects(fs.stat(path.join(proj,'sub','neu','c.ts')))
   // Nach Erstellung einer Datei ist ein zweiter Edit keine Neuerfassung als "alt".
   const snap2=await g.sichernGezielt(proj,require('node:crypto').randomUUID())
   assert.equal((await g.vorDateiaenderung(snap2,'neu2.ts')).art,'ok');await fs.writeFile(path.join(proj,'neu2.ts'),'v1')
   assert.equal((await g.vorDateiaenderung(snap2,'neu2.ts')).art,'ok');await fs.writeFile(path.join(proj,'neu2.ts'),'v2')
   list=await g.aenderungen(snap2);assert.equal(list.length,1);assert.equal(list[0].art,'neu')
   // Vollsicherung vor Shell-Befehlen: bisher gesicherter Stand und neue Dateien bleiben korrekt.
   const snap3=await g.sichernGezielt(proj,require('node:crypto').randomUUID())
   assert.equal((await g.vorDateiaenderung(snap3,'a.ts')).art,'ok');await fs.writeFile(path.join(proj,'a.ts'),'zweite-aenderung')
   assert.equal((await g.vorDateiaenderung(snap3,'ganzneu.ts')).art,'ok');await fs.writeFile(path.join(proj,'ganzneu.ts'),'x')
   await g.vollSichern(snap3);await g.vollSichern(snap3)
   assert.equal(snap3.voll,true);assert.equal(snap3.before.get('a.ts').hash.length>10,true)
   assert.ok(!snap3.before.has('ganzneu.ts'));assert.ok(snap3.before.has('unberuehrt.ts'))
   await fs.writeFile(path.join(proj,'sub','b.ts'),'shell-aenderung');await fs.unlink(path.join(proj,'unberuehrt.ts'))
   assert.equal((await g.vorDateiaenderung(snap3,'spaeter-von-shell.ts')).art,'ok')
   list=await g.aenderungen(snap3)
   const names=list.map(f=>f.pfad).sort();assert.equal(JSON.stringify(names),JSON.stringify(['a.ts','ganzneu.ts','sub/b.ts','unberuehrt.ts']))
   const a3=list.find(f=>f.pfad==='a.ts');await g.rueckgaengig(snap3,a3.id)
   assert.equal(await fs.readFile(path.join(proj,'a.ts'),'utf8'),'alt-a')
   console.log('OK Gezielte Sicherung: Einzelkopie vor Änderung, Ablehnung großer/verlinkter Ziele, neue Dateien, Vollsicherung bei Bedarf und Rücknahme')
  }
  // Riesiger Projektordner: Einzelsicherung läuft ohne Verzeichnisscan, Vollsicherung wird abgelehnt.
  {
   const code=compiled('lib/server/claude-konsole-dateien.ts');let readdirs=0,opens=0
   const fileStat={isSymbolicLink:()=>false,isFile:()=>true,isDirectory:()=>false,size:3,mtimeMs:1,mode:0o100644}
   const ctx={exports:{},Buffer,require:name=>{
    if(name==='node:os')return {homedir:()=>'/synthetic'}
    if(name==='node:fs/promises')return {mkdir:async()=>{},lstat:async()=>fileStat,stat:async()=>fileStat,
     readdir:async()=>{readdirs++;return Array.from({length:10001},(_,i)=>({name:`f${i}.mp3`,isSymbolicLink:()=>false,isDirectory:()=>false,isFile:()=>true}))},
     open:async()=>{opens++;return {stat:async()=>fileStat,readFile:async()=>Buffer.from('abc'),close:async()=>{}}},writeFile:async()=>{}}
    return require(name)}}
   vm.runInNewContext(code,ctx)
   const snap=await ctx.exports.sichernGezielt('/synthetic/ki-studio','big')
   assert.equal((await ctx.exports.vorDateiaenderung(snap,'musik/lied-liste.md')).art,'ok')
   assert.equal(readdirs,0);assert.equal(opens,1)
   await assert.rejects(ctx.exports.vollSichern(snap),e=>e instanceof ctx.exports.SicherungsFehler&&e.message.includes('10.000 Dateien'))
   assert.equal(snap.voll,false)
   console.log('OK Riesiger Ordner (10.001 Dateien): Einzelsicherung ohne Scan möglich, Vollsicherung für Shell-Befehle abgelehnt')
  }

  const sessions=path.join(temp,'.claude/projects/-home-hendrik-ki-studio');await fs.mkdir(sessions,{recursive:true})
  const first='12345678-1234-1234-1234-123456789abc',second='22345678-1234-1234-1234-123456789abc'
  await fs.writeFile(path.join(sessions,first+'.jsonl'),[
   {type:'user',message:{content:'Erste synthetische Nachricht'}},
   {type:'custom-title',customTitle:'Vergebener Testtitel'},
   {type:'assistant',message:{content:'Synthetischer privater Verlauf darf nicht geliefert werden'}}
  ].map(v=>JSON.stringify(v)).join('\n'))
  await fs.writeFile(path.join(sessions,second+'.jsonl'),JSON.stringify({type:'user',message:{content:'Fallback-Titel aus erster Nachricht'}}))
  await fs.utimes(path.join(sessions,first+'.jsonl'),new Date(0),new Date(0))
  const chats=await load('lib/server/claude-konsole-chats.ts',temp)
  const list=await chats.studioChats();assert.equal(list.length,2);assert.equal(list[0].id,second)
  assert.equal(list[1].titel,'Vergebener Testtitel');assert.equal(list[0].titel,'Fallback-Titel aus erster Nachricht')
  assert.ok(!JSON.stringify(list).includes('privater Verlauf'))
  console.log('OK Chat-Metadaten: eigener Titel, erste Nachricht als Ersatz, Datum und keine Transkripte in Antworten')
 } finally { await fs.rm(temp,{recursive:true,force:true}) }
})().catch(error=>{console.error(error);process.exitCode=1})

}
await filesystemChecks()

// Verlauf über Neustarts und Website-Vorschau (früher Bereich „Code“) – nur temporäre, synthetische Dateien.
await (async()=>{
 const fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
 const temp=await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(),'konsole-verlauf-')))
 try {
  const loadIn=async(file)=>{
   const out=ts.transpileModule(fs.readFileSync(root+'/'+file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
   const context={exports:{},Buffer,URL,globalThis:{},require:name=>name==='node:os'?{homedir:()=>temp}:require(name)}
   vm.runInNewContext(out,context);return context.exports
  }
  const project=path.join(temp,'website');await fsp.mkdir(project)
  await fsp.writeFile(path.join(project,'index.html'),'<h1>vorher</h1>')
  const m=await loadIn('lib/server/claude-konsole-dateien.ts')
  const id=require('node:crypto').randomUUID()
  const snap=await m.sichern(project,id)
  await fsp.writeFile(path.join(project,'index.html'),'<h1>nachher</h1>')
  const changes=await m.aenderungen(snap);assert.equal(changes.length,1)
  await m.verlaufSpeichern(snap,{zeit:'2026-11-19T08:00:00.000Z',auftrag:'Überschrift ändern sk-ant-geheim123'})
  // „Neustart“: Sicherung nur aus verlauf.json wieder aufbauen
  const liste=await m.verlaufListe(project);assert.equal(liste.length,1);assert.equal(liste[0].id,id)
  assert.ok(!liste[0].auftrag.includes('sk-ant-geheim'))
  assert.equal(await m.verlaufLaden(id,path.join(temp,'anderes')),null)
  assert.equal(await m.verlaufLaden('../'+id,project),null)
  const geladen=await m.verlaufLaden(id,project)
  const diff=await m.vergleich(geladen,changes[0].id);assert.equal(diff.vorher,'<h1>vorher</h1>');assert.equal(diff.nachher,'<h1>nachher</h1>')
  await m.rueckgaengig(geladen,changes[0].id);await m.verlaufSpeichern(geladen)
  assert.equal(await fsp.readFile(path.join(project,'index.html'),'utf8'),'<h1>vorher</h1>')
  const danach=await m.verlaufListe(project);assert.equal(danach[0].dateien[0].rueckgaengig,false);assert.equal(danach[0].zeit,'2026-11-19T08:00:00.000Z')
  console.log('OK Verlauf: nach Neustart Vergleich und Rücknahme aus verlauf.json, fremde Ordner und Pfadtricks abgewiesen')

  const v=await loadIn('lib/server/claude-konsole-vorschau.ts')
  await fsp.writeFile(path.join(project,'.env'),'privat');await fsp.writeFile(path.join(project,'studio-daten.json'),'{}')
  await fsp.mkdir(path.join(project,'unter'));await fsp.writeFile(path.join(project,'unter','seite.html'),'<p>unter</p>')
  await fsp.writeFile(path.join(temp,'draussen.html'),'draussen');await fsp.symlink(path.join(temp,'draussen.html'),path.join(project,'link.html'))
  await fsp.writeFile(path.join(project,'skript.sh'),'echo')
  const {url,seiten}=await v.vorschauFuer(project)
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/)
  assert.deepEqual([...seiten],['index.html','unter/seite.html'])
  const get=async(rel)=>{const r=await fetch(url+rel);return {status:r.status,text:await r.text(),csp:r.headers.get('content-security-policy')}}
  const start=await get('');assert.equal(start.status,200);assert.equal(start.text,'<h1>vorher</h1>');assert.ok(start.csp.startsWith('sandbox allow-scripts'))
  assert.equal((await get('unter/seite.html')).status,200)
  for(const rel of ['.env','studio-daten.json','link.html','skript.sh','../draussen.html','%2e%2e/draussen.html'])assert.equal((await get(rel)).status,404,rel)
  assert.equal((await fetch(url.replace(/[0-9a-f]{32}/,'0'.repeat(32)))).status,404)
  const port=new URL(url).port
  const fremd=await new Promise(resolve=>require('node:http').get({host:'127.0.0.1',port,path:new URL(url).pathname,headers:{host:'boese.example:'+port}},res=>{res.resume();resolve(res.statusCode)}))
  assert.equal(fremd,403)
  assert.equal((await v.vorschauFuer(project)).url,url)
  console.log('OK Vorschau: nur geheimer Pfad, abgeschottet, keine versteckten/privaten Dateien, kein Ausbruch über Links, nur lokaler Host')
 } finally { await fsp.rm(temp,{recursive:true,force:true}) }
})().catch(error=>{console.error(error);process.exitCode=1})
