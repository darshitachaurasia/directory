import { createServer } from 'node:http';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { clean, publicSnapshot, seeds, editorDraft, validUrls, additions, appendSelected } from './profiles.js';
import { generateProfile } from './ai.js';
import { auth, directory, esc, page, profile, studio, reviewAdditions } from './views.js';

const scryptAsync = promisify(scrypt);
const hash = token => createHash('sha256').update(token).digest('hex');
const random = (length = 32) => randomBytes(length).toString('hex');
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);
const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:' + port).origin;
if (production && !origin.startsWith('https://')) throw new Error('Set PUBLIC_ORIGIN to the public HTTPS origin.');
const data = resolve(process.env.DATA_DIR || 'data');
mkdirSync(data, {recursive:true});
const db = new DatabaseSync(resolve(data, 'directory.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL, consent INTEGER DEFAULT 0, featured INTEGER DEFAULT 0,
    hide_school INTEGER DEFAULT 1, draft TEXT DEFAULT '{}', published TEXT, last_generation INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
  );
`);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
const all = sql => db.prepare(sql).all();
const assets = {
  '/style.css': ['text/css', readFileSync(new URL('./style.css', import.meta.url))],
  '/browser.js': ['text/javascript', readFileSync(new URL('./browser.js', import.meta.url))],
  '/profiles.js': ['text/javascript', readFileSync(new URL('./profiles.js', import.meta.url))]
};
const cookieName = production ? '__Host-buildemics' : 'buildemics';
const week = 7 * 24 * 60 * 60;
const dummySalt = random(16);
const attempts = new Map();

function sessionCookie(response, token, lifetime) {
  response.setHeader('Set-Cookie', cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + lifetime + (production ? '; Secure' : ''));
}

function send(res, body, type = 'text/html', status = 200) {
  res.writeHead(status, {'Content-Type': type + '; charset=utf-8'});
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(303, {Location: location});
  res.end();
}

function publicProfiles() {
  return [...seeds, ...all('SELECT slug, featured, published FROM users WHERE consent = 1 AND published IS NOT NULL')
    .map(row => ({...clean(JSON.parse(row.published)), slug:row.slug, featured:Boolean(row.featured)}))]
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name));
}

async function readForm(req, multipart) {
  const limit = multipart ? 9 * 1024 * 1024 : 8 * 1024 * 1024;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new Error('The request exceeds the upload limit.');
    }
    chunks.push(chunk);
  }
  const contentType = req.headers['content-type'] || '';
  if (!contentType.startsWith(multipart ? 'multipart/form-data;' : 'application/x-www-form-urlencoded')) {
    throw new Error('Invalid form submission.');
  }
  return new Response(Buffer.concat(chunks), {headers:{'Content-Type':contentType}}).formData();
}

function studioRedirect(res, notice) {
  redirect(res, '/studio?notice=' + encodeURIComponent(notice));
}

async function handle(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const url = new URL(req.url, origin);
  const path = url.pathname;
  const token = (req.headers.cookie || '').split(/; */).find(value => value.startsWith(cookieName + '='))?.split('=')[1];
  const user = token && /^[a-f0-9]{64}$/.test(token) ? one(
    'SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires > ?', hash(token), Date.now()
  ) : null;
  const options = {signedIn:Boolean(user)};

  if (req.method === 'GET') {
    if (Object.hasOwn(assets, path)) return send(res, assets[path][1], assets[path][0]);
    if (path === '/login' || path === '/signup') return user ? redirect(res, '/studio') : send(res, auth(path === '/signup'));
    if (path === '/studio') return user
      ? send(res, studio(user, clean(JSON.parse(user.draft)), url.searchParams.get('notice')?.slice(0, 300), hash(user.draft)))
      : redirect(res, '/login');
    if (['/studio/add-project','/studio/import-project','/studio/import-resume'].includes(path)) {
      return user ? redirect(res, path.endsWith('resume') ? '/studio#resume' : '/studio#projects') : redirect(res, '/login');
    }
    if (path === '/preview') {
      if (!user) return redirect(res, '/login');
      const draft = publicSnapshot(JSON.parse(user.draft), user.hide_school);
      return send(res, profile({...draft, name:draft.name || 'Your name', featured:user.featured}, {privatePage:true, signedIn:true, preview:true}));
    }
    if (path === '/robots.txt') return send(res, 'User-agent: *\nAllow: /\nDisallow: /studio\nSitemap: ' + origin + '/sitemap.xml\n', 'text/plain');
    const profiles = publicProfiles();
    const absolute = slug => origin + '/students/' + slug;
    if (path === '/sitemap.xml') return send(res,
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      [origin + '/', ...profiles.map(p => absolute(p.slug))].map(link => '<url><loc>' + esc(link) + '</loc></url>').join('') + '</urlset>', 'application/xml');
    if (path === '/llms.txt') return send(res, '# Buildemics Student Research Directory\n\n> Public profiles of student research and projects. Sample profiles are fictional.\n\n## Profiles\n\n' +
      profiles.map(p => '- [' + p.name.replace(/[\[\]\r\n]/g, ' ') + '](' + absolute(p.slug) + ')' + (p.sample ? ' (fictional sample)' : '')).join('\n') + '\n', 'text/plain');
    if (path === '/') {
      const filters = Object.fromEntries(['q','subject','grade','skill'].map(key => [key,(url.searchParams.get(key) || '').slice(0, 160).trim()]));
      const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
      const selected = profiles.filter(p => {
        const haystack = [p.name,p.subject,p.headline,p.skills,p.research,p.projects,...(p.portfolio || []).flatMap(x => [x.title,x.description,x.urls]),p.school].join(' ').toLowerCase();
        return (!filters.subject || p.subject === filters.subject) && (!filters.grade || p.grade === filters.grade) &&
          (!filters.skill || p.skills.split(',').some(skill => skill.trim() === filters.skill)) && words.every(word => haystack.includes(word));
      });
      return send(res, directory(profiles, selected, filters, {...options, canonical:origin + '/', description:'Explore student research, projects and skills in the Buildemics directory.'}));
    }
    if (path.startsWith('/students/')) {
      const p = profiles.find(item => path === '/students/' + item.slug);
      if (p) return send(res, profile(p, {
        ...options, canonical:absolute(p.slug), description:p.headline || p.name + ' in the Buildemics directory',
        structured: {'@context':'https://schema.org','@type':'Person',name:p.name,url:absolute(p.slug), description:p.headline,
          knowsAbout:p.skills.split(',').map(skill => skill.trim()).filter(Boolean),
          ...(p.school ? {affiliation:{'@type':'EducationalOrganization',name:p.school}} : {})}
      }));
    }
    return send(res, page('Page unavailable', '<div class="wrap narrow studio"><h1>Page unavailable</h1><a href="/">Browse the directory</a></div>', {...options, privatePage:true}), 'text/html', 404);
  }

  if (req.method !== 'POST') return send(res, 'Method not allowed', 'text/plain', 405);
  if (req.headers.origin !== origin) return send(res, 'Invalid request origin', 'text/plain', 403);
  if (path === '/signup' || path === '/login') {
    const signup = path === '/signup';
    const now = Date.now();
    for (const [ip, limit] of attempts) if (limit.until <= now) attempts.delete(ip);
    const ip = req.socket.remoteAddress;
    const limit = attempts.get(ip) || {until:now + 60000, count:0};
    if (++limit.count > 20) return send(res, auth(signup, 'Too many attempts. Try again in a minute.'), 'text/html', 429);
    attempts.set(ip, limit);
    const form = await readForm(req);
    const email = String(form.get('email') || '').trim().toLowerCase();
    const password = String(form.get('password') || '');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
      return send(res, auth(signup, 'Enter an email and a password of 12 to 128 characters.'), 'text/html', 400);
    }
    const account = one('SELECT * FROM users WHERE email = ?', email);
    const salt = signup ? random(16) : (account?.salt || dummySalt);
    const derived = await scryptAsync(password, salt, 64);
    let id;
    if (signup) {
      const created = run('INSERT OR IGNORE INTO users(email, salt, password, slug) VALUES(?,?,?,?)', email, salt, derived.toString('hex'), 'student-' + random(8));
      if (!created.changes) return send(res, auth(true, 'Unable to create this account. Try signing in.'), 'text/html', 409);
      id = created.lastInsertRowid;
    } else {
      if (!account || !timingSafeEqual(derived, Buffer.from(account.password, 'hex'))) {
        return send(res, auth(false, 'Email or password is incorrect.'), 'text/html', 401);
      }
      id = account.id;
    }
    const newToken = random();
    run('DELETE FROM sessions WHERE expires <= ?', now);
    run('INSERT INTO sessions VALUES(?,?,?)', hash(newToken), id, now + week * 1000);
    sessionCookie(res, newToken, week);
    return redirect(res, '/studio');
  }

  if (!user) return redirect(res, '/login');
  if (path === '/logout') {
    run('DELETE FROM sessions WHERE token = ?', hash(token));
    sessionCookie(res, '', 0);
    return redirect(res, '/');
  }
  if (path === '/generate') {
    const inline = req.headers.accept === 'application/json';
    try {
      const form = await readForm(req, true);
      const now = Date.now();
      const claimed = run('UPDATE users SET last_generation=? WHERE id=? AND last_generation < ?', now, user.id, now - 30000);
      if (!claimed.changes) throw new Error('Wait 30 seconds between generation requests.');
      const incoming = await generateProfile(form);
      if (inline) return send(res, JSON.stringify(incoming), 'application/json');
      const proposed = additions(clean(JSON.parse(user.draft)), incoming);
      if (!Object.keys(proposed).length) return studioRedirect(res, 'No new details found. You can edit your draft below.');
      return send(res, reviewAdditions(proposed, hash(user.draft)));
    } catch (error) {
      if (inline) return send(res, JSON.stringify({error:error.message}), 'application/json', 400);
      return studioRedirect(res, error instanceof SyntaxError ? 'Could not generate a valid draft. Try again or edit manually.' : error.message);
    }
  }
  if (path === '/add-project' || path === '/apply') {
    const form = await readForm(req);
    const current = clean(JSON.parse(user.draft));
    const manual = path === '/add-project';
    if (!manual && form.get('revision') !== hash(user.draft)) return studioRedirect(res, 'Your draft changed. Review the latest version before importing again.');
    const incoming = manual ? {projects:String(form.get('projects') || '').trim(), links:String(form.get('link') || '').trim()} : Object.fromEntries(form);
    if (manual && !incoming.projects) return studioRedirect(res, 'Enter a project description first.');
    if (manual && incoming.links && !clean(incoming).links) return studioRedirect(res, 'Use an http or https project URL.');
    const proposed = additions(current, incoming);
    try {
      const draft = appendSelected(current, proposed, manual ? ['projects','links'] : form.getAll('include'));
      if (JSON.stringify(draft) === JSON.stringify(current)) return studioRedirect(res, 'No new details were added.');
      const saved = run('UPDATE users SET draft=? WHERE id=? AND draft=?', JSON.stringify(draft), user.id, user.draft);
      return studioRedirect(res, saved.changes ? 'Added to your private draft. Preview it before publishing.' : 'Your draft changed. Try again.');
    } catch (error) {
      return studioRedirect(res, error.message);
    }
  }
  if (path === '/consent') {
    const enabled = (await readForm(req)).get('consent') === 'on';
    run('UPDATE users SET consent=?, published=CASE WHEN ? THEN published ELSE NULL END WHERE id=?', +enabled, +enabled, user.id);
    return studioRedirect(res, enabled ? 'Consent recorded. Publish your profile when it is ready.' : 'Consent withdrawn. Your profile is private.');
  }
  if (path === '/profile') {
    const form = await readForm(req);
    const action = form.get('action');
    if (action === 'unpublish') {
      run('UPDATE users SET published=NULL WHERE id=?', user.id);
      return studioRedirect(res, 'Profile unpublished.');
    }
    const current = one('SELECT draft FROM users WHERE id=?', user.id);
    if (form.has('revision') && form.get('revision') !== hash(current.draft))
      return studioRedirect(res, 'Your draft changed in another tab. Review it before saving.');
    if (form.getAll('projectUrls').some(value => value.trim().split(/\s+/).some(link => link && !validUrls(link))))
      return studioRedirect(res, 'Use complete https or http project links.');
    const draft = editorDraft(form);
    if (!form.has('revision') && !form.has('projectTitle')) draft.portfolio = clean(JSON.parse(current.draft)).portfolio;
    const hideSchool = +(form.get('hideSchool') === 'on');
    const published = publicSnapshot(draft, hideSchool);
    if (action === 'preview-inline') {
      return send(res, profile({...published, name:published.name || 'Your name', featured:user.featured}, {privatePage:true, signedIn:true, preview:true}));
    }
    if (action === 'publish') {
      const result = draft.name && run('UPDATE users SET draft=?, hide_school=?, published=? WHERE id=? AND consent=1',
        JSON.stringify(draft), hideSchool, JSON.stringify(published), user.id);
      if (result?.changes) return studioRedirect(res, 'Profile published.');
      run('UPDATE users SET draft=?, hide_school=? WHERE id=?', JSON.stringify(draft), hideSchool, user.id);
      return studioRedirect(res, 'Draft saved. Add a display name and enable directory consent before publishing.');
    }
    run('UPDATE users SET draft=?, hide_school=? WHERE id=?', JSON.stringify(draft), hideSchool, user.id);
    if (action === 'preview') return redirect(res, '/preview');
    return studioRedirect(res, 'Draft saved.');
  }
  return send(res, 'Page unavailable', 'text/plain', 404);
}

const server = createServer((req, res) => handle(req, res).catch(error => {
  console.error(error);
  if (!res.headersSent) send(res, 'Unable to complete the request.', 'text/plain', 500);
  else res.end();
}));
server.listen(port, process.env.HOST || '0.0.0.0', () => console.log('Listening on ' + origin));
