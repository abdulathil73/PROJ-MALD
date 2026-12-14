const fs = require('fs');
const appContent = fs.readFileSync('src/app/App.tsx', 'utf8');

const lines = appContent.split('\n');
lines.forEach((line, idx) => {
  if (
    line.includes('showSupplierSuggestions') || 
    line.includes('showPartySuggestions') || 
    line.includes('supplierSuggestions') || 
    line.includes('partySuggestions') ||
    line.includes('showVendor') ||
    line.includes('supplierSearch') ||
    line.includes('vendorSearch') ||
    line.includes('partySearch')
  ) {
    console.log(`Line ${idx + 1}: ${line.trim()}`);
  }
});
