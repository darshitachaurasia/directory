import { clean, fields, publicSnapshot } from './profiles.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

export function page(title, content, options = {}) {
  const { canonical, description, privatePage, structured, signedIn } = options;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | Buildemics</title>
<link rel="stylesheet" href="/style.css"><script type="module" src="/browser.js"></script>
${privatePage ? '<meta name="robots" content="noindex,nofollow">' : ''}
${canonical ? `<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">` : ''}
${description ? `<meta name="description" content="${esc(description)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">` : ''}
${structured ? `<script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>` : ''}</head>
<body><header><nav class="wrap nav"><a class="brand" href="/"><span class="mark">B</span> Buildemics</a><a class="nav-directory" href="/">Directory</a><a class="button outline" href="${signedIn ? '/studio' : '/login'}">${signedIn ? 'My profile' : 'Sign in'}</a></nav></header>
<main>${content}</main><footer class="wrap footer"><strong>Buildemics</strong><span>Student Research Directory</span></footer></body></html>`;
}

const badge = p => p.featured ? '<span class="badge">Buildemics Researcher</span>' : '';
const initials = name => name.split(/\s+/).slice(0, 2).map(word => word[0]).join('');
const tags = value => value.split(',').map(v => v.trim()).filter(Boolean);
const tagList = values => `<ul class="tags">${values.map(tag => `<li>${esc(tag)}</li>`).join('')}</ul>`;

export function directory(all, selected, filters, options) {
  const select = (key, label, values) => `<label>${label}<select name="${key}"><option value="">All ${label.toLowerCase()}</option>${values.map(value => `<option${value === filters[key] ? ' selected' : ''}>${esc(value)}</option>`).join('')}</select></label>`;
  const unique = values => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', {numeric:true}));
  return page('Student Directory', `<section class="hero"><div class="wrap">
    <span class="eyebrow"><i></i> Student research directory</span>
    <h1>Meet the next generation<br>of <em>researchers.</em></h1>
    <p>Explore the ideas, experiments and projects students are building across disciplines.</p>
    </div></section><section class="wrap browse">
    <form class="search" method="get"><label class="query">Search directory<input type="search" name="q" placeholder="Search by name, skill or project…" value="${esc(filters.q)}"></label>
    ${select('subject','Subjects',unique(all.map(p => p.subject)))}
    ${select('grade','Grades',unique(all.map(p => p.grade)))}
    ${select('skill','Skills',unique(all.flatMap(p => tags(p.skills))))}
    <button>Search</button></form>
    <div class="listing"><div><h2>Student profiles</h2><p>${selected.length} ${selected.length === 1 ? 'profile' : 'profiles'}</p></div>
    ${Object.values(filters).some(Boolean) ? '<a href="/">Clear filters</a>' : '<span class="muted">Featured researchers first</span>'}</div>
    <div class="grid">${selected.map(p => `<article class="card"><div class="card-top"><span class="avatar" aria-hidden="true">${esc(initials(p.name))}</span>${badge(p)}</div>
    <p class="category">${esc([p.subject, p.grade && 'Grade ' + p.grade].filter(Boolean).join(' · '))}</p>
    <h3><a href="/students/${esc(p.slug)}">${esc(p.name)}</a></h3><p class="headline">${esc(p.headline)}</p>
    ${tagList(tags(p.skills).slice(0, 4))}<span class="card-bottom">${p.sample ? 'Sample profile' : 'View profile'}</span></article>`).join('') || '<p>No profiles match your search.</p>'}
    </div></section>`, options);
}

export function profile(p, options) {
  const section = (name, value) => value ? `<section class="detail"><h2>${name}</h2><p>${esc(value)}</p></section>` : '';
  const links = p.links.split('\n').filter(Boolean);
  return page(p.name, `<div class="wrap narrow profile">${options.preview ? '<p class="notice">Private preview · Only you can see this draft.</p><a href="/studio#edit">Back to editor</a>' : '<a href="/">Back to directory</a>'}
  <section class="profile-title"><span class="avatar">${esc(initials(p.name))}</span><div>${badge(p)}${p.sample ? '<p class="category">Fictional sample profile</p>' : ''}
  <h1>${esc(p.name)}</h1><p>${esc([p.subject, p.grade && 'Grade ' + p.grade, p.school].filter(Boolean).join(' · '))}</p></div>
  ${options.preview ? '' : '<button type="button" class="outline" data-share>Copy profile link</button>'}</section>
  ${section('About', p.headline)}${p.skills ? `<section class="detail"><h2>Skills</h2>${tagList(tags(p.skills))}</section>` : ''}
  ${section('Research',p.research)}${section('Projects',p.projects)}
  ${p.portfolio?.length ? `<section class="detail"><h2>Project portfolio</h2>${p.portfolio.map(project => `<article class="project-entry"><h3>${esc(project.title || 'Project')}</h3><p>${esc(project.description)}</p>${project.urls.split('\n').filter(Boolean).map(url => `<a href="${esc(url)}" rel="ugc noreferrer">${esc(url)}</a>`).join(' ')}</article>`).join('')}</section>` : ''}
  ${links.length ? `<section class="detail"><h2>Links</h2><ul>${links.map(link => `<li><a rel="ugc noreferrer" href="${esc(link)}">${esc(link)}</a></li>`).join('')}</ul></section>` : ''}</div>`, options);
}

export function auth(signup, error) {
  return page(signup ? 'Create account' : 'Sign in', `<div class="wrap auth"><h1>${signup ? 'Create an account' : 'Sign in'}</h1>
  ${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
  <form method="post" action="${signup ? '/signup' : '/login'}">
  <label>Email<input name="email" type="email" autocomplete="email" required maxlength="254"></label>
  <label>Password<input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="12" maxlength="128"></label>
  <button>${signup ? 'Create account' : 'Sign in'}</button></form>
  <p>${signup ? 'Already registered? <a href="/login">Sign in</a>' : 'New to the directory? <a href="/signup">Create an account</a>'}</p></div>`, {privatePage:true});
}

const labels = {name:'Display name', school:'School', grade:'Grade', headline:'Headline', subject:'Subject', skills:'Skills (comma-separated)', research:'Research', projects:'Projects', links:'Project URLs (one per line)'};

export function reviewAdditions(proposed, revision) {
  return page('Review additions', `<div class="wrap narrow studio"><section class="detail"><h1>Review additions</h1>
  <p>Select the details to add to your private draft. Your existing work stays in place.</p>
  <form method="post" action="/apply"><input type="hidden" name="revision" value="${esc(revision)}">
  ${Object.entries(proposed).map(([key,value]) => `<label class="proposal"><span><input type="checkbox" name="include" value="${esc(key)}" checked> ${labels[key]}</span><textarea name="${esc(key)}" maxlength="${fields[key]}">${esc(value)}</textarea></label>`).join('')}
  <div class="actions"><button>Add selected details</button><a href="/studio">Discard suggestions</a></div></form></section></div>`, {privatePage:true,signedIn:true});
}

function projectRow(project = {}) {
  return `<details class="project-entry" data-project ${project.title || project.description || project.urls ? '' : 'open'}>
  <summary>${esc(project.title || project.description?.split('\n')[0]?.slice(0,75) || project.urls?.split('\n')[0] || 'New project')}</summary>
  <label>Project name<input name="projectTitle" maxlength="140" value="${esc(project.title)}"></label>
  <label>Project links <small>Repository, demo or paper · one per line</small><textarea rows="2" name="projectUrls">${esc(project.urls)}</textarea></label>
  <label>Description or README<textarea name="projectDescription" maxlength="15000" placeholder="Paste your README or describe what you built.">${esc(project.description)}</textarea></label>
  <label>Import project file<input type="file" data-project-file accept=".md,.txt,.pdf"></label>
  <small>Markdown and text load directly. PDFs use NVIDIA to suggest a description.</small>
  <button type="button" data-remove class="outline">Remove project</button></details>`;
}

export function studio(user, draft, notice, revision = '') {
  const published = user.published ? JSON.stringify(clean(JSON.parse(user.published))) : '';
  const unchanged = published === JSON.stringify(publicSnapshot(draft, user.hide_school));
  return page('My profile', `<div class="wrap narrow studio"><div class="listing"><div><h1>My profile</h1><p>${user.published ? (unchanged ? 'Published · Your public profile is up to date.' : 'Published · You have unpublished changes.') : 'Private draft · Only you can see your profile.'}</p></div>
  <form action="/logout" method="post"><button class="outline">Sign out</button></form></div>
  ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}
  <section class="detail" id="resume"><h2>Résumé</h2>
  <p>Start with a résumé or enter your details below. You can replace the PDF and review changes here.</p>
  <form action="/generate" method="post" enctype="multipart/form-data" data-resume>
  <label>Résumé PDF<input type="file" name="resume" accept=".pdf,application/pdf" required></label>
  <small>NVIDIA extracts suggestions from your PDF. Only the profile details you choose are saved.</small>
  <button>Read résumé</button></form><div data-review></div></section>
  <section class="detail" id="edit"><h2>Résumé details</h2>
  <form action="/profile" method="post" class="editor" data-published="${esc(published)}">
  <input type="hidden" name="revision" value="${esc(revision)}">
  ${Object.entries(fields).filter(([key]) => key !== 'projects' || draft.projects).map(([key,max]) => `<label${max >= 1200 ? ' class="full"' : ''}>${key === 'projects' ? 'Previously saved project notes' : key === 'links' ? 'Profile links (one per line)' : labels[key]}${max >= 1200 ? `<textarea name="${key}" maxlength="${max}">${esc(draft[key])}</textarea>` : `<input name="${key}" maxlength="${max}" value="${esc(draft[key])}">`}</label>`).join('')}
  <section class="full" id="projects"><h2>Projects</h2><p>Add a link, import a README, or write a description for each project.</p>
  <div data-projects>${draft.portfolio.map(projectRow).join('')}</div>
  <template id="project-template">${projectRow()}</template><button type="button" class="outline" data-add>Add project</button>
  <p role="status" data-feedback></p></section>
  <label class="full"><span><input type="checkbox" name="hideSchool" ${user.hide_school ? 'checked' : ''}> Hide my school on the public profile</span></label>
  <div class="actions full"><button name="action" value="save" class="outline">Save draft</button><button class="outline" name="action" value="preview">Preview profile</button><button name="action" value="publish"${unchanged ? ' disabled' : ''}>${user.published ? 'Publish changes' : 'Publish profile'}</button>${user.published ? '<button name="action" value="unpublish" class="outline">Unpublish</button>' : ''}</div>
  </form><div data-preview></div></section>  <section class="detail"><h2>Directory consent</h2>
  <form action="/consent" method="post" class="consent"><label><input type="checkbox" name="consent" ${user.consent ? 'checked' : ''}> Show my profile in the Buildemics public directory.</label><button class="outline">Update consent</button></form>
  ${user.published ? `<p><a href="/students/${esc(user.slug)}">Open public profile</a></p>` : ''}</section></div>`, {privatePage:true,signedIn:true});
}
