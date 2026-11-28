const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../shift-red2.html'),'utf8');
const script=html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
function load(search='',app='shift-red2') {
  const appScript=app==='shift-red2'?script:fs.readFileSync(path.join(__dirname,'../'+app+'.html'),'utf8').match(/<script>\n([\s\S]*?)<\/script>/)[1];
  const elements=new Map();let document;
  class Element {
    constructor(){this.children=[];this.style={};this.attributes={};this.listeners={};this.className='';this.value='';this.scrollTop=0;this.scrollLeft=0;this.offsetTop=0;this.offsetHeight=38;this.clientHeight=344;this.selectionStart=this.selectionEnd=0;this.text='';const classes=new Set();this.classList={add:n=>classes.add(n),remove:n=>classes.delete(n),contains:n=>classes.has(n),toggle:(n,on)=>on?classes.add(n):classes.delete(n)};}
    getBoundingClientRect(){return {left:900,top:650,width:44,height:36}}setPointerCapture(){}
    set textContent(value){this.text=value;this.children=[]}get textContent(){return this.text+this.children.map(c=>c.textContent).join('')}
    append(...items){for(const item of items){if(item.fragment)this.append(...item.children);else this.children.push(item)}}
    replaceChildren(...items){this.children=[];this.text='';this.append(...items)}
    setAttribute(k,v){this.attributes[k]=v}addEventListener(k,v){this.listeners[k]=v}
    focus(){document.activeElement=this}select(){this.selected=true}setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end}
  }
  document={body:new Element(),listeners:{},addEventListener(k,v){this.listeners[k]=v},activeElement:null,getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)},createElement(){return new Element()},createTextNode(text){return Object.assign(new Element(),{textContent:text})},createDocumentFragment(){return Object.assign(new Element(),{fragment:true})}};
  const window={innerWidth:1000,innerHeight:700,listeners:{},addEventListener(k,v){this.listeners[k]=v}};
  const context=vm.createContext({window,document,URL,URLSearchParams,location:{search,href:'file:///test/'+app+'.html'+search}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../shift-red-actions.js'),'utf8'),context);
  vm.runInContext(appScript,context);
  return {field:id=>document.getElementById(id),run:code=>vm.runInContext(code,context),edit(id,text){const field=elements.get(id);field.focus();field.value=text;field.selectionStart=field.selectionEnd=text.length;field.listeners.input();return field.value},available(){return elements.get('grammar-highlight').children.filter(c=>c.className==='grammar-rule available').map(c=>c.children[0].textContent)}};
}
test('compact page defaults, action focus, available LBNF labels, and space shortcut',()=>{
  const page=load();assert.equal(page.field('grammar').value,page.run('DEFAULT_GRAMMAR'));assert.equal(page.field('parser-input').value,page.run('DEFAULT_INPUT'));
  assert.deepEqual(page.available(),[]);assert.equal(page.run('document.activeElement'),page.field('user-input'));
  page.edit('user-input','.');assert.deepEqual(page.available(),['x']);
  assert.equal(page.edit('user-input','. '),'.x');assert.deepEqual(page.available(),['a']);
  assert.equal(page.edit('user-input','.x '),'.xa');assert.deepEqual(page.available(),['f']);
  assert.ok(!html.includes('id="start"'));assert.ok(!html.includes('id="clear"'));assert.ok(!html.includes('id="input"'));
});
test('grammar display preserves formatting, comments, quoted punctuation, and rule ranges',()=>{
  const page=load();const grammar='-- keep this\nfirst . S ::=\n  "x;" ;\n\nnext. S ::= "y"; /* keep this too */\n';
  page.edit('grammar',grammar);assert.equal(page.field('grammar-highlight').textContent,grammar+'\n');
  page.edit('parser-input','x;');page.edit('user-input','.');assert.deepEqual(page.available(),['first']);
  const span=page.field('grammar-highlight').children.find(c=>c.className==='grammar-rule available');
  assert.equal(span.children[0].textContent,'first');assert.equal(span.textContent,'first . S ::=\n  "x;" ;');
});
test('whitespace edits keep actions and undo history; semantic edits replay them into ERROR',()=>{
  const page=load();page.edit('user-input','.xa..');page.edit('user-input','.xa');
  const before=page.run('game.played');const grammar=page.field('grammar').value;
  page.edit('grammar','\n  '+grammar.replaceAll('::=','  ::=  ')+'\n');
  assert.equal(page.field('user-input').value,'.xa');assert.equal(page.run('game.played'),before);assert.equal(page.field('user-input').attributes['aria-invalid'],'false');
  assert.equal(page.field('history').children.filter(c=>c.className.includes('future')).length,2);
  page.edit('grammar',grammar.replace('x. A ::= "x";','x. A ::= "z";'));
  assert.equal(page.field('user-input').value,'.xa');assert.equal(page.field('user-input').attributes['aria-invalid'],'true');assert.match(page.field('history').textContent,/ERROR/);
  page.edit('grammar',grammar);assert.equal(page.field('user-input').attributes['aria-invalid'],'false');assert.deepEqual(page.available(),['f']);
});
test('parser input edits replay actions and preserve field focus and saved history',()=>{
  const page=load();page.edit('user-input','.xa');
  const field=page.field('parser-input');page.edit('parser-input','y');assert.equal(page.run('game.current'),'.xa');assert.equal(page.run('game.played'),'.xa');
  assert.equal(page.field('user-input').attributes['aria-invalid'],'true');assert.equal(page.run('document.activeElement'),field);
  page.edit('parser-input','x');assert.equal(page.field('user-input').attributes['aria-invalid'],'false');
  page.edit('user-input','.xaf');assert.equal(page.field('status').textContent,'Accepted · parse complete');
});
test('invalid grammars show ERROR, remain editable, and recover without clearing actions',()=>{
  const page=load();page.edit('user-input','.xa');const grammar=page.field('grammar').value;
  page.edit('grammar','bad grammar');assert.equal(page.field('grammar').attributes['aria-invalid'],'true');assert.match(page.field('history').textContent,/ERROR/);assert.deepEqual(page.available(),[]);
  page.edit('user-input','.');assert.equal(page.run('game.current'),'.');
  page.edit('grammar',grammar);assert.equal(page.field('grammar').attributes['aria-invalid'],'false');assert.deepEqual(page.available(),['x']);
});
test('SAVE round-trips inline edits, actions, undone future, and invalid grammars',()=>{
  const page=load();page.edit('parser-input','x+y');page.edit('user-input','.xa..');page.edit('user-input','.xa');
  page.field('save').listeners.click();assert.ok(page.field('url').selected);
  const url=new URL(page.field('url').value);assert.equal(url.pathname,'/test/shift-red2.html');assert.equal(url.searchParams.get('played'),'.xa..');assert.equal(url.searchParams.get('user-input'),'.xa');assert.equal(url.searchParams.get('input'),'x+y');
  const restored=load(url.search);assert.equal(restored.run('game.played'),'.xa..');assert.equal(restored.run('game.current'),'.xa');assert.equal(restored.field('history').children.filter(c=>c.className.includes('future')).length,2);
  page.edit('grammar','bad grammar');page.field('save').listeners.click();const invalid=load(new URL(page.field('url').value).search);assert.match(invalid.field('history').textContent,/ERROR/);assert.equal(invalid.run('game.current'),'.xa');
});
test('column splitter handles pointer dragging, keyboard resizing, and minimum widths',()=>{
  const page=load(),panels=page.field('panels'),divider=page.field('panel-divider');
  panels.getBoundingClientRect=()=>({left:100,width:1000});
  panels.style.setProperty=(name,value)=>{panels.style[name]=value};
  const classes=new Set();panels.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
  let capture;divider.setPointerCapture=id=>{capture=id};
  page.run("globalThis.getComputedStyle = el => ({getPropertyValue:name => el.style[name] || '38%'});");
  page.edit('user-input','.xa');
  let prevented=false;
  divider.listeners.pointerdown({button:0,pointerId:7,preventDefault(){prevented=true}});
  assert.ok(prevented);assert.equal(capture,7);assert.ok(classes.has('resizing'));assert.equal(page.run('document.activeElement'),divider);
  divider.listeners.pointermove({clientX:650});assert.ok(Math.abs(parseFloat(panels.style['--grammar-width'])-55)<1e-9);
  divider.listeners.pointermove({clientX:2000});assert.equal(divider.attributes['aria-valuenow'],'83');
  divider.listeners.pointerup();assert.ok(!classes.has('resizing'));
  divider.listeners.pointermove({clientX:200});assert.equal(divider.attributes['aria-valuenow'],'83');
  const key=key=>divider.listeners.keydown({key,preventDefault(){}});
  key('Home');assert.equal(divider.attributes['aria-valuenow'],'12');key('ArrowRight');assert.equal(divider.attributes['aria-valuenow'],'14');key('ArrowLeft');assert.equal(divider.attributes['aria-valuenow'],'12');key('End');assert.equal(divider.attributes['aria-valuenow'],'83');
  assert.equal(page.run('game.current'),'.xa');assert.equal(page.run('game.played'),'.xa');
});
test('action splitter supports dragging, keyboard input, and responsive proportions',()=>{
  const page=load(),history=page.field('history-panel'),states=page.field('states'),divider=page.field('action-divider');
  states.clientWidth=600;history.getBoundingClientRect=()=>({left:400,width:states.clientWidth});
  history.style.setProperty=(name,value)=>{history.style[name]=value};
  const classes=new Set();history.classList={add:name=>classes.add(name),remove:name=>classes.delete(name)};
  divider.setPointerCapture=()=>{};
  page.run("globalThis.getComputedStyle = el => ({getPropertyValue:name => el.style[name] || (name === '--action-width' ? '86px' : '38%')});refreshActionSplit();");
  const width=()=>parseFloat(history.style['--action-width']);assert.ok(Math.abs(width()-86)<1e-9);
  page.edit('user-input','.xa');
  divider.listeners.pointerdown({button:0,pointerId:1,preventDefault(){}});
  divider.listeners.pointermove({clientX:790});divider.listeners.pointerup();
  assert.equal(divider.attributes['aria-valuenow'],'65');assert.ok(Math.abs(width()-210)<1e-9);assert.ok(!classes.has('resizing'));
  states.clientWidth=900;page.run('refreshActionSplit()');assert.ok(Math.abs(width()-315)<1e-9);
  divider.listeners.keydown({key:'ArrowRight',preventDefault(){}});assert.ok(Math.abs(width()-297)<1e-9);
  divider.listeners.keydown({key:'End',preventDefault(){}});assert.ok(Math.abs(width()-54)<1e-9);
  states.clientWidth=150;page.run('refreshActionSplit()');assert.ok(width()>=37.5-1e-9);assert.ok(states.clientWidth-width()>=82.5-1e-9);
  states.clientWidth=900;page.run('refreshActionSplit()');assert.ok(Math.abs(width()-54)<1e-9);
  assert.equal(page.run('game.current'),'.xa');assert.equal(page.run('game.played'),'.xa');
});

for(const app of ['shift-red','shift-red2']) {
  test(app+' Zen toggling preserves actions and undone history and restores action focus',()=>{
    const page=load('',app);page.edit('user-input','.xa..');page.edit('user-input','.xa');
    const button=page.field('zen-toggle');button.listeners.click();
    assert.equal(page.run('zenMode'),true);assert.equal(page.run('document.body.classList.contains("zen-mode")'),true);
    assert.equal(button.attributes['aria-label'],'Exit Zen mode');assert.equal(page.run('document.activeElement'),page.field('user-input'));
    assert.equal(page.run('game.current'),'.xa');assert.equal(page.run('game.played'),'.xa..');
    page.run('document.listeners.keydown({key:"Escape",preventDefault(){}})');
    assert.equal(page.run('zenMode'),false);assert.equal(page.run('game.played'),'.xa..');
    page.run('document.listeners.keydown({altKey:true,code:"KeyZ",preventDefault(){}})');
    page.run('document.listeners.keydown({altKey:true,code:"KeyZ",repeat:true,preventDefault(){}})');
    assert.equal(page.run('zenMode'),true);
    assert.equal(page.edit('user-input','.xaf'),'.xaf');assert.equal(page.field('user-input').attributes['aria-invalid'],'false');
    page.field('save').listeners.click();const url=new URL(page.field('url').value);
    assert.equal(url.searchParams.get('zen'),'1');const restored=load(url.search,app);
    assert.equal(restored.run('zenMode'),true);assert.equal(restored.run('game.current'),'.xaf');
  });
  test(app+' Zen pill drags without toggling, clamps on resize and returns to its normal anchor',()=>{
    const page=load('?zen=1',app),button=page.field('zen-toggle');
    button.listeners.pointerdown({button:0,clientX:920,clientY:660,pointerId:1,preventDefault(){}});
    button.listeners.pointermove({clientX:200,clientY:120});button.listeners.pointerup();button.listeners.click({detail:1});
    assert.equal(page.run('zenMode'),true);assert.equal(button.style.left,'180px');assert.equal(button.style.top,'110px');
    page.run('window.innerWidth=150;window.innerHeight=100;window.listeners.resize()');
    assert.equal(button.style.left,'98px');assert.equal(button.style.top,'56px');
    button.listeners.click({detail:0});assert.equal(page.run('zenMode'),false);assert.equal(button.style.left,'');
    button.listeners.click();assert.equal(button.style.left,'98px');assert.equal(page.run('zenMode'),true);
  });
}

for(const app of ['shift-red','shift-red2'])test(app+' SPACE prefers the first reduction and otherwise shifts, including pasted spaces',()=>{
  const page=load('',app);
  assert.equal(page.edit('user-input',' '),'.');
  assert.equal(page.edit('user-input','. '),'.x');
  assert.equal(page.edit('user-input','.x '),'.xa');
  assert.equal(page.edit('user-input','.xa '),'.xaf');
  assert.equal(page.edit('user-input','.xaf '),'.xaf.');
  assert.equal(page.edit('user-input','     '),'.xaf.');
  assert.equal(page.run('document.activeElement'),page.field('user-input'));
  const empty=load('?grammar='+encodeURIComponent('done. S ::= "x";')+'&input=x',app);
  assert.equal(empty.edit('user-input','   '),'.done.');
  assert.equal(empty.field('user-input').attributes['aria-invalid'],'true');
});
test('shift-red has three independent splitters with bounded widths and responsive proportions',()=>{
  const page=load('','shift-red');
  for(const id of ['panels','game','rule-panel','history-panel'])page.field(id).style.setProperty=function(k,v){this[k]=v};
  page.field('panels').getBoundingClientRect=()=>({left:0,width:1000});
  page.field('rule-panel').getBoundingClientRect=()=>({left:0,width:400});
  page.field('history-panel').getBoundingClientRect=()=>({left:400,width:600});
  page.field('rules').clientWidth=400;page.field('states').clientWidth=600;
  page.run(`globalThis.getComputedStyle=el=>({getPropertyValue:name=>el.style[name]||({'--grammar-width':'34%','--label-width':'74px','--action-width':'86px'}[name])});measurePanels()`);
  const drag=(id,x)=>{const handle=page.field(id);handle.listeners.pointerdown({button:0,pointerId:1,preventDefault(){}});handle.listeners.pointermove({clientX:x});handle.listeners.pointerup()};
  drag('panel-divider',400);assert.equal(page.field('panels').style['--grammar-width'],'40%');
  drag('label-divider',100);assert.equal(page.field('rule-panel').style['--label-width'],'100px');
  drag('action-divider',800);assert.ok(Math.abs(parseFloat(page.field('history-panel').style['--action-width'])-200)<1e-8);
  page.field('rules').clientWidth=600;page.field('states').clientWidth=900;page.run('measurePanels()');
  assert.equal(page.field('rule-panel').style['--label-width'],'150px');
  assert.ok(Math.abs(parseFloat(page.field('history-panel').style['--action-width'])-300)<1e-8);
  page.field('label-divider').listeners.keydown({key:'Home',preventDefault(){}});assert.equal(page.field('rule-panel').style['--label-width'],'40px');
  page.field('action-divider').listeners.keydown({key:'End',preventDefault(){}});assert.ok(Math.abs(parseFloat(page.field('history-panel').style['--action-width'])-54)<1e-8);
});

for(const app of ['shift-red','shift-red2']) {
  test(app+' dangling-else labels backtrack, accept, undo, and round-trip via SAVE',()=>{
    const grammar='SIf. S ::= "if" "(" E ")" S;\nSIfElse. S ::= "if" "(" E ")" S "else" S;\nSExp. S ::= E ";";\nEInt. E ::= Integer;';
    const input='if (0) if (1) 2; else 3;';
    const actions='...EInt....EInt..EInt.SExp..EInt.SExpSIfElse';
    const page=load('?grammar='+encodeURIComponent(grammar)+'&input='+encodeURIComponent(input),app);
    page.edit('user-input',actions);
    assert.equal(page.field('user-input').attributes['aria-invalid'],'false');
    assert.deepEqual(Array.from(page.run('replay(game.current,game).transitions.slice(-1).map(t=>t.action)')),['SIfElse']);
    page.edit('user-input',actions+'SIf');
    assert.equal(page.field('status').textContent,'Accepted · parse complete');
    page.edit('user-input',actions);
    const rows=app==='shift-red'?'trace':'history';
    assert.equal(page.field(rows).children.filter(r=>r.className.includes('future')).length,1);
    page.field('save').listeners.click();const restored=load(new URL(page.field('url').value).search,app);
    assert.equal(restored.run('game.current'),actions);assert.equal(restored.run('game.played'),actions+'SIf');
    assert.equal(restored.field('user-input').attributes['aria-invalid'],'false');
    page.edit('user-input',actions+'SIf');assert.equal(page.field('status').textContent,'Accepted · parse complete');
  });
  test(app+' history never appends future states from a different interpretation',()=>{
    const grammar='a. A ::= "z"; bx. B ::= A; ab. C ::= "z"; x. D ::= C; y. S ::= D;';
    const page=load('?grammar='+encodeURIComponent(grammar)+'&input=z',app);
    page.edit('user-input','.abxy');page.edit('user-input','.abx');
    assert.equal(page.field('user-input').attributes['aria-invalid'],'false');
    assert.equal(page.field(app==='shift-red'?'trace':'history').children.filter(r=>r.className.includes('future')).length,0);
    assert.equal(page.run('replay(game.current,game).states.at(-1).stack.at(-1).value'),'B');
    page.edit('user-input','.abxy');assert.equal(page.run('replay(game.current,game).states.at(-1).stack.at(-1).value'),'S');
  });
}
