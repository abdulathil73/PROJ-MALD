const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '../src/app/App.tsx');
const content = fs.readFileSync(file, 'utf8');
const lines = content.split('\n');

function printRange(start, count) {
  console.log(`=== Lines ${start} to ${start + count} ===`);
  for (let i = start - 1; i < Math.min(lines.length, start - 1 + count); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

// Search where handleCustomerSearchKeyDown is defined
lines.forEach((line, idx) => {
  if (line.includes('handleCustomerSearchKeyDown') || line.includes('handleSupplierSearchKeyDown')) {
    console.log(`Match at line ${idx + 1}: ${line}`);
  }
});
