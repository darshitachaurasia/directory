import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateProfile } from '../src/ai.js';
import { extractPdfText } from '../src/pdf-text.js';
import { fields } from '../src/profiles.js';

const text = 'Test Student is in Grade 11 and built a water quality dashboard using Python.';
const stream = 'BT /F1 12 Tf 72 720 Td (' + text + ') Tj ET';
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
];
let fixture = '%PDF-1.4\n';
const offsets = objects.map((object, index) => {
  const offset = fixture.length;
  fixture += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  return offset;
});
fixture += 'xref\n0 6\n0000000000 65535 f \n' +
  offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
  'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + fixture.length + '\n%%EOF\n';

test('reads text from a fictional resume PDF', async () => {
  assert.equal(await extractPdfText(Buffer.from(fixture)), text);
});

test('NVIDIA generates a structured draft from a fictional PDF', {
  skip: process.env.TEST_NVIDIA_LIVE !== '1', timeout: 65000
}, async () => {
  const form = new FormData();
  form.set('resume', new File([fixture], 'sample.pdf', {type:'application/pdf'}));
  const draft = await generateProfile(form);
  assert.equal(draft.name, 'Test Student');
  assert.match(draft.skills, /Python/i);
  assert.match(draft.projects, /water quality/i);
});

test('README project files are sent for structured processing', async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.NVIDIA_API_KEY;
  const readme = '# Water monitor\nBuilt a sensor dashboard. Demo: https://example.org/demo';
  const result = Object.fromEntries(Object.keys(fields).map(key => [key, '']));
  result.subject = 'ECE';
  result.skills = 'ECE, Python, ECE';
  result.headline = 'ECE student graduating 2023-2027';
  result.research = 'Program timeline runs 2023–2027.';
  result.projects = 'Built a water-monitoring dashboard using sensor readings.';
  result.links = 'https://example.org/demo';
  let submittedSources;
  process.env.NVIDIA_API_KEY = 'test-key';
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    submittedSources = JSON.parse(request.messages[1].content);
    return new Response(JSON.stringify({choices:[{
      finish_reason:'stop', message:{content:JSON.stringify(result)}
    }]}), {headers:{'content-type':'application/json'}});
  };
  try {
    const form = new FormData();
    form.set('project', new File([readme], 'README.md', {type:'text/markdown'}));
    const draft = await generateProfile(form);
    assert.equal(submittedSources[0].text, readme);
    assert.equal(draft.projects, result.projects);
    assert.equal(draft.links, result.links);
    assert.equal(draft.subject, 'ECE');
    assert.equal(draft.skills, 'Python');
    assert.equal(draft.headline, 'student graduating 2023-2027');
    assert.equal(draft.research, 'Program timeline runs.');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = originalApiKey;
  }
});


test('accepts partial structured résumé details and discards unrelated fields', async t => {
  const previousKey = process.env.NVIDIA_API_KEY;
  process.env.NVIDIA_API_KEY = 'test-key';
  t.after(() => {
    if (previousKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = previousKey;
  });
  let profile = {name:'Test Student', skills:['Python','GIS'], school:null,
    projects:[{title:'River maps', description:'Mapped local waterways.'}], email:'private@example.org'};
  t.mock.method(globalThis, 'fetch', async () => Response.json({choices:[
    {finish_reason:'stop', message:{content:JSON.stringify({profile})}}
  ]}));
  const form = new FormData();
  form.set('resume', new File([fixture], 'resume.pdf', {type:'application/pdf'}));
  const draft = await generateProfile(form);
  assert.equal(draft.name, 'Test Student');
  assert.equal(draft.skills, 'Python, GIS');
  assert.match(draft.projects, /Mapped local waterways/);
  assert.equal(draft.school, '');
  assert.equal(draft.email, undefined);
  profile = {email:'private@example.org'};
  await assert.rejects(generateProfile(form), /No usable profile details/);
});
