/**
 * Safe, allowlisted Jira-inspired query language (JQL-subset) lexer, parser,
 * and MongoDB filter translator.
 *
 * Security guarantees:
 * - Zero dynamic code execution, zero raw MongoDB operator injection ($where, $expr, etc.).
 * - Bounded query length, token count, AST depth, and IN-list length.
 * - All regex operations (text ~) run through escapeRegex().
 */

const escapeRegex = require('./escapeRegex');

const MAX_QUERY_LENGTH = 1000;
const MAX_TOKENS = 80;
const MAX_DEPTH = 6;
const MAX_IN_ITEMS = 20;

const PRIORITIES = ['lowest', 'low', 'medium', 'high', 'highest'];

const FIELD_DEFS = {
  project: { canonical: 'project', type: 'project', ops: ['=', '!=', 'IN', 'NOT IN'] },
  status: { canonical: 'status', type: 'status', ops: ['=', '!=', 'IN', 'NOT IN'] },
  assignee: { canonical: 'assignee', type: 'user', ops: ['=', '!=', 'IN', 'NOT IN', 'IS'] },
  reporter: { canonical: 'reporter', type: 'user', ops: ['=', '!=', 'IN', 'NOT IN'] },
  priority: { canonical: 'priority', type: 'priority', ops: ['=', '!=', 'IN', 'NOT IN'] },
  issuetype: { canonical: 'issuetype', type: 'issuetype', ops: ['=', '!=', 'IN', 'NOT IN'] },
  type: { canonical: 'issuetype', type: 'issuetype', ops: ['=', '!=', 'IN', 'NOT IN'] },
  labels: { canonical: 'labels', type: 'string', ops: ['=', '!=', 'IN', 'NOT IN', 'IS'] },
  label: { canonical: 'labels', type: 'string', ops: ['=', '!=', 'IN', 'NOT IN', 'IS'] },
  sprint: { canonical: 'sprint', type: 'sprint', ops: ['=', '!=', 'IN', 'NOT IN', 'IS'] },
  epic: { canonical: 'epic', type: 'epic', ops: ['=', '!=', 'IN', 'NOT IN', 'IS'] },
  created: { canonical: 'created', type: 'date', ops: ['=', '!=', '<', '<=', '>', '>='] },
  updated: { canonical: 'updated', type: 'date', ops: ['=', '!=', '<', '<=', '>', '>='] },
  duedate: { canonical: 'duedate', type: 'date', ops: ['=', '!=', '<', '<=', '>', '>=', 'IS'] },
  text: { canonical: 'text', type: 'text', ops: ['~', '='] }
};

const ORDER_FIELD_MAP = {
  created: 'createdAt',
  createdat: 'createdAt',
  updated: 'updatedAt',
  updatedat: 'updatedAt',
  duedate: 'dueDate',
  priority: 'priority',
  issuetype: 'issueType',
  type: 'issueType',
  status: 'status',
  key: 'issueNumber',
  issuenumber: 'issueNumber',
  storypoints: 'storyPoints',
  points: 'storyPoints'
};

const KEYWORDS = new Set(['AND', 'OR', 'IN', 'NOT', 'IS', 'EMPTY', 'NULL', 'ORDER', 'BY', 'ASC', 'DESC']);

class QuerySyntaxError extends Error {
  constructor(message, position = 0) {
    super(message);
    this.name = 'QuerySyntaxError';
    this.statusCode = 400;
    this.position = position;
  }
}

