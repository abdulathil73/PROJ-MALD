const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '../src/app/App.tsx');
const content = fs.readFileSync(file, 'utf8');
const lines = content.split('\n');

console.log('Total lines:', lines.length);

lines.forEach((line, idx) => {
  if (line.includes('customer') || line.includes('supplier') || line.includes('Customer') || line.includes('Supplier')) {
    if (line.includes('onKeyDown') || line.includes('handleKey') || line.includes('ref=') || line.includes('focus') || line.includes('tabIndex')) {
      console.log(`Line ${idx + 1}: ${line.trim().substring(0, 120)}`);
    }
  }
});
