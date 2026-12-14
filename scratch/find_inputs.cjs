const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '../src/app/App.tsx');
const content = fs.readFileSync(file, 'utf8');
const lines = content.split('\n');

console.log('=== Sales Header Inputs (lines 5300-5500) ===');
for (let i = 5300; i < 5550; i++) {
  if (lines[i] && (lines[i].includes('<input') || lines[i].includes('<select') || lines[i].includes('<button') || lines[i].includes('ref=') || lines[i].includes('value='))) {
    console.log(`${i + 1}: ${lines[i].trim()}`);
  }
}

console.log('=== Purchase Header Inputs (lines 6800-7050) ===');
for (let i = 6800; i < 7050; i++) {
  if (lines[i] && (lines[i].includes('<input') || lines[i].includes('<select') || lines[i].includes('<button') || lines[i].includes('ref=') || lines[i].includes('value='))) {
    console.log(`${i + 1}: ${lines[i].trim()}`);
  }
}
