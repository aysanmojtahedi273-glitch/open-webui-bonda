export const marker = '[Decision] ';

export const instruction = [
 'For this decision request only, respond in the user’s language. Ask for missing information if meaningful scores are unavailable.',
 'Otherwise explain the main tradeoff and risks, then return one Markdown code fence labelled decision containing only valid JSON.',
 'Schema example (replace all example values): {"question":"Which project?","options":["A","B"],"criteria":[{"name":"Speed","weight":60,"cells":[{"score":80,"basis":"4 weeks, schedule row 2","assumption":false},{"score":60,"basis":"6 weeks, rough estimate","assumption":true}]}]}',
 'Use 2–6 unique options and 1–10 distinct criteria. For each criterion give one cell per option in order.',
 'Weights are proposed priorities from 0 to 100 with a positive total. Scores are numerical 0–100, higher is always better.',
 'In each basis give raw inputs, source locator and conversion rule when available. Never invent sources. Flag estimates and unsupported judgments with assumption true.',
 'Do not give a numeric ranking yourself. The user reviews and decides. Return to normal chat for unmarked requests.'
].join(' ');

export function parseDecision(raw) {
 if (typeof raw !== 'string' || raw.length > 60000) return null;
 try {
  const d = JSON.parse(raw);
  const label = (v, max = 120) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  const valid = v => Number.isFinite(v) && v >= 0 && v <= 100;
  if (!label(d.question, 500) || !Array.isArray(d.options) || d.options.length < 2 ||
   d.options.length > 6 || !d.options.every(v => label(v)) ||
   new Set(d.options.map(v => v.trim())).size !== d.options.length) return null;
  if (!Array.isArray(d.criteria) || !d.criteria.length || d.criteria.length > 10 ||
   !d.criteria.every(row => label(row.name) && valid(row.weight) && Array.isArray(row.cells) &&
    row.cells.length === d.options.length && row.cells.every(c => valid(c.score) &&
     label(c.basis, 1500) && typeof c.assumption === 'boolean')) ||
   new Set(d.criteria.map(r => r.name.trim())).size !== d.criteria.length ||
   !d.criteria.some(r => r.weight > 0)) return null;
  return d;
 } catch { return null; }
}

export function totals(d, weights) {
 const sum = weights.reduce((a,b) => a+b, 0);
 if (!sum) return null;
 return d.options.map((_,j) => Number(d.criteria.reduce((s,r,i) =>
  s + (weights[i] / sum) * r.cells[j].score, 0).toFixed(2)));
}

