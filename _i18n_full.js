const fs = require("fs");
let s = fs.readFileSync("server.js", "utf8");

// Add navLang to navbar inner <div> groups (multi-link navbars)
s = s.replace(
  /(<div class="navbar">[\s\S]*?<div>)([\s\S]*?)(<\/div>\s*<\/div>\s*(?:<div class="container"|</body>))/g,
  (m, start, links, end) => {
    if (links.includes("navLang") || links.includes("lang-switch")) return m;
    return start + links.trimEnd() + "${navLang(req)}" + end;
  }
);

// Single-link navbars: <h2>...</h2><a>...</a></div> before container
s = s.replace(
  /(<div class="navbar"><h2>[^<]*<\/h2>)(<a href="[^"]+">[^<]*<\/a>)(<\/div>\s*<div class="container")/g,
  (m, a, link, c) => {
    if (m.includes("navLang")) return m;
    return a + "<div>" + link + "${navLang(req)}</div>" + c;
  }
);

// Single-link navbars before container with card
s = s.replace(
  /(<div class="navbar"><h2>[^<]*<\/h2>)(<a href="[^"]+">[^<]*<\/a>)(<\/div>\s*<div class="container"><div class="card")/g,
  (m, a, link, c) => {
    if (m.includes("navLang")) return m;
    return a + "<div>" + link + "${navLang(req)}</div>" + c;
  }
);

