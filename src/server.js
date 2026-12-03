import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { openStorage } from './storage.js';
import { clean, publicSnapshot, hiddenFieldsFor, normalizeHiddenFields, editorDraft, validUrls, additions, appendSelected, searchProfiles } from './profiles.js';
import { generateProfile } from './ai.js';
import { createProfileOgImage } from './og-image.js';
import { auth, directory, esc, page, profile, studio, reviewAdditions } from './views.js';

const scryptAsync = promisify(scrypt);
const hash = token => createHash('sha256').update(token).digest('hex');
const random = (length = 32) => randomBytes(length).toString('hex');
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);
const vercelHost = process.env.VERCEL_ENV === 'production'
  ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
  : process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
const vercelOrigin = vercelHost
  ? new URL(vercelHost.startsWith('http') ? vercelHost : 'https://' + vercelHost).origin
  : 'http://localhost:' + port;
const origin = new URL(process.env.PUBLIC_ORIGIN || vercelOrigin).origin;
if (production && !origin.startsWith('https://')) throw new Error('Set PUBLIC_ORIGIN to the public HTTPS origin.');
const storage = await openStorage();
const assets = {
  '/style.css': ['text/css', readFileSync(new URL('../public/style.css', import.meta.url))],
  '/browser.js': ['text/javascript', readFileSync(new URL('../public/browser.js', import.meta.url))],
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
  const contentType = type === 'image/png' ? type : type + '; charset=utf-8';
  res.writeHead(status, {'Content-Type':contentType});
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(303, {Location: location});
  res.end();
}

async function publicProfiles() {
  return (await storage.publicProfiles())
    .map(row => ({
      ...publicSnapshot(clean(JSON.parse(row.published)), hiddenFieldsFor(row)),
      slug:row.slug, featured:Boolean(row.featured), sample:Boolean(row.sample)
    }))
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name));
}

