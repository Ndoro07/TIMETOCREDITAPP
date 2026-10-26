const { createHash } = require('node:crypto');

// Restricted SQL expression parser for reviewed CHECK/filter metadata, not arbitrary SQL.
// SQL Server can add parentheses/brackets and expand IN; preserve precedence/strings.
function expressionHash(sql, {temporalProposal = false} = {}) {
  if (typeof sql !== 'string' || !sql.trim()) throw new Error('Missing constraint definition');
  const tokens = sql.match(/N?'(?:''|[^'])*'|\[(?:\]\]|[^\]])+\]|<>|>=|<=|[=><(),]|\b\d+\b|[A-Za-z_][A-Za-z_0-9]*/g) || [];
  if (tokens.join('').replace(/\s/g,'') !== sql.replace(/\s/g,'')) throw new Error('Unsupported SQL definition');
  let i = 0;
  const peek = (value) => tokens[i]?.toUpperCase() === value;
  const take = (value) => { if (!peek(value)) throw new Error('Unexpected SQL definition'); i++; };
  const join = (op, values) => [op, ...values.flatMap((v) => v[0] === op ? v.slice(1) : [v]).sort((a,b)=>{const left=JSON.stringify(a),right=JSON.stringify(b);return left<right?-1:left>right?1:0;})];
  function atom() {
    const token = tokens[i++];
    if (!token) throw new Error('Incomplete SQL definition');
    if (token === '(') { const value = or(); take(')'); return value; }
    if (/^N?'/.test(token)) return ['string', token.replace(/^N?'/,'').slice(0,-1).replace(/''/g,"'")];
    if (/^\d+$/.test(token)) return ['number', String(Number(token))];
    const identifier = token.replace(/^\[|\]$/g,'').toLowerCase();
    if (!/^[a-z_][a-z_0-9]*$/.test(identifier)) throw new Error('Unsupported identifier');
    if (peek('(')) {
      // Opt-in only for the unregistered writer proposal; existing stage guards
      // retain their original grammar. No arbitrary SQL functions are accepted.
      if (temporalProposal && ['convert','datepart'].includes(identifier)) {
        take('(');
        const selector=tokens[i++]?.replace(/^\[|\]$/g,'').toLowerCase();
        if (!(identifier==='convert'?['date','time']:['tzoffset','tz']).includes(selector)) throw new Error('Unsupported temporal selector');
        take(',');const value=atom();
        if(identifier==='convert'&&peek(',')){take(',');take('0');}
        take(')');return [identifier,selector==='tz'?'tzoffset':selector,value];
      }
      if (!['len','ltrim','rtrim'].includes(identifier)) throw new Error('Unsupported function');
      take('('); const value = atom(); take(')'); return [identifier,value];
    }
    return ['column',identifier];
  }
  function compare() {
    const left = atom();
    if (peek('IS')) { take('IS'); const not = peek('NOT'); if (not) take('NOT'); take('NULL'); return [not?'not-null':'null',left]; }
    if (peek('IN')) { take('IN'); take('('); const values=[atom()]; while(peek(',')){take(',');values.push(atom());} take(')'); return join('or',values.map((v)=>['=',left,v])); }
    if (['=','<>','>','<','>=','<='].includes(tokens[i])) { const op=tokens[i++]; return [op,left,atom()]; }
    return left;
  }
  function and(){const values=[compare()];while(peek('AND')){take('AND');values.push(compare());}return values.length===1?values[0]:join('and',values);}
  function or(){const values=[and()];while(peek('OR')){take('OR');values.push(and());}return values.length===1?values[0]:join('or',values);}
  const ast=or(); if(i!==tokens.length)throw new Error('Trailing SQL definition');
  return createHash('sha256').update(JSON.stringify(ast)).digest('hex');
}
module.exports={expressionHash};
