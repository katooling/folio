import { h } from '../ui/dom.js'

const aliases = {
  js: 'js', jsx: 'js', javascript: 'js', ts: 'js', tsx: 'js', typescript: 'js',
  python: 'py', py: 'py', shell: 'sh', sh: 'sh', bash: 'sh', zsh: 'sh',
  json: 'json', yaml: 'yaml', yml: 'yaml', sql: 'sql', go: 'go',
  html: 'html', xml: 'html', css: 'css',
}

const words = {
  js: 'as async await break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of package private protected public return static super switch this throw true try type typeof undefined var void while with yield',
  py: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield',
  sh: 'case do done elif else esac export fi for function if in local readonly return set then trap until while',
  sql: 'alter and as asc between by case create cross delete desc distinct drop else end exists from group having in inner insert into is join left like limit not null on or order outer right select set table then union update values when where with',
  go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map nil package range return select struct switch type var true false',
  json: 'true false null', yaml: 'true false null', css: 'important inherit initial unset',
}

const parsers = {
  js: /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*/y,
  py: /#[^\r\n]*/y,
  sh: /#[^\r\n]*/y,
  yaml: /#[^\r\n]*/y,
  sql: /\/\*[\s\S]*?(?:\*\/|$)|--[^\r\n]*/y,
  go: /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*/y,
  html: /<!--[\s\S]*?(?:-->|$)/y,
  css: /\/\*[\s\S]*?(?:\*\/|$)/y,
}

const string = /"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|`(?:\\[\s\S]|[^`\\])*`?/y
const number = /(?:0[xob][\da-f_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:e[+-]?\d+)?)\b/iy
const word = /[a-z_$][\w$-]*/iy
const tag = /<\/?[a-z][\w:-]*|\/?>/iy
const op = /[+*/=<>!&|?:%~-]+/y

function at(pattern, input, position) {
  if (!pattern) return
  pattern.lastIndex = position
  return pattern.exec(input)?.[0]
}

export function highlight(code, language) {
  const name = aliases[language?.toLowerCase()]
  if (!name) return document.createTextNode(code)
  const fragment = document.createDocumentFragment()
  const keywords = new Set((words[name] || '').split(' '))
  let plain = 0
  for (let index = 0; index < code.length;) {
    let token = at(parsers[name], code, index)
    let kind = 'comment'
    if (!token && name === 'html') { token = at(tag, code, index); kind = 'tag' }
    if (!token) {
      token = at(string, code, index)
      kind = token && /^(?:json|yaml)$/.test(name) && /^\s*:/.test(code.slice(index + token.length, index + token.length + 25)) ? 'key' : 'string'
    }
    if (!token) { token = at(number, code, index); kind = 'number' }
    if (!token) {
      const identifier = at(word, code, index)
      if (identifier) {
        const tail = code.slice(index + identifier.length, index + identifier.length + 25)
        if (keywords.has(name === 'sql' ? identifier.toLowerCase() : identifier)) { token = identifier; kind = 'keyword' }
        else if (['yaml', 'css'].includes(name) && /^\s*:/.test(tail)) { token = identifier; kind = 'key' }
        else if (/^\s*\(/.test(tail)) { token = identifier; kind = 'func' }
        else { index += identifier.length; continue }
      }
    }
    if (!token) { token = at(op, code, index); kind = 'op' }
    if (!token) { index++; continue }
    if (index > plain) fragment.append(code.slice(plain, index))
    fragment.append(h('span', { class: 'tok-' + kind }, token))
    index += token.length
    plain = index
  }
  if (plain < code.length) fragment.append(code.slice(plain))
  return fragment
}
