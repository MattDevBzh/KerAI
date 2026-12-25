const actors = [...document.querySelectorAll('.trio button')];
const stage = document.querySelector('.stage');
function selectActor(index) {
  const active = actors[index];
  stage.dataset.active = index;
  actors.forEach((button) => button.setAttribute('aria-pressed', String(button === active)));
  document.querySelector('#speaker').textContent = active.dataset.title;
  document.querySelector('#quote').textContent = active.dataset.line;
}
actors.forEach((button, index) => button.addEventListener('click', () => selectActor(index)));
for (const [id, delta] of [
  ['prev', -1],
  ['next', 1],
]) {
  document.getElementById(id).addEventListener('click', () => {
    const current = actors.findIndex((button) => button.getAttribute('aria-pressed') === 'true');
    selectActor((current + delta + actors.length) % actors.length);
  });
}

const choices = document.querySelectorAll('.choices button');
const preview = document.querySelector('#preview');
const links = document.querySelectorAll('#zoom-in, #expand');
const description = document.querySelector('#description');
description.textContent = preview.alt;
for (const option of choices) {
  option.addEventListener('click', () => {
    choices.forEach((button) => button.setAttribute('aria-pressed', String(button === option)));
    preview.src = option.dataset.image;
    for (const link of links) link.href = option.dataset.image;
    description.textContent = preview.alt = option.dataset.alt;
  });
}
const dialog = document.querySelector('dialog');
const large = document.querySelector('#large');
function openShot(event) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  large.src = preview.src;
  large.alt = preview.alt;
  dialog.showModal();
  large.parentElement.scrollTo(0, 0);
}
for (const link of links) link.addEventListener('click', openShot);
document.getElementById('close-shot').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});
