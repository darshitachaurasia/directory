import { publicSnapshot } from './profiles.js';

const editor = document.querySelector('.editor[data-published]');
if (editor?.dataset.published) {
  const publish = editor.querySelector('button[value="publish"]');
  const updatePublish = () => {
    const form = new FormData(editor);
    const snapshot = publicSnapshot(Object.fromEntries(form), form.has('hideSchool'));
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

document.querySelector('[data-generate]')?.addEventListener('submit', event => {
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  button.textContent = 'Finding additions…';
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
    if (event.submitter?.value !== 'unpublish') window.removeEventListener('beforeunload', protectEdits);
  });
}
