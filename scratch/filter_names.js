import fs from 'fs';

const lines = fs.readFileSync('c:\\Users\\User\\Downloads\\Trading Company Website\\scratch\\all_extracted_strings.txt', 'utf-8').split('\n');

const potentialNames = lines.filter(line => {
  const l = line.trim();
  if (l.length < 3) return false;
  // Check if contains typical name words or capital letters or company terms
  if (/\b(LTD|PVT|INC|LLC|TRADERS|PRODUCERS|ESTATES|HOTEL|IMPORT|EXPORTS|STORE|SALES|MALDIVES|PALACE|RESTUARANT|CAFE|MART|SHOP|COMPANY|CO|GROUP|ENTERPRISE|DISTRIBUTOR)\b/i.test(l)) return true;
  // Check if looks like a name with letters and space
  if (/^[A-Z][a-z]+\s[A-Z][a-z]+/.test(l)) return true;
  // Check all caps word
  if (/^[A-Z0-9\s\-\.]{4,30}$/.test(l) && !l.includes('TYPE') && !l.includes('VALUE') && !l.includes('DATA') && !l.includes('NULL') && !l.includes('TRUE') && !l.includes('FALSE') && !l.includes('DATE') && !l.includes('CODE') && !l.includes('ITEM') && !l.includes('LIST')) return true;
  return false;
});

console.log("=== ALL POTENTIAL BUSINESS / PARTY NAMES FROM LEVELDB ===");
console.log([...new Set(potentialNames)].sort().join('\n'));