function tokenize(raw) {
  const input = String(raw || '');
  if (input.length > MAX_QUERY_LENGTH) {
    throw new QuerySyntaxError(`Query exceeds maximum length of ${MAX_QUERY_LENGTH} characters.`, MAX_QUERY_LENGTH);
  }

  const tokens = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(' || ch === ')' || ch === ',') {
      tokens.push({ type: ch, value: ch, pos: i });
      i++;
    } else if (ch === '!' && input[i + 1] === '=') {
      tokens.push({ type: 'OP', value: '!=', pos: i });
      i += 2;
    } else if ((ch === '<' || ch === '>') && input[i + 1] === '=') {
      tokens.push({ type: 'OP', value: `${ch}=`, pos: i });
      i += 2;
    } else if (ch === '=' || ch === '<' || ch === '>' || ch === '~') {
      tokens.push({ type: 'OP', value: ch, pos: i });
      i++;
    } else if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      let val = '';
      let closed = false;
      while (i < input.length) {
        if (input[i] === '\\' && i + 1 < input.length) {
          val += input[i + 1];
          i += 2;
          continue;
        }
        if (input[i] === quote) {
          i++;
          closed = true;
          break;
        }
        val += input[i];
        i++;
      }
      if (!closed) {
        throw new QuerySyntaxError(`Unterminated string literal starting at position ${start}.`, start);
      }
      tokens.push({ type: 'STRING', value: val, pos: start });
    } else if (/[A-Za-z0-9_.\-+]/.test(ch)) {
      const start = i;
      let val = '';
      while (i < input.length && /[A-Za-z0-9_.\-+]/.test(input[i])) {
        val += input[i];
        i++;
      }
      // Check for function call like currentUser(), startOfDay(), now()
      if (input[i] === '(' && input[i + 1] === ')') {
        tokens.push({ type: 'FUNC', value: `${val}()`, pos: start });
        i += 2;
        continue;
      }
      const upper = val.toUpperCase();
      if (KEYWORDS.has(upper)) {
        tokens.push({ type: 'KW', value: upper, raw: val, pos: start });
      } else {
        tokens.push({ type: 'IDENT', value: val, pos: start });
      }
    } else {
      throw new QuerySyntaxError(`Unexpected character "${ch}" at position ${i}.`, i);
    }

    if (tokens.length > MAX_TOKENS) {
      throw new QuerySyntaxError(`Query exceeds maximum limit of ${MAX_TOKENS} tokens.`, i);
    }
  }

  return tokens;
}

