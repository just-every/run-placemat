export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options = (rows, selected) => rows.map(([value, text]) => `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(text)}</option>`).join('');
export const field = (label, name, type = 'text', value = '', attributes = '') => `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${attributes}></label>`;
export const select = (label, name, choices, selected = '', attributes = 'required') => `<label>${esc(label)}<select name="${name}" ${attributes}>${options(choices, selected)}</select></label>`;

export async function api(path, body, method = 'POST') {
  const response = await fetch(path, {credentials:'same-origin', headers:body === undefined ? {} : {'Content-Type':'application/json'}, ...(body === undefined ? {} : {method, body:JSON.stringify(body)})});
  const json = await response.json().catch(() => null);
  if (!response.ok) { const error = new Error(json?.error || `Request failed (${response.status}). Please try again.`); error.status = response.status; throw error; }
  if (!json) throw new Error('The server returned an unreadable response. Please refresh.');
  return json;
}
