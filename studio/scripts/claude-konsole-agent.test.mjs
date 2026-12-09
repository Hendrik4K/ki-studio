// Offline transport contract: only the external SDK query is simulated.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { query as realQuery } from '@anthropic-ai/claude-agent-sdk'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const file = fileURLToPath(new URL('../lib/server/claude-konsole-agent.ts', import.meta.url))
const tick = () => new Promise(resolve => setImmediate(resolve))
async function until(test) { for (let i=0;i<100;i++) { if(test()) return; await tick() } assert.fail('transport did not settle') }
function load(query) {
  const context = {exports:{},Buffer,AbortController,setTimeout,clearTimeout,queueMicrotask,require:name=>name==='@anthropic-ai/claude-agent-sdk'?{query}:require(name)}
  if(fs.existsSync(file)) vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,context)
  return context.exports.startAgentProzess
}
const args=['--model','claude-sonnet-5-5','--effort','medium','--append-system-prompt','Hausregeln','--permission-mode','acceptEdits','--max-budget-usd','4.25','--session-id','11111111-1111-4111-8111-111111111111']
function rig(behavior=async()=>[],config={}) {
  let opts, stopped=false
  const seen=[]
  const query=({prompt,options})=>{
    opts=options
    const gen=(async function*(){
      for await(const message of prompt){
        if(stopped) break
        seen.push(message)
        yield {type:'system',subtype:'init',session_id:config.session??options.sessionId??options.resume}
        for(const e of await behavior(options,message)) yield e
        yield {type:'result',subtype:'success',is_error:false,total_cost_usd:0.02,user_message_uuids:[message.uuid],session_id:options.sessionId}
        yield {type:'system',subtype:'session_state_changed',state:'idle',session_id:options.sessionId}
      }
    })()
    gen.initializationResult=async()=>config.initialized??{hooks_applied:true,hook_on_failure_supported:true}
    gen.close=()=>{stopped=true}
    return gen
  }
  const start=load(query)
  assert.equal(typeof start,'function','API access needs the official SDK transport')
  const child=start(config.args??args,{ANTHROPIC_API_KEY:'synthetic-test-key'},'/project','/installed/claude')
  const frames=[];let closed=false,exitCode
  createInterface({input:child.stdout}).on('line',line=>frames.push(JSON.parse(line)))
  child.on('close',code=>{closed=true;exitCode=code})
  const send=frame=>child.stdin.write(JSON.stringify(frame)+'\n')
  send({type:'control_request',request_id:'init',request:{subtype:'initialize'}})
  return {child,frames,send,seen,get options(){return opts},get closed(){return closed},get exitCode(){return exitCode}}
}
const user=text=>({type:'user',session_id:args.at(-1),message:{role:'user',content:text},parent_tool_use_id:null,client_composed:true})