function parseJql(raw) {
  const input = String(raw || '').trim();
  if (!input) {
    return { ast: null, orderBy: [], normalized: '' };
  }

  const tokens = tokenize(input);
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseValueToken() {
    const tok = peek();
    if (!tok) {
      throw new QuerySyntaxError('Expected a value but reached end of query.', input.length);
    }
    if (tok.type === 'FUNC') {
      consume();
      const fnLower = tok.value.toLowerCase();
      if (!['currentuser()', 'now()', 'startofday()'].includes(fnLower)) {
        throw new QuerySyntaxError(`Unsupported function "${tok.value}" at position ${tok.pos}.`, tok.pos);
      }
      return { kind: 'func', value: fnLower };
    }
    if (tok.type === 'KW' && (tok.value === 'EMPTY' || tok.value === 'NULL')) {
      consume();
      return { kind: 'empty', value: null };
    }
    if (tok.type === 'STRING' || tok.type === 'IDENT' || tok.type === 'KW') {
      consume();
      const v = tok.type === 'KW' ? tok.raw : tok.value;
      return { kind: 'literal', value: String(v).slice(0, 120) };
    }
    throw new QuerySyntaxError(`Expected a value near "${tok.value}" at position ${tok.pos}.`, tok.pos);
  }

  function parseComparison() {
    const fieldTok = peek();
    if (!fieldTok || (fieldTok.type !== 'IDENT' && fieldTok.type !== 'KW')) {
      throw new QuerySyntaxError(`Expected a field name at position ${fieldTok ? fieldTok.pos : input.length}.`, fieldTok ? fieldTok.pos : input.length);
    }
    const rawField = fieldTok.type === 'KW' ? fieldTok.raw : fieldTok.value;
    const fieldKey = rawField.toLowerCase();
    const def = FIELD_DEFS[fieldKey];
    if (!def) {
      throw new QuerySyntaxError(
        `Unsupported field "${rawField}" at position ${fieldTok.pos}. Supported: project, status, assignee, reporter, priority, issuetype, labels, sprint, epic, created, updated, duedate, text.`,
        fieldTok.pos
      );
    }
    consume();

    const opTok = peek();
    if (!opTok) {
      throw new QuerySyntaxError(`Expected an operator after "${rawField}".`, input.length);
    }

    let op = null;
    if (opTok.type === 'OP') {
      op = opTok.value;
      consume();
    } else if (opTok.type === 'KW' && opTok.value === 'IN') {
      op = 'IN';
      consume();
    } else if (opTok.type === 'KW' && opTok.value === 'NOT') {
      consume();
      const next = peek();
      if (!next || next.type !== 'KW' || next.value !== 'IN') {
        throw new QuerySyntaxError(`Expected "IN" after "NOT" at position ${opTok.pos}.`, opTok.pos);
      }
      consume();
      op = 'NOT IN';
    } else if (opTok.type === 'KW' && opTok.value === 'IS') {
      consume();
      op = 'IS';
    } else {
      throw new QuerySyntaxError(`Unsupported operator "${opTok.value}" after "${rawField}" at position ${opTok.pos}.`, opTok.pos);
    }

    if (!def.ops.includes(op)) {
      throw new QuerySyntaxError(`Operator "${op}" is not allowed for field "${rawField}".`, opTok.pos);
    }

    if (op === 'IS') {
      let negated = false;
      if (peek()?.type === 'KW' && peek().value === 'NOT') {
        consume();
        negated = true;
      }
      const target = peek();
      if (!target || target.type !== 'KW' || (target.value !== 'EMPTY' && target.value !== 'NULL')) {
        throw new QuerySyntaxError(`Expected EMPTY or NULL after "${rawField} IS${negated ? ' NOT' : ''}".`, target ? target.pos : input.length);
      }
      consume();
      return {
        type: 'cond',
        field: def.canonical,
        fieldType: def.type,
        op: negated ? 'IS NOT EMPTY' : 'IS EMPTY',
        value: null
      };
    }

    if (op === 'IN' || op === 'NOT IN') {
      const open = peek();
      if (!open || open.type !== '(') {
        throw new QuerySyntaxError(`Expected "(" after "${op}" at position ${opTok.pos}.`, open ? open.pos : input.length);
      }
      consume();
      const items = [];
      while (peek() && peek().type !== ')') {
        if (items.length >= MAX_IN_ITEMS) {
          throw new QuerySyntaxError(`"${op}" list exceeds maximum of ${MAX_IN_ITEMS} items.`, peek().pos);
        }
        items.push(parseValueToken());
        if (peek()?.type === ',') {
          consume();
        } else if (peek()?.type !== ')') {
          throw new QuerySyntaxError(`Expected "," or ")" in list near position ${peek() ? peek().pos : input.length}.`, peek() ? peek().pos : input.length);
        }
      }
      const close = peek();
      if (!close || close.type !== ')') {
        throw new QuerySyntaxError('Unclosed "(" in IN list.', input.length);
      }
      consume();
      if (items.length === 0) {
        throw new QuerySyntaxError(`"${op}" list cannot be empty.`, open.pos);
      }
      return {
        type: 'cond',
        field: def.canonical,
        fieldType: def.type,
        op,
        values: items
      };
    }

    const val = parseValueToken();
    if (def.type === 'priority' && val.kind === 'literal' && !PRIORITIES.includes(val.value.toLowerCase())) {
      throw new QuerySyntaxError(`Invalid priority "${val.value}". Expected one of: ${PRIORITIES.join(', ')}.`, opTok.pos);
    }
    if (def.type === 'date' && val.kind !== 'empty') {
      parseDateExpr(val); // eager syntax validation
    }
    return {
      type: 'cond',
      field: def.canonical,
      fieldType: def.type,
      op,
      value: val
    };
  }

  function parsePrimary(depth) {
    if (depth > MAX_DEPTH) {
      throw new QuerySyntaxError(`Query nesting exceeds maximum depth of ${MAX_DEPTH}.`, peek()?.pos || 0);
    }
    const tok = peek();
    if (!tok) {
      throw new QuerySyntaxError('Unexpected end of query.', input.length);
    }
    if (tok.type === '(') {
      consume();
      const expr = parseOr(depth + 1);
      const close = peek();
      if (!close || close.type !== ')') {
        throw new QuerySyntaxError('Missing closing ")".', close ? close.pos : input.length);
      }
      consume();
      return expr;
    }
    return parseComparison();
  }

  function parseAnd(depth) {
    let left = parsePrimary(depth);
    while (peek()?.type === 'KW' && peek().value === 'AND') {
      consume();
      const right = parsePrimary(depth);
      left = { type: 'logical', op: 'AND', left, right };
    }
    return left;
  }

  function parseOr(depth) {
    let left = parseAnd(depth);
    while (peek()?.type === 'KW' && peek().value === 'OR') {
      consume();
      const right = parseAnd(depth);
      left = { type: 'logical', op: 'OR', left, right };
    }
    return left;
  }

  function parseOrderBy() {
    const orderBy = [];
    if (peek()?.type === 'KW' && peek().value === 'ORDER') {
      consume();
      const byTok = peek();
      if (!byTok || byTok.type !== 'KW' || byTok.value !== 'BY') {
        throw new QuerySyntaxError('Expected "BY" after "ORDER".', byTok ? byTok.pos : input.length);
      }
      consume();

      while (true) {
        if (orderBy.length >= 2) {
          throw new QuerySyntaxError('ORDER BY supports at most 2 sort fields.', peek()?.pos || input.length);
        }
        const fTok = peek();
        if (!fTok || (fTok.type !== 'IDENT' && fTok.type !== 'KW')) {
          throw new QuerySyntaxError('Expected field name in ORDER BY.', fTok ? fTok.pos : input.length);
        }
        const fName = (fTok.type === 'KW' ? fTok.raw : fTok.value).toLowerCase();
        const mapped = ORDER_FIELD_MAP[fName];
        if (!mapped) {
          throw new QuerySyntaxError(`Unsupported ORDER BY field "${fName}".`, fTok.pos);
        }
        consume();
        let dir = 'DESC';
        if (peek()?.type === 'KW' && (peek().value === 'ASC' || peek().value === 'DESC')) {
          dir = consume().value;
        }
        orderBy.push({ field: mapped, dir });
        if (peek()?.type === ',') {
          consume();
        } else {
          break;
        }
      }
    }
    return orderBy;
  }

  let ast = null;
  let orderBy = [];

  if (peek()?.type === 'KW' && peek().value === 'ORDER') {
    orderBy = parseOrderBy();
  } else {
    ast = parseOr(0);
    if (peek()?.type === 'KW' && peek().value === 'ORDER') {
      orderBy = parseOrderBy();
    }
  }

  if (pos < tokens.length) {
    const leftover = tokens[pos];
    throw new QuerySyntaxError(`Unexpected token "${leftover.value}" at position ${leftover.pos}.`, leftover.pos);
  }

  return { ast, orderBy, normalized: input };
}

