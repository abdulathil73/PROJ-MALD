const fs = require('fs');
const path = require('path');

const appFile = path.join(__dirname, '../src/app/App.tsx');
const appContent = fs.readFileSync(appFile, 'utf8');
const lines = appContent.split('\n');

console.log('Searching for useRef in App.tsx...');
lines.forEach((line, idx) => {
  if (line.includes('useRef')) {
    console.log(`Line ${idx + 1}: ${line.trim()}`);
  }
});
