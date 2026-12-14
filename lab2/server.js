// Единый REST API и раздача статического клиента. Внешние пакеты не нужны.
import http from 'node:http';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
export const DEMO_TOKEN = 'demo-user-1';
const ownerId = 1; // Учебная заглушка идентификации одного демонстрационного жильца.
const types = { cold_water: 'м³', hot_water: 'м³', gas: 'м³', electricity: 'кВт·ч' };
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

export function seedData() {
  return {
    closedThrough: '2026-10',
    next: { apartments: 3, meters: 4, readings: 4 },
    apartments: [
      { id: 1, ownerId, address: 'ул. Мира, д. 12, кв. 9' },
      { id: 2, ownerId, address: 'ул. Садовая, д. 5, кв. 21' }
    ],
    meters: [
      { id: 1, apartmentId: 1, name: 'Холодная вода', type: 'cold_water', serial: 'ХВ-1001', unit: 'м³' },
      { id: 2, apartmentId: 1, name: 'Электроэнергия', type: 'electricity', serial: 'ЭЛ-2001', unit: 'кВт·ч' },
      { id: 3, apartmentId: 2, name: 'Газ', type: 'gas', serial: 'ГЗ-3001', unit: 'м³' }
    ],
    readings: [
      { id: 1, meterId: 1, value: 120.5, date: '2026-10-20', period: '2026-10' },
      { id: 2, meterId: 1, value: 128.7, date: '2026-11-20', period: '2026-11' },
      { id: 3, meterId: 2, value: 2540, date: '2026-10-20', period: '2026-10' }
    ]
  };
}

function fields(body, keys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Ожидается JSON-объект.');
  if (Object.keys(body).some(k => !keys.includes(k))) fail(400, 'Переданы неизвестные или неизменяемые поля.');
  if (keys.some(k => !Object.hasOwn(body, k))) fail(400, `Обязательные поля: ${keys.join(', ')}.`);
}
function string(body, key, max = 200) {
  if (typeof body[key] !== 'string' || !body[key].trim() || body[key].trim().length > max)
    fail(400, `Поле ${key}: требуется непустая строка до ${max} символов.`);
  return body[key].trim();
}
function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let data = '', size = 0, tooLarge = false;
    req.setEncoding('utf8');
    req.on('data', part => {
      size += Buffer.byteLength(part);
      if (size > 65536) { tooLarge = true; data = ''; } else if (!tooLarge) data += part;
    });
    req.on('error', reject);
    req.on('end', () => {
      try {
        if (tooLarge) fail(413, 'Тело запроса превышает 64 КБ.');
        if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json')
          fail(415, 'Используйте Content-Type: application/json.');
        try { resolveBody(JSON.parse(data)); } catch { fail(400, 'Некорректный JSON.'); }
      } catch (error) { reject(error); }
    });
  });
}

