const {test}=require('node:test');
const assert=require('node:assert/strict');
const L=require('../lr-core.js');
const distinguishing=`a. S ::= "a" A "d";
b. S ::= "b" A "e";
c. S ::= "a" B "e";
d. S ::= "b" B "d";
x. A ::= "c";
y. B ::= "c";`;
function finish(grammar,last=false) {
 const model=L.initial(grammar),steps=[];
 for(let n=0;n<5000;n++) {
  const available=L.available(model);if(!available.length)return {model,steps};
  const action=last?available.at(-1):available[0];steps.push(L.actionText(action));L.apply(model,action);
 }
 assert.fail('construction did not finish');
}
const edges=model=>model.states.flatMap(s=>[...s.transitions].map(([key,t])=>JSON.stringify([s.key,key,model.states[t.to].key]))).sort();
test('canonical LR(1) distinguishes contexts that LALR merges into a reduce/reduce conflict',()=>{
 const lr0=L.canonicalSync(L.parseGrammar(distinguishing));
 const lr1=L.canonicalSync(L.parseGrammar(distinguishing,'lr1'));
 const lalr=L.canonicalSync(L.parseGrammar(distinguishing,'lalr1'));
 assert.ok(lr0.states.some(s=>L.conflict(lr0,s).includes('Reduce/reduce')));
 assert.ok(lr1.states.every(s=>!L.conflict(lr1,s)));
 assert.ok(lalr.states.some(s=>L.conflict(lalr,s).includes('Reduce/reduce')));
 assert.ok(lr1.states.length>lalr.states.length);
 assert.equal(lalr.states.length,lr0.states.length);
 const conflict=lalr.states.find(s=>L.conflict(lalr,s));
 for(const item of L.completedItems(lalr,conflict))assert.deepEqual(item.lookaheads.map(k=>lalr.grammar.symbols.get(k).value).sort(),['d','e']);
});
test('FIRST propagates through nullable suffixes, combines tokens, and terminates on cycles',()=>{
 const grammar=L.parseGrammar('s. S ::= A B "z"; a. A ::= ; b. B ::= ;','lr1');
 const state=L.canonicalSync(grammar).states[0];
 const a=state.items.find(i=>grammar.rules[i.r].label==='a');
 assert.deepEqual(a.lookaheads.map(k=>grammar.symbols.get(k).value),['z']);
 for(const mode of ['lr1','lalr1']) {
  const g=L.parseGrammar('s. S ::= A "a"; t. S ::= A "b"; a. A ::= B; b. B ::= A; e. B ::= ;',mode);
  const m=finish(g).model;
  assert.ok(m.states[0].items.find(i=>g.rules[i.r].label==='e').lookaheads.length===2);
 }
});
test('LR(1) and LALR(1) remove spurious LR(0) shift/reduce conflicts',()=>{
 const source='s. S ::= L "=" R; r. S ::= R; l. L ::= "*" R; i. L ::= Ident; q. R ::= L;';
 for(const mode of ['lr0','lr1','lalr1']) {
  const model=L.canonicalSync(L.parseGrammar(source,mode));
  assert.equal(model.states.some(s=>!!L.conflict(model,s)),mode==='lr0');
 }
});
test('interactive construction matches preplanned states, lookaheads and routes for every flavor',async()=>{
 for(const mode of ['lr0','lr1','lalr1'])for(const source of [L.DEFAULT_GRAMMAR,distinguishing,'s. S ::= C C; c. C ::= "c" C; d. C ::= "d";']) {
  const grammar=L.parseGrammar(source,mode),canonical=await L.canonical(grammar);
  for(const last of [false,true]) {
   const {model,steps}=finish(grammar,last);
   assert.deepEqual(model.states.map(s=>s.key).sort(),canonical.states.map(s=>s.key).sort());
   assert.deepEqual(edges(model),edges(canonical));
   for(const state of model.states) {
    const expected=canonical.states.find(s=>s.key===state.key);
    assert.equal(L.kernelKey(state.items),L.kernelKey(expected.items));
   }
   assert.equal(L.replay(grammar,steps).states.length,model.states.length);
  }
 }
});
test('LR(1) item labels show aggregated lookahead sets; LR(0) labels stay unchanged',()=>{
 for(const mode of ['lr0','lr1','lalr1']) {
  const grammar=L.parseGrammar('s. S ::= A "a"; t. S ::= A "b"; a. A ::= ;',mode);
  const model=L.canonicalSync(grammar),item=model.states[0].items.find(i=>grammar.rules[i.r].label==='a');
  assert.equal(L.itemText(grammar,item),mode==='lr0'?'A → •':'A → • {a, b}');
 }
 assert.equal(L.normalizeFlavor('LALR(1)'),'lalr1');assert.equal(L.normalizeFlavor('LR(1)'),'lr1');assert.equal(L.normalizeFlavor('invalid'),'lr0');
});
test('lookahead propagation retains its own birth step for undo rendering',()=>{
 const grammar=L.parseGrammar(L.DEFAULT_GRAMMAR,'lr1'),model=L.initial(grammar);
 L.apply(model,L.available(model)[0]);
 const first=model.states[0].items.find(i=>grammar.rules[i.r].label==='EP');
 assert.equal(first.lookaheads.length,1);
 L.apply(model,L.available(model)[0]);
 assert.equal(first.lookaheads.length,2);
 assert.deepEqual(Object.values(first.lookaheadBorn).sort(),[1,2]);
 const undone=L.replay(grammar,['0 expand E']);
 assert.equal(undone.states[0].items.find(i=>grammar.rules[i.r].label==='EP').lookaheads.length,1);
});
test('layout worker constructs the selected flavor rather than falling back to LR(0)',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const script=fs.readFileSync(path.join(__dirname,'../lr-layout-worker.js'),'utf8');
 for(const flavor of ['lr0','lr1','lalr1']) {
  let result;
  const self={postMessage:value=>{result=value}};
  const context=vm.createContext({self,importScripts(){},LR0:L,ELK:{},LRLayout:{async plan(core,model){return {flavor:model.flavor,states:model.states.length}}}});
  vm.runInContext(script,context);
  await self.onmessage({data:{source:distinguishing,size:{width:1000,height:440},flavor}});
  assert.equal(result.plan.flavor,flavor);
  assert.equal(result.plan.states,L.canonicalSync(L.parseGrammar(distinguishing,flavor)).states.length);
 }
});
