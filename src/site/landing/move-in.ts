// Day one · Moving in: the OpenTable Guest Export import and the one line that starts
// Placemat on your own computer, before the Friday begins (no rail).
import run from '../run.json'
import { esc } from '../shell'
import { glyph } from './glyphs'
import { eyebrow, heading, lede, section } from './parts'

const row = (label: string) => `<li><span>${esc(label)}</span>${glyph('check', 'ok')}</li>`

// The one start line every Run Edit Run page shows (the installer, then rer dev); the npx line is the alternative.
const start = `curl -fsSL https://runeditrun.com/install.sh | sh -s -- ${run.clone.slice('npx -y @runeditrun/rer '.length)}`
// Words stay whole when a line wraps, and the installer's `install.sh | sh` stays together.
const words = (line: string) => line.split(/(\S*install\.sh \| sh|\S+)/).map(part => {
  const pipe = /^(.*\/)(install\.sh \| sh)$/.exec(part)
  return pipe ? `<span class="nw">${esc(pipe[1])}</span><wbr><span class="nw">${esc(pipe[2])}</span>` : part.trim() ? `<span class="nw">${esc(part)}</span>` : part
}).join('')

export const moveIn = () => section('move-in', null,
  `<div class="mi-copy">${eyebrow('Day one · Moving in')}${heading('move-in', 'Bring your guestbook from OpenTable.')}${lede('Export your OpenTable Guestbook CSV, then review it in Placemat before importing.')}</div>`
  + `<div class="card mi-import"><h3>OpenTable Guest Export</h3>`
  + `<ul>${row('Guests and contact details')}${row('Tags and notes')}${row('Visit summaries')}</ul></div>`
  + `<div class="term mi-term"><p class="term-dots" aria-hidden="true"><i></i><i></i><i></i></p><h3>Run it yourself</h3>`
  + `<pre><code><span class="pr" aria-hidden="true">$ </span>${words(start)}\n<span class="cm"># ${words('installs rer, then gets and starts Placemat on your computer')}</span>\n<span class="cm"># ${words(`Already have Node 22 or later? ${run.clone}`)}</span></code></pre></div>`
  + `<p class="card mi-not"><svg class="sky moon" viewBox="0 0 28 28" aria-hidden="true"><path d="M17.5 4.2A10 10 0 1 0 23.8 19 8.2 8.2 0 0 1 17.5 4.2z"/></svg><span><b>Not in Placemat:</b> online ordering, gift cards or the POS itself.</span></p>`)
