const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../table-parse.html'),'utf8');
const script=html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
function load(search='') {
  const elements=new Map();let document;
  class Element {
    constructor(){this.children=[];this.style={setProperty(k,v){this[k]=v}};this.attributes={};this.listeners={};this.className='';this.value='';this.scrollTop=0;this.scrollLeft=0;this.offsetTop=0;this.offsetHeight=38;this.clientHeight=344;this.selectionStart=this.selectionEnd=0;this.text='';this.classList={toggle:(name,enabled)=>{const classes=new Set(this.className.split(' ').filter(Boolean));if(enabled)classes.add(name);else classes.delete(name);this.className=[...classes].join(' ')},contains:name=>this.className.split(' ').includes(name)};}
    set textContent(value){this.text=value;this.children=[]}get textContent(){return this.text+this.children.map(c=>c.textContent).join('')}
    append(...items){for(const item of items){if(item.fragment)this.append(...item.children);else this.children.push(item)}}
    replaceChildren(...items){this.children=[];this.text='';this.append(...items)}
    setAttribute(k,v){this.attributes[k]=v}addEventListener(k,v){this.listeners[k]=v}
    focus(){document.activeElement=this}select(){this.selected=true}setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end}
  }
  document={activeElement:null,body:new Element(),listeners:{},addEventListener(name,handler){this.listeners[name]=handler},getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)},createElement(tag){return Object.assign(new Element(),{tagName:tag})},createTextNode(text){return Object.assign(new Element(),{textContent:text})},createDocumentFragment(){return Object.assign(new Element(),{fragment:true})}};
  const context=vm.createContext({LR0:require('../lr-core.js'),document,window:{innerWidth:1000,innerHeight:800,listeners:{},addEventListener(name,handler){this.listeners[name]=handler}},URL,URLSearchParams,location:{search,href:'file:///test/table-parse.html'+search}});
  vm.runInContext(script,context);
  return {field:id=>document.getElementById(id),run:code=>vm.runInContext(code,context),edit(id,text){const field=elements.get(id);field.focus();field.value=text;field.selectionStart=field.selectionEnd=text.length;field.listeners.input();return field.value},available(){return elements.get('grammar-highlight').children.filter(c=>c.className==='grammar-rule available').map(c=>c.children[0].textContent)}};
}
function setup(grammar,input) {
 const params=new URLSearchParams({grammar,input});return load('?'+params);
}
function key(page,key) {page.field('table-scroll').listeners.keydown({key,preventDefault(){}});}
function finish(page) {
 for(let i=0;i<100;i++) {
  if(page.run('accepted(activeState(),game)'))return;
  assert.ok(page.run('availableActions(activeState(),game).length')>0,'parser can progress');
  key(page,'Enter');
 }
 assert.fail('parser did not terminate');
}
test('unaugmented entrypoint kernel, closure, table headers and initial keyboard focus',()=>{
 const p=setup('s. S ::= A;\na. A ::= "x";','x');
 assert.equal(p.run('game.grammar.rules.length'),2);
 assert.equal(p.run('JSON.stringify(game.table.states[0].kernel)'),JSON.stringify([{r:0,d:0}]));
 assert.equal(p.run('game.table.states[0].items.length'),2);
 assert.equal(p.run('JSON.stringify(game.table.terminals.map(s=>s.value))'),'["x"]');
 assert.equal(p.run('JSON.stringify(game.table.nonterminals.map(s=>s.value))'),'["S","A"]');
 assert.equal(p.run('document.activeElement'),p.field('table-scroll'));
 assert.equal(p.run('availableActions(activeState(),game)[0].type'),'shift');
 assert.ok(!html.includes('id="user-input"'));
 assert.match(html,/Automate shift-reduce parsing\./);
});
test('state zero contains every entrypoint production and builtins are shift columns',()=>{
 const p=setup('i. E ::= Integer;\ne. E ::= "(" E ")";','42');
 assert.equal(p.run('game.table.states[0].kernel.length'),2);
 assert.equal(p.run('JSON.stringify(game.table.terminals.map(s=>s.value))'),'["Integer","(",")"]');
 finish(p);assert.equal(p.run('activeState().stack[0].value'),'E');
});
test('shift and reduction push and pop matching symbols and interspersed states',()=>{
 const p=setup('s. S ::= A "y";\na. A ::= "x";','xy');
 key(p,' ');assert.equal(p.run('activeState().offset'),1);assert.equal(p.run('activeState().numbers.length'),2);
 key(p,'Enter');assert.equal(p.run('activeState().stack[0].value'),'A');assert.equal(p.run('activeState().numbers[0]'),0);
 assert.equal(p.run('activeState().numbers.length'),1);
 assert.equal(p.run('availableActions(activeState(),game)[0].type'),'goto');
 key(p,'Enter');
 assert.equal(p.run('activeState().numbers[1]'),p.run('game.table.states[0].transitions.get(symbolKey({kind:"category",value:"A"})).to'));
 finish(p);assert.equal(p.run('activeState().stack.length'),1);assert.equal(p.run('activeState().numbers[0]'),0);
 assert.match(p.field('history').textContent,/S/);
});
test('epsilon and empty input finish, recursive grammar parses with explicit conflict choice',()=>{
 const p=setup('s. S ::= A;\na. A ::= ;','');finish(p);
 assert.equal(p.run('game.cursor'),3);
 const q=load();
 // The default LR(0) grammar has a shift/reduce conflict on *: choose shift.
 for(let n=0;n<100&&!q.run('accepted(activeState(),game)');n++) {
  q.run('selectedAction = Math.max(0,availableActions(activeState(),game).findIndex(a=>a.type==="shift"))');
  key(q,'Enter');
 }
 assert.equal(q.run('accepted(activeState(),game)'),true);
});
test('lookahead restricts shifts; conflicts expose and cycle all reductions and matching shift',()=>{
 const p=setup('s. S ::= A "x";\na. A ::= ;\nb. A ::= "x";','x');
 assert.match(p.run('game.table.states[0].conflict'),/Shift\/reduce/);
 assert.equal(p.run('JSON.stringify(availableActions(activeState(),game).map(a=>a.type))'),'["shift","reduce"]');
 key(p,'ArrowLeft');assert.equal(p.run('selectedAction'),1);key(p,'ArrowRight');assert.equal(p.run('selectedAction'),0);
 key(p,'ArrowRight');key(p,' ');assert.equal(p.run('activeState().stack[0].value'),'A');finish(p);
 const rr=setup('s. S ::= A;\nt. S ::= B;\na. A ::= "x";\nb. B ::= "x";','x');
 key(rr,'Enter');assert.equal(rr.run('availableActions(activeState(),game).length'),2);
 assert.match(rr.run('game.table.states[activeState().numbers.at(-1)].conflict'),/Reduce\/reduce/);
 key(rr,'ArrowRight');key(rr,'Enter');assert.equal(rr.run('activeState().stack[0].value'),'B');
 const invalid=setup('s. S ::= "x";','y');assert.equal(invalid.run('availableActions(activeState(),game).length'),0);assert.match(invalid.field('history').textContent,/ERROR/);
});
test('undo retains future, alternative action branches, and SAVE restores exact position and focus',()=>{
 const p=setup('s. S ::= A;\nt. S ::= B;\na. A ::= "x";\nb. B ::= "x";','x');
 key(p,'Enter');key(p,'Enter');key(p,'ArrowUp');
 assert.equal(p.run('game.cursor'),1);assert.equal(p.run('game.played.length'),2);
 assert.ok(p.field('history').children.some(c=>c.className.includes('future')));
 key(p,'ArrowRight');p.field('save').listeners.click();
 const url=new URL(p.field('url').value);assert.ok(p.field('url').selected);
 const restored=load(url.search);assert.equal(restored.run('game.cursor'),1);assert.equal(restored.run('game.played.length'),2);assert.equal(restored.run('selectedAction'),1);
 key(restored,'Enter');assert.equal(restored.run('game.played.length'),2);assert.equal(restored.run('activeState().stack[0].value'),'B');
});
test('grammar and input edits replay saved actions into errors and recover; whitespace preserves history',()=>{
 const p=setup('s. S ::= "x";','x');key(p,'Enter');const before=p.run('JSON.stringify(game.played)');
 p.edit('grammar',' s . S ::= "x" ; ');assert.equal(p.run('JSON.stringify(game.played)'),before);assert.equal(p.run('activeState().error'),undefined);
 p.edit('parser-input','y');assert.match(p.field('history').textContent,/ERROR/);
 p.edit('parser-input','x');assert.equal(p.run('activeState().error'),undefined);
 p.edit('grammar','broken');assert.equal(p.field('grammar').attributes['aria-invalid'],'true');assert.match(p.field('history').textContent,/ERROR/);
 p.edit('grammar','s. S ::= "x";');finish(p);
});
test('horizontal divider supports pointer and keyboard resizing with bounded percentages',()=>{
 const p=load(),game=p.field('game'),divider=p.field('table-divider');
 game.clientHeight=500;p.field('parse-table').offsetHeight=600;
 game.getBoundingClientRect=()=>({top:100,height:500});game.classList={add(){},remove(){}};divider.setPointerCapture=()=>{};
 p.run('globalThis.getComputedStyle = el => ({getPropertyValue:name=>el.style[name]||"60%"})');
 divider.listeners.pointerdown({button:0,pointerId:1,preventDefault(){}});
 divider.listeners.pointermove({clientY:350});assert.equal(game.style['--history-share'],'50%');divider.listeners.pointerup();
 divider.listeners.keydown({key:'ArrowUp',preventDefault(){}});assert.equal(game.style['--history-share'],'48%');
 divider.listeners.keydown({key:'End',preventDefault(){}});assert.equal(game.style['--history-share'],'98%');
});
test('every transition is the full advanced kernel and completed items become reductions',()=>{
 const p=load();
 assert.equal(p.run(`game.table.states.every(state => {
   const expected=state.items.filter(i=>i.d===game.grammar.rules[i.r].rhs.length).map(i=>i.r);
   if(JSON.stringify(expected)!==JSON.stringify(state.reductions))return false;
   return [...state.transitions.values()].every(t=>{
     const kernel=state.items.filter(i=>symbolKey(game.grammar.rules[i.r].rhs[i.d]||{})===symbolKey(t.symbol)).map(i=>({r:i.r,d:i.d+1}));
     return kernelKey(kernel)===kernelKey(game.table.states[t.to].kernel);
   });
 })`),true);
});
test('column splitter handles pointer dragging, keyboard resizing, and minimum widths',()=>{
  const page=load(),panels=page.field('panels'),divider=page.field('panel-divider');
  panels.getBoundingClientRect=()=>({left:100,width:1000});
  panels.style.setProperty=(name,value)=>{panels.style[name]=value};
  const classes=new Set();panels.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
  let capture;divider.setPointerCapture=id=>{capture=id};
  page.run("globalThis.getComputedStyle = el => ({getPropertyValue:name => el.style[name] || '38%'});");
  key(page,'Enter');
  let prevented=false;
  divider.listeners.pointerdown({button:0,pointerId:7,preventDefault(){prevented=true}});
  assert.ok(prevented);assert.equal(capture,7);assert.ok(classes.has('resizing'));assert.equal(page.run('document.activeElement'),divider);
  divider.listeners.pointermove({clientX:650});assert.ok(Math.abs(parseFloat(panels.style['--grammar-width'])-55)<1e-9);
  divider.listeners.pointermove({clientX:2000});assert.equal(divider.attributes['aria-valuenow'],'83');
  divider.listeners.pointerup();assert.ok(!classes.has('resizing'));
  divider.listeners.pointermove({clientX:200});assert.equal(divider.attributes['aria-valuenow'],'83');
  const resizeKey=key=>divider.listeners.keydown({key,preventDefault(){}});
  resizeKey('Home');assert.equal(divider.attributes['aria-valuenow'],'12');resizeKey('ArrowRight');assert.equal(divider.attributes['aria-valuenow'],'14');resizeKey('ArrowLeft');assert.equal(divider.attributes['aria-valuenow'],'12');resizeKey('End');assert.equal(divider.attributes['aria-valuenow'],'83');
  assert.equal(page.run('game.cursor'),1);assert.equal(page.run('game.played.length'),1);
});
test('action splitter supports dragging, keyboard input, and responsive proportions',()=>{
  const page=load(),history=page.field('history-panel'),states=page.field('states'),divider=page.field('action-divider');
  states.clientWidth=600;history.getBoundingClientRect=()=>({left:400,width:states.clientWidth});
  history.style.setProperty=(name,value)=>{history.style[name]=value};
  const classes=new Set();history.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
  divider.setPointerCapture=()=>{};
  page.run("globalThis.getComputedStyle = el => ({getPropertyValue:name => el.style[name] || (name === '--action-width' ? '86px' : '38%')});refreshActionSplit();");
  const width=()=>parseFloat(history.style['--action-width']);assert.ok(Math.abs(width()-86)<1e-9);
  key(page,'Enter');
  divider.listeners.pointerdown({button:0,pointerId:1,preventDefault(){}});
  divider.listeners.pointermove({clientX:790});divider.listeners.pointerup();
  assert.equal(divider.attributes['aria-valuenow'],'65');assert.ok(Math.abs(width()-210)<1e-9);assert.ok(!classes.has('resizing'));
  states.clientWidth=900;page.run('refreshActionSplit()');assert.ok(Math.abs(width()-315)<1e-9);
  divider.listeners.keydown({key:'ArrowRight',preventDefault(){}});assert.ok(Math.abs(width()-297)<1e-9);
  divider.listeners.keydown({key:'End',preventDefault(){}});assert.ok(Math.abs(width()-54)<1e-9);
  states.clientWidth=150;page.run('refreshActionSplit()');assert.ok(width()>=37.5-1e-9);assert.ok(states.clientWidth-width()>=82.5-1e-9);
  states.clientWidth=900;page.run('refreshActionSplit()');assert.ok(Math.abs(width()-54)<1e-9);
  assert.equal(page.run('game.cursor'),1);assert.equal(page.run('game.played.length'),1);
});
test('reduction returns to the uncovered state and exposes only the separate goto cell',()=>{
 const p=setup('s. S ::= A "y";\na. A ::= "x";','xy');
 key(p,'Enter');assert.equal(p.field('initial-action').textContent,'shift');
 key(p,'Enter');
 assert.equal(p.run('JSON.stringify(activeState().numbers)'),'[0]');
 assert.equal(p.run('JSON.stringify(activeState().stack.map(s=>s.value))'),'["A"]');
 assert.equal(p.run('activeState().offset'),1);
 assert.equal(p.run('JSON.stringify(availableActions(activeState(),game).map(a=>a.id))'),'["g:A"]');
 const rows=p.field('parse-table').children[1].children;
 assert.equal(rows[0].attributes['aria-current'],'true');
 const gotoCell=rows[0].children.at(-1);
 assert.match(gotoCell.className,/available/);assert.match(gotoCell.children[0].className,/selected/);
 assert.equal(gotoCell.children[0].attributes['aria-label'],'Goto A');
 p.field('save').listeners.click();const restored=load(new URL(p.field('url').value).search);
 assert.equal(restored.run('availableActions(activeState(),game)[0].type'),'goto');
 key(restored,' ');assert.equal(restored.run('activeState().numbers.length'),2);
 assert.equal(restored.run('activeState().offset'),1);assert.equal(restored.run('activeState().stack.length'),1);
 assert.match(restored.field('history').textContent,/goto A/);
 key(restored,'ArrowUp');assert.equal(restored.run('availableActions(activeState(),game)[0].type'),'goto');
 key(restored,'ArrowDown');assert.equal(restored.run('availableActions(activeState(),game)[0].type'),'shift');
 finish(restored);
});
test('entrypoint goto is also explicit when the unaugmented table contains one',()=>{
 const p=setup('p. S ::= S "+" T;\ns. S ::= T;\nt. T ::= "x";','x');
 key(p,'Enter');key(p,'Enter');key(p,'Enter');key(p,'Enter');
 assert.equal(p.run('activeState().stack[0].value'),'S');
 assert.equal(p.run('accepted(activeState(),game)'),false);
 assert.equal(p.run('availableActions(activeState(),game)[0].id'),'g:S');
 key(p,'Enter');assert.equal(p.run('accepted(activeState(),game)'),true);
});
test('table values keep identical element types and text as focus and parser actions change',()=>{
 const p=load();
 function layoutContent() {
  return p.field('parse-table').children[1].children.map(row=>row.children.slice(1).map(cell=>
   cell.children.map(node=>[node.tagName,node.textContent])));
 }
 const before=layoutContent();key(p,'Enter');assert.deepEqual(layoutContent(),before);
 key(p,'Enter');assert.deepEqual(layoutContent(),before);
 key(p,'Enter');assert.deepEqual(layoutContent(),before);
 key(p,'ArrowRight');assert.deepEqual(layoutContent(),before);
});
test('history labels reductions and shows green accept only when no reduce or goto remains',()=>{
 const p=setup('s. S ::= "x";','x');finish(p);
 const rows=p.field('history').children;
 assert.equal(rows[0].children[1].textContent,'red s');
 assert.equal(rows.at(-1).children[1].textContent,'accept');
 assert.match(rows.at(-1).children[1].className,/accept-action/);
 key(p,'ArrowUp');assert.ok(!p.field('history').children.find(row=>row.className.includes('current')).children[1].className.includes('accept-action'));
 const q=setup('s. S ::= S;\nx. S ::= "x";','x');
 key(q,'Enter');key(q,'Enter');
 assert.equal(q.run('availableActions(activeState(),game)[0].type'),'goto');
 assert.equal(q.run('accepted(activeState(),game)'),false);
 key(q,'Enter');
 assert.equal(q.run('availableActions(activeState(),game)[0].type'),'reduce');
 assert.equal(q.run('accepted(activeState(),game)'),false);
 assert.ok(!q.field('history').children.at(-1).children[1].className.includes('accept-action'));
});
test('table initially fits its contents up to 60%, and window resizing caps unused space',()=>{
 const p=load(),game=p.field('game'),table=p.field('parse-table'),scroll=p.field('table-scroll');
 game.clientHeight=1000;table.offsetHeight=399;scroll.offsetHeight=scroll.clientHeight=400;
 p.run('fitTableHeight()');assert.equal(game.style['--history-share'],'60%');
 // Larger windows give the extra space to grammar and history, keeping all table rows visible.
 game.clientHeight=2000;p.run('fitTableHeight()');assert.equal(game.style['--history-share'],'80%');
 // Smaller windows cap the initial table at 60% and allow scrolling.
 game.clientHeight=500;p.run('fitTableHeight()');assert.equal(game.style['--history-share'],'40%');
 p.run('setTableSplit(70)');assert.equal(game.style['--history-share'],'70%');
 game.clientHeight=1000;p.run('fitTableHeight()');assert.equal(game.style['--history-share'],'70%');
 game.clientHeight=2000;p.run('fitTableHeight()');assert.equal(game.style['--history-share'],'80%');
 // Include horizontal scrollbar thickness when fitting the table.
 scroll.offsetHeight=415;p.run('fitTableHeight()');assert.equal(game.style['--history-share'],'79.25%');
});
test('flavor controls latch, persist in URLs, and reset only when action cells change',()=>{
 const p=setup('s. S ::= "x";','x');key(p,'Enter');
 assert.equal(p.field('flavor-lr0').attributes['aria-pressed'],'true');
 p.field('flavor-lr1').listeners.click();
 assert.equal(p.run('game.cursor'),0);assert.equal(p.run('game.played.length'),0);
 assert.equal(p.field('flavor-lr1').attributes['aria-pressed'],'true');assert.equal(p.field('flavor-lr0').attributes['aria-pressed'],'false');
 key(p,'Enter');const signature=p.run('game.table.signature');
 p.field('flavor-lalr1').listeners.click();
 assert.equal(p.run('game.table.signature'),signature);assert.equal(p.run('game.cursor'),1);
 p.field('save').listeners.click();const url=new URL(p.field('url').value);assert.equal(url.searchParams.get('flavor'),'lalr1');
 const restored=load(url.search);assert.equal(restored.run('parserFlavor'),'lalr1');assert.equal(restored.run('game.cursor'),1);
 assert.equal(restored.field('parse-table').attributes['aria-label'],'LALR(1) parse table');
 finish(restored);
});
test('LR(1) and LALR(1) parser actions use lookahead without adding an EOF shift column',()=>{
 const grammar='p. E ::= E "+" T; e. E ::= T; m. T ::= T "*" A; t. T ::= A; x. A ::= "x";';
 for(const flavor of ['lr1','lalr1']) {
  const p=load('?'+new URLSearchParams({grammar,input:'x+x*x',flavor}));
  assert.ok(p.run('game.table.states.every(s=>!s.conflict)'));
  assert.equal(p.run('game.table.terminals.some(s=>s.value==="$" )'),false);
  for(let i=0;i<100&&!p.run('accepted(activeState(),game)');i++) {
   assert.equal(p.run('availableActions(activeState(),game).length'),1);
   key(p,'Enter');
  }
  assert.equal(p.run('accepted(activeState(),game)'),true);
  assert.equal(p.field('history').children.at(-1).children[1].textContent,'accept');
 }
 const p=load('?'+new URLSearchParams({grammar:'s. S ::= A "a"; a. A ::= "x";',input:'xb',flavor:'lr1'}));
 key(p,'Enter');assert.equal(p.run('availableActions(activeState(),game).length'),0);assert.match(p.field('history').textContent,/ERROR/);
});
test('LR(1) and LALR(1) parse all contexts of an LR(1)-only grammar correctly',()=>{
 const grammar='a. S ::= "a" A "d"; b. S ::= "b" A "e"; c. S ::= "a" B "e"; d. S ::= "b" B "d"; x. A ::= "c"; y. B ::= "c";';
 for(const input of ['acd','bce','ace','bcd']) {
  const p=load('?'+new URLSearchParams({grammar,input,flavor:'lr1'}));finish(p);
 }
 const p=load('?'+new URLSearchParams({grammar,input:'acd',flavor:'lalr1'}));
 key(p,'Enter');key(p,'Enter');assert.equal(p.run('availableActions(activeState(),game).length'),2);
 assert.match(p.run('game.table.states[activeState().numbers.at(-1)].conflict'),/Reduce\/reduce/);
});
function tableCell(page,state,column) {
 const table=page.field('parse-table'),headings=table.children[0].children[0].children;
 const index=headings.findIndex(cell=>(cell.attributes['aria-label']||cell.textContent)===column);
 assert.ok(index>=0,'column '+column);return table.children[1].children[state].children[index];
}
test('reductions occupy their token cells, with EOF last and no Reduce column or lookahead suffix',()=>{
 const grammar='s. S ::= A "b"; t. S ::= B; ra. A ::= "a"; rb. B ::= "a";';
 for(const flavor of ['lr0','lr1','lalr1']) {
  const p=load('?'+new URLSearchParams({grammar,input:'a',flavor}));key(p,'Enter');
  const headings=p.field('parse-table').children[0].children[0].children.map(c=>c.attributes['aria-label']||c.textContent);
  assert.deepEqual(headings,['State','b','a','$','S','A','B']);
  const state=p.run('activeState().numbers.at(-1)');
  assert.equal(tableCell(p,state,'b').textContent,flavor==='lr0'?'ra rb':'ra');
  assert.equal(tableCell(p,state,'$').textContent,flavor==='lr0'?'ra rb':'rb');
  assert.equal(tableCell(p,state,'a').textContent,flavor==='lr0'?'ra rb':'');
  for(const token of ['b','a','$'])assert.equal(tableCell(p,state,token).className.includes('cell-conflict'),flavor==='lr0');
  assert.ok(!p.field('parse-table').textContent.includes('{'));
 }
});
test('shift/reduce conflicts share one cell and keyboard selection frames each entry',()=>{
 const grammar='s. S ::= A "x"; empty. A ::= ; x. A ::= "x";';
 const p=load('?'+new URLSearchParams({grammar,input:'x',flavor:'lr1'})),cell=tableCell(p,0,'x');
 const target=p.run('game.table.states[0].transitions.get(symbolKey(game.tokens[0])).to');
 assert.equal(cell.textContent,target+' empty');assert.match(cell.className,/cell-conflict/);
 assert.match(cell.title,/Shift\/reduce/);assert.equal(cell.children[1].textContent,' ');
 assert.match(cell.children[0].className,/selected/);assert.ok(!cell.children[2].className.includes('selected'));
 key(p,'ArrowRight');const selected=tableCell(p,0,'x');
 assert.ok(!selected.children[0].className.includes('selected'));assert.match(selected.children[2].className,/selected/);
 assert.equal(tableCell(p,0,'$').textContent,'');assert.ok(!tableCell(p,0,'$').className.includes('cell-conflict'));
 key(p,'ArrowRight');key(p,'Enter');assert.equal(p.run('activeState().offset'),1);
});
test('only reductions in the actual lookahead column are executable',()=>{
 const grammar='s. S ::= A "b"; t. S ::= B; ra. A ::= "a"; rb. B ::= "a";';
 for(const input of ['a','ab']) {
  const p=load('?'+new URLSearchParams({grammar,input,flavor:'lr1'}));key(p,'Enter');
  const state=p.run('activeState().numbers.at(-1)'),eof=tableCell(p,state,'$'),b=tableCell(p,state,'b');
  assert.equal(eof.children[0].disabled,input!=='a');assert.equal(b.children[0].disabled,input!=='ab');
  assert.match((input==='a'?eof:b).children[0].className,/selected/);
  finish(p);assert.equal(p.field('history').children.at(-1).children[1].textContent,'accept');
 }
});
test('column ratios stay fixed across flavors and scale with the table viewport',()=>{
 const p=setup('s. S ::= A "b"; t. S ::= B; ra. A ::= "a"; rb. B ::= "a";','a');
 const widths=()=>p.field('parse-table').children[0].children[0].children.map(cell=>cell.style.width);
 p.field('table-scroll').clientWidth=700;p.run('applyColumnWidths()');
 const before=widths(),total=p.field('parse-table').style.width;
 p.field('flavor-lr1').listeners.click();assert.deepEqual(widths(),before);assert.equal(p.field('parse-table').style.width,total);
 key(p,'Enter');assert.deepEqual(widths(),before);
 p.field('flavor-lalr1').listeners.click();assert.deepEqual(widths(),before);
 p.field('flavor-lr0').listeners.click();key(p,'Enter');key(p,'ArrowRight');assert.deepEqual(widths(),before);
 p.field('table-scroll').clientWidth=1400;p.run('renderTable(activeState())');
 widths().forEach((width,index)=>assert.ok(Math.abs(parseFloat(width)-parseFloat(before[index])*2)<1e-8));
 assert.equal(p.field('parse-table').style.width,'1400px');
 p.field('table-scroll').clientWidth=350;p.run('applyColumnWidths()');
 widths().forEach((width,index)=>assert.ok(Math.abs(parseFloat(width)-parseFloat(before[index])/2)<1e-8));
 assert.equal(p.field('parse-table').style.width,'350px');
});
test('table columns support pointer and keyboard resizing without changing parsing history',()=>{
 const p=setup('s. S ::= "a";','a');key(p,'Enter');
 const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} ≈ ${expected}`);
 const header=()=>p.field('parse-table').children[0].children[0].children;
 p.field('table-scroll').clientWidth=800;p.run('applyColumnWidths()');
 const before=header().map(cell=>cell.style.width),total=parseFloat(p.field('parse-table').style.width);
 const handle=header()[1].children.at(-1),box=p.field('table-scroll');
 const classes=new Set();box.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
 let capture;handle.setPointerCapture=id=>{capture=id};
 const event={preventDefault(){},stopPropagation(){}};
 handle.listeners.pointerdown({...event,button:0,pointerId:42,clientX:100});
 assert.equal(capture,42);assert.ok(classes.has('column-resizing'));
 handle.listeners.pointermove({clientX:160});
 near(parseFloat(header()[1].style.width),parseFloat(before[1])+60);
 assert.equal(parseFloat(p.field('parse-table').style.width),total);
 near(parseFloat(header()[0].style.width),parseFloat(before[0]));near(parseFloat(header()[2].style.width),parseFloat(before[2])-60);
 handle.listeners.pointerup();assert.ok(!classes.has('column-resizing'));
 handle.listeners.pointermove({clientX:180});near(parseFloat(header()[1].style.width),parseFloat(before[1])+60);
 let stopped=false;handle.listeners.keydown({...event,key:'ArrowLeft',stopPropagation(){stopped=true}});
 assert.ok(stopped);near(parseFloat(header()[1].style.width),parseFloat(before[1])+52);
 handle.listeners.keydown({...event,key:'ArrowRight',shiftKey:true});near(parseFloat(header()[1].style.width),parseFloat(before[1])+84);
 assert.equal(p.run('game.cursor'),1);assert.equal(p.run('game.played.length'),1);
 p.field('flavor-lr1').listeners.click();near(parseFloat(header()[1].style.width),parseFloat(before[1])+84);
 p.run("resizeTableColumn(tableColumnKey(game.table.tokenColumns[0]),1)");near(parseFloat(header()[1].style.width),48);
 assert.equal(header()[1].children.at(-1).attributes['aria-valuenow'],'48');
 p.field('table-scroll').clientWidth=1600;p.run('applyColumnWidths()');
 near(parseFloat(header()[1].style.width),96);assert.equal(p.field('parse-table').style.width,'1600px');
});
test('shift actions precede reductions and are selected by default in conflicts',()=>{
 const grammar='s. S ::= A "x"; empty. A ::= ; x. A ::= "x";';
 for(const flavor of ['lr0','lr1','lalr1']) {
  const p=load('?'+new URLSearchParams({grammar,input:'x',flavor}));
  assert.equal(p.run('availableActions(activeState(),game)[selectedAction].type'),'shift');
  assert.equal(tableCell(p,0,'x').children[0].attributes['aria-label'],'Shift x');
  key(p,' ');assert.equal(p.run('activeState().offset'),1);assert.equal(p.run('activeState().stack[0].text'),'x');
 }
});
test('Down Arrow redoes existing history and executes a new action at its end',()=>{
 const p=setup('s. S ::= A "y"; a. A ::= "x";','xy');
 key(p,'ArrowDown');assert.equal(p.run('game.cursor'),1);assert.equal(p.run('game.played.length'),1);
 key(p,'ArrowUp');key(p,'ArrowDown');assert.equal(p.run('game.cursor'),1);assert.equal(p.run('game.played.length'),1);
 key(p,'ArrowDown');assert.equal(p.run('game.cursor'),2);assert.equal(p.run('availableActions(activeState(),game)[0].type'),'goto');
 key(p,'ArrowDown');assert.equal(p.run('game.cursor'),3);
 key(p,'ArrowDown');key(p,'ArrowDown');assert.equal(p.run('accepted(activeState(),game)'),true);
 const count=p.run('game.cursor');key(p,'ArrowDown');assert.equal(p.run('game.cursor'),count);
});
test('the heading divider adjusts all table row heights with pointer and keyboard controls',()=>{
 const p=setup('s. S ::= "x";','x');key(p,'Enter');
 const handle=p.field('row-height-divider'),game=p.field('game'),classes=new Set();
 game.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
 let capture;handle.setPointerCapture=id=>{capture=id};
 handle.listeners.pointerdown({button:0,clientY:100,pointerId:42,preventDefault(){}});
 assert.equal(capture,42);assert.ok(classes.has('row-resizing'));
 handle.listeners.pointermove({clientY:108});assert.equal(game.style['--table-row-height'],'40px');
 handle.listeners.pointerup();assert.ok(!classes.has('row-resizing'));
 handle.listeners.pointermove({clientY:200});assert.equal(game.style['--table-row-height'],'40px');
 const event={preventDefault(){},stopPropagation(){}};
 handle.listeners.keydown({...event,key:'ArrowUp'});assert.equal(game.style['--table-row-height'],'38px');
 handle.listeners.keydown({...event,key:'ArrowDown',shiftKey:true});assert.equal(game.style['--table-row-height'],'46px');
 assert.equal(handle.attributes['aria-valuenow'],'46');assert.equal(p.run('game.cursor'),1);assert.equal(p.run('game.played.length'),1);
 p.field('flavor-lr1').listeners.click();assert.equal(game.style['--table-row-height'],'46px');
 p.run('setTableRowHeight(200)');assert.equal(game.style['--table-row-height'],'96px');
 p.run('setTableRowHeight(0)');assert.equal(game.style['--table-row-height'],'24px');
});
test('blank Stack.Input space focuses its keyboard controls without changing the parser position',()=>{
 const p=setup('s. S ::= "x";','x'),states=p.field('states'),input=p.field('parser-input');
 input.focus();states.listeners.click({target:p.field('trace')});
 assert.equal(p.run('document.activeElement'),states);assert.equal(p.run('game.cursor'),0);
 states.listeners.keydown({key:'ArrowDown',target:states,preventDefault(){}});
 assert.equal(p.run('game.cursor'),1);assert.equal(p.run('document.activeElement'),states);
 states.listeners.click({target:states});assert.equal(p.run('game.cursor'),1);
 input.focus();states.listeners.click({target:input});assert.equal(p.run('document.activeElement'),input);
 states.listeners.keydown({key:'ArrowDown',target:input,preventDefault(){assert.fail('parser input key was intercepted')}});
 assert.equal(p.run('game.cursor'),1);
});
test('the upper heading divider resizes grammar, history and heading lines independently of table rows',()=>{
 const p=setup('s. S ::= "x";','x');key(p,'Enter');
 const handle=p.field('upper-row-height-divider'),game=p.field('game'),classes=new Set();
 game.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
 handle.setPointerCapture=()=>{};
 handle.listeners.pointerdown({button:0,clientY:100,pointerId:1,preventDefault(){}});
 assert.ok(classes.has('upper-row-resizing'));handle.listeners.pointermove({clientY:108});
 assert.equal(game.style['--row-height'],'40px');assert.equal(game.style['--heading-height'],'50px');
 assert.equal(p.run('tableRowHeight'),32);assert.equal(p.run('game.cursor'),1);
 handle.listeners.pointercancel();assert.ok(!classes.has('upper-row-resizing'));
 handle.listeners.pointermove({clientY:150});assert.equal(game.style['--row-height'],'40px');
 handle.listeners.keydown({key:'ArrowDown',preventDefault(){},stopPropagation(){}});
 assert.equal(game.style['--row-height'],'42px');assert.equal(handle.attributes['aria-valuenow'],'42');
 p.field('flavor-lr1').listeners.click();assert.equal(game.style['--row-height'],'42px');
 p.run('setUpperRowHeight(0)');assert.equal(game.style['--row-height'],'28px');
 p.run('setUpperRowHeight(200)');assert.equal(game.style['--row-height'],'96px');
});
test('the Zen pill toggles chrome without losing parse position, future history or sizing choices',()=>{
 const p=setup('s. S ::= A "b"; t. S ::= B; ra. A ::= "a"; rb. B ::= "a";','a');
 key(p,'Enter');key(p,'Enter');key(p,'ArrowUp');
 p.run('setUpperRowHeight(40);setTableRowHeight(48);preferredTableShare=.4');
 const before=p.run('JSON.stringify({played:game.played,cursor:game.cursor,choice:selectedAction,widths:[...tableColumnWidths],ratio:preferredTableShare})');
 assert.equal(p.run("document.body.classList.contains('zen-mode')"),false);
 p.field('zen-toggle').listeners.click();
 assert.equal(p.run("document.body.classList.contains('zen-mode')"),true);
 assert.equal(p.field('zen-toggle').attributes['aria-label'],'Exit Zen mode');assert.equal(p.field('zen-toggle').attributes['aria-pressed'],'true');
 assert.equal(p.run('document.activeElement'),p.field('states'));
 assert.equal(p.run('JSON.stringify({played:game.played,cursor:game.cursor,choice:selectedAction,widths:[...tableColumnWidths],ratio:preferredTableShare})'),before);
 p.run("document.listeners.keydown({key:'Escape',preventDefault(){}})");
 assert.equal(p.run('zenMode'),false);assert.equal(p.field('zen-toggle').attributes['aria-label'],'Enter Zen mode');
 assert.equal(p.field('game').style['--row-height'],'40px');assert.equal(p.field('game').style['--table-row-height'],'48px');
 assert.equal(p.run('JSON.stringify({played:game.played,cursor:game.cursor,choice:selectedAction,widths:[...tableColumnWidths],ratio:preferredTableShare})'),before);
});
test('Zen mode restores from URL and saves with the current parsing state',()=>{
 const p=load('?'+new URLSearchParams({grammar:'s. S ::= "x";',input:'x',zen:'1'}));
 assert.equal(p.run('zenMode'),true);finish(p);p.field('save').listeners.click();
 const url=new URL(p.field('url').value);assert.equal(url.searchParams.get('zen'),'1');
 const restored=load(url.search);assert.equal(restored.run('zenMode'),true);assert.equal(restored.run('accepted(activeState(),game)'),true);
 restored.field('zen-toggle').listeners.click();assert.equal(restored.run('zenMode'),false);
});
test('Alt+Z toggles Zen without repeated-key flicker or affecting parsing',()=>{
 const p=load();
 p.run("document.listeners.keydown({altKey:true,code:'KeyZ',key:'z',preventDefault(){}})");assert.equal(p.run('zenMode'),true);
 p.run("document.listeners.keydown({altKey:true,code:'KeyZ',key:'z',repeat:true,preventDefault(){}})");assert.equal(p.run('zenMode'),true);
 p.run("document.listeners.keydown({altKey:true,code:'KeyZ',key:'z',preventDefault(){}})");assert.equal(p.run('zenMode'),false);
 assert.equal(p.run('game.cursor'),0);
});
test('dragging the Zen icon moves it without toggling and keeps it inside the viewport',()=>{
 const p=load('?zen=1'),pill=p.field('zen-toggle'),classes=new Set();
 pill.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
 pill.getBoundingClientRect=()=>({left:parseFloat(pill.style.left)||800,top:parseFloat(pill.style.top)||700,width:44,height:36});
 let capture;pill.setPointerCapture=id=>{capture=id};
 pill.listeners.pointerdown({button:0,clientX:820,clientY:710,pointerId:7,preventDefault(){}});
 assert.equal(capture,7);pill.listeners.pointermove({clientX:420,clientY:310});
 assert.equal(pill.style.left,'400px');assert.equal(pill.style.top,'300px');assert.ok(classes.has('dragging'));
 pill.listeners.pointerup();pill.listeners.lostpointercapture();pill.listeners.click({detail:1});
 assert.equal(p.run('zenMode'),true);assert.ok(!classes.has('dragging'));assert.equal(p.run('game.cursor'),0);
 p.run('setZenMode(false)');assert.equal(pill.style.left,'');assert.equal(pill.style.top,'');
 p.run('setZenMode(true)');assert.equal(pill.style.left,'400px');assert.equal(pill.style.top,'300px');
 p.run('setZenMode(true);window.innerWidth=300;window.innerHeight=200;window.listeners.resize()');
 assert.equal(pill.style.left,'248px');assert.equal(pill.style.top,'156px');
 p.run('placeZenPill(-100,-100)');assert.equal(pill.style.left,'8px');assert.equal(pill.style.top,'8px');
});
test('small pointer movement still clicks the icon and keyboard activation works after a drag',()=>{
 const p=load(),pill=p.field('zen-toggle');
 pill.classList={add(){},remove(){}};pill.getBoundingClientRect=()=>({left:800,top:700,width:44,height:36});pill.setPointerCapture=()=>{};
 const start=()=>pill.listeners.pointerdown({button:0,clientX:820,clientY:710,pointerId:1,preventDefault(){}});
 start();pill.listeners.pointermove({clientX:822,clientY:711});pill.listeners.pointerup();pill.listeners.click({detail:1});
 assert.equal(p.run('zenMode'),true);assert.equal(pill.style.left,'');
 start();pill.listeners.pointermove({clientX:420,clientY:310});pill.listeners.pointerup();pill.listeners.click({detail:0});
 assert.equal(p.run('zenMode'),false);
});
test('active state and column highlighting follows tokens, pending gotos, EOF and undo',()=>{
 const p=setup('s. S ::= A "y"; a. A ::= "x";','xy');
 const column=()=>p.field('parse-table').children[0].children[0].children.filter(cell=>cell.className==='active-column').map(cell=>cell.attributes['aria-label']);
 const activeStateCells=()=>p.field('parse-table').children[1].children.filter(row=>row.attributes['aria-current']==='true').map(row=>row.children[0]);
 assert.deepEqual(column(),['x']);assert.equal(activeStateCells().length,1);assert.match(activeStateCells()[0].className,/active-state/);
 key(p,'Enter');assert.deepEqual(column(),['y']);
 key(p,'Enter');assert.deepEqual(column(),['A']);
 key(p,'Enter');assert.deepEqual(column(),['y']);
 key(p,'ArrowUp');assert.deepEqual(column(),['A']);
 key(p,'ArrowDown');key(p,'Enter');assert.deepEqual(column(),['$']);
 finish(p);assert.deepEqual(column(),['$']);
});
test('active state and headings use stable framed labels without arrow markers',()=>{
 const p=setup('s. S ::= A "+"; a. A ::= "x";','x+');
 const head=()=>p.field('parse-table').children[0].children[0].children;
 const activeStateCell=()=>p.field('parse-table').children[1].children.find(row=>row.attributes['aria-current']==='true').children[0];
 assert.equal(activeStateCell().textContent,'0');assert.match(activeStateCell().children[0].className,/table-label/);
 const widths=head().map(cell=>cell.style.width);
 key(p,'Enter');
 const operator=head().find(cell=>cell.attributes['aria-label']==='+');
 assert.equal(operator.textContent,'+');assert.equal(operator.className,'active-column');assert.match(operator.children[0].className,/table-label/);
 key(p,'Enter');
 assert.equal(activeStateCell().textContent,'0');
 const nonterminal=head().find(cell=>cell.attributes['aria-label']==='A');
 assert.equal(nonterminal.textContent,'A');assert.equal(nonterminal.className,'active-column');
 assert.deepEqual(head().map(cell=>cell.style.width),widths);
 assert.ok(!p.field('parse-table').textContent.includes('▸'));assert.ok(!p.field('parse-table').textContent.includes('◂'));
});
test('the selected reduction scrolls into the grammar viewport only when needed',()=>{
 const p=setup('s. S ::= A; a. A ::= "x";','x');key(p,'Enter');
 const editor=p.field('grammar'),mirror=p.field('grammar-highlight'),rule=p.run('grammarRuleNodes.get(1)');
 editor.clientHeight=96;editor.clientWidth=180;
 editor.getBoundingClientRect=()=>({top:100,left:20});
 rule.getBoundingClientRect=()=>({top:400-editor.scrollTop,bottom:464-editor.scrollTop,height:64});
 rule.children[0].getBoundingClientRect=()=>({left:320-editor.scrollLeft,right:400-editor.scrollLeft,width:80});
 p.run('followGrammarRule()');assert.equal(editor.scrollTop,276);assert.equal(editor.scrollLeft,208);
 assert.equal(mirror.scrollTop,editor.scrollTop);assert.equal(mirror.scrollLeft,editor.scrollLeft);
 p.run('followGrammarRule()');assert.equal(editor.scrollTop,276);assert.equal(editor.scrollLeft,208);
 editor.scrollTop=500;p.run('followGrammarRule()');assert.equal(editor.scrollTop,292);
 editor.focus();editor.scrollTop=0;p.run('followGrammarRule()');assert.equal(editor.scrollTop,0);
});
test('grammar following tracks rule choice and ignores shift and goto actions',()=>{
 const p=setup('s. S ::= A; t. S ::= B; a. A ::= "x"; b. B ::= "x";','x');
 assert.equal(p.run('selectedGrammarRule'),null);key(p,'Enter');assert.equal(p.run('selectedGrammarRule'),2);
 key(p,'ArrowRight');assert.equal(p.run('selectedGrammarRule'),3);
 key(p,'Enter');assert.equal(p.run('selectedGrammarRule'),null);
});
test('grammar classification orders flavors by strength and explains the smallest class',()=>{
 const p=load();
 assert.ok(html.indexOf('id="flavor-lr0"')<html.indexOf('id="flavor-lalr1"'));
 assert.ok(html.indexOf('id="flavor-lalr1"')<html.indexOf('id="flavor-lr1"'));
 assert.equal(p.field('flavor-lr0').className,'grammar-conflict');
 assert.equal(p.field('flavor-lr0').title,'Grammar is not LR(0); states 2 and 11 have a conflict');
 assert.equal(p.field('flavor-lalr1').className,'');assert.equal(p.field('flavor-lalr1').title,'Grammar is LALR(1)');
 assert.equal(p.field('flavor-lr1').className,'');assert.equal(p.field('flavor-lr1').title,'Grammar is LALR(1), thus also LR(1)');
 p.field('flavor-lalr1').listeners.click();assert.equal(p.field('flavor-lalr1').className,'');
 assert.equal(p.field('flavor-lalr1').attributes['aria-pressed'],'true');
 assert.equal(p.field('flavor-lr0').title,'Grammar is not LR(0); states 2 and 11 have a conflict');
});
test('classification distinguishes LR(0), LR(1)-only, and ambiguous grammars',()=>{
 const p=setup('s. S ::= "x";','x');
 assert.equal(p.field('flavor-lr0').title,'Grammar is LR(0)');
 assert.equal(p.field('flavor-lalr1').title,'Grammar is LR(0), thus also LALR(1)');
 assert.equal(p.field('flavor-lr1').title,'Grammar is LR(0), thus also LR(1)');
 p.edit('grammar','a. S ::= "a" A "d"; b. S ::= "b" A "e"; c. S ::= "a" B "e"; d. S ::= "b" B "d"; x. A ::= "c"; y. B ::= "c";');
 assert.equal(p.field('flavor-lr1').title,'Grammar is LR(1)');assert.equal(p.field('flavor-lr1').className,'');
 assert.equal(p.field('flavor-lalr1').className,'grammar-conflict');
 assert.match(p.field('flavor-lalr1').title,/^Grammar is not LALR\(1\); state \d+ has a conflict$/);
 p.edit('grammar','p. E ::= E "+" E; x. E ::= "x";');
 for(const flavor of ['lr0','lalr1','lr1']){assert.equal(p.field('flavor-'+flavor).className,'grammar-conflict');assert.match(p.field('flavor-'+flavor).title,/^Grammar is not/);}
});
test('classification updates after grammar errors and reuses analysis for whitespace and input edits',()=>{
 const p=setup('s. S ::= "x";','x');p.run('globalThis.previousAnalysis=getFlavorAnalysis(game.grammar)');
 p.edit('parser-input','xx');assert.equal(p.run('getFlavorAnalysis(game.grammar)===previousAnalysis'),true);
 p.edit('grammar','  s . S ::= "x" ; ');assert.equal(p.run('getFlavorAnalysis(game.grammar)===previousAnalysis'),true);
 p.edit('grammar','bad grammar');assert.match(p.field('flavor-lr0').title,/classification unavailable/);
 p.edit('grammar','s. S ::= "x";');assert.equal(p.field('flavor-lr0').title,'Grammar is LR(0)');
});
