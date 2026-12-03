import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {clean, additions, appendSelected} from './profiles.js';

test('signup, private draft, publish, index and withdraw consent', async t => {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const data = await mkdtemp(join(tmpdir(), 'student-directory-'));
  const child = spawn(process.execPath, ['server.js'], {
    env: {...process.env, NODE_ENV:'test', NVIDIA_API_KEY:'', PORT:String(port), PUBLIC_ORIGIN:origin, DATA_DIR:data}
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
  const account = {email:'test@example.com', password:'fictional-password-123'};
  await post('/signup', account);
  await post('/logout', {});
  await post('/login', account);
  const studio = await (await get('/studio', true)).text();
  assert.ok(studio.indexOf('id="resume"') < studio.indexOf('id="projects"'));
  assert.match(studio, /data-project-file/);
  assert.match(studio, /data-add/);
  assert.equal((await get('/studio/import-resume', true)).headers.get('location'), '/studio#resume');
  const upload = new FormData();
  upload.set('notes', 'Built a fictional water monitoring dashboard.');
  assert.match(await post('/generate', upload), /AI%20generation%20needs/);
  const draft = {name:'Test Student',headline:'A water dashboard',school:'Private School',skills:'Python, GIS',hideSchool:'on',links:'https://example.com\njavascript:alert(1)'};
  await post('/profile', {...draft, action:'publish'});
  assert.doesNotMatch(await sitemap(), /student-[a-f0-9]{16}/);
  assert.match(await (await get('/studio', true)).text(), /Test Student/);
  await post('/consent', {consent:'on'});
  assert.doesNotMatch(await sitemap(), /student-[a-f0-9]{16}/);
  await post('/profile', {...draft, action:'publish'});
  const slug = (await sitemap()).match(/\/students\/(student-[a-f0-9]{16})/)[1];
  const route = '/students/' + slug;
  const publicPage = await (await get(route)).text();
  assert.match(publicPage, /"@type":"Person"/);
  assert.match(publicPage, /A water dashboard/);
  assert.doesNotMatch(publicPage, /Private School|javascript:alert/);
  const publishButton = /<button name="action" value="publish"([^>]*)>/;
  const studioHtml = async () => (await get('/studio', true)).text();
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
  await post('/consent', {});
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