function parseDateExpr(valNode) {
  if (valNode.kind === 'func') {
    const now = new Date();
    if (valNode.value === 'startofday()') {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
      return { start, end, isDay: true };
    }
    return { start: now, end: now, isDay: false };
  }
  const str = String(valNode.value || '').trim();
  const relMatch = /^([+-]?\d+)d$/i.exec(str);
  if (relMatch) {
    const days = parseInt(relMatch[1], 10);
    if (Math.abs(days) > 3650) {
      throw new QuerySyntaxError(`Relative date offset "${str}" out of bounds.`);
    }
    const d = new Date(Date.now() + days * 86400000);
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
    return { start, end, isDay: true };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const start = new Date(`${str}T00:00:00.000Z`);
    const end = new Date(`${str}T23:59:59.999Z`);
    if (Number.isNaN(start.getTime())) {
      throw new QuerySyntaxError(`Invalid date "${str}".`);
    }
    return { start, end, isDay: true };
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) {
    throw new QuerySyntaxError(`Invalid date "${str}". Use YYYY-MM-DD or relative syntax like -7d.`);
  }
  return { start: parsed, end: parsed, isDay: false };
}

/**
 * Translates a validated AST into a safe MongoDB filter object using pre-resolved
 * context lookups (so all RBAC checks occur in workspaceFilterService).
 *
 * ctx shape:
 * {
 *   userId: string,
 *   resolveProjects: (val) => string[] (ObjectId strings within accessible set),
 *   resolveStatuses: (val) => string[] (status ids),
 *   resolveUsers: (val) => string[] (User ObjectId strings),
 *   resolveSprints: (val) => string[] (Sprint ObjectId strings),
 *   resolveEpics: (val) => string[] (Issue ObjectId strings)
 * }
 */
