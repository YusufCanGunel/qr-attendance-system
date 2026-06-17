// Bu script cloudflare URL'yi otomatik server.js'e yazar
const fs = require('fs');
const path = require('path');

const url = process.argv[2];
if (!url) { console.log('URL parametresi eksik!'); process.exit(1); }

const serverPath = path.join(__dirname, 'server.js');
let content = fs.readFileSync(serverPath, 'utf8');
content = content.replace(
  /const BASE_URL = .*/,
  `const BASE_URL = process.env.BASE_URL || "${url}";`
);
fs.writeFileSync(serverPath, content, 'utf8');
console.log('✅ BASE_URL güncellendi: ' + url);
