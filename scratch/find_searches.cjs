const fs = require('fs');
const path = require('path');

const appFile = path.join(__dirname, '../src/app/App.tsx');
const appContent = fs.readFileSync(appFile, 'utf8');
const lines = appContent.split('\n');

console.log('Searching for customerSearch or supplierSearch across App.tsx...');
lines.forEach((line, idx) => {
  if (line.includes('customerSearch') || line.includes('supplierSearch')) {
    if (line.includes('input') || line.includes('onChange') || line.includes('onKeyDown') || line.includes('ref=')) {
      console.log(`Line ${idx + 1}: ${line.trim().substring(0, 100)}`);
    }
  }
});
