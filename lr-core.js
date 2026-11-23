'use strict';
const LR0 = (() => {
const DEFAULT_GRAMMAR = `EP. E ::= E "+" T;
ET. E ::= T;
TI. T ::= Integer;`;
function readProductions(source) {
  const tokens = [];
  let i = 0;
  const fail = message => { throw new Error(`Grammar: ${message} (near character ${i + 1}).`); };
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    if (source.startsWith('--', i) || source.startsWith('//', i)) { while (i < source.length && source[i] !== '\n') i++; continue; }
    if (source.startsWith('/*', i) || source.startsWith('{-', i)) {
      const close = source.startsWith('/*', i) ? '*/' : '-}';
      const end = source.indexOf(close, i + 2);
      if (end < 0) fail('unclosed comment');
      i = end + 2; continue;
    }
    if (source[i] === '"') {
      const start = i++;
      while (i < source.length && source[i] !== '"') { if (source[i] === '\\') i++; i++; }
      if (i >= source.length) fail('unclosed terminal');
      let value;
      try { value = JSON.parse(source.slice(start, ++i)); } catch { fail('invalid quoted terminal'); }
      if (!value) fail('empty terminals are not allowed; use an empty right-hand side');
      tokens.push({kind:'terminal', value}); continue;
    }
    if (source.startsWith('::=', i)) { tokens.push({kind:'::='}); i += 3; continue; }
    if ('.;[]'.includes(source[i])) { tokens.push({kind:source[i++]}); continue; }
    const word = /^[\p{L}_][\p{L}\p{N}_'-]*/u.exec(source.slice(i));
    if (!word) fail(`unexpected ${JSON.stringify(source[i])}`);
    tokens.push({kind:'word', value:word[0]}); i += word[0].length;
  }
  let p = 0;
  function take(kind) { const t = tokens[p++]; if (!t || t.kind !== kind) throw new Error(`Grammar: expected ${kind} near ${tokens[p - 1]?.value || tokens[p - 1]?.kind || 'end of grammar'}.`); return t; }
  function category() { if (tokens[p]?.kind === '[') { p++; const name = '[' + category() + ']'; take(']'); return name; } return take('word').value; }
  const rules = [], labels = new Set();
  let entry = null;
  while (p < tokens.length) {
    if (tokens[p].value === 'entrypoints' && tokens[p + 1]?.kind !== '.') { p++; entry = category(); take(';'); continue; }
    const label = take('word').value; take('.');
    const lhs = category(); take('::=');
    const rhs = [];
    while (tokens[p] && tokens[p].kind !== ';') rhs.push(tokens[p].kind === 'terminal' ? tokens[p++] : {kind:'category', value:category()});
    take(';');
    if (labels.has(label)) throw new Error(`Grammar: duplicate action label “${label}”. Give each production a unique label.`);
    labels.add(label); rules.push({label,lhs,rhs});
  }
  if (!rules.length) throw new Error('Grammar: enter at least one labelled production.');
  const categories = new Set(rules.map(r => r.lhs));
  const builtins = new Set(['Ident','Integer','Double','String','Char']);
  for (const r of rules) for (const symbol of r.rhs) if (symbol.kind === 'category' && !categories.has(symbol.value) && !builtins.has(symbol.value)) throw new Error(`Grammar: category “${symbol.value}” has no production. Use quotes for a terminal. Custom token declarations and LBNF macros must be expanded into labelled productions.`);
  if (entry && !categories.has(entry)) throw new Error(`Grammar: entrypoint “${entry}” has no production.`);
  return {rules, start:entry || rules[0].lhs, categories};
}
const EOF = '@eof';
const FLAVORS = {'lr0':'LR(0)','lr1':'LR(1)','lalr1':'LALR(1)'};
function normalizeFlavor(value) {
  const name=String(value || '').toLowerCase().replace(/[^a-z0-9]/g,'');
  return Object.hasOwn(FLAVORS,name) ? name : 'lr0';
}
const flavorText = flavor => FLAVORS[normalizeFlavor(flavor)];
function fromParsed(parsed,{augment=true,flavor='lr0'}={}) {
  flavor=normalizeFlavor(flavor);
  let startName='Start',acceptLabel='accept';
  while(parsed.categories.has(startName))startName+="'";
  while(parsed.rules.some(r=>r.label===acceptLabel))acceptLabel+="'";
  const symbols=new Map([[EOF,{kind:'eof',value:'$',key:EOF}]]);
  function symbol(kind,value,sourceKind) {
    const key=JSON.stringify([kind,value]);
    if(!symbols.has(key))symbols.set(key,{kind,value,key,sourceKind});
    return symbols.get(key);
  }
  const rules=parsed.rules.map(r=>({...r,rhs:r.rhs.map(s=>symbol(s.kind==='terminal'||!parsed.categories.has(s.value)?'t':'n',s.value,s.kind))}));
  if(augment)rules.unshift({label:acceptLabel,lhs:startName,rhs:[symbol('n',parsed.start,'category'),symbol('t','$','terminal')]});
  const terminals=[],nonterminals=[],seen=new Set();
  if(augment){terminals.push(rules[0].rhs[1]);seen.add(rules[0].rhs[1].key);}
  for(const rule of rules) {
    const left=symbol('n',rule.lhs,'category');
    if((!augment||rule.lhs!==startName)&&!seen.has(left.key)){nonterminals.push(left);seen.add(left.key);}
    for(const s of rule.rhs)if(!seen.has(s.key)){(s.kind==='t'?terminals:nonterminals).push(s);seen.add(s.key);}
  }
  const byCategory=new Map();
  rules.forEach((r,index)=>{if(!byCategory.has(r.lhs))byCategory.set(r.lhs,[]);byCategory.get(r.lhs).push(index);});
  const initialRules=augment?[0]:byCategory.get(parsed.start);
  return {rules,terminals,nonterminals,byCategory,symbols,initialRules,flavor,augment,start:parsed.start};
}
function parseGrammar(source,flavor='lr0') {return fromParsed(readProductions(source),{flavor});}
const itemKey=item=>`${item.r}:${item.d}`;
const coreKey=items=>[...new Set(items.map(itemKey))].sort().join('|');
const kernelKey=items=>items.map(i=>itemKey(i)+(i.lookaheads?':'+JSON.stringify([...i.lookaheads].sort()):'')).sort().join('|');
const nextSymbol=(model,item)=>model.grammar.rules[item.r].rhs[item.d];
const cloneItem=item=>({...item,...(item.lookaheads?{lookaheads:[...item.lookaheads]}:{}),...(item.lookaheadBorn?{lookaheadBorn:{...item.lookaheadBorn}}:{})});
const firstCache=new WeakMap(),lalrCache=new WeakMap();
function firstSets(grammar) {
  if(firstCache.has(grammar))return firstCache.get(grammar);
  const first=new Map([...grammar.byCategory.keys()].map(n=>[n,new Set()])),nullable=new Set();
  let changed=true;
  while(changed) {
    changed=false;
    for(const rule of grammar.rules) {
      let empty=true;const target=first.get(rule.lhs);
      for(const symbol of rule.rhs) {
        const values=symbol.kind==='t'?[symbol.key]:first.get(symbol.value);
        for(const key of values)if(!target.has(key)){target.add(key);changed=true;}
        if(symbol.kind==='t'||!nullable.has(symbol.value)){empty=false;break;}
      }
      if(empty&&!nullable.has(rule.lhs)){nullable.add(rule.lhs);changed=true;}
    }
  }
  const result={first,nullable};firstCache.set(grammar,result);return result;
}
function suffixFirst(grammar,suffix,lookaheads) {
  const {first,nullable}=firstSets(grammar),result=new Set();
  for(const symbol of suffix) {
    for(const key of symbol.kind==='t'?[symbol.key]:first.get(symbol.value))result.add(key);
    if(symbol.kind==='t'||!nullable.has(symbol.value))return [...result].sort();
  }
  for(const key of lookaheads)result.add(key);
  return [...result].sort();
}
// Items with the same production and dot share one displayed lookahead set.
function mergeItems(target,additions,born) {
  let changed=false;
  for(const incoming of additions) {
    const old=target.find(i=>itemKey(i)===itemKey(incoming));
    if(!old) {
      const item=cloneItem(incoming);
      if(born!==undefined){item.born=born;item.closure=true;if(item.lookaheads)item.lookaheadBorn=Object.fromEntries(item.lookaheads.map(k=>[k,born]));}
      target.push(item);changed=true;
    } else if(incoming.lookaheads) {
      for(const key of incoming.lookaheads)if(!old.lookaheads.includes(key)) {
        old.lookaheads.push(key);old.lookaheads.sort();
        if(born!==undefined){old.lookaheadBorn||={};old.lookaheadBorn[key]=born;}
        changed=true;
      }
    }
  }
  return changed;
}
function expansion(grammar,items,category) {
  const additions=[];
  for(const item of items) {
    const rule=grammar.rules[item.r],symbol=rule.rhs[item.d];
    if(symbol?.kind!=='n'||symbol.value!==category)continue;
    const lookaheads=item.lookaheads?suffixFirst(grammar,rule.rhs.slice(item.d+1),item.lookaheads):null;
    if(lookaheads&&!lookaheads.length)continue;
    for(const r of grammar.byCategory.get(category)||[])mergeItems(additions,[{r,d:0,...(lookaheads?{lookaheads}:{})}]);
  }
  return additions;
}
function closure(grammar,kernel) {
  const items=kernel.map(cloneItem);let changed=true;
  while(changed) {
    changed=false;
    const categories=new Set(items.map(i=>grammar.rules[i.r].rhs[i.d]).filter(s=>s?.kind==='n').map(s=>s.value));
    for(const name of categories)if(mergeItems(items,expansion(grammar,items,name)))changed=true;
  }
  return items;
}
function initialKernel(grammar,mode) {
  return grammar.initialRules.map(r=>({r,d:0,...(mode!=='lr0'?{lookaheads:[EOF]}:{})}));
}
function newState(model,kernel,born) {
  const grammar=model.grammar;
  if(model.flavor==='lalr1')kernel=lalrCache.get(grammar).byCore.get(coreKey(kernel)).kernel;
  const key=model.flavor==='lalr1'?coreKey(kernel):kernelKey(kernel),reused=model.states.find(s=>s.key===key);
  if(reused)return reused;
  if(model.states.length>=4096)throw new Error('Grammar: LR automaton exceeds 4096 states.');
  const items=kernel.map(i=>({...cloneItem(i),born,closure:false,...(i.lookaheads?{lookaheadBorn:Object.fromEntries(i.lookaheads.map(k=>[k,born]))}:{})}));
  const state={id:model.states.length,key,born,kernel:kernel.map(cloneItem),items,expanded:new Map(),transitions:new Map(),reductions:new Map()};
  state.full=closure(grammar,kernel);model.states.push(state);return state;
}
function rawInitial(grammar,mode=grammar.flavor) {
  const model={grammar,flavor:mode,states:[],step:0};newState(model,initialKernel(grammar,mode),0);return model;
}
function initial(grammar) {
  if(grammar.flavor==='lalr1'&&!lalrCache.has(grammar))prepareLALR(grammar,collectSync(grammar,'lr1'));
  return rawInitial(grammar);
}
const symbolText=s=>/\s/.test(s.value)?JSON.stringify(s.value):s.value;
const actionText=a=>`${a.state} ${a.type} ${a.object}`;
function needsExpansion(model,state,symbol) {
  if(!state.expanded.has(symbol.key))return true;
  if(model.flavor==='lr0')return false;
  const expected=state.items.map(cloneItem);
  return mergeItems(expected,expansion(model.grammar,state.items,symbol.value));
}
function advance(model,items,symbol) {
  const result=[];
  for(const item of items)if(nextSymbol(model,item)?.key===symbol.key)mergeItems(result,[{r:item.r,d:item.d+1,...(item.lookaheads?{lookaheads:[...item.lookaheads]}:{})}]);
  return result;
}
function available(model) {
  const actions=[];
  for(const state of [...model.states].reverse()) {
    const symbols=[],seen=new Set();
    for(const item of state.items){const s=nextSymbol(model,item);if(s&&!seen.has(s.key)){seen.add(s.key);symbols.push(s);}}
    for(const s of symbols)if(s.kind==='n'&&needsExpansion(model,state,s))actions.push({state:state.id,type:'expand',object:symbolText(s),symbol:s});
    for(const item of state.items)if(!nextSymbol(model,item)&&!state.reductions.has(item.r)) {
      const complete=state.full.find(i=>itemKey(i)===itemKey(item));
      if(kernelKey([item])===kernelKey([complete]))actions.push({state:state.id,type:'reduce',object:model.grammar.rules[item.r].label,rule:item.r});
    }
    for(const s of symbols) {
      if(state.transitions.has(s.key)||(s.kind==='n'&&needsExpansion(model,state,s)))continue;
      if(kernelKey(advance(model,state.items,s))!==kernelKey(advance(model,state.full,s)))continue;
      actions.push({state:state.id,type:s.kind==='t'?'shift':'goto',object:symbolText(s),symbol:s});
    }
  }
  return actions;
}
function apply(model,action) {
  const state=model.states[action.state],born=++model.step;
  if(action.type==='expand') {
    state.expanded.set(action.symbol.key,born);
    mergeItems(state.items,expansion(model.grammar,state.items,action.symbol.value),born);
  } else if(action.type==='reduce')state.reductions.set(action.rule,born);
  else {
    const target=newState(model,advance(model,state.items,action.symbol),born);
    state.transitions.set(action.symbol.key,{symbol:action.symbol,to:target.id,born});
  }
  return model;
}
function replay(grammar,steps) {
  const model=initial(grammar);
  for(const text of steps){const action=available(model).find(a=>actionText(a)===text);if(!action)throw new Error(`Invalid step ${model.step+1}: ${text}`);apply(model,action);}
  return model;
}
function completedItems(model,state){return state.items.filter(i=>!nextSymbol(model,i));}
function reductionLookaheads(model,state,r) {return completedItems(model,state).find(i=>i.r===r)?.lookaheads || null;}
function conflict(model,state) {
  const reductions=completedItems(model,state),shifts=new Set(state.items.map(i=>nextSymbol(model,i)).filter(s=>s?.kind==='t').map(s=>s.key));
  let rr=false,sr=false;
  for(let i=0;i<reductions.length;i++) {
    const lookaheads=reductions[i].lookaheads;
    if(!lookaheads){rr||=reductions.length>1;sr||=shifts.size>0;continue;}
    sr||=lookaheads.some(k=>shifts.has(k));
    for(let j=i+1;j<reductions.length;j++)if(lookaheads.some(k=>reductions[j].lookaheads.includes(k)))rr=true;
  }
  return [rr?'Reduce/reduce conflict':'',sr?'Shift/reduce conflict':''].filter(Boolean).join('; ');
}
function lookaheadText(grammar,keys) {
  if(!keys)return '';
  return ' {'+[...keys].map(k=>symbolText(grammar.symbols.get(k))).sort().join(', ')+'}';
}
function reductionText(model,state,r) {return model.grammar.rules[r].label+lookaheadText(model.grammar,reductionLookaheads(model,state,r));}
function description(model,a) {
  if(!a)return `The ${flavorText(model.flavor)} automaton and parse table are complete.`;
  if(a.type==='expand')return `Add parse items for non-terminal ${a.object} to state ${a.state}`;
  if(a.type==='goto')return `State after we parsed ${a.object}`;
  if(a.type==='shift')return `State after we shift token ${a.object} in state ${a.state}`;
  const r=model.grammar.rules[a.rule];return `In state ${a.state} rule ${r.label} fires: reduce stack top ${r.rhs.map(symbolText).join(' ')||'ε'} to ${r.lhs}`;
}
function itemText(grammar,item) {
  const r=grammar.rules[item.r],pieces=r.rhs.map(symbolText);pieces.splice(item.d,0,'•');
  return `${r.lhs} → ${pieces.join(' ')}`+lookaheadText(grammar,item.lookaheads);
}
function completeState(model,state) {
  state.items=state.full.map(i=>({...cloneItem(i),born:0,closure:!state.kernel.some(k=>itemKey(k)===itemKey(i))}));
  for(const item of state.items) {
    const s=nextSymbol(model,item);
    if(s?.kind==='n')state.expanded.set(s.key,0);
    if(!s)state.reductions.set(item.r,0);
  }
}
function collectState(model,index) {
  const state=model.states[index],groups=new Map();completeState(model,state);
  for(const item of state.full){const symbol=nextSymbol(model,item);if(symbol&&!groups.has(symbol.key))groups.set(symbol.key,symbol);}
  for(const symbol of groups.values()) {
    const target=newState(model,advance(model,state.full,symbol),0);
    state.transitions.set(symbol.key,{symbol,to:target.id,born:0});
  }
}
function collectSync(grammar,mode=grammar.flavor) {
  const model=rawInitial(grammar,mode);for(let i=0;i<model.states.length;i++)collectState(model,i);return model;
}
function prepareLALR(grammar,canonical) {
  const groups=new Map(),mapping=new Map();
  for(const state of canonical.states) {
    const key=coreKey(state.kernel);
    if(!groups.has(key))groups.set(key,{id:groups.size,key,kernel:[],members:[]});
    const group=groups.get(key);group.members.push(state);mapping.set(state.id,group.id);mergeItems(group.kernel,state.kernel);
  }
  const model={grammar,flavor:'lalr1',states:[],step:0};
  for(const group of groups.values()) {
    const state={id:group.id,key:group.key,kernel:group.kernel,full:closure(grammar,group.kernel),born:0,expanded:new Map(),transitions:new Map(),reductions:new Map()};
    completeState(model,state);
    for(const member of group.members)for(const [key,t] of member.transitions) {
      const previous=state.transitions.get(key),to=mapping.get(t.to);
      if(previous&&previous.to!==to)throw new Error('Inconsistent LALR transition.');
      state.transitions.set(key,{symbol:t.symbol,to,born:0});
    }
    model.states.push(state);
  }
  lalrCache.set(grammar,{model,byCore:new Map(model.states.map(s=>[s.key,s]))});return model;
}
function canonicalSync(grammar) {
  if(grammar.flavor==='lalr1')return lalrCache.get(grammar)?.model||prepareLALR(grammar,collectSync(grammar,'lr1'));
  return collectSync(grammar);
}
async function canonical(grammar,pause=()=>Promise.resolve()) {
  if(grammar.flavor==='lalr1'&&lalrCache.has(grammar))return lalrCache.get(grammar).model;
  const model=rawInitial(grammar,grammar.flavor==='lalr1'?'lr1':grammar.flavor);
  for(let i=0;i<model.states.length;i++){collectState(model,i);if(i%32===0)await pause();}
  return grammar.flavor==='lalr1'?prepareLALR(grammar,model):model;
}
return {DEFAULT_GRAMMAR,EOF,normalizeFlavor,flavorText,fromParsed,parseGrammar,initial,available,actionText,apply,replay,conflict,completedItems,description,itemText,symbolText,kernelKey,canonical,canonicalSync,reductionLookaheads,reductionText,lookaheadText};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=LR0;
