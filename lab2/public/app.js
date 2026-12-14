'use strict';
// Тонкий клиент: данные и проверки предметной области находятся на сервере.
const $ = id => document.getElementById(id);
let apartments = [], meters = [], readings = [], busy = false;
let apiBase = location.origin, token = 'demo-user-1', closedThrough = '';
$('api-base').value = apiBase;
const today = new Date();
const localDate = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
$('reading-date').value = localDate; $('period').value = localDate.slice(0,7);

function status(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); }
function log(method, url, headers, body, response, responseBody, duration) {
  const detail = document.createElement('details'), summary = document.createElement('summary'), pre = document.createElement('pre');
  summary.textContent = `${method} ${url} → ${response ? response.status : 'сетевая ошибка'} · ${duration} мс`;
  if (!response?.ok) summary.classList.add('log-error');
  pre.textContent = `ЗАПРОС\n${method} ${url}\n${JSON.stringify(headers, null, 2)}\n${body === undefined ? '(без тела)' : JSON.stringify(body, null, 2)}\n\nОТВЕТ\n${response ? `HTTP ${response.status} ${response.statusText}\n${JSON.stringify(Object.fromEntries(response.headers), null, 2)}` : ''}\n${responseBody || '(без тела)'}`;
  detail.append(summary, pre); $('log').prepend(detail);
  while ($('log').children.length > 30) $('log').lastElementChild.remove();
}
async function request(method, path, body) {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Путь должен начинаться с одного символа /.');
  const url = new URL(path, apiBase).href;
  if (new URL(url).origin !== new URL(apiBase).origin) throw new Error('Путь должен указывать на выбранный сервер.');
  const headers = { 'X-Demo-Token': token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const start = performance.now(); let response, text;
  try {
    response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    text = await response.text();
  } catch (error) {
    log(method, url, headers, body, response, error.message, Math.round(performance.now()-start));
    throw new Error('Нет ответа сервера. Проверьте адрес, запуск сервера и сетевое подключение.');
  }
  log(method, url, headers, body, response, text, Math.round(performance.now()-start));
  let payload = {};
  if (text) { try { payload = JSON.parse(text); } catch { throw new Error('Сервер вернул ответ не в формате JSON.'); } }
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${payload.error || response.statusText}`);
  if (payload.meta) closedThrough = payload.meta.closedThrough;
  return payload.data;
}
function updateAvailability() {
  $('reading-form').querySelector('fieldset').disabled = !meters.length;
  $('meter-form').querySelector('fieldset').disabled = !apartments.length;
  for (const id of ['meter-details','meter-edit','meter-delete']) $(id).disabled = !meters.length;
  for (const id of ['apartment-info','apartment-edit','apartment-delete']) $(id).disabled = !apartments.length;
}
async function run(action, success) {
  if (busy) return;
  busy = true; document.querySelectorAll('fieldset').forEach(f => f.disabled = true);
  document.querySelectorAll('button').forEach(b => { b.dataset.wasDisabled = String(b.disabled); b.disabled = true; });
  status('Выполняется запрос…');
  try { await action(); status(success || 'Данные получены с сервера.'); }
  catch (error) { status(error.message, true); }
  finally {
    document.querySelectorAll('fieldset').forEach(f => f.disabled = false);
    document.querySelectorAll('button').forEach(b => b.disabled = b.dataset.wasDisabled === 'true');
    updateAvailability(); busy = false;
  }
}
function fillSelect(select, items, label, selected) {
  select.replaceChildren();
  for (const item of items) { const option = document.createElement('option'); option.value = item.id; option.textContent = label(item); select.append(option); }
  if (items.some(i => String(i.id) === String(selected))) select.value = selected;
  if (!items.length) { const o = document.createElement('option'); o.textContent = 'Нет объектов'; o.value = ''; select.append(o); }
}
function resetReading() { $('reading-id').value = ''; $('value').value = ''; $('reading-title').textContent = 'Передать показание'; $('reading-submit').textContent = 'Передать показание ↗'; $('reading-cancel').hidden = true; }
function resetApartment() { $('apartment-id').value = ''; $('address').value = ''; }
function resetMeter() { $('meter-id').value = ''; $('meter-name').value = ''; $('serial').value = ''; $('meter-type').value = 'cold_water'; }
function renderHistory() {
  const selected = meters.find(m => String(m.id) === $('meter').value);
  $('unit').textContent = selected ? `(${selected.unit})` : '';
  $('meter-info').textContent = selected ? `№ ${selected.serial} · ${selected.unit} · ID ${selected.id}` : 'Добавьте счётчик для передачи показаний.';
  $('reading-count').textContent = readings.length;
  $('closed-period').textContent = `Периоды по ${closedThrough} включительно закрыты для изменений.`;
  const last = readings.at(-1);
  $('last-reading').textContent = last ? `Последнее: ${last.value.toLocaleString('ru-RU')} ${selected.unit} · ${last.date.split('-').reverse().join('.')}` : 'Это будет первое показание счётчика.';
  $('history').replaceChildren(); $('empty-history').hidden = readings.length > 0;
  for (const r of [...readings].reverse()) {
    const row = document.createElement('tr');
    for (const text of [r.period, r.date.split('-').reverse().join('.'), r.value.toLocaleString('ru-RU')]) { const c = document.createElement('td'); c.textContent = text; row.append(c); }
    const actions = document.createElement('td');
    const addButton = (text, callback, danger = false) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = `quiet${danger ? ' danger' : ''}`; b.textContent = text; b.addEventListener('click', callback); actions.append(b);
    };
    addButton('Сведения', () => run(async () => { const detail = await request('GET', `/readings/${r.id}`); status(JSON.stringify(detail)); }, 'Сведения о показании получены. Ответ — в журнале.'));
    if (r.locked) { const span = document.createElement('span'); span.className='locked'; span.textContent='Закрыт'; actions.append(span); }
    else {
      addButton('Изменить', () => {
        if (busy) return;
        $('reading-id').value = r.id; $('value').value = r.value; $('period').value = r.period; $('reading-date').value = r.date;
        $('reading-title').textContent = 'Исправить показание'; $('reading-submit').textContent = 'Сохранить изменение'; $('reading-cancel').hidden = false; $('value').focus();
      });
      addButton('Удалить', () => {
        if (busy || !confirm(`Удалить показание за ${r.period}?`)) return;
        run(async () => { await request('DELETE', `/readings/${r.id}`); resetReading(); await loadReadings(); }, 'Показание удалено.');
      }, true);
    }
    row.append(actions); $('history').append(row);
  }
}
async function loadReadings() { readings = $('meter').value ? await request('GET', `/meters/${$('meter').value}/readings`) : []; renderHistory(); }
async function loadMeters(preferred) {
  const old = preferred ?? $('meter').value;
  meters = $('apartment').value ? await request('GET', `/apartments/${$('apartment').value}/meters`) : [];
  fillSelect($('meter'), meters, m => m.name, old); await loadReadings();
}
async function reload(apartmentId, meterId) {
  const old = apartmentId ?? $('apartment').value;
  apartments = await request('GET', '/apartments'); fillSelect($('apartment'), apartments, a => a.address, old); await loadMeters(meterId);
}
$('apartment').addEventListener('change', () => run(async () => { resetApartment(); resetMeter(); resetReading(); await loadMeters(''); }));
$('meter').addEventListener('change', () => run(async () => { resetMeter(); resetReading(); await loadReadings(); }));
$('refresh').addEventListener('click', () => run(() => reload()));
$('reading-cancel').addEventListener('click', resetReading);
$('apartment-cancel').addEventListener('click', resetApartment);
$('meter-cancel').addEventListener('click', resetMeter);
$('period').addEventListener('change', () => {
  if ($('period').value && !$('reading-date').value.startsWith($('period').value)) $('reading-date').value = `${$('period').value}-20`;
});
$('reading-form').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    const id = $('reading-id').value;
    await request(id ? 'PUT' : 'POST', id ? `/readings/${id}` : `/meters/${$('meter').value}/readings`, { value: Number($('value').value), date: $('reading-date').value, period: $('period').value });
    resetReading(); await loadReadings();
  }, 'Показание сохранено на сервере.');
});
$('apartment-form').addEventListener('submit', event => {
  event.preventDefault(); run(async () => {
    const id = $('apartment-id').value;
    const result = await request(id ? 'PUT' : 'POST', id ? `/apartments/${id}` : '/apartments', { address: $('address').value });
    resetApartment(); resetMeter(); resetReading(); await reload(result.id);
  }, 'Квартира сохранена.');
});
$('meter-form').addEventListener('submit', event => {
  event.preventDefault(); run(async () => {
    const id = $('meter-id').value;
    const result = await request(id ? 'PUT' : 'POST', id ? `/meters/${id}` : `/apartments/${$('apartment').value}/meters`, { name: $('meter-name').value, type: $('meter-type').value, serial: $('serial').value });
    resetMeter(); resetReading(); await reload(undefined, result.id);
  }, 'Счётчик сохранён.');
});
$('apartment-edit').addEventListener('click', () => {
  const a = apartments.find(a => String(a.id) === $('apartment').value); if (!a) return;
  $('apartment-id').value = a.id; $('address').value = a.address; $('apartment-form').closest('details').open = true; $('address').focus();
});
$('meter-edit').addEventListener('click', () => {
  const m = meters.find(m => String(m.id) === $('meter').value); if (!m) return;
  $('meter-id').value = m.id; $('meter-name').value = m.name; $('meter-type').value = m.type; $('serial').value = m.serial;
  $('meter-form').closest('details').open = true; $('meter-name').focus();
});
for (const [id, path, label] of [['apartment-delete','apartments','квартиру'],['meter-delete','meters','счётчик']]) {
  $(id).addEventListener('click', () => {
    const selected = $(path === 'apartments' ? 'apartment' : 'meter').value;
    if (!selected || busy || !confirm(`Удалить ${label}? Связанные данные должны отсутствовать.`)) return;
    run(async () => { await request('DELETE', `/${path}/${selected}`); resetApartment(); resetMeter(); resetReading(); await reload(); }, 'Объект удалён.');
  });
}
$('apartment-info').addEventListener('click', () => run(() => request('GET', `/apartments/${$('apartment').value}`), 'Сведения о квартире — в журнале запросов.'));
$('meter-details').addEventListener('click', () => run(() => request('GET', `/meters/${$('meter').value}`), 'Сведения о счётчике — в журнале запросов.'));
$('clear-log').addEventListener('click', () => $('log').replaceChildren());
$('connection-form').addEventListener('submit', event => {
  event.preventDefault(); run(async () => {
    const url = new URL($('api-base').value);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
      throw new Error('Укажите адрес сервера вида http://192.168.1.10:3000 без пути и параметров.');
    apiBase = url.origin; token = $('token').value; resetApartment(); resetMeter(); resetReading(); await reload();
  }, 'Подключение установлено.');
});
$('request-form').addEventListener('submit', event => {
  event.preventDefault(); run(async () => {
    const method = $('request-method').value;
    const body = ['POST','PUT'].includes(method) ? JSON.parse($('request-body').value) : undefined;
    await request(method, $('request-path').value, body);
    resetApartment(); resetMeter(); resetReading(); await reload();
  }, 'Запрос выполнен. Ответ показан в журнале.');
});
run(() => reload(), 'Соединение установлено. Выберите счётчик и передайте показание.');

// The same client also runs locally; cloud information appears only when the server reports it.
fetch("/healthz").then(r=>r.json()).then(health=>{
 const link=document.getElementById("lab4-link"),notice=document.getElementById("cloud-notice");
 if(link)link.hidden=!health.functions;
 if(notice && health.storage==="ephemeral"){notice.hidden=false;notice.textContent="Учебный облачный режим: изменения сохраняются до перезапуска или засыпания бесплатного сервиса. Для постоянного хранения нужна отдельная база данных.";}
}).catch(()=>{});
