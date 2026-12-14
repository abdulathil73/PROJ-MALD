import fs from 'fs';
const content = fs.readFileSync('scratch/all_company_keys_dump.txt', 'utf8');
const pos = content.indexOf('company_city_sales_stock_entries');
if (pos !== -1) {
  const snippet = content.slice(pos, pos + 3000);
  console.log('Snippet length:', snippet.length);
  const b1 = snippet.indexOf('[');
  const b2 = snippet.indexOf(']');
  console.log('b1:', b1, 'b2:', b2);
  if (b1 !== -1 && b2 !== -1) {
    console.log(snippet.slice(b1, b2 + 1));
  } else {
    console.log(snippet.slice(0, 500));
  }
} else {
  console.log('Key not found');
}
