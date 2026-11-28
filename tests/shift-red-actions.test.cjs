const {test}=require('node:test');
const assert=require('node:assert/strict');
const {canReduce,replay,isReplayPrefix}=require('../shift-red-actions.js');
const terminal=value=>({kind:'terminal',value,text:value});
const category=value=>({kind:'category',value,text:value});
const rule=(label,lhs,...rhs)=>({label,lhs,rhs});
const model=(rules,tokens=[])=>({grammar:{rules},tokens});
const last=result=>result.states.at(-1);
const labels=result=>result.transitions.map(t=>t.action);
const x=terminal('x'),A=category('A'),B=category('B');

test('empty action input leaves the parser at its initial state',()=>{
  assert.deepEqual(replay('',model([])),{states:[{stack:[],offset:0,position:0}],transitions:[]});
});
test('shift preserves token text and reduction matches symbol kinds and values',()=>{
  const token={kind:'category',value:'Integer',text:'42',start:0};
  const m=model([rule('Int','E',category('Integer'))],[token]);
  assert.deepEqual(last(replay('.',m)).stack,[token]);
  assert.deepEqual(last(replay('.Int',m)).stack,[category('E')]);
  assert.equal(canReduce({stack:[x]},rule('r','S',category('x'))),false);
  assert.equal(canReduce({stack:[x]},rule('r','S',terminal('y'))),false);
  assert.equal(canReduce({stack:[],error:'bad'},rule('r','S')),false);
});
test('epsilon reductions and reductions below a stack prefix preserve positions',()=>{
  const m=model([rule('e','A'),rule('r','B',A)],[x]);
  const result=replay('.er',m);
  assert.deepEqual(last(result).stack,[x,B]);assert.equal(last(result).offset,1);
  assert.deepEqual(result.states.map(s=>s.position),[0,1,2,3]);
  assert.deepEqual(result.transitions.map(t=>[t.start,t.end]),[[0,1],[1,2],[2,3]]);
});
test('longer label is tried when a shorter reduction is unavailable',()=>{
  const result=replay('.ab',model([rule('a','A',terminal('y')),rule('ab','B',x)],[x]));
  assert.deepEqual(labels(result),['.','ab']);assert.deepEqual(last(result).stack,[B]);
});
test('backtracks when a shorter reduction leaves an unknown suffix',()=>{
  const result=replay('.aLong',model([rule('a','A',x),rule('aLong','B',x)],[x]));
  assert.deepEqual(labels(result),['.','aLong']);assert.equal(last(result).error,'');
});
test('backtracks when a later recognized reduction fails',()=>{
  const result=replay('.ab',model([rule('a','A',x),rule('b','C',terminal('y')),rule('ab','B',x)],[x]));
  assert.deepEqual(labels(result),['.','ab']);
});
test('first fully executable reading wins, rather than longest-label matching',()=>{
  const result=replay('.ab',model([rule('ab','C',x),rule('b','B',A),rule('a','A',x)],[x]));
  assert.deepEqual(labels(result),['.','a','b']);assert.deepEqual(last(result).stack,[B]);
});
test('backtracks through several alternatives and more than one action',()=>{
  const m=model([rule('a','A',x),rule('aa','B',x),rule('aaa','C',x),
    rule('b','D',A),rule('bb','E',B),rule('c','S',category('E'))],[x]);
  assert.deepEqual(labels(replay('.aabbc',m)),['.','aa','bb','c']);
});
test('equal-length labels retain grammar order (for already parsed models)',()=>{
  const m=model([rule('r','A',x),rule('r','B',x)],[x]);
  assert.deepEqual(last(replay('.r',m)).stack,[A]);
});
test('successful action strings need not finish parsing the input',()=>{
  const m=model([rule('a','A',x),rule('ab','B',x)],[x,x]);
  assert.equal(last(replay('.a',m)).error,'');assert.equal(last(replay('.a',m)).offset,1);
});
test('unknown and partial labels produce an error after the valid prefix',()=>{
  const m=model([rule('abc','A',x)],[x]);
  for(const actions of ['.ab','.unknown']) {
    const result=replay(actions,m);
    assert.deepEqual(labels(result),['.','✗']);assert.deepEqual(last(result).stack,[x]);
    assert.match(last(result).error,/Unknown action at character 2/);
    assert.equal(last(result).position,actions.length);
  }
});
test('if every reading fails, the longest executable prefix is displayed',()=>{
  const m=model([rule('a','A',x),rule('ab','B',x),rule('c','S',B)],[x]);
  const result=replay('.abc?',m);
  assert.deepEqual(labels(result),['.','ab','c','✗']);assert.deepEqual(last(result).stack,[category('S')]);
  assert.match(last(result).error,/character 5/);
});
test('failed readings at the same position retain the first diagnostic',()=>{
  const result=replay('.ab',model([rule('a','A',terminal('y')),rule('ab','B',terminal('z'))],[x]));
  assert.match(last(result).error,/Cannot reduce a:/);assert.deepEqual(last(result).stack,[x]);
});
test('underflow, wrong stack suffix, empty shift and unknown tokens preserve preceding state',()=>{
  const m=model([rule('r','S',x,x)],[x]);
  assert.match(last(replay('r',m)).error,/Cannot reduce r/);
  assert.deepEqual(last(replay('.r',m)).stack,[x]);
  assert.match(last(replay('..',m)).error,/input is empty/);
  const unknown={kind:'unknown',value:'?',text:'?'};
  const failed=last(replay('.',model([],[unknown])));
  assert.match(failed.error,/No grammar token matches/);assert.equal(failed.offset,0);assert.deepEqual(failed.stack,[]);
});
test('invalid grammars produce errors even with an empty action string',()=>{
  for(const actions of ['', '...'])assert.equal(last(replay(actions,{grammar:null,grammarError:'Bad grammar'})).error,'Bad grammar');
});
test('replaying never mutates grammar, tokens or previous replay results',()=>{
  const m=model([rule('a','A',x),rule('ab','B',x)],[x]);
  const before=JSON.stringify(m), result=replay('.a',m), snapshot=JSON.stringify(result);
  replay('.ab',m);assert.equal(JSON.stringify(m),before);assert.equal(JSON.stringify(result),snapshot);
});
test('history prefix requires identical executed actions, not just matching character positions',()=>{
  const m=model([rule('a','A',x),rule('b','B',A),rule('ab','C',x),rule('c','S',category('C'))],[x]);
  const prefix=replay('.ab',m),full=replay('.abc',m);
  assert.deepEqual(labels(prefix),['.','a','b']);assert.deepEqual(labels(full),['.','ab','c']);
  assert.equal(isReplayPrefix(prefix,full),false);
  assert.equal(isReplayPrefix(replay('.',m),full),true);
  assert.equal(isReplayPrefix(replay('.abc?',m),full),false);
  assert.equal(isReplayPrefix(full,prefix),false);
});
test('long histories do not overflow the JavaScript call stack',()=>{
  const m=model([rule('a','A',x),rule('r','A',A)],[x]);
  const result=replay('.a'+'r'.repeat(15000),m);
  assert.equal(last(result).error,'');assert.equal(result.transitions.length,15002);
});
test('memoized failed configurations avoid exponential ambiguous suffix search',()=>{
  const m=model([rule('x','A',x),rule('a','A',A),rule('aa','A',A)],[x]);
  const result=replay('.x'+'a'.repeat(80)+'?',m);
  assert.match(last(result).error,/Unknown action/);assert.equal(result.transitions.length,83);
});
// Independent, deliberately simple recursive interpreter for exhaustive small cases.
function reference(actions,m,state={stack:[],offset:0},position=0) {
  if(position===actions.length)return [];
  if(actions[position]==='.') {
    const token=m.tokens[state.offset];if(!token||token.kind==='unknown')return null;
    const rest=reference(actions,m,{stack:[...state.stack,token],offset:state.offset+1},position+1);
    return rest===null?null:['.',...rest];
  }
  for(const r of m.grammar.rules.slice().sort((a,b)=>a.label.length-b.label.length)) {
    if(!actions.startsWith(r.label,position)||state.stack.length<r.rhs.length)continue;
    const cut=state.stack.length-r.rhs.length;
    if(!r.rhs.every((s,i)=>s.kind===state.stack[cut+i].kind&&s.value===state.stack[cut+i].value))continue;
    const rest=reference(actions,m,{stack:[...state.stack.slice(0,cut),category(r.lhs)],offset:state.offset},position+r.label.length);
    if(rest!==null)return [r.label,...rest];
  }
  return null;
}
test('exhaustively agrees with first-successful-reading semantics on short ambiguous strings',()=>{
  const models=[
    model([rule('a','A',x),rule('ab','B',x),rule('b','B',A),rule('aa','A',A)],[x,x]),
    model([rule('a','A'),rule('ab','B',A),rule('b','A',B),rule('aa','B')],[])
  ];
  let words=[''];for(let n=1;n<=6;n++)for(const prefix of words.filter(w=>w.length===n-1))for(const char of '.ab')words.push(prefix+char);
  for(const m of models)for(const actions of words) {
    const expected=reference(actions,m),actual=replay(actions,m);
    if(expected===null)assert.ok(last(actual).error,actions);
    else {assert.ok(!last(actual).error,actions);assert.deepEqual(labels(actual),expected,actions);}
  }
});
