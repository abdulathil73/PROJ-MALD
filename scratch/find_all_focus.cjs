const fs = require('fs');
const path = require('path');

const appFile = path.join(__dirname, '../src/app/App.tsx');
const appContent = fs.readFileSync(appFile, 'utf8');
const lines = appContent.split('\n');

console.log('Scanning App.tsx for customer/supplier select handlers and refs...');
lines.forEach((line, idx) => {
  if (line.includes('handleSelectCustomer') || line.includes('handleSelectSupplier') || line.includes('productSearchRef.current?.focus()')) {
    console.log(`Line ${idx + 1}: ${line.trim()}`);
  }
});
