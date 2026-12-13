import fs from 'fs';

const buf = fs.readFileSync('C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000005.ldb');
const str = buf.toString('latin1');

const idx = str.indexOf('queen palace');
if (idx !== -1) {
  console.log("FOUND QUEEN PALACE:");
  console.log(str.substring(Math.max(0, idx - 200), Math.min(str.length, idx + 300)));
}
