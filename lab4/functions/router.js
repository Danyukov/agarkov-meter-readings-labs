import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consumption } from './consumption.js';
const here = dirname(fileURLToPath(import.meta.url));
const catalog = [
  { path: '/functions/distance', methods: ['POST'], runtime: 'Python', name: 'Евклидово расстояние' },
  { path: '/functions/levenshtein', methods: ['POST'], runtime: 'C# / .NET', name: 'Расстояние Левенштейна' },
  { path: '/functions/figures', methods: ['GET','POST'], runtime: 'Python', name: 'Список фигур и площади' },
  { path: '/functions/consumption', methods: ['POST'], runtime: 'JavaScript', name: 'Расход по показаниям' }
];
const problem = (status, message) => Object.assign(new Error(message), { status });
async function readJson(req) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw problem(415, 'Требуется Content-Type: application/json.');
  let size = 0, text = '', tooLarge = false;
  req.setEncoding('utf8');
  for await (const part of req) {
    size += Buffer.byteLength(part);
    if (size > 65536) { tooLarge = true; text = ''; }
    else if (!tooLarge) text += part;
  }
  if (tooLarge) throw problem(413, 'Тело запроса превышает 64 КБ.');
  let data;
  try { data = JSON.parse(text); } catch { throw problem(400, 'Некорректный JSON.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw problem(400, 'Ожидается JSON-объект.');
  return data;
}
export function createFunctionsHandler({ python = process.env.PYTHON_BIN || 'python3', dotnet = process.env.DOTNET_BIN || 'dotnet',
  dotnetApp = process.env.DOTNET_APP || join(here, 'levenshtein', 'out', 'Levenshtein.dll') } = {}) {
  let workers = 0;
  async function worker(executable, args, data) {
    if (workers >= 4) throw problem(503, 'Сервис занят. Повторите запрос позже.');
    workers++;
    try {
      return await new Promise((ok, reject) => {
        const child = spawn(executable, args, { stdio: ['pipe','pipe','pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', DOTNET_NOLOGO: '1' } });
        child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
        let output = '', stderr = '', settled = false;
        const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : ok(value); };
        const timer = setTimeout(() => { child.kill('SIGKILL'); finish(problem(504, 'Превышено время выполнения функции.')); }, 8000);
        child.on('error', () => finish(problem(503, 'Среда выполнения функции недоступна.')));
        child.stdin.on('error', () => {});
        child.stdout.on('data', chunk => {
          output += chunk.toString('utf8');
          if (Buffer.byteLength(output) > 131072) { child.kill('SIGKILL'); finish(problem(500, 'Слишком большой ответ функции.')); }
        });
        child.stderr.on('data', chunk => { if (stderr.length < 2000) stderr += chunk.toString(); });
        child.on('close', code => {
          if (code !== 0) return finish(problem(500, 'Ошибка выполнения функции.'));
          try { finish(null, JSON.parse(output)); } catch { finish(problem(500, 'Функция вернула некорректный ответ.')); }
        });
        child.stdin.end(JSON.stringify(data));
      });
    } finally { workers--; }
  }
  return async function handle(req, res, path) {
    const staticFiles = { '/lab4': ['index.html','text/html'], '/lab4/': ['index.html','text/html'],
      '/lab4/app.js': ['app.js','text/javascript'], '/lab4/style.css': ['style.css','text/css'] };
    if (Object.hasOwn(staticFiles, path)) {
      if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405, { Allow:'GET, HEAD' }); res.end(); return true; }
      const [file,type] = staticFiles[path];
      res.writeHead(200, { 'Content-Type': type+'; charset=utf-8', 'X-Content-Type-Options':'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(join(here,'..','public',file))); return true;
    }
    if (path !== '/functions' && !path.startsWith('/functions/')) return false;
    const send = (status, data, headers={}) => {
      res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store',
        'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Methods':'GET, POST, OPTIONS', 'Access-Control-Allow-Headers':'Content-Type', ...headers });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    try {
      if (req.method === 'OPTIONS') { send(204); return true; }
      if (path === '/functions') {
        if (req.method !== 'GET') throw problem(405, 'Используйте GET.');
        send(200, { data: catalog }); return true;
      }
      const item = catalog.find(f => f.path === path);
      if (!item) throw problem(404, 'Функция не найдена.');
      if (!item.methods.includes(req.method)) { send(405,{error:'Метод не поддерживается.'},{Allow:[...item.methods,'OPTIONS'].join(', ')}); return true; }
      const data = req.method === 'GET' ? Object.fromEntries(new URL(req.url,'http://localhost').searchParams) : await readJson(req);
      let result;
      if (path.endsWith('/distance')) result = await worker(python,[join(here,'python','handlers.py'),'distance'],data);
      else if (path.endsWith('/figures')) result = await worker(python,[join(here,'python','handlers.py'),'figures'],data);
      else if (path.endsWith('/levenshtein')) result = await worker(dotnet,[resolve(dotnetApp)],data);
      else {
        try { result = { data: consumption(data), runtime:'JavaScript' }; } catch (e) { throw problem(400,e.message); }
      }
      if (result.error) { send(result.status || 400,{error:result.error}); return true; }
      send(200,{...result, function:item.path});
    } catch (error) { send(error.status || 500,{error:error.status ? error.message : 'Внутренняя ошибка функции.'}); }
    return true;
  };
}
