import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {clean, additions, appendSelected, editorDraft, hiddenFieldsFor, publicSnapshot, searchProfiles, seeds} from '../src/profiles.js';

test('public visibility hides selected profile fields but keeps identity', () => {
  const profile = clean({
    name:'Test Student', school:'Private School', grade:'11', headline:'A headline',
    subject:'Physics', skills:'Python', research:'Private research', projects:'Private project',
    links:'https://example.com', portfolio:[{title:'Project',description:'Private detail',urls:'https://example.com/project'}]
  });
  const snapshot = publicSnapshot(profile, ['school','grade','research','projects','links']);
  assert.equal(snapshot.name, 'Test Student');
  assert.equal(snapshot.subject, 'Physics');
  assert.equal(snapshot.school, '');
  assert.equal(snapshot.grade, '');
  assert.equal(snapshot.research, '');
  assert.equal(snapshot.projects, '');
  assert.equal(snapshot.links, '');
  assert.deepEqual(snapshot.portfolio, []);
  assert.deepEqual(hiddenFieldsFor({hide_school:1,hidden_fields:'[]'}), ['school']);
});

test('signup, private draft, publish, index and withdraw consent', async t => {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const data = await mkdtemp(join(tmpdir(), 'student-directory-'));
  const legacyDatabase = new DatabaseSync(join(data, 'directory.sqlite'));
  legacyDatabase.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL, consent INTEGER DEFAULT 0, featured INTEGER DEFAULT 0,
      hide_school INTEGER DEFAULT 1, draft TEXT DEFAULT '{}', published TEXT, last_generation INTEGER DEFAULT 0
    );
    CREATE TABLE sessions (
      token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
  `);
  legacyDatabase.close();
  const child = spawn(process.execPath, ['server.js'], {
    env: {...process.env, NODE_ENV:'test', NVIDIA_API_KEY:'', MONGODB_URI:'', PORT:String(port), PUBLIC_ORIGIN:origin, DATA_DIR:data}
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await rm(data, {recursive:true, force:true});
  });
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(([code]) => { throw new Error('Server exited with ' + code); })
  ]);
  let cookie = '';
  const get = (path, authenticated = false) => fetch(origin + path, {redirect:'manual',headers:authenticated ? {cookie} : {}});
  const post = async (path, data) => {
    const res = await fetch(origin + path, {
      method:'POST', headers:{origin, cookie},
      body:data instanceof FormData ? data : new URLSearchParams(data), redirect:'manual'
    });
    assert.equal(res.status, 303, path);
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return res.headers.get('location');
  };
  const sitemap = async () => (await get('/sitemap.xml')).text();
  assert.equal((await get('/studio')).headers.get('location'), '/login');
  const directory = await (await get('/')).text();
  assert.equal((directory.match(/class="card"/g) || []).length, 9);
  assert.ok(directory.indexOf('Aanya Rao') < directory.indexOf('Arjun Patel'));
  assert.match(await (await get('/?q=tactile&subject=Robotics&grade=12&skill=Arduino')).text(), /1 profile/);
  const signupPage = await (await get('/signup')).text();
  assert.match(signupPage, /minlength="8"/);
  assert.match(signupPage, /data-password-toggle/);
  const shortPassword = await fetch(origin + '/signup', {
    method:'POST', headers:{origin}, body:new URLSearchParams({email:'short@example.com',password:'short7'}), redirect:'manual'
  });
  assert.equal(shortPassword.status, 400);
  const passwordError = await shortPassword.text();
  assert.match(passwordError, /password of 8 to 128 characters/);
  assert.match(passwordError, /class="notice error" role="alert"/);
  const account = {email:'test@example.com', password:'pass1234'};
  await post('/signup', account);
  await post('/logout', {});
  await post('/login', account);
  const legacyDraft = clean({name:'Existing Student', subject:'ECE'});
  legacyDraft.skills = 'ECE, Python, ECE';
  legacyDraft.headline = 'ECE student graduating 2023-2027';
  legacyDraft.research = 'Program timeline runs 2023–2027.';
  legacyDraft.portfolio = [{title:'ECE', description:'2023-2027 and 2023–2027', urls:''}];
  const database = new DatabaseSync(join(data, 'directory.sqlite'));
  database.prepare('UPDATE users SET draft=? WHERE email=?').run(JSON.stringify(legacyDraft), account.email);
  database.close();
  const studio = await (await get('/studio', true)).text();
  assert.match(studio, /<dialog class="preview-dialog" data-preview/);
  assert.match(studio, /name="privacyVersion" value="1"/);
  assert.match(studio, /name="hideField" value="school" checked/);
  assert.match(studio, /name="hideField" value="research"/);
  assert.match(studio, /account email is never published/);
  assert.match(studio, /class="essential-fields full"/);
  assert.match(studio, /class="optional-fields full"/);
  assert.match(studio, /Project details/);
  assert.doesNotMatch(studio, /Save consent|Update consent|name="projectUrls"/);
  assert.match(studio, /name="subject"[^>]*value="ECE"/);
  assert.match(studio, /name="skills"[^>]*value="Python"/);
  assert.match(studio, /name="headline"[^>]*value="student graduating 2023-2027"/);
  assert.match(studio, /name="research"[^>]*>Program timeline runs\.<\/textarea>/);
  const migratedDatabase = new DatabaseSync(join(data, 'directory.sqlite'));
  const migratedDraft = JSON.parse(migratedDatabase.prepare('SELECT draft FROM users WHERE email=?').get(account.email).draft);
  migratedDatabase.close();
  assert.equal(migratedDraft.skills, 'Python');
  assert.equal(migratedDraft.research, 'Program timeline runs.');
  assert.deepEqual(migratedDraft.portfolio, []);
  assert.ok(studio.indexOf('id="resume"') < studio.indexOf('id="projects"'));
  assert.match(studio, /id="resume" open/);
  assert.match(studio, /data-project-file/);
  assert.match(studio, /data-add/);
  assert.equal((await get('/studio/import-resume', true)).headers.get('location'), '/studio#resume');
  const upload = new FormData();
  upload.set('notes', 'Built a fictional water monitoring dashboard.');
  const generateFailure = await post('/generate', upload);
  assert.match(generateFailure, /AI%20generation%20needs/);
  assert.match(generateFailure, /error=1/);
  assert.match(await (await get(generateFailure, true)).text(), /class="notice error" role="alert"/);
  const draft = {
    name:'Test Student',headline:'A water dashboard',school:'Private School',skills:'Python, GIS',
    research:'Private research evidence',hideSchool:'on',links:'https://example.com\njavascript:alert(1)'
  };
  const privacyForm = new URLSearchParams({...draft,action:'publish',privacyVersion:'1'});
  privacyForm.delete('hideSchool');
  privacyForm.append('hideField','school');
  privacyForm.append('hideField','research');
  await post('/profile', privacyForm);
  assert.doesNotMatch(await sitemap(), /student-[a-f0-9]{16}/);
  assert.match(await (await get('/studio', true)).text(), /Test Student/);
  const toggleConsent = async enabled => {
    const response = await fetch(origin + '/consent', {
      method:'POST', headers:{origin, cookie, Accept:'application/json'},
      body:new URLSearchParams(enabled ? {consent:'on'} : {}), redirect:'error'
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {enabled});
  };
  await toggleConsent(true);
  assert.doesNotMatch(await sitemap(), /student-[a-f0-9]{16}/);
  await post('/profile', {...draft, action:'publish'});
  const slug = (await sitemap()).match(/\/students\/(student-[a-f0-9]{16})/)[1];
  const route = '/students/' + slug;
  const publicPage = await (await get(route)).text();
  assert.match(publicPage, new RegExp(`property="og:image" content="${origin}/students/${slug}/og.png"`));
  assert.match(publicPage, /property="og:image:width" content="1200"/);
  assert.match(publicPage, /"@type":"Person"/);
  assert.match(publicPage, /A water dashboard/);
  assert.doesNotMatch(publicPage, /Private School|Private research evidence|javascript:alert/);
  const image = await get(`/students/${slug}/og.png`);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()).subarray(0, 8),
    Buffer.from([137,80,78,71,13,10,26,10]));
  const publishButton = /<button name="action" value="publish"([^>]*)>/;
  const studioHtml = async () => (await get('/studio', true)).text();
  assert.equal((await studioHtml()).match(publishButton)[1], ' disabled');
  const redactForm = new URLSearchParams({...draft,action:'save',privacyVersion:'1'});
  redactForm.delete('hideSchool');
  redactForm.append('hideField','school');
  redactForm.append('hideField','research');
  redactForm.append('hideField','skills');
  await post('/profile', redactForm);
  const redactedPage = await (await get(route)).text();
  assert.doesNotMatch(redactedPage, /Private School|Private research evidence|Python, GIS/);
  assert.equal((await studioHtml()).match(publishButton)[1], ' disabled');
  await post('/profile', {...draft, school:'Another private school', action:'save'});
  assert.equal((await studioHtml()).match(publishButton)[1], ' disabled');
  await post('/profile', {...draft, headline:'Unpublished edit', action:'save'});
  assert.equal((await studioHtml()).match(publishButton)[1], '');
  assert.doesNotMatch(await (await get(route)).text(), /Unpublished edit/);
  assert.match(await (await get('/llms.txt')).text(), new RegExp(slug));
  await post('/add-project', {projects:'Built a second sensor', link:'https://example.org/sensor'});
  const preview = await (await get('/preview', true)).text();
  assert.match(preview, /Built a second sensor/);
  assert.match(preview, /Unpublished edit/);
  assert.doesNotMatch(preview, /Private School|Copy profile link/);
  assert.doesNotMatch(await (await get(route)).text(), /Built a second sensor/);
  assert.equal((await get('/preview')).headers.get('location'), '/login');
  const many = new URLSearchParams({...draft, action:'publish'});
  for (let i = 0; i < 35; i++) {
    many.append('projectTitle', 'Sensor ' + i);
    many.append('projectDescription', 'A'.repeat(125));
    many.append('projectUrls', 'https://example.org/demo/' + i);
  }
  await post('/profile', many);
  const portfolio = await (await get(route)).text();
  assert.match(portfolio, /Sensor 34/);
  assert.match(portfolio, /href="https:\/\/example.org\/demo\/34"/);
  assert.match(await (await get('/?q=Sensor+34')).text(), /Test Student/);
  await toggleConsent(false);
  assert.equal((await studioHtml()).match(publishButton)[1], '');
  assert.equal((await get(route)).status, 404);
  assert.doesNotMatch(await sitemap(), new RegExp(slug));
  assert.doesNotMatch(await (await get('/llms.txt')).text(), new RegExp(slug));
});



test('repeat imports preserve existing work and apply only selected additions', () => {
  const original = clean({name:'Edited name', projects:'First project', skills:'Python'});
  const next = clean({name:'Imported name', projects:'Second project', skills:'python, SQL', school:'School'});
  const proposed = additions(original, next);
  assert.equal(proposed.name, undefined);
  assert.equal(proposed.skills, 'SQL');
  const merged = appendSelected(original, proposed, ['projects','skills']);
  assert.equal(merged.name, 'Edited name');
  assert.equal(merged.projects, 'First project\n\nSecond project');
  assert.equal(merged.skills, 'Python, SQL');
  assert.equal(merged.school, '');
  assert.deepEqual(additions(merged, next), {school:'School'});
});

test('one project details box preserves README text and extracts links', () => {
  const form = new FormData();
  form.append('projectDescription', '# Sensor study\nBuilt a low-cost sensor from this README.\nDemo: https://example.org/sensor.');
  const draft = editorDraft(form);
  assert.deepEqual(draft.portfolio, [{
    title:'Sensor study',
    description:'Built a low-cost sensor from this README.\nDemo',
    urls:'https://example.org/sensor'
  }]);
});

test('search normalizes punctuation and accents, then ranks stronger matches first', () => {
  const profiles = [
    clean({name:'Other Student', headline:'A study of Zoe Kim'}),
    clean({name:'Zoë Kim', headline:'Environmental research'})
  ];
  assert.deepEqual(searchProfiles(profiles, 'zoe, kim').map(profile => profile.name), ['Zoë Kim','Other Student']);
});
