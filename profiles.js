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
  return result;
}

export function publicSnapshot(draft, hideSchool) {
  return {...clean(draft), ...(hideSchool ? {school: ''} : {})};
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

