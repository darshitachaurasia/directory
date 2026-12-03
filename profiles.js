export const fields = {
  name: 100, school: 140, grade: 30, headline: 160, subject: 80,
  skills: 250, research: 2200, projects: 3000, links: 1200
};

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
  return result;
}

export function publicSnapshot(draft, hideSchool) {
  return {...clean(draft), ...(hideSchool ? {school: ''} : {})};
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
  const links = form.getAll('projectUrls');
  const portfolio = form.getAll('projectTitle').map((title, i) => ({
    title, description: descriptions[i], urls: links[i]
  }));
  return clean({...Object.fromEntries(form), portfolio});
}
