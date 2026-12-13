import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load(file,deps={}){const context={exports:{},require:key=>deps[key]||require(key),Date,URL,TextEncoder};runInNewContext(ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText,context);return context.exports;}
const engine=load('../shared/knowledge-engine.ts');
const sales=load('../shared/sales-knowledge.ts',{'./knowledge-engine':engine,'./quote-calculator':load('../shared/quote-calculator.ts')});
const schema=load('../shared/api.interface.ts');
const messageText=load('../shared/message-text.ts');
const merge=load('../shared/message-merge.ts',{'./message-text':messageText});
const {CapturesService}=load('../server/modules/captures/captures.service.ts',{'@lark-apaas/fullstack-nestjs-core':{DRIZZLE_DATABASE:'test-db'},'@shared/knowledge-engine':engine,'@shared/api.interface':schema,'@shared/sales-knowledge':sales,'@shared/message-merge':merge,'@shared/message-text':messageText,'@server/database/schema':{waCaptures:{}}});
const make=()=>engine.normalizeKnowledgeState(sales.createDefaultWorkspaceState());
const row=state=>({id:'shared',contentHash:'v1',rawText:JSON.stringify(state)});
test('不同登录用户使用同一知识配置，客户跟进和历史报价保持各自数据',async()=>{
 const shared=make();shared.docBindings=[];shared.quoteRules[0].name='团队统一价格';
 const a=make(),b=make();a.customers=[{id:'a-private',conversationKey:'a'}];b.customers=[{id:'b-private',conversationKey:'b'}];
 // Personal records are used directly by the parser stub; capture query produces no extra contacts.
 const chain={selectDistinctOn(){return this},from(){return this},where(){return this},orderBy(){return this},as(){return this},select(){return this},limit(){return Promise.resolve([])}};
 const service=new CapturesService(chain);
 service.findWorkspaceRow=async(user,key)=>key==='__system_shared_assets_v1__'?row(shared):row(user==='a'?a:b);
 service.parseWorkspaceRow=r=>JSON.parse(r.rawText);
 const wa=await service.getWorkspace('a'),wb=await service.getWorkspace('b');
 assert.equal(wa.quoteRules[0].name,wb.quoteRules[0].name);
 assert.equal(wa.customers[0].id,'a-private');assert.equal(wb.customers[0].id,'b-private');
 assert.equal(wa.sharedVersion,'v1');
});
test('共享写入不含个人数据，旧版本和并发覆盖均拒绝',async()=>{
 const shared=make();let written;
 const db={update(){return {set(value){written=value;return {where(){return {returning:async()=>[{id:'shared'}]}}}}}}};
 const service=new CapturesService(db);service.findWorkspaceRow=async()=>row(shared);
 service.savePrivateWorkspace=async()=>{};service.getWorkspace=async()=>shared;
 const next=make();next.sharedVersion='old';next.quoteRules[0].name='新规则';next.customers=[{id:'private-contact'}];
 await assert.rejects(service.saveWorkspace('b',next),/其他同事修改/);
 next.sharedVersion='v1';await service.saveWorkspace('b',next);
 const saved=JSON.parse(written.rawText);assert.equal(saved.customers.length,0);assert.equal(saved.historicalQuotes.length,0);assert.equal(saved.searchRecords.length,0);assert.equal(saved.quoteRules[0].name,'新规则');
});

test('自定义报价配置经过共享保存和重读，空白值及整单计费方式保持不变',async()=>{
 const shared=make();let stored=row(shared);
 const db={update(){return {set(value){return {where(){return {returning:async()=>{
  stored={...stored,...value};return [{id:'shared'}];
 }}}}}}}};
 const service=new CapturesService(db);
 service.findWorkspaceRow=async()=>stored;
 service.savePrivateWorkspace=async()=>{};
 service.getWorkspace=async()=>service.parseWorkspaceRow(stored);
 const next=make();next.sharedVersion='v1';
 next.quoteRules[0]={...next.quoteRules[0],enabled:false,isDemo:false,applicability:'指定款号',
  sampleFee:null,sampleLeadDays:null,belowMoqPolicy:'block',allowedTradeTerms:['EXW'],
  addons:[{id:'setup',label:'开版费',priceDelta:400,pricingBasis:'perOrder',note:'仅首次'}]};
 const saved=await service.saveWorkspace('customer-user',next);
 assert.equal(saved.quoteRules[0].sampleFee,null);
 assert.equal(saved.quoteRules[0].addons[0].pricingBasis,'perOrder');
 assert.equal(saved.quoteRules[0].applicability,'指定款号');
 assert.equal(saved.quoteRules[0].belowMoqPolicy,'block');
});
