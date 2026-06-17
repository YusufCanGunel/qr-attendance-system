const fs = require("fs");
let s = fs.readFileSync("server.js", "utf8");

function navWrap(inner) {
  return `<div class="navbar"><h2>\${req.t('app.name')}</h2><div>${inner}\${navLang(req)}</div></div>`;
}

const blocks = [
  // kayit
  [`app.get("/kayit", (req, res) => {
  res.send(\`<!DOCTYPE html><html lang="\${htmlLangAttr(req.lang)}"><head>\${style}<title>Kayıt</title></head><body>
  <div class="navbar"><h2>QR Yoklama</h2><a href="/giris">Giriş Yap</a></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>Öğrenci Kayıt</h1>
  \${alerts(req)}
  <form action="/kayit" method="POST" autocomplete="off">
    <input name="isim" placeholder="Ad Soyad" autocomplete="off" required>
    <input name="ogrenci_no" placeholder="Okul Numarası" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="Şifre (min. 6 karakter)" autocomplete="new-password" required minlength="6">
    <button style="width:100%">Kayıt Ol</button>
  </form>
  <p class="text-center mt-20">Hesabın var mı? <a href="/giris" class="link">Giriş Yap</a></p>
  </div></div></body></html>\`);
});`,
  `app.get("/kayit", (req, res) => {
  res.send(\`<!DOCTYPE html><html lang="\${htmlLangAttr(req.lang)}"><head>\${style}<title>\${req.t('page.register.student_title')}</title></head><body>
  <div class="navbar"><h2>\${req.t('app.name')}</h2><div><a href="/giris">\${req.t('nav.login')}</a>\${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>\${req.t('page.register.student_title')}</h1>
  \${alerts(req)}
  <form action="/kayit" method="POST" autocomplete="off">
    <input name="isim" placeholder="\${req.t('common.full_name')}" autocomplete="off" required>
    <input name="ogrenci_no" placeholder="\${req.t('common.student_no')}" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="\${req.t('common.password_min')}" autocomplete="new-password" required minlength="6">
    <button style="width:100%">\${req.t('common.register')}</button>
  </form>
  <p class="text-center mt-20">\${req.t('common.have_account')} <a href="/giris" class="link">\${req.t('nav.login')}</a></p>
  </div></div></body></html>\`);
});`],

  // giris
  [`app.get("/giris", (req, res) => {
  res.send(\`<!DOCTYPE html><html lang="\${htmlLangAttr(req.lang)}"><head>\${style}<title>Giriş</title></head><body>
  <div class="navbar"><h2>QR Yoklama</h2><a href="/admin-giris">Öğretmen Girişi</a></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>Öğrenci Girişi</h1>
  \${alerts(req)}
  <form action="/giris" method="POST" autocomplete="off">
    <input type="hidden" name="redirect" value="\${req.query.redirect || ''}">
    <input name="ogrenci_no" placeholder="Okul Numarası" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="Şifre" autocomplete="new-password" required>
    <button style="width:100%">Giriş Yap</button>
  </form>
  <p class="text-center mt-20">Hesabın yok mu? <a href="/kayit" class="link">Kayıt Ol</a></p>
  <p class="text-center mt-20"><a href="/ogrenci-sifre-unuttum" class="link">Şifremi unuttum</a></p>
  </div></div></body></html>\`);
});`,
  `app.get("/giris", (req, res) => {
  res.send(\`<!DOCTYPE html><html lang="\${htmlLangAttr(req.lang)}"><head>\${style}<title>\${req.t('page.login.student_title')}</title></head><body>
  <div class="navbar"><h2>\${req.t('app.name')}</h2><div><a href="/admin-giris">\${req.t('nav.teacher_login')}</a>\${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>\${req.t('page.login.student_title')}</h1>
  \${alerts(req)}
  <form action="/giris" method="POST" autocomplete="off">
    <input type="hidden" name="redirect" value="\${req.query.redirect || ''}">
    <input name="ogrenci_no" placeholder="\${req.t('common.student_no')}" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="\${req.t('common.password')}" autocomplete="new-password" required>
    <button style="width:100%">\${req.t('nav.login')}</button>
  </form>
  <p class="text-center mt-20">\${req.t('common.no_account')} <a href="/kayit" class="link">\${req.t('common.register')}</a></p>
  <p class="text-center mt-20"><a href="/ogrenci-sifre-unuttum" class="link">\${req.t('common.forgot_password')}</a></p>
  </div></div></body></html>\`);
});`],
];

for (const [old, neu] of blocks) {
  if (!s.includes(old)) {
    console.warn("Block not found:", old.slice(0, 60));
  } else {
    s = s.replace(old, neu);
    console.log("OK:", neu.slice(0, 40));
  }
}

fs.writeFileSync("server.js", s);
