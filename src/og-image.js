import { createCanvas } from '@napi-rs/canvas';

function fitLine(context, value, maxWidth) {
  let text = String(value || '').replace(/\s+/g, ' ').trim();
  while (text && context.measureText(text).width > maxWidth) text = text.slice(0, -1).trimEnd();
  return text === String(value || '').replace(/\s+/g, ' ').trim() ? text : text.trimEnd() + '…';
}

function wrapText(context, value, maxWidth, maxLines) {
  const words = String(value || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  let index = 0;
  for (; index < words.length; index++) {
    const candidate = line ? line + ' ' + words[index] : words[index];
    if (context.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = words[index];
      if (lines.length === maxLines) break;
    } else {
      line = candidate;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (index < words.length && lines.length) lines[lines.length - 1] += '…';
  return lines.map(value => fitLine(context, value, maxWidth));
}

export function createProfileOgImage(profile) {
  const canvas = createCanvas(1200, 630);
  const context = canvas.getContext('2d');
  const background = context.createLinearGradient(0, 0, 1200, 630);
  background.addColorStop(0, '#f4f2ff');
  background.addColorStop(1, '#eee8ff');
  context.fillStyle = background;
  context.fillRect(0, 0, 1200, 630);
  context.fillStyle = '#d9c8fa';
  context.beginPath();
  context.arc(1120, 60, 190, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#ffffff';
  context.shadowColor = '#2f1aa31f';
  context.shadowBlur = 32;
  context.shadowOffsetY = 12;
  context.beginPath();
  context.roundRect(56, 48, 1088, 534, 28);
  context.fill();
  context.shadowColor = 'transparent';
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;

  context.fillStyle = '#5c1fd0';
  context.beginPath();
  context.roundRect(96, 91, 48, 48, 14);
  context.fill();
  context.fillStyle = '#ffffff';
  context.font = '800 30px Arial';
  context.fillText('B', 111, 126);
  context.fillStyle = '#2f1aa3';
  context.font = '700 22px Arial';
  context.fillText('Buildemics', 158, 122);
  context.fillStyle = '#777184';
  context.font = '500 16px Arial';
  context.fillText('STUDENT RESEARCH DIRECTORY', 96, 171);

  if (profile.featured) {
    context.fillStyle = '#f4f2ff';
    context.beginPath();
    context.roundRect(822, 94, 270, 42, 21);
    context.fill();
    context.fillStyle = '#2f1aa3';
    context.font = '700 16px Arial';
    context.textAlign = 'center';
    context.fillText('Buildemics Researcher', 957, 121);
    context.textAlign = 'left';
  }

  const name = String(profile.name || 'Student researcher');
  context.fillStyle = '#252829';
  context.font = '800 54px Arial';
  context.fillText(fitLine(context, name, 760), 96, 270);

  const details = [profile.subject, profile.grade ? 'Grade ' + profile.grade : ''].filter(Boolean).join(' · ');
  context.fillStyle = '#5c1fd0';
  context.font = '700 22px Arial';
  if (details) context.fillText(fitLine(context, details, 980), 98, 318);

  const summary = profile.headline || profile.projects || 'Student research and projects';
  context.fillStyle = '#585466';
  context.font = '400 24px Arial';
  wrapText(context, summary, 980, 2).forEach((line, index) => {
    context.fillText(line, 98, 374 + index * 36);
  });

  const skills = String(profile.skills || '').split(',').map(skill => skill.trim()).filter(Boolean).slice(0, 4);
  let x = 96;
  context.font = '600 16px Arial';
  for (const skill of skills) {
    const text = fitLine(context, skill, 220);
    const width = Math.ceil(context.measureText(text).width) + 32;
    if (x + width > 1090) break;
    context.fillStyle = '#f4f2ff';
    context.beginPath();
    context.roundRect(x, 476, width, 40, 20);
    context.fill();
    context.fillStyle = '#473670';
    context.fillText(text, x + 16, 502);
    x += width + 12;
  }

  context.fillStyle = '#777184';
  context.font = '500 15px Arial';
  context.fillText('Explore student work at buildemics', 96, 546);
  return canvas.toBuffer('image/png');
}