// yoklama-ekrani navbar (navbar-brand)
s = s.replace(
  /(<div class="navbar">\s*<div class="navbar-brand">[\s\S]*?<\/div>\s*<a href="\/ogrenci-panel">)[^<]+(<\/a>\s*<\/div>)/,
  `$1\${req.t('nav.my_panel')}$2`
);
if (!s.includes("yoklama-ekrani") || s.match(/yoklama-ekrani[\s\S]{0,800}navLang/)) {
  // ok
} else {
  s = s.replace(
    /(app\.get\("\/yoklama-ekrani"[\s\S]*?<div class="navbar">[\s\S]*?<a href="\/ogrenci-panel">[^<]+<\/a>)(<\/div>)/,
    "$1${navLang(req)}$2"
  );
}

const pairs = [
  // ogrenci-panel dynamic
  ["`<span class=\"badge badge-green\">✅ İyi</span>`", "`${req.t('common.good')}`"],
  ["`<span class=\"badge badge-orange\">⚠️ Uyarı</span>`", "`${req.t('common.warning')}`"],
  ["`<span class=\"badge badge-red\">🚨 Tehlike</span>`", "`${req.t('common.danger')}`"],
  ["'<p style=\"color:#aaa;text-align:center;padding:20px\">Henüz ders kaydı yok</p>'", "`'<p style=\"color:#aaa;text-align:center;padding:20px\">' + req.t('common.no_course_yet') + '</p>'`"],
  ["Henüz yoklama kaydın yok", "${req.t('common.no_attendance_yet')}"],
  ["<title>Öğrenci Panel</title>", "<title>${req.t('page.student_panel.title')}</title>"],
  ["<h2>QR Yoklama</h2>\n        <div><a href=\"/ogrenci-profil\">Profilim</a><a href=\"/takvim\">Takvim</a><a href=\"/itiraz-gonder\">İtiraz</a><a href=\"/duyurular\">Duyurular</a><a href=\"/cikis\">Çıkış</a></div>", "<h2>${req.t('app.name')}</h2>\n        <div><a href=\"/ogrenci-profil\">${req.t('nav.profile')}</a><a href=\"/takvim\">${req.t('nav.calendar')}</a><a href=\"/itiraz-gonder\">${req.t('nav.appeal')}</a><a href=\"/duyurular\">${req.t('nav.announcements')}</a><a href=\"/cikis\">${req.t('nav.logout')}</a></div>"],

  // admin-kayit
  ["<title>Öğretmen Kayıt</title>", "<title>${req.t('page.register.teacher_title')}</title>"],
  ["<h1>Öğretmen Kayıt</h1>", "<h1>${req.t('page.register.teacher_title')}</h1>"],
  ["placeholder=\"E-posta\"", "placeholder=\"${req.t('common.email')}\""],
  ["<a href=\"/admin-giris\" class=\"link\">Zaten hesabım var</a>", "<a href=\"/admin-giris\" class=\"link\">${req.t('common.already_have_account')}</a>"],

  // admin-giris
  ["<title>Öğretmen Girişi</title>", "<title>${req.t('page.login.teacher_title')}</title>"],
  ["<h1>Öğretmen Girişi</h1>", "<h1>${req.t('page.login.teacher_title')}</h1>"],
  ["<a href=\"/admin-kayit\" class=\"link\">Hesap oluştur</a>", "<a href=\"/admin-kayit\" class=\"link\">${req.t('common.create_account')}</a>"],

  // ogretmen-profil
  ["<span class=\"badge badge-blue\">Öğretmen</span>", "<span class=\"badge badge-blue\">${req.t('common.teacher_role')}</span>"],
  ["<a href=\"/admin\">← Panel</a><a href=\"/sistem-log\">Loglar</a>", "<a href=\"/admin\">${req.t('nav.back_panel')}</a><a href=\"/sistem-log\">${req.t('nav.logs')}</a>"],

  // admin panel title
  ["<title>Admin Panel</title>", "<title>${req.t('page.admin.title')}</title>"],
  ["<h2>QR Yoklama Yonetim Paneli</h2>", "<h2>${req.t('common.admin_panel_title')}</h2>"],
  ["<a href=\"/sistem-durum\">Sistem</a>", "<a href=\"/sistem-durum\">${req.t('nav.system')}</a>"],
  ["<a href=\"/ogretmen-profil\">Profil</a><a href=\"/coklu-qr\">Coklu QR</a><a href=\"/itiraz-yonetim\">Itirazlar</a><a href=\"/sistem-log\">Loglar</a><a href=\"/ogrenci-yonetim\">Ogrenciler</a><a href=\"/duyuru-yonetim\">Duyurular</a>", "<a href=\"/ogretmen-profil\">${req.t('nav.profile_short')}</a><a href=\"/coklu-qr\">${req.t('nav.multi_qr')}</a><a href=\"/itiraz-yonetim\">${req.t('nav.appeals')}</a><a href=\"/sistem-log\">${req.t('nav.logs')}</a><a href=\"/ogrenci-yonetim\">${req.t('nav.students')}</a><a href=\"/duyuru-yonetim\">${req.t('nav.announcements')}</a>"],

  // sistem-durum
  ["<title>Sistem Durumu</title>", "<title>${req.t('page.system_status.title')}</title>"],
  ["<h1>Sistem Durumu</h1>", "<h1>${req.t('common.system_status')}</h1>"],
  ["<a href=\"/admin\">← Admin</a>", "<a href=\"/admin\">${req.t('nav.back_admin_short')}</a>"],

  // common table headers
  ["<th>Ders</th><th>Öğretmen</th><th>Tarih & Saat</th>", "<th>${req.t('common.course')}</th><th>${req.t('common.teacher')}</th><th>${req.t('common.date_time')}</th>"],
  ["<th>#</th><th>Ad Soyad</th><th>Okul No</th>", "<th>#</th><th>${req.t('common.full_name')}</th><th>${req.t('common.student_no')}</th>"],

  // error/404 handlers
  ["<title>Hata</title>", "<title>${req.t('page.error.title')}</title>"],
  ["<h1 style=\"font-size:2rem;color:#CC0000;margin-bottom:10px\">Bir hata oluştu</h1>", "<h1 style=\"font-size:2rem;color:#CC0000;margin-bottom:10px\">${req.t('common.error_occurred')}</h1>"],
  ["<p style=\"color:#666;margin-bottom:18px\">İşlem tamamlanamadı. Lütfen tekrar deneyin.</p>", "<p style=\"color:#666;margin-bottom:18px\">${req.t('common.error_try_again')}</p>"],
  ["<a href=\"/anasayfa\" class=\"btn\">🏠 Ana Sayfaya Dön</a>", "<a href=\"/anasayfa\" class=\"btn\">${req.t('nav.back_home')}</a>"],
  ["<title>Sayfa Bulunamadı</title>", "<title>${req.t('page.not_found.title')}</title>"],
  ["<h3 style=\"margin-bottom:15px\">Sayfa Bulunamadı</h3>", "<h3 style=\"margin-bottom:15px\">${req.t('common.page_not_found')}</h3>"],
  ["<p style=\"color:#888;margin-bottom:25px\">Aradığınız sayfa mevcut değil veya taşınmış olabilir.</p>", "<p style=\"color:#888;margin-bottom:25px\">${req.t('common.page_not_found_desc')}</p>"],
];

for (const [a, b] of pairs) {
  if (s.includes(a)) s = s.split(a).join(b);
}

fs.writeFileSync("server.js", s);
console.log("Full patch done");