// Wrong API branch, lost app policy, or dropped SDK results breaks this contract.
{
 const r=rig()
 await until(()=>r.frames.some(f=>f.type==='control_response'))
 r.send(user('erste Anfrage'))
 await until(()=>r.frames.some(f=>f.type==='result'))
 assert.equal(r.options.cwd,'/project');assert.equal(r.options.env.ANTHROPIC_API_KEY,'synthetic-test-key')
 assert.equal(r.options.maxBudgetUsd,4.25);assert.equal(r.options.permissionMode,'acceptEdits')
 assert.equal(r.options.hooks.PreToolUse[0].onFailure,'block')
 assert.deepEqual(Array.from(r.options.settingSources),['user','project','local'])
 assert.equal(r.options.systemPrompt.append,'Hausregeln')
 r.child.stdin.end();await until(()=>r.closed)
 assert.equal(r.seen.length,1)
}
// The app's existing question/backup decisions must reach the SDK unchanged.
{
 let hook,permission
 const r=rig(async options=>{
   hook=await options.hooks.PreToolUse[0].hooks[0]({hook_event_name:'PreToolUse',tool_name:'Write',tool_input:{file_path:'x'}},'tool-1',{signal:options.abortController.signal})
   permission=await options.canUseTool('AskUserQuestion',{questions:[]},{signal:options.abortController.signal,toolUseID:'tool-2'})
   return []
 })
 await until(()=>r.frames.some(f=>f.type==='control_response'))
 r.send(user('prüfen'))
 await until(()=>r.frames.some(f=>f.request?.subtype==='hook_callback'))
 let f=r.frames.find(f=>f.request?.subtype==='hook_callback')
 r.send({type:'control_response',response:{request_id:f.request_id,subtype:'success',response:{hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny'}}}})
 await until(()=>r.frames.some(f=>f.request?.subtype==='can_use_tool'))
 f=r.frames.find(f=>f.request?.subtype==='can_use_tool')
 r.send({type:'control_response',response:{request_id:f.request_id,subtype:'success',response:{behavior:'deny',message:'übersprungen'}}})
 await until(()=>r.frames.some(f=>f.type==='result'))
 assert.equal(hook.hookSpecificOutput.permissionDecision,'deny');assert.equal(permission.behavior,'deny')
 r.child.stdin.end();await until(()=>r.closed)
}
// Accepted follow-ups cannot be lost when an earlier turn finishes.
{
 const r=rig();await until(()=>r.frames.some(f=>f.type==='control_response'))
 r.send(user('eins'));r.send(user('zwei'));r.send(user('drei'));r.child.stdin.end()
 await until(()=>r.closed)
 assert.deepEqual(r.seen.map(m=>m.message.content),['eins','zwei','drei'])
 assert.equal(new Set(r.seen.map(m=>m.uuid)).size,3)
 assert.equal(r.frames.filter(f=>f.type==='result').length,3)
}
// Abort must unblock pending host decisions and terminate the real run.
{
 const r=rig(async options=>{await options.canUseTool('Bash',{command:'touch x'},{signal:options.abortController.signal,toolUseID:'x'});return []})
 await until(()=>r.frames.some(f=>f.type==='control_response'));r.send(user('warten'))
 await until(()=>r.frames.some(f=>f.request?.subtype==='can_use_tool'))
 r.child.kill('SIGTERM');await until(()=>r.closed)
 assert.equal(r.options.abortController.signal.aborted,true)
 assert.equal(r.frames.filter(f=>f.type==='result').length,0)
}
// An unexpected session must never execute tools or publish a resumable ID.
{
 let ran=false
 const r=rig(async()=>{ran=true;return []},{session:'22222222-2222-4222-8222-222222222222'})
 await until(()=>r.frames.some(f=>f.type==='control_response'));r.send(user('prüfen'));r.child.stdin.end()
 await until(()=>r.closed)
 assert.equal(ran,false,'session mismatch must stop before tool execution')
 assert.equal(r.exitCode,1)
 assert.equal(r.frames.some(f=>f.type==='system'),false)
}
// No prompt may leave the host when fail-closed hooks were not installed.
for(const initialized of [{hooks_applied:false,hook_on_failure_supported:true},{hooks_applied:true}]) {
 const r=rig(undefined,{initialized});await until(()=>r.closed)
 assert.equal(r.seen.length,0);assert.equal(r.exitCode,1)
 assert.equal(r.frames.some(f=>f.type==='control_response'),false)
}
// Read-only sessions must keep the same explicit tool and MCP boundary.
{
 const chat=[...args,'--tools','Read,Glob,Grep,WebSearch,WebFetch,AskUserQuestion','--disallowed-tools','Bash,Edit,Write','--strict-mcp-config']
 chat[chat.indexOf('--permission-mode')+1]='default'
 const r=rig(undefined,{args:chat});await until(()=>r.frames.some(f=>f.type==='control_response'))
 assert.equal(r.options.permissionMode,'default');assert.equal(r.options.strictMcpConfig,true)
 assert.deepEqual(Array.from(r.options.tools),['Read','Glob','Grep','WebSearch','WebFetch','AskUserQuestion'])
 assert.deepEqual(Array.from(r.options.disallowedTools),['Bash','Edit','Write'])
 r.child.stdin.end();await until(()=>r.closed)
}
// A cancelled SDK permission must remove the corresponding host question.
{
 const cancel=new AbortController()
 const r=rig(async options=>{await options.canUseTool('Bash',{}, {signal:cancel.signal,toolUseID:'cancelled'}).catch(()=>{});return []})
 await until(()=>r.frames.some(f=>f.type==='control_response'));r.send(user('prüfen'))
 await until(()=>r.frames.some(f=>f.request?.subtype==='can_use_tool'))
 const pending=r.frames.find(f=>f.request?.subtype==='can_use_tool')
 cancel.abort()
 await until(()=>r.frames.some(f=>f.type==='result'))
 assert.ok(r.frames.some(f=>f.type==='control_cancel_request'&&f.request_id===pending.request_id),'cancelled permission must disappear in host UI')
 r.child.stdin.end();await until(()=>r.closed)
}
// Real SDK decoder + fake CLI: host-only idle events are filtered by the SDK.
// The console needs public idle events to close its streaming input and book costs.
{
 const start=load(({prompt,options})=>realQuery({prompt,options:{...options,spawnClaudeCodeProcess:spawnOptions=>{
   const child=new EventEmitter()
   child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();child.exitCode=null;child.killed=false
   const emit=frame=>child.stdout.write(JSON.stringify(frame)+'\n')
   child.kill=()=>{if(child.killed)return false;child.killed=true;child.exitCode=1;child.stdout.end();child.emit('exit',1,null);return true}
   createInterface({input:child.stdin}).on('line',line=>{
     const f=JSON.parse(line)
     if(f.type==='control_request')emit({type:'control_response',response:{subtype:'success',request_id:f.request_id,response:{hooks_applied:true,hook_on_failure_supported:true,commands:[],models:[]}}})
     if(f.type==='user'){
       emit({type:'system',subtype:'init',session_id:args.at(-1),uuid:'init'})
       emit({type:'result',subtype:'success',is_error:false,result:'fertig',total_cost_usd:0.02,session_id:args.at(-1),uuid:'result',user_message_uuid:f.uuid})
       emit({type:'system',subtype:'session_state_changed',state:'idle',session_id:args.at(-1),uuid:'idle',...(spawnOptions.env.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS==='1'?{}:{sdk_host_only:true})})
     }
   })
   child.stdin.on('end',()=>{child.exitCode=0;child.stdout.end();setImmediate(()=>child.emit('exit',0,null))})
   return child
 }}}))
 const child=start(args,{ANTHROPIC_API_KEY:'synthetic',CLAUDE_CODE_SDK_READS_SESSION_STATE:'1'},'/project','/fake/claude')
 const frames=[];let closed=false
 createInterface({input:child.stdout}).on('line',line=>{const f=JSON.parse(line);frames.push(f);if(f.type==='system'&&f.subtype==='session_state_changed'&&f.state==='idle')child.stdin.end()})
 child.on('close',()=>{closed=true})
 child.stdin.write(JSON.stringify({type:'control_request',request_id:'init',request:{subtype:'initialize'}})+'\n')
 try{
   await until(()=>frames.some(f=>f.type==='control_response'))
   child.stdin.write(JSON.stringify(user('letzter Auftrag'))+'\n')
   await until(()=>closed)
   assert.equal(frames.filter(f=>f.type==='result').length,1)
 }finally{child.kill()}
}
console.log('OK SDK-Adapter: Freigaben, Queue, Abbruch, Session-Schutz und echter SDK-Lifecycle')
