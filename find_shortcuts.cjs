const fs = require('fs');
const content = fs.readFileSync('src/app/App.tsx', 'utf8');
const lines = content.split('\n');
lines.forEach((line, idx) => {
  const l = line.toLowerCase();
  if (l.includes('ctrl + v') || l.includes('ctrl+v') || l.includes('alt + k') || l.includes('alt+k') ||
      (l.includes('key ===') && (l.includes('"v"') || l.includes('"k"')))) {
    console.log((idx + 1) + ': ' + line.trim());
  }
});
