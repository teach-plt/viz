const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname,'../lr-gen.html'),'utf8');
const script = html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
const L = require('../lr-core.js');
const Layout = require('../lr-layout.js');
const ELK = require('../vendor/elk.bundled.js');
const plain = value => JSON.parse(JSON.stringify(value));
const texts = model => plain(L.available(model).map(L.actionText));
function step(model,text) { const action = L.available(model).find(a => L.actionText(a) === text); assert.ok(action, `Available: ${text}`); return L.apply(model,action); }
function finish(grammar,pick = () => 0) {
  const model = L.initial(grammar), steps = [];
  for (let i=0; i<1000; i++) {
    const actions = L.available(model);
    if (!actions.length) return {model,steps};
    const action = actions[pick(actions.length,i)]; steps.push(L.actionText(action)); L.apply(model,action);
  }
  assert.fail('Construction failed to terminate');
}
const exampleSteps = ['0 expand E','0 expand T','0 goto E','1 shift $','2 reduce accept','1 shift +','3 expand T','3 goto T','4 reduce EP','3 shift Integer','5 reduce TI','0 goto T','6 reduce ET','0 shift Integer'];
test('default grammar, column order, and the exact example step sequence',() => {
  const grammar = L.parseGrammar(L.DEFAULT_GRAMMAR);
  assert.deepEqual(plain(grammar.terminals.map(s=>s.value)),['$','+','Integer']);
  assert.deepEqual(plain(grammar.nonterminals.map(s=>s.value)),['E','T']);
  assert.deepEqual(texts(L.initial(grammar)),['0 expand E']);
  const {model,steps} = finish(grammar);
  assert.deepEqual(steps,exampleSteps); assert.equal(model.states.length,7);
  assert.equal(model.states[0].transitions.get(grammar.terminals[2].key).to,5);
  assert.equal(model.states[3].transitions.get(grammar.terminals[2].key).to,5);
  assert.ok(model.states.every(s=>!L.conflict(model,s)));
});
test('expansion gates gotos and cannot omit delayed kernel items',() => {
  const grammar=L.parseGrammar('s. S ::= A; ax. A ::= "x"; ab. A ::= B; bx. B ::= "x";');
  const model=L.initial(grammar); step(model,'0 expand S');step(model,'0 expand A');
  assert.ok(!texts(model).includes('0 shift x'));
  step(model,'0 expand B');assert.ok(texts(model).includes('0 shift x'));
  step(model,'0 shift x');assert.equal(model.states[1].kernel.length,2);
});
test('incomplete and complete kernels are not conflated',() => {
  const grammar=L.parseGrammar('p. E ::= E "+" E; n. E ::= Integer;');
  const {model}=finish(grammar);
  const afterE=model.states.filter(s=>s.kernel.some(i=>i.r===1&&i.d===1));
  assert.equal(afterE.length,2);assert.notEqual(afterE[0].key,afterE[1].key);
});
test('nullable closure, cycles, and conflicts terminate correctly',() => {
  for(const source of ['s. S ::= A; a. A ::= ; b. A ::= "x";', 's. S ::= A; a. A ::= B; b. B ::= A; e. B ::= ;']) {
    const {model}=finish(L.parseGrammar(source));assert.deepEqual(texts(model),[]);
    for(const state of model.states) assert.equal(new Set(state.items.map(i=>`${i.r}:${i.d}`)).size,state.items.length);
  }
  const rr=finish(L.parseGrammar('a. S ::= A; b. S ::= B; ax. A ::= "x"; bx. B ::= "x";')).model;
  assert.ok(rr.states.some(s=>L.conflict(rr,s)==='Reduce/reduce conflict'));
  const sr=finish(L.parseGrammar('p. E ::= E "+" E; n. E ::= Integer;')).model;
  assert.ok(sr.states.some(s=>L.conflict(sr,s)==='Shift/reduce conflict'));
});
test('all action orders yield canonical complete LR(0) closures and transitions',() => {
  const grammar=L.parseGrammar('s. S ::= C C; c. C ::= "c" C; d. C ::= "d";');
  const key=items=>items.map(i=>`${i.r}:${i.d}`).sort().join('|');
  function closure(kernel) {
    const result=kernel.map(i=>({...i})),seen=new Set(result.map(i=>`${i.r}:${i.d}`));
    for(let j=0;j<result.length;j++) {
      const symbol=grammar.rules[result[j].r].rhs[result[j].d];
      if(symbol?.kind==='n') grammar.rules.forEach((rule,r)=>{const k=`${r}:0`;if(rule.lhs===symbol.value&&!seen.has(k)){seen.add(k);result.push({r,d:0})}});
    }
    return result;
  }
  const canonical=[closure([{r:0,d:0}])],edges=[];
  for(let i=0;i<canonical.length;i++) {
    const symbols=new Map(canonical[i].map(it=>grammar.rules[it.r].rhs[it.d]).filter(Boolean).map(s=>[s.key,s]));
    for(const symbol of symbols.values()) {
      const target=closure(canonical[i].filter(it=>grammar.rules[it.r].rhs[it.d]?.key===symbol.key).map(it=>({r:it.r,d:it.d+1})));
      let index=canonical.findIndex(items=>key(items)===key(target));
      if(index<0){index=canonical.length;canonical.push(target)}
      edges.push(`${key(canonical[i])} > ${symbol.key} > ${key(target)}`);
    }
  }
  for(const seed of [1,42,2026]) {
    let random=seed;
    const {model}=finish(grammar,n=>{random=(random*1664525+1013904223)>>>0;return random%n});
    assert.deepEqual(plain(model.states.map(s=>key(s.items)).sort()),canonical.map(key).sort());
    const actual=model.states.flatMap(s=>[...s.transitions.values()].map(t=>`${key(s.items)} > ${t.symbol.key} > ${key(model.states[t.to].items)}`));
    assert.deepEqual(plain(actual.sort()),edges.sort());
  }
});
test('URL steps reconstruct the exact confirmed prefix and reject illegal actions',() => {
  const grammar=L.parseGrammar(L.DEFAULT_GRAMMAR), params=new URLSearchParams();
  params.set('grammar',L.DEFAULT_GRAMMAR);params.set('steps',JSON.stringify(exampleSteps.slice(0,9)));
  const restored=L.replay(L.parseGrammar(params.get('grammar')),JSON.parse(params.get('steps')));
  assert.equal(restored.states.length,5);assert.equal(restored.step,9);
  assert.equal(texts(restored)[0],'3 shift Integer');
  assert.throws(()=>L.replay(grammar,['0 shift Integer']),/Invalid step/);
});
test('grammar comments, punctuation, builtins, entrypoints, and reserved names',() => {
  const grammar=L.parseGrammar('/* comment */ entrypoints E; accept. Start ::= E; e. E ::= ";" String; -- comment');
  assert.equal(grammar.rules[0].lhs,"Start'");assert.equal(grammar.rules[0].label,"accept'");
  assert.equal(grammar.rules[0].rhs[0].value,'E');
  assert.deepEqual(plain(grammar.terminals.map(s=>s.value)),['$',';','String']);
  assert.throws(()=>L.parseGrammar('bad. S ::= Missing;'),/no production/);
});
test('both conflict types are reported for states that have both',() => {
  const {model}=finish(L.parseGrammar('a. S ::= A; b. S ::= B; emptyA. A ::= ; emptyB. B ::= ; x. B ::= "x";'));
  assert.match(L.conflict(model,model.states[0]),/Reduce\/reduce conflict/);
  assert.match(L.conflict(model,model.states[0]),/Shift\/reduce conflict/);
});
test('graph updates preserve planned positions, manual overrides, viewport, and routes',async () => {
  const cytoscape=require('../vendor/cytoscape.min.js');
  const graph=cytoscape({headless:true,elements:[],zoom:1,pan:{x:28,y:28},layout:{name:'preset',fit:false}});
  const layoutPlan=await Layout.plan(L,await L.canonical(L.parseGrammar(L.DEFAULT_GRAMMAR)),ELK,{width:1000,height:440});
  const graphContext=vm.createContext({graph,LR0:L,LRLayout:Layout,layoutPlan,manualPositions:new Map()});
  const renderGraph=script.slice(script.indexOf('function renderGraph() {'),script.indexOf('\nfunction render(focus'));
  vm.runInContext(`let cy=graph,grammar=LR0.parseGrammar(LR0.DEFAULT_GRAMMAR),history=[],cursor=0,current,full;
    const $=()=>({setAttribute(){}});${renderGraph}
    function update(steps){history=steps;cursor=steps.length;current=LR0.replay(grammar,steps);full=LR0.replay(grammar,steps);renderGraph();}`,graphContext);
  const update=steps=>vm.runInContext(`update(${JSON.stringify(steps)})`,graphContext);
  update([]);
  const initialPosition={...graph.getElementById('s0').position()},initialWidth=graph.getElementById('s0').data('width'),initialHeight=graph.getElementById('s0').data('height');
  update(exampleSteps.slice(0,3));
  assert.deepEqual(plain(graph.getElementById('s0').position()),initialPosition);
  assert.equal(graph.getElementById('s0').data('width'),initialWidth);assert.equal(graph.getElementById('s0').data('height'),initialHeight);
  graph.getElementById('s1').position({x:620,y:510});
  graphContext.manualPositions.set(graph.getElementById('s1').data('kernel'),{x:620,y:510});graph.pan({x:-40,y:-20});graph.zoom(.8);
  const positions=new Map(graph.nodes().map(n=>[n.id(),{...n.position()}]));
  const routes=new Map(graph.edges().map(e=>[e.id(),e.data('routeKey')]));
  update(exampleSteps.slice(0,10));
  for(const [id,position] of positions) assert.deepEqual(plain(graph.getElementById(id).position()),position);
  for(const [id,route] of routes) assert.equal(graph.getElementById(id).data('routeKey'),route);
  assert.deepEqual(graph.pan(),{x:-40,y:-20});assert.equal(graph.zoom(),.8);
  update(exampleSteps);
  assert.equal(graph.nodes().length,7);
  for(const [id,position] of positions) assert.deepEqual(plain(graph.getElementById(id).position()),position);
  // Undo changes appearance only, including the retained future graph.
  const allPositions=graph.nodes().map(n=>({...n.position()}));
  vm.runInContext('cursor=3;current=LR0.replay(grammar,history.slice(0,cursor));renderGraph();',graphContext);
  assert.deepEqual(graph.nodes().map(n=>({...n.position()})),allPositions);
  // A different construction numbers the same item sets differently. The
  // dragged state's position must follow its item-set key, not the old number.
  const alternative=L.replay(L.parseGrammar(L.DEFAULT_GRAMMAR),exampleSteps.slice(0,2));
  const alternateSteps=exampleSteps.slice(0,2);step(alternative,'0 shift Integer');alternateSteps.push('0 shift Integer');
  while(L.available(alternative).length){const action=L.available(alternative)[0];alternateSteps.push(L.actionText(action));L.apply(alternative,action)}
  const movedKey=graph.getElementById('s1').data('kernel');
  update(alternateSteps);
  const renumbered=graph.nodes().filter(n=>n.data('kernel')===movedKey);
  assert.notEqual(renumbered.id(),'s1');assert.deepEqual(plain(renumbered.position()),{x:620,y:510});
  graph.destroy();
});
// Exercise URL preferences and the DOM output without requiring a browser.
function loadPage(search='') {
  const elements=new Map();let document;
  class Element {
    constructor(tag='div') {this.tagName=tag;this.children=[];this.dataset={};this.style={setProperty(k,v){this[k]=v}};this.attributes={};this.listeners={};this.value='';this.className='';this.hidden=true;this.offsetTop=0;this.offsetHeight=34;this.offsetWidth=240;this.clientHeight=440;this.clientWidth=800;this.scrollTop=0;this.selectionStart=0;
      this.classList={add:name=>{this.className=[...new Set([...this.className.split(' ').filter(Boolean),name])].join(' ')},remove:name=>{this.className=this.className.split(' ').filter(n=>n!==name).join(' ')},contains:name=>this.className.split(' ').includes(name)};
    }
    append(...items){for(const child of items){if(child.fragment){this.append(...child.children)}else{child.parentElement=this;this.children.push(child)}}}
    replaceChildren(...items){this.children=[];this.append(...items)}
    setAttribute(name,value){this.attributes[name]=value}
    addEventListener(name,fn){this.listeners[name]=fn}
    setPointerCapture(){}
    focus(){document.activeElement=this}select(){}setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end}
    closest(selector){return selector==='.step-row'?(this.className.split(' ').includes('step-row')?this:this.parentElement?.closest(selector)):null}
    getBoundingClientRect(){return {left:20,top:20,bottom:54}}
  }
  document={activeElement:null,getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)},createElement:tag=>new Element(tag),createTextNode:text=>Object.assign(new Element(),{textContent:text}),createDocumentFragment:()=>Object.assign(new Element(),{fragment:true}),addEventListener(){}};
  const page=vm.createContext({LR0:L,LRLayout:Layout,document,window:{innerWidth:1000,innerHeight:800,addEventListener(){}},location:{search,href:'file:///lr-gen.html'+search},URL,URLSearchParams});
  vm.runInContext(script,page);
  return {get:id=>elements.get(id),run:code=>vm.runInContext(code,page)};
}
test('tooltips default on, switch off globally, and survive URL save/restore',() => {
  const page=loadPage(),host=page.get('steps-heading');host.dataset.tooltip='Keyboard help';
  assert.equal(page.get('tooltips').attributes['aria-pressed'],'true');
  page.run("showTooltip($('steps-heading'))");assert.equal(page.get('tooltip').hidden,false);
  page.get('tooltips').listeners.click();assert.equal(page.get('tooltip').hidden,true);
  page.run("showTooltip($('steps-heading'))");assert.equal(page.get('tooltip').hidden,true);
  page.get('save').listeners.click();
  const saved=new URL(page.get('url').value);assert.equal(saved.searchParams.get('tooltips'),'off');
  const restored=loadPage(saved.search);assert.equal(restored.get('tooltips').attributes['aria-pressed'],'false');
  for(const value of ['0','false','off']) assert.equal(loadPage('?tooltips='+value).get('tooltips').attributes['aria-pressed'],'false');
});
test('compact table has hover explanations and grammar errors mark the heading',() => {
  const page=loadPage();
  const headings=page.get('parse-table').children[0].children[0].children;
  assert.deepEqual(headings.map(h=>h.textContent),['State','+','Integer','$','E','T']);
  assert.equal(headings[1].dataset.tooltip,'Parser shifts token + and enters given state');
  assert.equal(headings[4].dataset.tooltip,'Parser completed E and enters given state');
  assert.equal(page.get('step-list').children[0].dataset.tooltip,'Add parse items for non-terminal E to state 0');
  page.get('grammar').value='bad grammar';page.get('grammar').listeners.input();
  assert.ok(page.get('grammar-heading').classList.contains('invalid'));
  assert.equal(page.get('grammar-heading').textContent,'ERROR IN LBNF GRAMMAR');
  page.get('grammar').value='n. E ::= Integer;';page.get('grammar').listeners.input();
  assert.ok(!page.get('grammar-heading').classList.contains('invalid'));
  assert.equal(page.get('grammar-heading').textContent,'LBNF GRAMMAR');
  page.run('readGrammar();render();confirm();confirm();confirm();confirm();');
  const rows=page.get('parse-table').children[1].children;
  const accept=rows.flatMap(row=>row.children.flatMap(cell=>cell.children)).find(span=>span.textContent==='accept');
  assert.ok(accept);assert.equal(accept.dataset.tooltip,'Parsing finished successfully');
});
test('canonical pre-planning includes exactly the final graph under different action orders',async () => {
  const grammar=L.parseGrammar('s. S ::= C C; c. C ::= "c" C; d. C ::= "d";');
  const canonical=await L.canonical(grammar);
  const edges=model=>model.states.flatMap(state=>[...state.transitions.values()].map(t=>Layout.edgeKey(state.key,t.symbol.key,model.states[t.to].key))).sort();
  for(const pick of [()=>0,n=>n-1]) {
    const {model}=finish(grammar,pick);
    assert.deepEqual(model.states.map(s=>s.key).sort(),canonical.states.map(s=>s.key).sort());
    assert.deepEqual(edges(model),edges(canonical));
  }
});
test('ELK plans reserve every state and route, fit the viewport, and anchor the initial state',async () => {
  for(const source of [L.DEFAULT_GRAMMAR,'p. E ::= E "+" E; n. E ::= Integer;','a. S ::= A; b. S ::= B; ax. A ::= "x"; bx. B ::= "x";','s. S ::= A; a. A ::= ; b. A ::= "x" A;']) {
    const model=await L.canonical(L.parseGrammar(source));
    const plan=await Layout.plan(L,model,ELK,{width:950,height:440});
    assert.equal(plan.nodes.size,model.states.length);
    assert.equal(plan.edges.size,model.states.reduce((sum,s)=>sum+s.transitions.size,0));
    const nodes=[...plan.nodes.values()];
    for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++) {
      const a=nodes[i],b=nodes[j];assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2 || Math.abs(a.y-b.y)>=(a.height+b.height)/2,'No overlapping final rectangles');
    }
    const initial=plan.nodes.get('0:0'); assert.equal(initial.x-initial.width/2,12);assert.equal(initial.y-initial.height/2,12);
    for(const route of plan.edges.values()) {assert.ok(route.points.length>=2);assert.ok(route.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));assert.ok(Number.isFinite(route.labelPosition.x));}
    const view=Layout.fit(plan.bounds,950,440);assert.ok(plan.bounds.width*view.zoom<=950);assert.ok(plan.bounds.height*view.zoom<=440);
  }
});
test('manual offsets affect incident routes only, and planning is cancellable',async () => {
  const model=await L.canonical(L.parseGrammar(L.DEFAULT_GRAMMAR));
  const plan=await Layout.plan(L,model,ELK,{width:950,height:440});
  const moved=model.states[1].key, node=plan.nodes.get(moved), positions=new Map([[moved,{x:node.x+80,y:node.y+55}]]);
  for(const route of plan.edges.values()) {
    const before=Layout.edgeGeometry(route,plan.nodes,new Map()),after=Layout.edgeGeometry(route,plan.nodes,positions);
    if(route.from!==moved&&route.to!==moved)assert.deepEqual(after,before);
    if(route.from===moved){assert.equal(after.points[0].x,before.points[0].x+80);assert.equal(after.points[0].y,before.points[0].y+55)}
    if(route.to===moved){assert.equal(after.points.at(-1).x,before.points.at(-1).x+80);assert.equal(after.points.at(-1).y,before.points.at(-1).y+55)}
  }
  assert.equal(await Layout.plan(L,model,ELK,{width:950,height:440},()=>true),null);
});
test('initial Integer, T, and E wires never cross, regardless of confirmation order',async () => {
  function intersects(a,b,c,d) {
    const within=(v,x,y)=>v>=Math.min(x,y)-1e-7&&v<=Math.max(x,y)+1e-7;
    if(a.x===b.x && c.y===d.y)return within(a.x,c.x,d.x)&&within(c.y,a.y,b.y);
    if(a.y===b.y && c.x===d.x)return within(c.x,a.x,b.x)&&within(a.y,c.y,d.y);
    if(a.x===b.x && c.x===d.x && a.x===c.x)return Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y))<Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y))-1e-7;
    if(a.y===b.y && c.y===d.y && a.y===c.y)return Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x))<Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x))-1e-7;
    return false;
  }
  const grammar=L.parseGrammar(L.DEFAULT_GRAMMAR),model=await L.canonical(grammar);
  const permutations=[['shift Integer','goto T','goto E'],['shift Integer','goto E','goto T'],['goto T','shift Integer','goto E'],['goto T','goto E','shift Integer'],['goto E','shift Integer','goto T'],['goto E','goto T','shift Integer']];
  for(const width of [320,500,768,900,1200]) {
    const plan=await Layout.plan(L,model,ELK,{width,height:440});
    for(const order of permutations) {
      const played=L.replay(grammar,['0 expand E','0 expand T',...order.map(action=>'0 '+action)]);
      const routes=[...played.states[0].transitions.values()].map(t=>plan.edges.get(Layout.edgeKey('0:0',t.symbol.key,played.states[t.to].key)));
      for(let i=0;i<routes.length;i++)for(let j=i+1;j<routes.length;j++)
        for(let a=1;a<routes[i].points.length;a++)for(let b=1;b<routes[j].points.length;b++)
          assert.ok(!intersects(routes[i].points[a-1],routes[i].points[a],routes[j].points[b-1],routes[j].points[b]),`${width}px: ${routes[i].label} and ${routes[j].label} must not cross or share a wire`);
    }
    // Fan-out correction changes routes only: every non-root rectangle keeps
    // the exact position and dimensions returned by the selected ELK layout.
    const raw=await new ELK().layout(Layout.inputGraph(L,model,plan.config,width,440));
    for(const node of raw.children) {
      if(node.id==='n0')continue;
      assert.deepEqual(plan.nodes.get(model.states[Number(node.id.slice(1))].key),{x:node.x+node.width/2,y:node.y+node.height/2,width:node.width,height:node.height});
    }
  }
});
test('flavor buttons reset construction, update the heading, and restore from saved URLs',()=>{
 const page=loadPage();page.run('confirm();confirm();');assert.equal(page.run('cursor'),2);
 assert.equal(page.get('flavor-lr0').attributes['aria-pressed'],'true');
 page.get('flavor-lr1').listeners.click();assert.equal(page.run('cursor'),0);assert.equal(page.run('history.length'),0);
 assert.equal(page.get('automaton-heading').textContent,'LR(1)-AUTOMATON');assert.equal(page.get('flavor-lr1').attributes['aria-pressed'],'true');
 assert.equal(page.run('grammar.flavor'),'lr1');
 page.run('confirm();confirm();confirm();');page.get('save').listeners.click();
 const url=new URL(page.get('url').value);assert.equal(url.searchParams.get('flavor'),'lr1');
 const restored=loadPage(url.search);assert.equal(restored.run('cursor'),3);assert.equal(restored.run('grammar.flavor'),'lr1');
 assert.equal(restored.get('automaton-heading').textContent,'LR(1)-AUTOMATON');
 restored.get('flavor-lalr1').listeners.click();assert.equal(restored.run('cursor'),0);assert.equal(restored.run('grammar.flavor'),'lalr1');
 assert.equal(restored.get('automaton-heading').textContent,'LALR(1)-AUTOMATON');
});
test('lookahead flavors reserve labels and routes for every final state',async()=>{
 for(const flavor of ['lr1','lalr1']) {
  const grammar=L.parseGrammar('s. S ::= C C; c. C ::= "c" C; d. C ::= "d";',flavor);
  const model=await L.canonical(grammar),plan=await Layout.plan(L,model,ELK,{width:1000,height:440});
  const {model:interactive}=finish(grammar);
  for(const state of interactive.states) {
   const planned=plan.nodes.get(state.key);assert.ok(planned);
   assert.ok(planned.width>=Math.max(...state.full.map(i=>L.itemText(grammar,i).length*7.25+28)));
   for(const t of state.transitions.values())assert.ok(plan.edges.has(Layout.edgeKey(state.key,t.symbol.key,interactive.states[t.to].key)));
  }
 }
});