function translateAstToMongo(node, ctx) {
  if (!node) return {};

  if (node.type === 'logical') {
    const left = translateAstToMongo(node.left, ctx);
    const right = translateAstToMongo(node.right, ctx);
    return node.op === 'AND' ? { $and: [left, right] } : { $or: [left, right] };
  }

  const { field, fieldType, op, value, values } = node;
  const mongoFieldMap = {
    project: 'project',
    status: 'status',
    assignee: 'assignee',
    reporter: 'reporter',
    priority: 'priority',
    issuetype: 'issueType',
    labels: 'labels',
    sprint: 'sprint',
    epic: 'epic',
    created: 'createdAt',
    updated: 'updatedAt',
    duedate: 'dueDate'
  };
  const mField = mongoFieldMap[field];

  if (op === 'IS EMPTY') {
    if (field === 'labels') return { labels: { $size: 0 } };
    return { [mField]: null };
  }
  if (op === 'IS NOT EMPTY') {
    if (field === 'labels') return { 'labels.0': { $exists: true } };
    return { [mField]: { $ne: null } };
  }

  if (fieldType === 'text') {
    const txt = String(value?.value || '').trim().slice(0, 80);
    if (!txt) return {};
    const rx = new RegExp(escapeRegex(txt), 'i');
    return { $or: [{ key: rx }, { summary: rx }, { description: rx }, { labels: rx }] };
  }

  if (fieldType === 'date') {
    if (value?.kind === 'empty') {
      return op === '=' ? { [mField]: null } : { [mField]: { $ne: null } };
    }
    const { start, end, isDay } = parseDateExpr(value);
    if (op === '=') return isDay ? { [mField]: { $gte: start, $lte: end } } : { [mField]: start };
    if (op === '!=') return isDay ? { $or: [{ [mField]: { $lt: start } }, { [mField]: { $gt: end } }, { [mField]: null }] } : { [mField]: { $ne: start } };
    if (op === '>') return { [mField]: { $gt: end } };
    if (op === '>=') return { [mField]: { $gte: start } };
    if (op === '<') return { [mField]: { $lt: start } };
    if (op === '<=') return { [mField]: { $lte: end } };
  }

  const resolveSingle = (valNode) => {
    if (valNode.kind === 'empty') return [null];
    if (valNode.kind === 'func' && valNode.value === 'currentuser()') return [ctx.userId];
    const v = String(valNode.value || '').trim();
    if (fieldType === 'project') return ctx.resolveProjects(v);
    if (fieldType === 'status') return ctx.resolveStatuses(v);
    if (fieldType === 'user') {
      if (v.toLowerCase() === 'unassigned') return [null];
      return ctx.resolveUsers(v);
    }
    if (fieldType === 'priority') return [v.toLowerCase()];
    if (fieldType === 'issuetype') return [v.toLowerCase().replace(/[\s-]+/g, '_')];
    if (fieldType === 'sprint') {
      if (v.toLowerCase() === 'backlog') return [null];
      return ctx.resolveSprints(v);
    }
    if (fieldType === 'epic') return ctx.resolveEpics(v);
    return [v];
  };

  if (op === 'IN' || op === 'NOT IN') {
    const resolved = values.flatMap(resolveSingle);
    if (resolved.length === 0) {
      return op === 'IN' ? { [mField]: { $in: [] } } : {};
    }
    return op === 'IN' ? { [mField]: { $in: resolved } } : { [mField]: { $nin: resolved } };
  }

  const resolved = resolveSingle(value);
  if (op === '=') {
    if (resolved.length === 1 && resolved[0] === null) return { [mField]: null };
    return { [mField]: { $in: resolved } };
  }
  if (op === '!=') {
    if (resolved.length === 1 && resolved[0] === null) return { [mField]: { $ne: null } };
    return { [mField]: { $nin: resolved } };
  }

  return {};
}

function parseSortSpec(sortStr) {
  if (!sortStr || typeof sortStr !== 'string') return [{ field: 'updatedAt', dir: 'DESC' }];
  const parsed = [];
  const parts = sortStr.split(',').slice(0, 2);
  for (const part of parts) {
    const pieces = part.trim().split(/\s+/);
    const fName = (pieces[0] || '').toLowerCase();
    const mapped = ORDER_FIELD_MAP[fName];
    if (!mapped) continue;
    const dir = (pieces[1] || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    parsed.push({ field: mapped, dir });
  }
  return parsed.length > 0 ? parsed : [{ field: 'updatedAt', dir: 'DESC' }];
}

module.exports = {
  QuerySyntaxError,
  parseJql,
  translateAstToMongo,
  parseSortSpec,
  PRIORITIES,
  MAX_QUERY_LENGTH
};