// Only text nodes are created from model output. Scenario changes stay in this view.
export function decisionCard(node, {data, fa}) {
 const t = (en,ir) => fa ? ir : en;
 function add(parent, tag, text = '', classes = '') {
  const el = document.createElement(tag);
  el.className = classes;
  el.textContent = text;
  parent.append(el);
  return el;
 }
 const button = (parent, label, action) => {
  const el = add(parent,'button',label,'rounded-lg border px-3 py-1 hover:bg-gray-500/10');
  el.type = 'button';
  el.onclick = action;
  return el;
 };
 node.dir = fa ? 'rtl' : 'ltr';
 add(node,'strong',data.question,'block text-base');
 add(node,'p',t('Model estimates · Verify sources. Click any score to inspect it.','برآورد مدل · منابع را بررسی کنید. برای جزئیات روی امتیاز بزنید.'),'text-xs opacity-75');
 const result = add(node,'p','','font-medium my-3');
 result.setAttribute('aria-live','polite');
 const wrap = add(node,'div','','overflow-x-auto');
 const table = add(wrap,'table','','w-full text-sm');
 const head = add(add(table,'thead'),'tr');
 for (const title of [t('Criterion','معیار'),t('Weight','وزن'),...data.options]) add(head,'th',title,'p-2');
 const body = add(table,'tbody');
 let selected = [0,0];
 const inputs = data.criteria.map((r,i) => {
  const row = add(body,'tr','', 'border-b');
  add(row,'th',r.name,'text-start p-2');
  const input = add(add(row,'td'),'input','','w-20 rounded-lg border bg-transparent p-1');
  input.type = 'number';
  input.min = '0';
  input.max = '100';
  input.step = 'any';
  input.value = String(r.weight);
  input.setAttribute('aria-label',t('Weight · ','وزن · ')+r.name);
  input.oninput = refresh;
  r.cells.forEach((c,j) => {
   const b = button(add(row,'td','','p-1'),String(c.score)+(c.assumption?' *':''),() => {
    selected = [i,j];
    refresh();
   });
   b.setAttribute('aria-label',r.name+' · '+data.options[j]+' · '+b.textContent);
  });
  return input;
 });
 const foot = add(add(table,'tfoot'),'tr');
 add(foot,'th',t('Total / 100','امتیاز از ۱۰۰')).colSpan = 2;
 const scores = data.options.map(() => add(foot,'td','','font-semibold p-2'));
 add(node,'p',t('* Assumption · Weights are normalized. Changes reset when reopened.','* فرض مدل · وزن‌ها نرمال می‌شوند. با بازگشایی، تغییرات بازنشانی می‌شوند.'),'text-xs opacity-75 my-2');
 const detail = add(node,'div','','rounded-xl bg-gray-500/10 p-3 my-2 whitespace-pre-wrap break-words');
 const initial = data.criteria.map(r => r.weight);
 const baseline = totals(data,initial);
 button(node,t('Reset weights','بازنشانی وزن‌ها'),() => {
  inputs.forEach((el,i) => el.value = String(initial[i]));
  refresh();
 });
 const review = add(node,'details','','mt-3');
 add(review,'summary',t('Human review & decision record','بررسی انسانی و ثبت تصمیم'),'cursor-pointer');
 const choice = add(review,'select','','border rounded-lg p-2 my-2 w-full bg-transparent');
 choice.setAttribute('aria-label',t('Your choice','انتخاب شما'));
 for (const v of [t('Defer','تعویق'),...data.options]) add(choice,'option',v);
 const reason = add(review,'textarea','','border rounded-lg p-2 w-full bg-transparent');
 reason.placeholder = t('Rationale, owner and next review date','دلیل، مسئول و تاریخ بازبینی');
 reason.setAttribute('aria-label',reason.placeholder);
 const download = button(review,t('Download decision JSON','دریافت تصمیم JSON'),() => {
  const weights = inputs.map(el => el.valueAsNumber);
  const record = {data, baseline, weights, scores:totals(data,weights), optionIndex:choice.selectedIndex-1,
   choice:choice.value, rationale:reason.value, at:new Date().toISOString()};
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  a.download = 'decision.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href),1000);
 });
 function refresh() {
  const weights = inputs.map(el => el.valueAsNumber);
  const values = inputs.every(el => el.value !== '' && el.validity.valid) && totals(data,weights);
  download.disabled = !values;
  scores.forEach((el,j) => {
   el.textContent = values ? values[j].toFixed(2)+' ('+ (values[j]>baseline[j]?'+':'')+Number((values[j]-baseline[j]).toFixed(2))+')' : '—';
  });
  if (!values) {
   result.textContent = t('Use weights 0–100 with a positive sum.','وزن‌ها بین صفر تا صد و مجموع مثبت باشد.');
   detail.textContent = '';
   return;
  }
  const leaders = data.options.filter((_,j) => values[j] === Math.max(...values));
  result.textContent = (leaders.length>1?t('Tied · ','برابر · '):t('Highest score · ','بیشترین امتیاز · '))+leaders.join(' / ')+t('   (change from baseline)','   (تغییر نسبت به مبنا)');
  const [i,j] = selected;
  const r = data.criteria[i], c = r.cells[j], sum = weights.reduce((a,b)=>a+b,0);
  detail.textContent = [data.options[j]+' · '+r.name,
   (c.assumption?t('Assumption','فرض مدل'):t('Reported basis · unverified','مبنای گزارش‌شده · تأییدنشده')),
   c.basis, c.score+' × '+weights[i]+' / '+Number(sum.toPrecision(10))+' = '+(c.score*(weights[i]/sum)).toFixed(2)].join('\n');
 }
 refresh();
 return {destroy: () => node.replaceChildren()};
}