const nodeText=node=>(node.textContent||'')+(node.children||[]).map(nodeText).join('');
function completedPage(source=L.DEFAULT_GRAMMAR,flavor='lr0') {
  const done=finish(L.parseGrammar(source,flavor));
  const page=loadPage('?'+new URLSearchParams({grammar:source,flavor,steps:JSON.stringify(done.steps)}));
  return {page,model:done.model,steps:done.steps};
}
function tableRows(page){return page.get('parse-table').children[1].children;}
function headerLabels(page){return page.get('parse-table').children[0].children[0].children.map(h=>h.textContent);}
test('headers match motto/selector order and lr-gen retains its table heading and compact credit',()=>{
  const tableHTML=fs.readFileSync(require('node:path').join(__dirname,'../table-parse.html'),'utf8');
  for(const source of [html,tableHTML]) {
    const header=source.match(/<header>[\s\S]*?<\/header>/)[0];
    assert.ok(header.indexOf('class="badge"')<header.indexOf('class="flavor-selector"'));
    assert.deepEqual([...header.matchAll(/id="flavor-([^"]+)"/g)].map(m=>m[1]),['lr0','lalr1','lr1']);
  }
  assert.match(html,/<h2>PARSE TABLE<\/h2>/);assert.ok(!html.includes('<footer>'));
  assert.match(html,/id="url"[^>]*><span class="design-credit">Design 2026<br>by Andreas Abel<\/span>/);
});
test('lr-gen classifies the complete grammar, with no negative explanation and independent pressed state',()=>{
  const page=loadPage('?grammar='+encodeURIComponent('s. S ::= A "a"; t. S ::= "b"; a. A ::= ;'));
  assert.equal(page.get('flavor-lr0').dataset.tooltip,'Grammar is not LR(0)');
  assert.equal(page.get('flavor-lr0').className,'grammar-conflict');
  assert.equal(page.get('flavor-lalr1').dataset.tooltip,'Grammar is LALR(1)');
  assert.equal(page.get('flavor-lr1').dataset.tooltip,'Grammar is LALR(1), thus also LR(1)');
  assert.equal(page.run('cursor'),0);
  page.get('flavor-lalr1').listeners.click();assert.equal(page.get('flavor-lalr1').className,'');
  assert.equal(page.get('flavor-lalr1').attributes['aria-pressed'],'true');
  page.run('confirm();confirm()');page.get('flavor-lr1').listeners.click();assert.equal(page.run('cursor'),0);
  const hard='s1. S ::= "a" A "d"; s2. S ::= "b" A "e"; s3. S ::= "a" B "e"; s4. S ::= "b" B "d"; a. A ::= "c"; b. B ::= "c";';
  page.get('grammar').value=hard;page.get('grammar').listeners.input();
  assert.equal(page.get('flavor-lalr1').dataset.tooltip,'Grammar is not LALR(1)');
  assert.equal(page.get('flavor-lr1').dataset.tooltip,'Grammar is LR(1)');
  page.get('grammar').value='p. E ::= E "+" E; n. E ::= Integer;';page.get('grammar').listeners.input();
  for(const name of ['lr0','lalr1','lr1'])assert.equal(page.get('flavor-'+name).dataset.tooltip,'Grammar is not '+L.flavorText(name));
});
test('classification caches whitespace edits, clears stale errors, and obeys Tooltips off',()=>{
  const page=loadPage(),analysis=page.run('flavorAnalysisCache');
  page.get('grammar').value+='\n';page.get('grammar').listeners.input();assert.equal(page.run('flavorAnalysisCache'),analysis);
  page.get('grammar').value='bad grammar';page.get('grammar').listeners.input();
  assert.equal(page.get('flavor-lr0').className,'');assert.match(page.get('flavor-lr0').dataset.tooltip,/classification unavailable/);
  page.get('grammar').value=L.DEFAULT_GRAMMAR;page.get('grammar').listeners.input();
  assert.equal(page.get('flavor-lr0').dataset.tooltip,'Grammar is LR(0)');
  page.run("showTooltip($('flavor-lr0'))");assert.equal(page.get('tooltip').hidden,false);
  page.get('tooltips').listeners.click();page.run("showTooltip($('flavor-lr0'))");assert.equal(page.get('tooltip').hidden,true);
  page.get('clear').listeners.click();assert.equal(page.get('flavor-lr0').dataset.tooltip,'');
});
test('completed tables place shift numbers before labels and accept under the final $ token',()=>{
  const {page,model}=completedPage('p. E ::= E "+" E; n. E ::= Integer;');
  const columns=headerLabels(page);assert.deepEqual(columns,['State','+','Integer','$','E']);
  const rows=tableRows(page);let sawConflict=false;
  for(const state of model.states)for(const [index,label] of columns.entries()) {
    if(!index)continue;const cell=rows[state.id].children[index];
    if(cell.classList.contains('cell-conflict')) {
      sawConflict=true;const entries=cell.children.map(nodeText);
      assert.match(entries[0],/^\d+$/);assert.ok(entries.slice(1).includes('p'));
      assert.equal(cell.dataset.tooltip,'Shift/reduce conflict');
      assert.ok(rows[state.id].children[0].classList.contains('state-conflict'));
    }
    assert.ok(!nodeText(cell).includes('{'));
    if(label!=='E')assert.ok(cell.classList.contains('shift-cell'));
  }
  assert.ok(sawConflict);
  const acceptRow=rows.find(row=>nodeText(row).includes('accept'));
  const acceptCell=acceptRow.children[columns.indexOf('$')];
  assert.equal(nodeText(acceptCell),'accept');assert.equal(acceptCell.children[0].dataset.tooltip,'Parsing finished successfully');
});
test('LR(1) and LALR(1) put reductions only in their lookahead columns while LR(0) uses every token',()=>{
  const source='s. S ::= A "b"; a. A ::= "a";';
  for(const flavor of ['lr0','lr1','lalr1']) {
    const {page,model}=completedPage(source,flavor),columns=headerLabels(page),rows=tableRows(page);
    const state=model.states.find(s=>[...s.reductions.keys()].some(r=>model.grammar.rules[r].label==='a'));
    const row=rows[state.id];
    const reductionColumns=columns.filter((label,i)=>i&&row.children[i].children.some(n=>nodeText(n)==='a'));
    assert.deepEqual(reductionColumns,flavor==='lr0'?['b','a','$']:['b']);
  }
});
test('undo retains gray table entries and redo restores them without rebuilding widths',()=>{
  const {page,steps}=completedPage();const columns=headerLabels(page);
  const before=page.run('[...tableColumnWidths.values()]');
  page.run('navigate(0)');
  const entries=tableRows(page).flatMap(r=>r.children.slice(1).flatMap(c=>c.children));
  assert.ok(entries.length);assert.ok(entries.every(n=>n.classList.contains('ghost')||n.textContent===' '));
  assert.ok(tableRows(page).every(r=>!r.children[0].classList.contains('state-conflict')));
  page.run('navigate('+steps.length+')');
  assert.ok(tableRows(page).flatMap(r=>r.children.slice(1).flatMap(c=>c.children)).every(n=>!n.classList.contains('ghost')));
  assert.deepEqual(headerLabels(page),columns);assert.deepEqual(page.run('[...tableColumnWidths.values()]'),before);
});
test('table columns fill the viewport, retain proportions across flavors, and resize by pointer or keyboard',()=>{
  const page=loadPage();const widths=()=>Array.from(page.run('[...tableRenderedWidths.values()]'));
  const sum=()=>widths().reduce((a,b)=>a+b,0);
  assert.ok(Math.abs(sum()-800)<1e-8);
  let headers=page.get('parse-table').children[0].children[0].children;
  const handle=headers[1].children[0],original=widths();
  handle.listeners.pointerdown({button:0,clientX:200,pointerId:1,preventDefault(){},stopPropagation(){}});
  handle.listeners.pointermove({clientX:220});handle.listeners.pointerup();
  assert.ok(Math.abs(widths()[1]-original[1]-20)<1e-8);assert.ok(Math.abs(sum()-800)<1e-8);
  const dragged=widths();page.get('flavor-lr1').listeners.click();assert.deepEqual(widths(),dragged);
  page.get('table-scroll').clientWidth=1000;page.run('applyColumnWidths()');
  widths().forEach((w,i)=>assert.ok(Math.abs(w-dragged[i]*1.25)<1e-8));
  headers=page.get('parse-table').children[0].children[0].children;
  const before=widths()[1];headers[1].children[0].listeners.keydown({key:'ArrowLeft',preventDefault(){},stopPropagation(){}});
  assert.ok(Math.abs(widths()[1]-before+8)<1e-8);assert.ok(Math.abs(sum()-1000)<1e-8);
});
test('heading-bottom handle changes all table row heights, clamps, and preserves construction state',()=>{
  const page=loadPage(),handle=page.get('row-height-divider');page.run('confirm();confirm()');
  handle.listeners.pointerdown({button:0,clientY:30,pointerId:1,preventDefault(){}});
  handle.listeners.pointermove({clientY:40});handle.listeners.pointerup();
  assert.equal(page.get('table-frame').style['--table-row-height'],'42px');assert.equal(page.run('cursor'),2);
  handle.listeners.keydown({key:'ArrowUp',shiftKey:true,preventDefault(){}});assert.equal(page.run('tableRowHeight'),34);
  page.run('setTableRowHeight(0)');assert.equal(page.run('tableRowHeight'),24);
  page.run('setTableRowHeight(999)');assert.equal(handle.attributes['aria-valuenow'],'96');
  page.get('flavor-lr1').listeners.click();assert.equal(page.run('tableRowHeight'),96);
});

test('saved LR(1) construction reuses state 5 with a connected final Integer arrow at every viewport width',async()=>{
  const steps=['0 expand E','0 expand T','0 expand E','0 expand T','0 goto E','1 shift $','2 reduce accept','1 shift +','3 expand T','3 goto T','4 reduce EP','3 shift Integer','5 reduce TI','0 goto T','6 reduce ET','0 shift Integer'];
  const grammar=L.parseGrammar(L.DEFAULT_GRAMMAR,'lr1'),canonical=L.canonicalSync(grammar);
  const before=L.replay(grammar,steps.slice(0,-1)),after=L.replay(grammar,steps);
  const symbol=grammar.terminals.find(t=>t.value==='Integer');
  assert.equal(before.states[0].transitions.has(symbol.key),false);
  assert.equal(after.states[0].transitions.get(symbol.key).to,5);
  assert.equal(before.states.length,after.states.length);
  function onBorder(point,node) {
    const dx=Math.abs(point.x-node.x),dy=Math.abs(point.y-node.y);
    return dx<=node.width/2+.1&&dy<=node.height/2+.1&&
      (Math.abs(dx-node.width/2)<.1||Math.abs(dy-node.height/2)<.1);
  }
  for(const width of [320,500,620,650,700,950,1200]) {
    const plan=await Layout.plan(L,canonical,ELK,{width,height:440});
    for(const route of plan.edges.values()) {
      assert.ok(onBorder(route.points[0],plan.nodes.get(route.from)),width+': source');
      assert.ok(onBorder(route.points.at(-1),plan.nodes.get(route.to)),width+': target');
      for(let i=1;i<route.points.length;i++) {
        const a=route.points[i-1],b=route.points[i];
        assert.ok(Math.abs(a.x-b.x)<.1||Math.abs(a.y-b.y)<.1,width+': orthogonal');
      }
    }
    const key=Layout.edgeKey(after.states[0].key,symbol.key,after.states[5].key);
    const route=plan.edges.get(key);assert.ok(route);
    assert.ok(route.points.every(p=>p.x>=0&&p.y>=0&&p.x<=plan.bounds.width&&p.y<=plan.bounds.height));
  }
  // Adding the final transition must preserve every existing node position.
  const graph=require('../vendor/cytoscape.min.js')({headless:true,elements:[],layout:{name:'preset',fit:false}});
  const layoutPlan=await Layout.plan(L,canonical,ELK,{width:650,height:440});
  const context=vm.createContext({graph,grammar,LR0:L,LRLayout:Layout,layoutPlan,manualPositions:new Map()});
  const renderGraph=script.slice(script.indexOf('function renderGraph() {'),script.indexOf('\nfunction render(focus'));
  vm.runInContext(`let cy=graph,history=[],cursor=0,current,full;const $=()=>({setAttribute(){}});${renderGraph}
    function update(steps){history=steps;cursor=steps.length;current=full=LR0.replay(grammar,steps);renderGraph();}`,context);
  vm.runInContext('update('+JSON.stringify(steps.slice(0,-1))+')',context);
  const positions=graph.nodes().map(n=>({...n.position()}));
  vm.runInContext('update('+JSON.stringify(steps)+')',context);
  assert.deepEqual(graph.nodes().map(n=>({...n.position()})),positions);
  const edge=graph.edges().filter(e=>e.data('source')==='s0'&&e.data('target')==='s5');
  assert.equal(edge.length,1);assert.ok(layoutPlan.edges.has(edge.data('routeKey')));
  graph.destroy();
});
test('invalid compact layout candidates are rejected in favor of connected routes',async()=>{
  class BrokenWrappedELK {
    constructor(){this.engine=new ELK();}
    async layout(input) {
      const graph=await this.engine.layout(input);
      if(input.layoutOptions['elk.layered.wrapping.strategy']==='MULTI_EDGE')graph.edges[0].sections[0].endPoint={x:0,y:-1000};
      return graph;
    }
  }
  const model=L.canonicalSync(L.parseGrammar(L.DEFAULT_GRAMMAR,'lr1'));
  const plan=await Layout.plan(L,model,BrokenWrappedELK,{width:650,height:440});
  assert.equal(plan.config.wrap,'OFF');
  class BrokenELK extends BrokenWrappedELK {
    async layout(input){const graph=await super.layout(input);graph.edges[0].sections[0].endPoint={x:0,y:-1000};return graph;}
  }
  await assert.rejects(Layout.plan(L,model,BrokenELK,{width:650,height:440}),/disconnected edge route/);
});

test('scrollbar width changes never feed back into the table CSS width',()=>{
  const page=loadPage(),headers=page.get('parse-table').children[0].children[0].children;
  const proportions=headers.map(cell=>cell.style.width);
  assert.ok(proportions.every(width=>width.endsWith('%')));
  assert.ok(Math.abs(proportions.reduce((sum,width)=>sum+parseFloat(width),0)-100)<1e-8);
  // At the height threshold, a transient horizontal scrollbar can cause the
  // vertical scrollbar to appear. Neither state may change the CSS geometry.
  for(const width of [799,784,799,784,800,785,800]) {
    page.get('table-scroll').clientWidth=width;page.run('applyColumnWidths()');
    assert.equal(page.get('parse-table').style.width,'100%');
    assert.deepEqual(headers.map(cell=>cell.style.width),proportions);
    const measured=Array.from(page.run('[...tableRenderedWidths.values()]'));
    assert.ok(Math.abs(measured.reduce((a,b)=>a+b,0)-width)<1e-8);
  }
  page.get('flavor-lr1').listeners.click();
  assert.deepEqual(page.get('parse-table').children[0].children[0].children.map(cell=>cell.style.width),proportions);
});