function submittedHiddenFields(form, user) {
  if (form.has('privacyVersion')) return normalizeHiddenFields(form.getAll('hideField'));
  const hidden = hiddenFieldsFor(user).filter(field => field !== 'school');
  if (form.get('hideSchool') === 'on') hidden.push('school');
  return normalizeHiddenFields(hidden);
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

function studioRedirect(res, notice, error = false) {
  redirect(res, '/studio?notice=' + encodeURIComponent(notice) + (error ? '&error=1' : ''));
}

async function handle(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const url = new URL(req.url, origin);
  const path = url.pathname;
  const token = (req.headers.cookie || '').split(/; */).find(value => value.startsWith(cookieName + '='))?.split('=')[1];
  const user = token && /^[a-f0-9]{64}$/.test(token) ? await storage.sessionUser(hash(token), Date.now()) : null;
  const options = {signedIn:Boolean(user)};

  if (req.method === 'GET') {
    if (Object.hasOwn(assets, path)) return send(res, assets[path][1], assets[path][0]);
    if (path === '/login' || path === '/signup') return user ? redirect(res, '/studio') : send(res, auth(path === '/signup'));
    if (path === '/studio') {
      if (!user) return redirect(res, '/login');
      const draft = clean(JSON.parse(user.draft));
      const normalizedDraft = JSON.stringify(draft);
      if (normalizedDraft !== user.draft) {
        const saved = await storage.replaceDraft(user.id, user.draft, normalizedDraft);
        if (saved) user.draft = normalizedDraft;
        else {
          const latest = await storage.findAccount(user.email);
          if (!latest) return redirect(res, '/login');
          const latestDraft = clean(JSON.parse(latest.draft));
          const latestNormalized = JSON.stringify(latestDraft);
          if (latestNormalized !== latest.draft &&
              await storage.replaceDraft(latest.id, latest.draft, latestNormalized)) latest.draft = latestNormalized;
          return send(res, studio(latest, latestDraft, url.searchParams.get('notice')?.slice(0, 300), hash(latest.draft),
            url.searchParams.get('error') === '1'));
        }
      }
      return send(res, studio(user, draft, url.searchParams.get('notice')?.slice(0, 300), hash(user.draft),
        url.searchParams.get('error') === '1'));
    }
    if (['/studio/add-project','/studio/import-project','/studio/import-resume'].includes(path)) {
      return user ? redirect(res, path.endsWith('resume') ? '/studio#resume' : '/studio#projects') : redirect(res, '/login');
    }
    if (path === '/preview') {
      if (!user) return redirect(res, '/login');
      const draft = publicSnapshot(JSON.parse(user.draft), hiddenFieldsFor(user));
      return send(res, profile({...draft, name:draft.name || 'Your name', featured:user.featured}, {privatePage:true, signedIn:true, preview:true}));
    }
    if (path === '/robots.txt') return send(res, 'User-agent: *\nAllow: /\nDisallow: /studio\nSitemap: ' + origin + '/sitemap.xml\n', 'text/plain');
    const profiles = await publicProfiles();
    const absolute = slug => origin + '/students/' + slug;
    if (path === '/sitemap.xml') return send(res,
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      [origin + '/', ...profiles.map(p => absolute(p.slug))].map(link => '<url><loc>' + esc(link) + '</loc></url>').join('') + '</urlset>', 'application/xml');
    if (path === '/llms.txt') return send(res, '# Buildemics Student Research Directory\n\n> Public profiles of student research and projects. Sample profiles are fictional.\n\n## Profiles\n\n' +
      profiles.map(p => '- [' + p.name.replace(/[\[\]\r\n]/g, ' ') + '](' + absolute(p.slug) + ')' + (p.sample ? ' (fictional sample)' : '')).join('\n') + '\n', 'text/plain');
    if (path === '/') {
      const filters = Object.fromEntries(['q','subject','grade','skill'].map(key => [key,(url.searchParams.get(key) || '').slice(0, 160).trim()]));
      const filtered = profiles.filter(p => (!filters.subject || p.subject === filters.subject) &&
        (!filters.grade || p.grade === filters.grade) &&
        (!filters.skill || p.skills.split(',').some(skill => skill.trim() === filters.skill)));
      const selected = searchProfiles(filtered, filters.q);
      return send(res, directory(profiles, selected, filters, {...options, canonical:origin + '/', description:'Explore student research, projects and skills in the Buildemics directory.'}));
    }
    const imageMatch = path.match(/^\/students\/([^/]+)\/og\.png$/);
    if (imageMatch) {
      const person = profiles.find(item => item.slug === imageMatch[1]);
      if (person) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return send(res, createProfileOgImage(person), 'image/png');
      }
    }
    if (path.startsWith('/students/')) {
      const p = profiles.find(item => path === '/students/' + item.slug);
      if (p) return send(res, profile(p, {
        ...options, canonical:absolute(p.slug), description:p.headline || p.name + ' in the Buildemics directory',
        image:absolute(p.slug + '/og.png'), imageAlt:'Buildemics profile preview for ' + p.name,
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
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
    const limit = attempts.get(ip) || {until:now + 60000, count:0};
    if (++limit.count > 20) return send(res, auth(signup, 'Too many attempts. Try again in a minute.'), 'text/html', 429);
    attempts.set(ip, limit);
    const form = await readForm(req);
    const email = String(form.get('email') || '').trim().toLowerCase();
    const password = String(form.get('password') || '');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128) {
      return send(res, auth(signup, 'Enter an email and a password of 8 to 128 characters.'), 'text/html', 400);
    }
    const account = signup ? null : await storage.findAccount(email);
    const salt = signup ? random(16) : (account?.salt || dummySalt);
    const derived = await scryptAsync(password, salt, 64);
    let id;
    if (signup) {
      id = await storage.createAccount({email, salt, password:derived.toString('hex'), slug:'student-' + random(8)});
      if (!id) return send(res, auth(true, 'Unable to create this account. Try signing in.'), 'text/html', 409);
    } else {
      if (!account || !timingSafeEqual(derived, Buffer.from(account.password, 'hex'))) {
        return send(res, auth(false, 'Email or password is incorrect.'), 'text/html', 401);
      }
      id = account.id;
    }
    const newToken = random();
    await storage.createSession(hash(newToken), id, now + week * 1000, now);
    sessionCookie(res, newToken, week);
    return redirect(res, '/studio');
  }

  if (!user) return redirect(res, '/login');
  if (path === '/logout') {
    await storage.deleteSession(hash(token));
    sessionCookie(res, '', 0);
    return redirect(res, '/');
  }
  if (path === '/generate') {
    const inline = req.headers.accept === 'application/json';
    try {
      const form = await readForm(req, true);
      const now = Date.now();
      const claimed = await storage.claimGeneration(user.id, now, now - 30000);
      if (!claimed) throw new Error('Wait 30 seconds between generation requests.');
      const incoming = await generateProfile(form);
      if (inline) return send(res, JSON.stringify(incoming), 'application/json');
      const proposed = additions(clean(JSON.parse(user.draft)), incoming);
      if (!Object.keys(proposed).length) return studioRedirect(res, 'No new details found. You can edit your draft below.');
      return send(res, reviewAdditions(proposed, hash(user.draft)));
    } catch (error) {
      if (inline) return send(res, JSON.stringify({error:error.message}), 'application/json', 400);
      return studioRedirect(res, error instanceof SyntaxError ? 'Could not generate a valid draft. Try again or edit manually.' : error.message, true);
    }
  }
  if (path === '/add-project' || path === '/apply') {
    const form = await readForm(req);
    const current = clean(JSON.parse(user.draft));
    const manual = path === '/add-project';
    if (!manual && form.get('revision') !== hash(user.draft)) return studioRedirect(res, 'Your draft changed. Review the latest version before importing again.', true);
    const incoming = manual ? {projects:String(form.get('projects') || '').trim(), links:String(form.get('link') || '').trim()} : Object.fromEntries(form);
    if (manual && !incoming.projects) return studioRedirect(res, 'Enter a project description first.', true);
    if (manual && incoming.links && !clean(incoming).links) return studioRedirect(res, 'Use an http or https project URL.', true);
    const proposed = additions(current, incoming);
    try {
      const draft = appendSelected(current, proposed, manual ? ['projects','links'] : form.getAll('include'));
      if (JSON.stringify(draft) === JSON.stringify(current)) return studioRedirect(res, 'No new details were added.');
      const saved = await storage.replaceDraft(user.id, user.draft, JSON.stringify(draft));
      return studioRedirect(res, saved ? 'Added to your private draft. Preview it before publishing.' : 'Your draft changed. Try again.', !saved);
    } catch (error) {
      return studioRedirect(res, error.message, true);
    }
  }
  if (path === '/consent') {
    const enabled = (await readForm(req)).get('consent') === 'on';
    await storage.setConsent(user.id, enabled);
    if (req.headers.accept === 'application/json') return send(res, JSON.stringify({enabled}), 'application/json');
    return studioRedirect(res, enabled ? 'Consent recorded. Publish your profile when it is ready.' : 'Consent withdrawn. Your profile is private.');
  }
  if (path === '/profile') {
    const form = await readForm(req);
    const action = form.get('action');
    if (action === 'unpublish') {
      await storage.unpublish(user.id);
      return studioRedirect(res, 'Profile unpublished.');
    }
    const current = await storage.findAccount(user.email);
    if (form.has('revision') && form.get('revision') !== hash(current.draft))
      return studioRedirect(res, 'Your draft changed in another tab. Review it before saving.', true);
    if (form.getAll('projectUrls').some(value => value.trim().split(/\s+/).some(link => link && !validUrls(link))))
      return studioRedirect(res, 'Use complete https or http project links.', true);
    const draft = editorDraft(form);
    if (!form.has('revision') && !form.has('projectTitle')) draft.portfolio = clean(JSON.parse(current.draft)).portfolio;
    const hiddenFields = submittedHiddenFields(form, current);
    const published = publicSnapshot(draft, hiddenFields);
    if (action === 'preview-inline') {
      return send(res, profile({...published, name:published.name || 'Your name', featured:user.featured}, {privatePage:true, signedIn:true, preview:true}));
    }
    if (action === 'publish') {
      const result = draft.name && await storage.publish(user.id, JSON.stringify(draft), hiddenFields, JSON.stringify(published));
      if (result) return studioRedirect(res, 'Profile published.');
      const currentPublished = current.published
        ? JSON.stringify(publicSnapshot(JSON.parse(current.published), hiddenFields)) : null;
      await storage.saveDraft(user.id, JSON.stringify(draft), hiddenFields, currentPublished);
      return studioRedirect(res, 'Draft saved. Add a display name and enable directory consent before publishing.', true);
    }
    const currentPublished = current.published
      ? JSON.stringify(publicSnapshot(JSON.parse(current.published), hiddenFields)) : null;
    await storage.saveDraft(user.id, JSON.stringify(draft), hiddenFields, currentPublished);
    if (action === 'preview') return redirect(res, '/preview');
    return studioRedirect(res, 'Draft saved.');
  }
  return send(res, 'Page unavailable', 'text/plain', 404);
}

export function handler(req, res) {
  return handle(req, res).catch(error => {
    console.error(error);
    if (!res.headersSent) send(res, 'Unable to complete the request.', 'text/plain', 500);
    else res.end();
  });
}

export default handler;
