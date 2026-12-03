import { publicSnapshot, editorDraft } from './profiles.js';

const editor = document.querySelector('.editor[data-published]');
const consent = document.querySelector('[data-consent]');
const password = document.querySelector('[data-password]');
const passwordToggle = document.querySelector('[data-password-toggle]');
const resumeImport = document.querySelector('#resume');
const errorToast = document.querySelector('[data-error-toast]');

function showError(message) {
  const toast = document.createElement('div');
  toast.className = 'error-toast';
  const icon = document.createElement('span');
  icon.className = 'error-toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '!';
  const text = document.createElement('p');
  text.setAttribute('role', 'alert');
  text.textContent = message;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'error-toast-dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss error');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => toast.remove());
  toast.append(icon,text,dismiss);
  errorToast.replaceChildren(toast);
}

function showInlineError(element, message) {
  element.textContent = message;
  element.classList.add('inline-error');
  element.setAttribute('role', 'note');
  showError(message);
}

function clearInlineError(element) {
  element.classList.remove('inline-error');
  element.setAttribute('role', 'status');
}

if (resumeImport && window.location.hash === '#resume') resumeImport.open = true;

passwordToggle?.addEventListener('click', () => {
  const showing = password.type === 'password';
  password.type = showing ? 'text' : 'password';
  passwordToggle.setAttribute('aria-pressed', String(showing));
  passwordToggle.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
  passwordToggle.querySelector('[data-eye]').hidden = showing;
  passwordToggle.querySelector('[data-eye-off]').hidden = !showing;
  password.focus();
});

consent?.addEventListener('change', async event => {
  const checkbox = event.target;
  const enabled = checkbox.checked;
  const status = document.querySelector('[data-consent-status]');
  const data = new URLSearchParams(new FormData(consent));
  checkbox.disabled = true;
  clearInlineError(status);
  status.textContent = 'Saving consent…';
  try {
    const response = await fetch(consent.action, {
      method:'POST', body:data, headers:{Accept:'application/json'}, redirect:'error',
      signal:AbortSignal.timeout(15000)
    });
    if (!response.ok || (await response.json()).enabled !== enabled) throw new Error();
    status.textContent = enabled ? 'Consent saved. Publish when your profile is ready.' : 'Consent withdrawn. Your profile is private.';
    if (!enabled) {
      editor.dataset.published = '';
      const publish = editor.querySelector('[value=publish]');
      publish.disabled = false;
      publish.textContent = 'Publish profile';
      editor.querySelector('[value=unpublish]')?.remove();
      document.querySelector('[data-public-link]')?.remove();
      document.querySelector('[data-profile-status]').textContent = 'Private draft · Only you can see your profile.';
    }
  } catch {
    checkbox.checked = !enabled;
    showInlineError(status, 'Could not confirm the change. Try again or refresh to check the saved setting.');
  } finally {
    checkbox.disabled = false;
  }
});

if (editor?.dataset.published) {
  const publish = editor.querySelector('button[value="publish"]');
  const updatePublish = () => {
    const form = new FormData(editor);
    const snapshot = publicSnapshot(editorDraft(form), form.getAll('hideField'));
    publish.disabled = JSON.stringify(snapshot) === editor.dataset.published;
  };
  editor.addEventListener('input', updatePublish);
  editor.addEventListener('change', updatePublish);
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

  function addProject(description = '') {
    const row = document.querySelector('#project-template').content.firstElementChild.cloneNode(true);
    row.querySelector('[name=projectDescription]').value = description;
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

  editor.querySelector('[data-add]').onclick = () => addProject().querySelector('textarea').focus();
  projects.addEventListener('click', event => {
    if (event.target.matches('[data-import]')) {
      event.target.closest('[data-project]').querySelector('[data-project-file]').click();
      return;
    }
    if (!event.target.matches('[data-remove]')) return;
    event.target.closest('[data-project]').remove();
    changed();
    editor.querySelector('[data-add]').focus();
  });
  projects.addEventListener('input', event => {
    const row = event.target.closest('[data-project]');
    if (!row) return;
    row.querySelector('summary').textContent = row.querySelector('[name=projectDescription]').value.trim().split('\n')[0]
      .replace(/^#{1,6}\s*/, '').replace(/^title:\s*/i, '').slice(0,75) || 'New project';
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
      if (!/\.pdf$/i.test(file.name) && !/\.(txt|md)$/i.test(file.name))
        throw new Error('Choose a Markdown, text, or PDF project file.');
      if (!/\.pdf$/i.test(file.name) && file.size > 60000)
        throw new Error('Project text files must be 15,000 characters or fewer.');
      if (!/\.pdf$/i.test(file.name) && (await file.text()).length > 15000)
        throw new Error('Project text files must be 15,000 characters or fewer.');
      clearInlineError(feedback);
      feedback.textContent = 'Processing project file…';
      const data = new FormData();
      data.set('project', file);
      const result = await extract(data);
      const text = [result.projects || result.research || result.headline, result.links].filter(Boolean).join('\n\n');
      if (!text) throw new Error('No project text found. Paste a description or add a link.');
      const combined = [description.value.trim(),text].filter(Boolean).join('\n\n');
      if (combined.length > description.maxLength) throw new Error('This text exceeds 15,000 characters. Paste the relevant README sections.');
      description.value = combined;
      description.dispatchEvent(new Event('input', {bubbles:true}));
      feedback.textContent = 'Project details processed. Review them before saving.';
    } catch (error) { showInlineError(feedback, error.message); }
    finally { input.disabled = false; input.value = ''; }
  });

  resume.addEventListener('submit', async event => {
    event.preventDefault();
    const button = resume.querySelector('button');
    button.disabled = true;
    clearInlineError(review);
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
        clearInlineError(review);
        review.textContent = 'Details applied. Edit them below and save your draft.';
      };
      review.append(apply);
    } catch (error) { showInlineError(review, error.message); }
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
      close.className = 'outline';
      close.textContent = 'Close preview';
      close.onclick = () => preview.close();
      preview.replaceChildren(close,content);
      preview.showModal();
      close.focus();
    } catch (error) { showInlineError(feedback, error.message); }
  });

  const preview = document.querySelector('[data-preview]');
  preview.addEventListener('click', event => {
    if (event.target !== preview) return;
    const bounds = preview.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) preview.close();
  });
  preview.addEventListener('close', () => {
    preview.replaceChildren();
    editor.querySelector('[value=preview]').focus();
  });
}
