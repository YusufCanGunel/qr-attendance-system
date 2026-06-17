const fs = require("fs");
const path = "server.js";
let s = fs.readFileSync(path, "utf8");

s = s.replace(
  /\$\{req\.query\.hata \? `<div class="alert alert-error">\$\{req\.query\.hata\}<\/div>` : ''\}\s*\n\s*\$\{req\.query\.mesaj \? `<div class="alert alert-success">\$\{req\.query\.mesaj\}<\/div>` : ''\}/g,
  "${alerts(req)}"
);
s = s.replace(
  /\$\{req\.query\.mesaj \? `<div class="alert alert-success">\$\{req\.query\.mesaj\}<\/div>` : ''\}\s*\n\s*\$\{req\.query\.hata \? `<div class="alert alert-error">\$\{req\.query\.hata\}<\/div>` : ''\}/g,
  "${alerts(req)}"
);
s = s.replace(/\$\{req\.query\.hata \? `<div class="alert alert-error">\$\{req\.query\.hata\}<\/div>` : ''\}/g, "${alerts(req)}");
s = s.replace(/\$\{req\.query\.mesaj \? `<div class="alert alert-success">\$\{req\.query\.mesaj\}<\/div>` : ''\}/g, "${alerts(req)}");

s = s.replace(/<!DOCTYPE html><html>/g, `<!DOCTYPE html><html lang="\${htmlLangAttr(req.lang)}">`);
s = s.replace(/'<!DOCTYPE html><html><head>' \+ style/g, `'<!DOCTYPE html><html lang="' + htmlLangAttr(req.lang) + '"><head>' + style`);

s = s.replace(/toLocaleString\('tr-TR'\)/g, "toLocaleString(req.dateLoc())");
s = s.replace(/toLocaleDateString\('tr-TR'\)/g, "toLocaleDateString(req.dateLoc())");
s = s.replace(/toLocaleDateString\('tr-TR',/g, "toLocaleDateString(req.dateLoc(),");
s = s.replace(/toLocaleTimeString\('tr-TR',/g, "toLocaleTimeString(req.dateLoc(),");
s = s.replace(/toLocaleTimeString\('tr-TR'\)/g, "toLocaleTimeString(req.dateLoc())");

fs.writeFileSync(path, s);
console.log("Patch applied");