export function createApp({ dataFile = join(root, 'data', 'db.json'), initialData, routeHandler = null } = {}) {
  let state = initialData ? structuredClone(initialData) :
    (dataFile && existsSync(dataFile) ? JSON.parse(readFileSync(dataFile, 'utf8')) : seedData());
  // Сохраняем копию атомарно; состояние в памяти меняется только после успешной записи.
  function commit(nextState) {
    if (dataFile) {
      mkdirSync(dirname(dataFile), { recursive: true });
      writeFileSync(dataFile + '.tmp', JSON.stringify(nextState, null, 2), 'utf8');
      renameSync(dataFile + '.tmp', dataFile);
    }
    state = nextState;
  }
  function apartment(db, id) {
    const result = db.apartments.find(a => a.id === Number(id) && a.ownerId === ownerId);
    if (!result) fail(404, 'Квартира не найдена.');
    return result;
  }
  function meter(db, id) {
    const result = db.meters.find(m => m.id === Number(id));
    if (!result) fail(404, 'Счетчик не найден.');
    apartment(db, result.apartmentId); return result;
  }
  function reading(db, id) {
    const result = db.readings.find(r => r.id === Number(id));
    if (!result) fail(404, 'Показание не найдено.');
    meter(db, result.meterId); return result;
  }
  const publicApartment = a => ({ id: a.id, address: a.address });
  const publicReading = (db, r) => ({ ...r, locked: r.period <= db.closedThrough });
  function meterFields(body, db, old) {
    fields(body, ['name', 'type', 'serial']);
    const name = string(body, 'name', 80), type = string(body, 'type', 30), serial = string(body, 'serial', 80);
    if (!Object.hasOwn(types, type)) fail(400, 'Неизвестный тип счетчика.');
    if (db.meters.some(m => m.serial === serial && m.id !== old?.id)) fail(409, 'Заводской номер уже зарегистрирован.');
    if (old && type !== old.type && db.readings.some(r => r.meterId === old.id))
      fail(409, 'Нельзя менять тип счетчика с историей показаний.');
    return { name, type, serial, unit: types[type] };
  }
  function readingFields(body, db, meterId, old) {
    fields(body, ['value', 'date', 'period']);
    if (typeof body.value !== 'number' || !Number.isFinite(body.value) || body.value < 0)
      fail(400, 'Показание должно быть конечным неотрицательным числом.');
    const date = string(body, 'date', 10), period = string(body, 'period', 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period < '1900-01') fail(400, 'Месяц должен иметь формат ГГГГ-ММ, начиная с 1900 года.');
    const stamp = new Date(date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== date || !date.startsWith(period + '-'))
      fail(400, 'Укажите существующую дату внутри отчетного месяца.');
    if (period <= db.closedThrough || (old && old.period <= db.closedThrough)) fail(409, 'Отчетный период закрыт.');
    const others = db.readings.filter(r => r.meterId === meterId && r.id !== old?.id);
    if (others.some(r => r.period === period)) fail(409, 'Показание за этот месяц уже существует.');
    if (others.some(r => (r.period < period && r.value > body.value) || (r.period > period && r.value < body.value)))
      fail(409, 'Нарушена последовательность накопительных показаний.');
    return { value: body.value, date, period };
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
      res.end(payload === undefined ? undefined : JSON.stringify(payload));
    };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path === '/healthz') {
        if (!['GET', 'HEAD'].includes(req.method)) return send(405, { error: 'Используйте GET или HEAD.' }, { Allow: 'GET, HEAD' });
        return send(200, req.method === 'HEAD' ? undefined : { status: 'ok', functions: Boolean(routeHandler), storage: process.env.STORAGE_MODE || 'local-file' });
      }
      if (routeHandler && await routeHandler(req, res, path)) return;
      const staticFiles = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
      if (Object.hasOwn(staticFiles, path)) {
        if (!['GET', 'HEAD'].includes(req.method)) return send(405, { error: 'Метод не поддерживается.' }, { Allow: 'GET, HEAD' });
        const [file, type] = staticFiles[path];
        res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return res.end(req.method === 'HEAD' ? undefined : readFileSync(join(root, 'public', file)));
      }
      // CORS нужен для клиентов с других платформ. Токен учебный, не секрет.
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Demo-Token');
      res.setHeader('Access-Control-Expose-Headers', 'Location, Allow');
      if (req.method === 'OPTIONS') return send(204);
      if (req.headers['x-demo-token'] !== DEMO_TOKEN) return send(401, { error: 'Передайте учебный токен в заголовке X-Demo-Token.' });
      const routes = [
        [/^\/apartments\/?$/, 'apartments', ['GET', 'POST']],
        [/^\/apartments\/([1-9]\d*)\/?$/, 'apartment', ['GET', 'PUT', 'DELETE']],
        [/^\/apartments\/([1-9]\d*)\/meters\/?$/, 'meters', ['GET', 'POST']],
        [/^\/meters\/([1-9]\d*)\/?$/, 'meter', ['GET', 'PUT', 'DELETE']],
        [/^\/meters\/([1-9]\d*)\/readings\/?$/, 'readings', ['GET', 'POST']],
        [/^\/readings\/([1-9]\d*)\/?$/, 'reading', ['GET', 'PUT', 'DELETE']]
      ];
      const route = routes.find(([pattern]) => pattern.test(path));
      if (!route) fail(404, 'Ресурс не найден.');
      const [pattern, kind, allowed] = route, id = path.match(pattern)[1];
      if (!allowed.includes(req.method)) return send(405, { error: 'Метод не поддерживается для этого ресурса.' }, { Allow: [...allowed, 'OPTIONS'].join(', ') });
      // После await вся проверка и запись синхронны: параллельные запросы не теряют изменения.
      const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : null;
      const db = req.method === 'GET' ? state : structuredClone(state);
      let object;
      if (kind === 'apartment') object = apartment(db, id);
      if (kind === 'meters') apartment(db, id);
      if (kind === 'meter' || kind === 'readings') object = meter(db, id);
      if (kind === 'reading') object = reading(db, id);

      if (req.method === 'GET') {
        const result = {
          apartments: () => db.apartments.filter(a => a.ownerId === ownerId).map(publicApartment),
          apartment: () => publicApartment(object),
          meters: () => db.meters.filter(m => m.apartmentId === Number(id)),
          meter: () => object,
          readings: () => db.readings.filter(r => r.meterId === Number(id)).sort((a,b) => a.period.localeCompare(b.period)).map(r => publicReading(db, r)),
          reading: () => publicReading(db, object)
        }[kind]();
        return send(200, { data: result, meta: { closedThrough: db.closedThrough } });
      }
      if (req.method === 'POST') {
        let collection, result, location;
        if (kind === 'apartments') {
          fields(body, ['address']); collection = 'apartments';
          result = { id: db.next.apartments++, ownerId, address: string(body, 'address') };
          location = `/apartments/${result.id}`;
        } else if (kind === 'meters') {
          collection = 'meters'; result = { id: db.next.meters++, apartmentId: Number(id), ...meterFields(body, db) };
          location = `/meters/${result.id}`;
        } else {
          collection = 'readings'; result = { id: db.next.readings++, meterId: Number(id), ...readingFields(body, db, Number(id)) };
          location = `/readings/${result.id}`;
        }
        db[collection].push(result); commit(db);
        return send(201, { data: collection === 'apartments' ? publicApartment(result) : collection === 'readings' ? publicReading(db, result) : result }, { Location: location });
      }
      if (req.method === 'PUT') {
        if (kind === 'apartment') { fields(body, ['address']); object.address = string(body, 'address'); }
        else if (kind === 'meter') Object.assign(object, meterFields(body, db, object));
        else Object.assign(object, readingFields(body, db, object.meterId, object));
        commit(db);
        return send(200, { data: kind === 'apartment' ? publicApartment(object) : kind === 'reading' ? publicReading(db, object) : object });
      }
      if (kind === 'apartment' && db.meters.some(m => m.apartmentId === object.id)) fail(409, 'Сначала удалите счетчики квартиры.');
      if (kind === 'meter' && db.readings.some(r => r.meterId === object.id)) fail(409, 'Нельзя удалить счетчик с показаниями.');
      if (kind === 'reading' && object.period <= db.closedThrough) fail(409, 'Отчетный период закрыт.');
      const collection = { apartment: 'apartments', meter: 'meters', reading: 'readings' }[kind];
      db[collection] = db[collection].filter(item => item.id !== object.id); commit(db);
      return send(204);
    } catch (error) {
      if (!error.status) console.error(error);
      if (!res.headersSent) send(error.status || 500, { error: error.status ? error.message : 'Внутренняя ошибка сервера.' });
      else res.end();
    }
  });
  server.requestTimeout = 15000;
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000), host = process.env.HOST || '0.0.0.0';
  const app = createApp({ dataFile: process.env.DATA_FILE || join(root, 'data', 'db.json') });
  app.on('error', error => { console.error(`Не удалось запустить сервер: ${error.message}`); process.exitCode = 1; });
  app.listen(port, host, () => console.log(`Клиент: http://localhost:${port}\nУчебный токен: ${DEMO_TOKEN}\nДля телефона: http://<IP компьютера>:${port}`));
}
