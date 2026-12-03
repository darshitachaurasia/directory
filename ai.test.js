import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateProfile } from './ai.js';
import { extractPdfText } from './pdf-text.js';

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

