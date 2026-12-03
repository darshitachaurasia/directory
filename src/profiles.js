export const fields = {
  name: 100, school: 140, grade: 30, headline: 160, subject: 80,
  skills: 250, research: 2200, projects: 3000, links: 1200
};

export const publicFields = ['school','grade','headline','subject','skills','research','projects','links'];

export function normalizeHiddenFields(value) {
  const values = Array.isArray(value) ? value : value === true ? ['school'] :
    typeof value === 'string' ? JSON.parse(value || '[]') : [];
  if (!Array.isArray(values)) throw new TypeError('Hidden profile fields must be an array.');
  return publicFields.filter(field => values.includes(field));
}

export function hiddenFieldsFor(user) {
  const hidden = normalizeHiddenFields(user?.hidden_fields);
  if (user?.visibility && typeof user.visibility === 'object' && !Array.isArray(user.visibility)) {
    for (const field of publicFields) {
      if (user.visibility[field] === false && !hidden.includes(field)) hidden.push(field);
    }
  }
  if (user?.hide_school && !hidden.includes('school')) hidden.push('school');
  return normalizeHiddenFields(hidden);
}

function deduplicateFacts(draft) {
  const skills = new Map();
  draft.skills.split(',').map(skill => skill.trim()).filter(Boolean).forEach(skill => {
    const key = skill.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (!skills.has(key)) skills.set(key, skill);
  });
  draft.skills = [...skills.values()].join(', ');

  const seen = new Set();
  const normalize = value => String(value || '').replace(/\b(?:(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|\d{2})|[A-Z][A-Z0-9]{1,7})\b/g, fact => {
    const normalized = fact.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
    if (seen.has(normalized)) return '';
    seen.add(normalized);
    return fact;
  }).replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])\s*[,;:]+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ').replace(/^[,.;:]\s*|[,;:]\s*$/g, '')
    .trim().replace(/^(?:and|or)\b\s*|\s*\b(?:and|or)$/gi, '').trim();
  for (const key of ['name','school','grade','subject','headline','skills','research','projects']) {
    draft[key] = normalize(draft[key]);
  }
  for (const project of draft.portfolio) {
    project.title = normalize(project.title);
    project.description = normalize(project.description);
  }
  draft.portfolio = draft.portfolio.filter(project => project.title || project.description || project.urls);
  return draft;
}

export function clean(data) {
  const result = Object.fromEntries(Object.entries(fields).map(([key, max]) => [
    key, typeof data?.[key] === 'string' ? data[key].trim().slice(0, max) : ''
  ]));
  result.links = result.links.split(/\s+/).filter(value => {
    try { return ['http:', 'https:'].includes(new URL(value).protocol); }
    catch { return false; }
  }).join('\n');
  result.portfolio = (Array.isArray(data?.portfolio) ? data.portfolio : []).map(project => ({
    title: String(project.title || '').trim().slice(0, 140),
    description: String(project.description || '').trim().slice(0, 15000),
    urls: validUrls(project.urls || '')
  })).filter(p => p.title || p.description || p.urls);
  return deduplicateFacts(result);
}

export function publicSnapshot(draft, hiddenFields = []) {
  const snapshot = clean(draft);
  for (const field of normalizeHiddenFields(hiddenFields)) {
    snapshot[field] = '';
    if (field === 'projects') snapshot.portfolio = [];
  }
  return snapshot;
}

const normalizeSearch = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function searchProfiles(profiles, query) {
  const phrase = normalizeSearch(query);
  const terms = phrase.split(/\s+/).filter(Boolean);
  if (!terms.length) return profiles;
  return profiles.map(profile => {
    const fields = [
      [profile.name, 8], [profile.subject, 6], [profile.headline, 5], [profile.skills, 4],
      [profile.research, 3], [profile.projects, 3], [profile.school, 1], [profile.grade, 1], [profile.links, 1],
      ...(profile.portfolio || []).flatMap(project => [[project.title, 5], [project.description, 3], [project.urls, 1]])
    ].map(([value, weight]) => ({text:normalizeSearch(value), weight}));
    if (!terms.every(term => fields.some(field => field.text.includes(term)))) return null;
    const score = terms.reduce((total, term) => total + Math.max(...fields
      .filter(field => field.text.includes(term)).map(field => field.weight)), 0);
    const phraseBonus = fields.filter(field => field.text.includes(phrase))
      .reduce((best, field) => Math.max(best, field.weight * 2), 0);
    return {profile, score:score + phraseBonus};
  }).filter(Boolean).sort((a, b) => b.score - a.score ||
    Number(Boolean(b.profile.featured)) - Number(Boolean(a.profile.featured)) ||
    a.profile.name.localeCompare(b.profile.name, 'en', {numeric:true})).map(result => result.profile);
}

