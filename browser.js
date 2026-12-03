import { publicSnapshot, editorDraft, validUrls } from './profiles.js';

const editor = document.querySelector('.editor[data-published]');
if (editor?.dataset.published) {
  const publish = editor.querySelector('button[value="publish"]');
  const updatePublish = () => {
    const form = new FormData(editor);
    const snapshot = publicSnapshot(editorDraft(form), form.has('hideSchool'));
    publish.disabled = JSON.stringify(snapshot) === editor.dataset.published;
  };
  editor.addEventListener('input', updatePublish);
  window.addEventListener('pageshow', updatePublish);
  updatePublish();
}

const share = document.querySelector('[data-share]');
share?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    share.textContent = 'Link copied';
  } catch {
    share.textContent = 'Copy the URL from your address bar';
  }
});

if (editor) {
  const initial = new URLSearchParams(new FormData(editor)).toString();
  const protectEdits = event => {
    if (new URLSearchParams(new FormData(editor)).toString() === initial) return;
    event.preventDefault();
    event.returnValue = '';
  };
  window.addEventListener('beforeunload', protectEdits);
  editor.addEventListener('submit', event => {
    if (!['unpublish','preview'].includes(event.submitter?.value) && !event.defaultPrevented) window.removeEventListener('beforeunload', protectEdits);
  });
}

if (editor) {
  const projects = editor.querySelector('[data-projects]');
  const feedback = editor.querySelector('[data-feedback]');
  const review = document.querySelector('[data-review]');
  const resume = document.querySelector('[data-resume]');
  const changed = () => editor.dispatchEvent(new Event('input', {bubbles:true}));

  function addProject(description = '', urls = '') {
    const row = document.querySelector('#project-template').content.firstElementChild.cloneNode(true);
    row.querySelector('[name=projectDescription]').value = description;
    row.querySelector('[name=projectUrls]').value = urls;
    projects.append(row);
    changed();
    return row;
  }

  async function extract(data) {
    const response = await fetch('/generate', {method:'POST', headers:{Accept:'application/json'}, body:data});
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Session expired. Sign in again before importing.');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Import failed. Try again.');
    return result;
  }

  editor.querySelector('[data-add]').onclick = () => addProject().querySelector('input').focus();
  projects.addEventListener('click', event => {
    if (!event.target.matches('[data-remove]')) return;
    event.target.closest('[data-project]').remove();
    changed();
    editor.querySelector('[data-add]').focus();
  });
  projects.addEventListener('input', event => {
    const row = event.target.closest('[data-project]');
    if (!row) return;
    row.querySelector('summary').textContent = row.querySelector('[name=projectTitle]').value.trim()
      || row.querySelector('[name=projectDescription]').value.trim().split('\n')[0].slice(0,75)
      || row.querySelector('[name=projectUrls]').value.trim().split('\n')[0] || 'New project';
    if (event.target.name === 'projectUrls') {
      const invalid = event.target.value.trim().split(/\s+/).some(link => link && !validUrls(link));
      event.target.setCustomValidity(invalid ? 'Enter complete http or https URLs separated by spaces or new lines.' : '');
    }
  });
  projects.addEventListener('change', async event => {
    if (!event.target.matches('[data-project-file]')) return;
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    const row = input.closest('[data-project]');
    const description = row.querySelector('[name=projectDescription]');
    input.disabled = true;
    try {
      let text;
      if (/\.pdf$/i.test(file.name)) {
        feedback.textContent = 'Reading project PDF…';
        const data = new FormData();
        data.set('project', file);
        const result = await extract(data);
        text = result.projects || result.research || result.headline;
      } else {
        if (!/\.(txt|md)$/i.test(file.name) || file.size > 60000) throw new Error('Choose a Markdown or text file of up to 15,000 characters, or a PDF.');
        text = (await file.text()).trim();
      }
      if (!text) throw new Error('No project text found. Paste a description or add a link.');
      const combined = [description.value.trim(),text].filter(Boolean).join('\n\n');
      if (combined.length > description.maxLength) throw new Error('This text exceeds 15,000 characters. Paste the relevant README sections.');
      description.value = combined;
      description.dispatchEvent(new Event('input', {bubbles:true}));
      feedback.textContent = 'Project text added. Edit it before saving.';
    } catch (error) { feedback.textContent = error.message; }
    finally { input.disabled = false; input.value = ''; }
  });

  resume.addEventListener('submit', async event => {
    event.preventDefault();
    const button = resume.querySelector('button');
    button.disabled = true;
    review.textContent = 'Reading résumé…';
    try {
      const result = await extract(new FormData(resume));
      review.replaceChildren();
      const heading = document.createElement('h3');
      heading.textContent = 'Review résumé details';
      review.append(heading);
      const choices = [];
      for (const [key, value] of Object.entries(result)) {
        if (typeof value !== 'string' || !value) continue;
        const field = editor.elements.namedItem(key);
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = !field?.value;
        const title = document.createElement('span');
        title.append(checkbox, ' ' + (key === 'projects' ? 'Add imported project notes' : key.charAt(0).toUpperCase() + key.slice(1)));
        const suggested = document.createElement('textarea');
        suggested.value = value;
        suggested.setAttribute('aria-label', key + ' suggestion');
        label.append(title,suggested);
        review.append(label);
        choices.push({key,field,checkbox,suggested});
      }
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.textContent = 'Use selected details';
      apply.onclick = () => {
        for (const {key,field,checkbox,suggested} of choices) {
          if (!checkbox.checked) continue;
          if (key === 'projects') addProject(suggested.value);
          else if (field) field.value = suggested.value;
        }
        changed();
        review.textContent = 'Details applied. Edit them below and save your draft.';
      };
      review.append(apply);
    } catch (error) { review.textContent = error.message; }
    finally { button.disabled = false; }
  });

  editor.addEventListener('submit', async event => {
    if (event.submitter?.value !== 'preview') return;
    event.preventDefault();
    const preview = document.querySelector('[data-preview]');
    try {
      const data = new URLSearchParams(new FormData(editor));
      data.set('action', 'preview-inline');
      const response = await fetch('/profile', {method:'POST', body:data});
      const doc = new DOMParser().parseFromString(await response.text(),'text/html');
      const content = doc.querySelector('main .profile');
      if (!content) throw new Error('Preview unavailable. Check your session and draft.');
      content.querySelector('a[href="/studio#edit"]')?.remove();
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Close preview';
      close.onclick = () => { preview.replaceChildren(); editor.querySelector('[value=preview]').focus(); };
      preview.replaceChildren(close,content);
      close.focus();
    } catch (error) { feedback.textContent = error.message; }
  });
}
