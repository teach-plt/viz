'use strict';
// Shared action interpretation for shift-red and shift-red2 (also usable in Node).
const ShiftRedActions = (() => {
function canReduce(state, rule) {
  if (state.error || state.stack.length < rule.rhs.length) return false;
  const offset = state.stack.length - rule.rhs.length;
  return rule.rhs.every((symbol,index) => {
    const top = state.stack[offset + index];
    return top.kind === symbol.kind && top.value === symbol.value;
  });
}
function replay(actions, model) {
  const states = [{stack:[],offset:0,position:0}], transitions = [];
  const failure = (prev,start,end,error) => ({
    transition:{action:'✗',start,end,error},
    state:{stack:prev.stack.slice(),offset:prev.offset,position:actions.length,error}
  });
  if (!model.grammar) {
    const failed = failure(states[0],0,actions.length,model.grammarError || 'Invalid grammar.');
    return {states:[...states,failed.state],transitions:[failed.transition]};
  }
  // Prefer the first label completed left to right, but commit only if the
  // entire remaining action string can be executed. Grammar order breaks ties.
  const rules = model.grammar.rules.slice().sort((a,b) => a.label.length-b.label.length);
  const exhausted = new Set();
  const frame = state => ({state,key:JSON.stringify([state.position,state.offset,
    state.stack.map(s => [s.kind,s.value])]),next:0,
    choices:actions[state.position] === '.' ? [null] : rules.filter(r => actions.startsWith(r.label,state.position))});
  const frames = [frame(states[0])];
  let best = null, bestPosition = -1;
  function remember(failed,position) {
    // If every reading fails, retain the one that executed the longest prefix;
    // for ties, retain the first reading in the same preference order.
    if (position > bestPosition) {
      bestPosition = position;
      best = {states:[...states,failed.state],transitions:[...transitions,failed.transition]};
    }
  }
  // Explicit frames avoid a JS call-stack limit for long action histories.
  while (frames.length) {
    const current = frames.at(-1), prev = current.state, start = prev.position;
    if (start === actions.length) return {states,transitions};
    if (!current.choices.length) {
      remember(failure(prev,start,actions.length,`Unknown action at character ${start + 1}: “${actions.slice(start)}”.`),start);
    }
    if (current.next === current.choices.length) {
      exhausted.add(current.key);frames.pop();
      if (frames.length) { states.pop();transitions.pop(); }
      continue;
    }
    const rule = current.choices[current.next++];
    let stack = prev.stack.slice(), offset = prev.offset, error = '';
    const action = rule ? rule.label : '.', end = start + action.length;
    if (!rule) {
      const token = model.tokens[offset];
      if (!token) error = 'Cannot shift: the input is empty.';
      else if (token.kind === 'unknown') error = `No grammar token matches “${token.text}”.`;
      else {stack.push(token);offset++;}
    } else if (!canReduce(prev,rule)) {
      error = `Cannot reduce ${rule.label}: the stack must end with ${rule.rhs.map(s => s.value).join(' ') || 'ε'}.`;
    } else {
      stack = stack.slice(0,stack.length-rule.rhs.length);
      stack.push({kind:'category',value:rule.lhs,text:rule.lhs});
    }
    if (error) {remember(failure(prev,start,end,error),start);continue;}
    const state = {stack,offset,position:end,error:''}, child = frame(state);
    if (exhausted.has(child.key)) continue;
    transitions.push({action,start,end,error:''});states.push(state);frames.push(child);
  }
  return best;
}
function isReplayPrefix(prefix,full) {
  return !prefix.states.at(-1).error && prefix.transitions.every((step,i) => {
    const next = full.transitions[i];
    return next && !next.error && step.action === next.action && step.start === next.start && step.end === next.end;
  });
}
return {canReduce,replay,isReplayPrefix};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ShiftRedActions;
