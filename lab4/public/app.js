'use strict';
const $ = id => document.getElementById(id);
let busy = false;
async function call(name, path, body) {
  if (busy) return;
  busy = true; document.querySelectorAll('fieldset').forEach(f=>f.disabled=true);
  $('status').classList.remove('error'); $('status').textContent='Выполняется функция…';
  const method=body === undefined?'GET':'POST', start=performance.now();
  let response,text='';
  try {
    response=await fetch(path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
    text=await response.text();
    let payload;
    try{payload=JSON.parse(text);}catch{throw new Error('Сервис пока запускается или вернул ответ не в JSON. Подождите и повторите запрос.');}
    if(!response.ok)throw new Error(`HTTP ${response.status}: ${payload.error||'Ошибка сервера.'}`);
    $(name+'-result').textContent=JSON.stringify(payload,null,2);$('status').textContent=`Функция выполнена. HTTP ${response.status}.`;
  } catch(error) {
    $('status').classList.add('error');$('status').textContent=error.message;$(name+'-result').textContent=error.message;
  } finally {
    const detail=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');
    summary.textContent=`${method} ${path} → ${response?.status||'ошибка сети'} · ${Math.round(performance.now()-start)} мс`;
    pre.textContent=`ЗАПРОС\n${body===undefined?'(без тела)':JSON.stringify(body,null,2)}\n\nОТВЕТ\n${text||'(нет ответа)'}`;
    detail.append(summary,pre);$('log').prepend(detail);while($('log').children.length>20)$('log').lastElementChild.remove();
    busy=false;document.querySelectorAll('fieldset').forEach(f=>f.disabled=false);
  }
}
const coords=id=>$(id).value.trim().split(/[ ,]+/).map(x=>Number(x));
function bind(name,request){$(name).addEventListener('submit',event=>{event.preventDefault();try{request();}catch(e){$('status').textContent=e.message;$('status').classList.add('error');}});}
bind('distance',()=>call('distance','/functions/distance',{x:coords('x'),y:coords('y')}));
bind('levenshtein',()=>call('levenshtein','/functions/levenshtein',{a:$('a').value,b:$('b').value,caseSensitive:$('case-sensitive').checked}));
bind('figures',()=>call('figures','/functions/figures?'+new URLSearchParams({param:$('ids').value,scale:$('scale').value})));
bind('consumption',()=>call('consumption','/functions/consumption',{previous:Number($('previous').value),current:Number($('current').value),tariff:Number($('tariff').value)}));