// Existing biographical fields stay under the student's control.
export function additions(current, incoming) {
  const proposed = {};
  for (const key of Object.keys(fields)) {
    const old = current[key] || '';
    const value = incoming[key]?.trim();
    if (!value) continue;
    if (!old) {
      proposed[key] = value;
      continue;
    }
    if (!['projects', 'research', 'skills', 'links'].includes(key)) continue;
    const separator = key === 'skills' ? ',' : '\n';
    const normalize = item => key === 'links' ? item.trim() : item.trim().toLowerCase();
    const seen = new Set(old.split(separator).map(normalize));
    const extra = value.split(separator).map(item => item.trim()).filter(item => {
      const normalized = normalize(item);
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
    if (extra.length) proposed[key] = extra.join(key === 'skills' ? ', ' : '\n');
  }
  return proposed;
}

export function appendSelected(current, proposed, keys) {
  const merged = {...current};
  for (const key of Object.keys(fields)) {
    if (!keys.includes(key) || !proposed[key]) continue;
    const separator = key === 'skills' ? ', ' : key === 'links' ? '\n' : '\n\n';
    const value = [current[key], proposed[key]].filter(Boolean).join(separator);
    if (value.length > fields[key]) throw new Error('The ' + key + ' field is full. Shorten it before adding more.');
    merged[key] = value;
  }
  return clean(merged);
}

export const seeds = [
  ['Aanya Rao', 'Environmental Science', '11', 'Locating urban heat islands', 'GIS, Python, Data visualization', 'Mapped summer surface temperatures and compared them with neighbourhood tree cover.'],
  ['Ishaan Mehta', 'Robotics', '12', 'A low-cost tactile sensor', 'Arduino, CAD, Prototyping', 'Compared conductive materials for a pressure-sensitive gripper prototype.'],
  ['Mira Sen', 'Psychology', '11', 'How sleep shapes memory', 'Statistics, Survey design, R', 'Designed a small recall study and documented its sampling limitations.'],
  ['Devika Nair', 'Computer Science', '10', 'Making lecture notes searchable', 'Python, NLP, Accessibility', 'Built a search interface for a collection of openly licensed lecture notes.'],
  ['Kabir Shah', 'Physics', '12', 'Tracking brightness in variable stars', 'Astronomy, Python, Photometry', 'Plotted public telescope measurements and estimated periodicity.'],
  ['Tara Thomas', 'Design', '9', 'Designing a reusable seed kit', 'Prototyping, Materials, Sketching', 'Compared packaging designs for storing and labelling seeds.'],
  ['Vihaan Das', 'Mathematics', '11', 'Finding fair tournament schedules', 'Graph theory, Algorithms, Python', 'Visualised how fixture constraints affect rest time across teams.'],
  ['Sara Kapoor', 'Earth Science', '10', 'Mapping freshwater quality', 'Field sampling, GIS, Data visualization', 'Designed a map-based interface for recording water observations.'],
  ['Arjun Patel', 'Economics', '12', 'Measuring access to bus routes', 'Statistics, GIS, Excel', 'Compared walking distances to transit stops across three neighbourhoods.']
].map(([name, subject, grade, headline, skills, projects], index) => ({
  ...clean({ name, subject, grade, headline, skills, projects }),
  slug: name.toLowerCase().replaceAll(' ', '-'), featured: index < 3, sample: true
}));

export function validUrls(value) {
  return [...new Set(String(value).split(/\s+/).filter(link => {
    try { return ['https:', 'http:'].includes(new URL(link).protocol); }
    catch { return false; }
  }))].join('\n');
}

export function editorDraft(form) {
  const descriptions = form.getAll('projectDescription');
  const titles = form.getAll('projectTitle');
  const links = form.getAll('projectUrls');
  const portfolio = descriptions.map((details, i) => {
    const text = String(details || '');
    const detectedLinks = [...text.matchAll(/https?:\/\/[^\s<>"'`()]+/gi)]
      .map(([url]) => url.replace(/[.,!?;:]+$/, ''));
    let description = text.replace(/https?:\/\/[^\s<>"'`()]+/gi, '').trim();
    let title = String(titles[i] || '').trim();
    if (!title) {
      const firstLine = description.split(/\r?\n/, 1)[0].trim();
      title = firstLine.replace(/^#{1,6}\s*/, '').replace(/^title:\s*/i, '').slice(0, 140);
      if (firstLine) description = description.slice(description.indexOf(firstLine) + firstLine.length).trim();
    }
    return {title, description, urls:validUrls([links[i] || '', ...detectedLinks].join('\n'))};
  }).filter(project => project.title || project.description || project.urls);
  return clean({...Object.fromEntries(form), portfolio});
}
