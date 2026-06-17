require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mysql = require("mysql2");
const qrcode = require("qrcode");
const session = require("express-session");
const bcrypt = require("bcrypt");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const MAIL_ADRES = process.env.MAIL_ADRES || "";
const MAIL_SIFRE = process.env.MAIL_SIFRE || "";

// 🌐 Cloudflare Tunnel URL — her oturumda güncelle
const BASE_URL = (process.env.BASE_URL || "https://patients-hollywood-signatures-feel.trycloudflare.com").trim();
console.log("✅ BASE_URL:", BASE_URL);
const QR_TTL_SECONDS = Number(process.env.QR_TTL_SECONDS || 60);
const QR_TTL_MS = QR_TTL_SECONDS * 1000;
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const { getLang, t, dateLocale, monthName, weekDayName, langSwitcher, queryAlerts, htmlLangAttr, translateLog } = require("./i18n");

const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);
const io = new Server(server);

app.disable("x-powered-by");
app.use(helmet({
  // Inline CSS kullandığımız için CSP'yi şimdilik kapalı tutuyoruz.
  contentSecurityPolicy: false
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(session({
  secret: process.env.SESSION_SECRET || "dev-only-change-me",
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 8, sameSite: "lax", secure: "auto" }
}));

app.use((req, res, next) => {
  req.lang = getLang(req);
  req.t = (key, params) => t(req.lang, key, params);
  req.dateLoc = () => dateLocale(req.lang);
  next();
});

const db = mysql.createConnection({
  host: "localhost", user: "root", password: "", database: "qr_yoklama"
});
db.connect((err) => {
  if (err) { console.log("Veritabanı hatası!", err); return; }
  console.log("MySQL Bağlandı ✅");
  ensureSchema();
});

function ensureSchema() {
  // Bu işlemleri request içinde değil, uygulama açılışında bir kez yap.
  db.query("ALTER TABLE yoklama ADD COLUMN IF NOT EXISTS foto MEDIUMTEXT", (err) => {
    if (err) console.log("Şema güncelleme hatası (foto):", err.message);
    db.query("ALTER TABLE yoklama ADD COLUMN IF NOT EXISTS kayit_ip VARCHAR(50)", (err2) => {
      if (err2) console.log("Şema güncelleme hatası (kayit_ip):", err2.message);
    });
  });
}

function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const phi1 = lat1 * Math.PI / 180, phi2 = lat2 * Math.PI / 180;
  const dP = (lat2 - lat1) * Math.PI / 180, dL = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dP / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dL / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Log kaydetme fonksiyonu - mevcut fonksiyonların yanına ekle
function logKaydet(tip, id, adi, islem, ip) {
  db.query(
    "INSERT INTO sistem_loglari (kullanici_tip, kullanici_id, kullanici_adi, islem, ip_adresi) VALUES(?,?,?,?,?)",
    [tip, id, adi, islem, ip]
  );
}
function ogrenciGirisGerekli(req, res, next) {
  if (!req.session.ogrenci) return res.redirect("/giris?redirect=" + encodeURIComponent(req.originalUrl));
  next();
}
function ogretmenGirisGerekli(req, res, next) {
  if (!req.session.ogretmen) return res.redirect("/admin-giris");
  next();
}

const style = `
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', sans-serif; background: #f5f5f5; min-height: 100vh; }
  .navbar {
    background: #CC0000;
    padding: 0 30px; color: white; display: flex;
    justify-content: space-between; align-items: center;
    box-shadow: 0 2px 8px rgba(0,0,0,0.25); min-height: 60px;
    border-bottom: 3px solid #AA0000;
  }
  .navbar-brand { display:flex; align-items:center; gap:10px; }
  .navbar-brand .logo-circle { width:34px; height:34px; border-radius:50%;
    border:2px solid rgba(255,255,255,0.7); display:flex; align-items:center;
    justify-content:center; font-size:1.1rem; background:rgba(255,255,255,0.1); }
  .navbar-brand .brand-text { display:flex; flex-direction:column; }
  .navbar-brand .brand-text span:first-child { font-size:0.88rem; font-weight:700; letter-spacing:0.5px; }
  .navbar-brand .brand-text span:last-child { font-size:0.6rem; opacity:0.8; }
  .navbar h2 { font-size: 1.1rem; font-weight: 700; }
  .navbar a { color: white; text-decoration: none; background: rgba(255,255,255,0.15);
    padding: 7px 14px; border-radius: 4px; font-size: 0.88rem; transition: 0.2s; margin-left:6px; }
  .navbar a:hover { background: rgba(255,255,255,0.28); }
  .container { max-width: 1000px; margin: 35px auto; padding: 0 20px; }
  .card { background: white; border-radius: 12px; padding: 30px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.07); margin-bottom: 22px; border-top: 3px solid #CC0000; }
  h1 { color: #222; margin-bottom: 22px; font-size: 1.7rem; }
  h3 { color: #444; margin-bottom: 14px; }
  input, select { width: 100%; padding: 12px 16px; border: 2px solid #e1e5e9;
    border-radius: 8px; font-size: 1rem; margin-bottom: 14px;
    transition: border 0.2s; outline: none; background: white; }
  input:focus, select:focus { border-color: #CC0000; }
  button, .btn {
    background: #CC0000;
    color: white; border: none; padding: 12px 28px; border-radius: 6px;
    font-size: 1rem; cursor: pointer; text-decoration: none;
    display: inline-block; transition: opacity 0.2s; }
  button:hover, .btn:hover { opacity: 0.85; }
  .btn-green { background: linear-gradient(135deg, #11998e, #38ef7d) !important; }
  .btn-red { background: linear-gradient(135deg, #eb3349, #f45c43) !important; }
  .btn-orange { background: linear-gradient(135deg, #f7971e, #ffd200) !important; color: #333 !important; }
  .btn-gray { background: linear-gradient(135deg, #888, #aaa) !important; }
  .btn-sm { padding: 7px 14px !important; font-size: 0.83rem !important; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th { background: #CC0000; color: white; padding: 12px 15px; text-align: left; }
  td { padding: 11px 15px; border-bottom: 1px solid #f0f2f5; vertical-align: middle; }
  tr:hover td { background: #fff5f5; }
  .badge { padding: 4px 12px; border-radius: 20px; font-size: 0.8rem; font-weight: bold; display:inline-block; }
  .badge-green { background: #d4edda; color: #155724; }
  .badge-red { background: #f8d7da; color: #721c24; }
  .badge-orange { background: #fff3cd; color: #856404; }
  .badge-blue { background: #fde8e8; color: #CC0000; }
  .badge-gray { background: #e2e3e5; color: #383d41; }
  .alert { padding: 14px 18px; border-radius: 8px; margin-bottom: 18px; font-weight: 500; }
  .alert-error { background: #f8d7da; color: #721c24; }
  .alert-success { background: #d4edda; color: #155724; }
  .link { color: #CC0000; text-decoration: none; }
  .text-center { text-align: center; }
  .mt-20 { margin-top: 20px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
  .grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 18px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
  @media(max-width:700px) { .grid-2,.grid-3,.grid-4 { grid-template-columns: 1fr; } }
  .stat-box { border-radius: 10px; padding: 22px; text-align: center; color: white; }
  .stat-box .num { font-size: 2.2rem; font-weight: bold; }
  .stat-box .lbl { font-size: 0.85rem; opacity: 0.88; margin-top: 5px; }
  .s1 { background: #CC0000; }
  .s2 { background: linear-gradient(135deg,#11998e,#38ef7d); }
  .s3 { background: linear-gradient(135deg,#f7971e,#ffd200); }
  .s4 { background: linear-gradient(135deg,#eb3349,#f45c43); }
  .progress-wrap { background: #f0f2f5; border-radius: 10px; height: 10px; overflow: hidden; margin-top: 6px; }
  .progress-bar { height: 100%; border-radius: 10px; transition: width 0.5s; }
  .bar-green { background: linear-gradient(90deg,#11998e,#38ef7d); }
  .bar-orange { background: linear-gradient(90deg,#f7971e,#ffd200); }
  .bar-red { background: linear-gradient(90deg,#eb3349,#f45c43); }
  .devam-kart { border-radius: 10px; padding: 18px; margin-bottom: 12px;
    border-left: 5px solid #CC0000; background: #fff5f5; }
  .devam-kart.uyari { border-left-color: #f39c12; background: #fffdf0; }
  .devam-kart.tehlike { border-left-color: #e74c3c; background: #fff5f5; }
  .canli-badge { display:inline-flex;align-items:center;gap:6px;background:#d4edda;
    color:#155724;padding:5px 14px;border-radius:20px;font-size:0.85rem;font-weight:bold; }
  .canli-nokta { width:8px;height:8px;background:#28a745;border-radius:50%;animation:pulse 1.2s infinite; }
  @keyframes pulse { 0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(1.4)} }
  .ogrenci-item { display:flex;align-items:center;gap:12px;padding:12px 15px;
    border-radius:10px;margin-bottom:8px;animation:slideIn 0.4s ease;
    background:#fff5f5;border-left:4px solid #CC0000; }
  @keyframes slideIn { from{opacity:0;transform:translateX(-20px)} to{opacity:1;transform:translateX(0)} }
  .avatar { width:40px;height:40px;border-radius:50%;
    background:#CC0000;color:white;
    display:flex;align-items:center;justify-content:center;font-weight:bold;flex-shrink:0; }
  .avatar-lg { width:80px;height:80px;border-radius:50%;font-size:2rem;
    background:#CC0000;color:white;
    display:flex;align-items:center;justify-content:center;font-weight:bold;margin:0 auto 15px; }
  .ogrenci-bilgi { flex:1; }
  .ogrenci-bilgi strong { display:block;color:#333; }
  .ogrenci-bilgi span { font-size:0.82rem;color:#888; }
  .saat-badge { background:#CC0000;color:white;padding:3px 10px;border-radius:12px;font-size:0.78rem; }
  .chart-container { position:relative; height:260px; }
  .modal-overlay { display:none;position:fixed;top:0;left:0;width:100%;height:100%;
    background:rgba(0,0,0,0.5);z-index:1000;align-items:center;justify-content:center; }
  .modal-overlay.aktif { display:flex; }
  .modal { background:white;border-radius:12px;padding:30px;width:90%;max-width:500px;
    box-shadow:0 10px 40px rgba(0,0,0,0.2); }
  .modal h3 { margin-bottom:20px;color:#333; }
  .profil-header { display:flex;align-items:center;gap:20px;margin-bottom:25px;
    padding-bottom:20px;border-bottom:2px solid #f0f2f5; }
  .profil-info h2 { color:#333;margin-bottom:5px; }
  .profil-info p { color:#888;font-size:0.9rem; }
  .lang-switch { display:inline-flex; align-items:center; gap:4px; margin-left:10px; background:rgba(255,255,255,0.12); padding:4px 8px; border-radius:4px; font-size:0.78rem; }
  .lang-switch a { color:rgba(255,255,255,0.75); text-decoration:none; padding:2px 6px; border-radius:3px; margin:0; background:transparent; }
  .lang-switch a.active { background:rgba(255,255,255,0.3); color:white; font-weight:bold; }
  .lang-switch .lang-sep { opacity:0.5; color:white; font-size:0.75rem; }
  .lang-switch-landing { display:inline-flex; align-items:center; gap:6px; margin-left:12px; }
  .lang-switch-landing a { color:#666; text-decoration:none; padding:4px 10px; border-radius:4px; font-size:0.82rem; border:1px solid #ddd; }
  .lang-switch-landing a.active { background:#CC0000; color:white; border-color:#CC0000; font-weight:bold; }
</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js"></script>
<script>
document.addEventListener('DOMContentLoaded', function() {
  if (document.querySelector('.lang-switch, .lang-switch-landing')) return;
  const nav = document.querySelector('.navbar');
  if (!nav) return;
  const target = nav.querySelector('div') || nav;
  const ret = encodeURIComponent(window.location.pathname + window.location.search);
  const lang = (document.documentElement.lang || 'tr').toLowerCase();
  const box = document.createElement('span');
  box.className = 'lang-switch';
  box.innerHTML = '<a href="/dil/tr?return=' + ret + '" class="' + (lang === 'tr' ? 'active' : '') + '">TR</a><span class="lang-sep">|</span><a href="/dil/en?return=' + ret + '" class="' + (lang === 'en' ? 'active' : '') + '">EN</a>';
  target.appendChild(box);
});
</script>
`;

function navLang(req) { return langSwitcher(req); }
function alerts(req) { return queryAlerts(req); }
function teacherNav(req) {
  return `<div>
    <a href="/sistem-durum">${req.t('nav.system')}</a>
    <a href="/ogretmen-profil">${req.t('nav.profile_short')}</a>
    <a href="/coklu-qr">${req.t('nav.multi_qr')}</a>
    <a href="/itiraz-yonetim">${req.t('nav.appeals')}</a>
    <a href="/sistem-log">${req.t('nav.logs')}</a>
    <a href="/ogrenci-yonetim">${req.t('nav.students')}</a>
    <a href="/duyuru-yonetim">${req.t('nav.announcements')}</a>
    <a href="/cikis">${req.t('nav.logout')}</a>
    ${navLang(req)}
  </div>`;
}
function navBack(req, url, label) {
  return `<div><a href="${url}">${label}</a>${navLang(req)}</div>`;
}
function navLangLanding(req) {
  const ret = encodeURIComponent(req.originalUrl || "/");
  const cur = req.lang || getLang(req);
  return `<div class="lang-switch-landing">
    <a href="/dil/tr?return=${ret}" class="${cur === "tr" ? "active" : ""}" title="${t("tr", "lang.tr")}">TR</a>
    <a href="/dil/en?return=${ret}" class="${cur === "en" ? "active" : ""}" title="${t("en", "lang.en")}">EN</a>
  </div>`;
}

// ==========================================
// SOCKET.IO
// ==========================================
io.on("connection", (socket) => {
  socket.on("ogretmen-katil", (dersId) => socket.join(`ders-${dersId}`));
});

app.get("/dil/:lang", (req, res) => {
  const lang = req.params.lang === "en" ? "en" : "tr";
  req.session.lang = lang;
  const back = (req.query.return && String(req.query.return).startsWith("/")) ? req.query.return : "/anasayfa";
  res.redirect(back);
});

app.get("/", (req, res) => res.redirect("/anasayfa"));

// ==========================================
// ÖĞRENCİ KAYIT / GİRİŞ
// ==========================================
app.get("/kayit", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.register.student_title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/giris">${req.t('nav.login')}</a>${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>${req.t('page.register.student_title')}</h1>
  ${alerts(req)}
  <form action="/kayit" method="POST" autocomplete="off">
    <input name="isim" placeholder="${req.t('common.full_name')}" autocomplete="off" required>
    <input name="ogrenci_no" placeholder="${req.t('common.student_no')}" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="${req.t('common.password_min')}" autocomplete="new-password" required minlength="6">
    <button style="width:100%">${req.t('common.register')}</button>
  </form>
  <p class="text-center mt-20">${req.t('common.have_account')} <a href="/giris" class="link">${req.t('nav.login')}</a></p>
  </div></div></body></html>`);
});

app.post("/kayit", authLimiter, async (req, res) => {
  const { isim, ogrenci_no, sifre } = req.body;
  if (!isim || !ogrenci_no || !sifre) return res.redirect("/kayit?hata=all_fields");
  if (sifre.length < 6) return res.redirect("/kayit?hata=password_min");
  db.query("SELECT id FROM ogrenciler WHERE ogrenci_no=?", [ogrenci_no], async (err, m) => {
    if (m.length > 0) return res.redirect("/kayit?hata=student_no_exists");
    const hash = await bcrypt.hash(sifre, 10);
    db.query("INSERT INTO ogrenciler (isim_soyisim,ogrenci_no,sifre) VALUES(?,?,?)",
      [isim, ogrenci_no, hash], (err) => {
        if (err) return res.redirect("/kayit?hata=register_error");
        res.redirect("/giris?mesaj=register_success");
      });
  });
});

app.get("/giris", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.login.student_title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/admin-giris">${req.t('nav.teacher_login')}</a>${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>${req.t('page.login.student_title')}</h1>
  ${alerts(req)}
  <form action="/giris" method="POST" autocomplete="off">
    <input type="hidden" name="redirect" value="${req.query.redirect || ''}">
    <input name="ogrenci_no" placeholder="${req.t('common.student_no')}" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="${req.t('common.password')}" autocomplete="new-password" required>
    <button style="width:100%">${req.t('nav.login')}</button>
  </form>
  <p class="text-center mt-20">${req.t('common.no_account')} <a href="/kayit" class="link">${req.t('common.register')}</a></p>
  <p class="text-center mt-20"><a href="/ogrenci-sifre-unuttum" class="link">${req.t('common.forgot_password')}</a></p>
  </div></div></body></html>`);
});

app.post("/giris", authLimiter, (req, res) => {
  const { ogrenci_no, sifre } = req.body;
  db.query("SELECT * FROM ogrenciler WHERE ogrenci_no=?", [ogrenci_no], async (err, s) => {
    if (err || s.length === 0) return res.redirect("/giris?hata=login_invalid");
    const ok = await bcrypt.compare(sifre, s[0].sifre);
    if (!ok) return res.redirect("/giris?hata=login_invalid");
    logKaydet('ogrenci', s[0].id, s[0].isim_soyisim, 'Başarılı giriş', req.ip);
    req.session.ogrenci = s[0];
    const hedef = req.body.redirect || "/ogrenci-panel";
    res.redirect(hedef);
  });
});

// ==========================================
// ÖĞRENCİ PROFİL & ŞİFRE DEĞİŞTİR
// ==========================================
app.get("/ogrenci-profil", ogrenciGirisGerekli, (req, res) => {
  const o = req.session.ogrenci;
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.profile.title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/ogrenci-panel">${req.t('nav.back_panel')}</a><a href="/cikis">${req.t('nav.logout')}</a>${navLang(req)}</div></div>
  <div class="container">
    <div class="card" style="max-width:550px;margin:0 auto;">
      <div class="profil-header">
        <div class="avatar-lg">${o.isim_soyisim.charAt(0).toUpperCase()}</div>
        <div class="profil-info">
          <h2>${o.isim_soyisim}</h2>
          <p>${req.t('common.school_no_label')}: ${o.ogrenci_no}</p>
          <span class="badge badge-blue">${req.t('common.student')}</span>
        </div>
      </div>

      ${alerts(req)}

      <h3>${req.t('common.update_profile')}</h3>
      <form action="/ogrenci-profil-guncelle" method="POST">
        <input name="isim" placeholder="${req.t('common.full_name')}" value="${o.isim_soyisim}" required>
        <button type="submit" style="width:100%">${req.t('common.update_info')}</button>
      </form>

      <hr style="margin:25px 0;border:none;border-top:2px solid #f0f2f5">

      <h3>${req.t('common.change_password_title')}</h3>
      <form action="/ogrenci-sifre-degistir" method="POST">
        <input type="password" name="eski_sifre" placeholder="${req.t('common.current_password')}" required>
        <input type="password" name="yeni_sifre" placeholder="${req.t('common.new_password')}" required minlength="6">
        <input type="password" name="yeni_sifre2" placeholder="${req.t('common.new_password_repeat')}" required minlength="6">
        <button type="submit" class="btn-red" style="width:100%">${req.t('common.change_password')}</button>
      </form>
    </div>
  </div></body></html>`);
});

app.post("/ogrenci-profil-guncelle", ogrenciGirisGerekli, (req, res) => {
  const { isim } = req.body;
  if (!isim) return res.redirect("/ogrenci-profil?hata=name_empty");
  db.query("UPDATE ogrenciler SET isim_soyisim=? WHERE id=?", [isim, req.session.ogrenci.id], (err) => {
    if (err) return res.redirect("/ogrenci-profil?hata=update_error");
    req.session.ogrenci.isim_soyisim = isim;
    res.redirect("/ogrenci-profil?mesaj=profile_updated");
  });
});

app.post("/ogrenci-sifre-degistir", ogrenciGirisGerekli, async (req, res) => {
  const { eski_sifre, yeni_sifre, yeni_sifre2 } = req.body;
  if (yeni_sifre !== yeni_sifre2) return res.redirect("/ogrenci-profil?hata=password_mismatch");
  if (yeni_sifre.length < 6) return res.redirect("/ogrenci-profil?hata=password_min");
  db.query("SELECT sifre FROM ogrenciler WHERE id=?", [req.session.ogrenci.id], async (err, s) => {
    const ok = await bcrypt.compare(eski_sifre, s[0].sifre);
    if (!ok) return res.redirect("/ogrenci-profil?hata=old_password_wrong");
    const hash = await bcrypt.hash(yeni_sifre, 10);
    db.query("UPDATE ogrenciler SET sifre=? WHERE id=?", [hash, req.session.ogrenci.id], () => {
      res.redirect("/ogrenci-profil?mesaj=password_changed");
    });
  });
});

// ==========================================
// ÖĞRENCİ PANELİ
// ==========================================
app.get("/ogrenci-panel", ogrenciGirisGerekli, (req, res) => {
  const ogrenciNo = req.session.ogrenci.ogrenci_no;
  db.query(`
    SELECT d.id, d.ders_adi, d.ogretmen_adi, d.toplam_ders_sayisi, COUNT(y.id) as katildi
    FROM dersler d LEFT JOIN yoklama y ON y.ders_id=d.id AND y.ogrenci_no=?
    GROUP BY d.id ORDER BY d.id DESC
  `, [ogrenciNo], (err, dersler) => {
    db.query(`
      SELECT y.tarih, d.ders_adi, d.ogretmen_adi FROM yoklama y
      JOIN dersler d ON y.ders_id=d.id WHERE y.ogrenci_no=? ORDER BY y.tarih DESC LIMIT 20
    `, [ogrenciNo], (err2, gecmis) => {

      let devamKartlari = dersler.map(d => {
        const toplam = d.toplam_ders_sayisi || 14;
        const katildi = d.katildi || 0;
        const yuzde = toplam > 0 ? Math.round((katildi / toplam) * 100) : 0;
        let sinif = 'devam-kart', durum = `<span class="badge badge-green">${req.t('common.good')}</span>`, barClass = 'bar-green';
        if (yuzde < 70 && yuzde >= 50) { sinif += ' uyari'; durum = `<span class="badge badge-orange">${req.t('common.warning')}</span>`; barClass = 'bar-orange'; }
        else if (yuzde < 50) { sinif += ' tehlike'; durum = `<span class="badge badge-red">${req.t('common.danger')}</span>`; barClass = 'bar-red'; }
        return `<div class="${sinif}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong>${d.ders_adi}</strong>${durum}
          </div>
          <div style="display:flex;justify-content:space-between;font-size:0.85rem;color:#666;margin-bottom:6px">
            <span>${req.t('common.attended')}: <strong>${katildi}/${toplam}</strong></span>
            <span>${req.t('common.attendance_pct')}: <strong>${yuzde}%</strong></span>
          </div>
          <div class="progress-wrap"><div class="progress-bar ${barClass}" style="width:${yuzde}%"></div></div>
          ${yuzde < 70 ? `<p style="font-size:0.8rem;color:#856404;margin-top:6px">${req.t('common.attendance_warning', { min: Math.ceil(toplam * 0.7) })}</p>` : ''}
        </div>`;
      }).join('') || `<p style="color:#aaa;text-align:center;padding:20px">${req.t('common.no_course_yet')}</p>`;

      const dersAdlari = dersler.map(d => d.ders_adi);
      const devamYuzdeleri = dersler.map(d => {
        const t = d.toplam_ders_sayisi || 14;
        return t > 0 ? Math.round((d.katildi / t) * 100) : 0;
      });
      const toplamKatilim = dersler.reduce((s, d) => s + (d.katildi || 0), 0);
      const tehlikeDers = dersler.filter(d => { const t = d.toplam_ders_sayisi || 14; return t > 0 && (d.katildi / t) * 100 < 70; }).length;

      let gecmisTablo = gecmis.length === 0
        ? `<tr><td colspan="3" class="text-center" style="color:#999;padding:25px">${req.t('common.no_attendance_yet')}</td></tr>`
        : gecmis.map(d => `<tr><td>${d.ders_adi}</td><td>${d.ogretmen_adi || '-'}</td><td>${new Date(d.tarih).toLocaleString(req.dateLoc())}</td></tr>`).join('');

      res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.student_panel.title')}</title></head><body>
      <div class="navbar">
        <h2>${req.t('app.name')}</h2>
        <div><a href="/ogrenci-profil">${req.t('nav.profile')}</a><a href="/takvim">${req.t('nav.calendar')}</a><a href="/itiraz-gonder">${req.t('nav.appeal')}</a><a href="/duyurular">${req.t('nav.announcements')}</a><a href="/cikis">${req.t('nav.logout')}</a>${navLang(req)}</div>
      </div>
      <div class="container">
        <div class="card">
          <h1>${req.t('common.hello', { name: req.session.ogrenci.isim_soyisim })}</h1>
          <div class="grid-4" style="margin-top:18px">
            <div class="stat-box s1"><div class="num">${dersler.length}</div><div class="lbl">${req.t('common.total_courses')}</div></div>
            <div class="stat-box s2"><div class="num">${toplamKatilim}</div><div class="lbl">${req.t('common.total_participation')}</div></div>
            <div class="stat-box s3"><div class="num">${tehlikeDers}</div><div class="lbl">${req.t('common.risky_course')}</div></div>
            <div class="stat-box s4"><div class="num">${gecmis.length}</div><div class="lbl">${req.t('common.last_record')}</div></div>
          </div>
        </div>
        ${dersler.length > 0 ? `<div class="card"><h3>${req.t('common.attendance_chart_title')}</h3><div class="chart-container"><canvas id="devamGrafik"></canvas></div></div>` : ''}
        <div class="card"><h3>${req.t('common.attendance_tracking')}</h3>${devamKartlari}</div>
        <div class="card">
          <h3>${req.t('common.recent_attendance')}</h3>
          <table><tr><th>${req.t('common.course')}</th><th>${req.t('common.teacher')}</th><th>${req.t('common.date_time')}</th></tr>${gecmisTablo}</table>
        </div>
      </div>
      <script>
        ${dersler.length > 0 ? `new Chart(document.getElementById('devamGrafik'),{type:'bar',data:{labels:${JSON.stringify(dersAdlari)},datasets:[{label:'${req.t('common.attendance_pct_chart')}',data:${JSON.stringify(devamYuzdeleri)},backgroundColor:${JSON.stringify(devamYuzdeleri.map(y => y >= 70 ? 'rgba(17,153,142,0.7)' : y >= 50 ? 'rgba(247,151,30,0.7)' : 'rgba(235,51,73,0.7)'))},borderRadius:8}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{min:0,max:100,ticks:{callback:v=>v+'%'},grid:{color:'#f0f2f5'}},x:{grid:{display:false}}}}});` : ''}
      </script>
      </body></html>`);
    });
  });
});

// ==========================================
// ÖĞRETMEN KAYIT / GİRİŞ
// ==========================================
app.get("/admin-kayit", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.register.teacher_title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/admin-giris">${req.t('nav.login')}</a>${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>${req.t('page.register.teacher_title')}</h1>
  ${alerts(req)}
  <form action="/admin-kayit" method="POST" autocomplete="off">
    <input name="isim" placeholder="${req.t('common.full_name')}" autocomplete="off" required>
    <input name="email" type="email" placeholder="${req.t('common.email')}" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="${req.t('common.password_min')}" autocomplete="new-password" required minlength="6">
    <button style="width:100%">${req.t('common.register')}</button>
  </form>
  <p class="text-center mt-20"><a href="/admin-giris" class="link">${req.t('common.already_have_account')}</a></p>
  </div></div></body></html>`);
});

app.post("/admin-kayit", authLimiter, async (req, res) => {
  const { isim, email, sifre } = req.body;
  if (!isim || !email || !sifre) return res.redirect("/admin-kayit?hata=all_fields");
  if (sifre.length < 6) return res.redirect("/admin-kayit?hata=password_min");
  db.query("SELECT id FROM ogretmenler WHERE email=?", [email], async (err, m) => {
    if (m.length > 0) return res.redirect("/admin-kayit?hata=email_exists");
    const hash = await bcrypt.hash(sifre, 10);
    db.query("INSERT INTO ogretmenler (isim_soyisim,email,sifre) VALUES(?,?,?)", [isim, email, hash], (err) => {
      if (err) return res.redirect("/admin-kayit?hata=register_error");
      res.redirect("/admin-giris?mesaj=register_success");
    });
  });
});

app.get("/admin-giris", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.login.teacher_title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/giris">${req.t('nav.student_login')}</a>${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>${req.t('page.login.teacher_title')}</h1>
  ${alerts(req)}
  <form action="/admin-giris" method="POST" autocomplete="off">
    <input name="email" type="email" placeholder="${req.t('common.email')}" autocomplete="off" required>
    <input type="password" name="sifre" placeholder="${req.t('common.password')}" autocomplete="new-password" required>
    <button style="width:100%">${req.t('nav.login')}</button>
  </form>
  <p class="text-center mt-20"><a href="/admin-kayit" class="link">${req.t('common.create_account')}</a></p>
  <p class="text-center mt-20"><a href="/sifre-unuttum" class="link">${req.t('common.forgot_password')}</a></p>
  </div></div></body></html>`);
});

app.post("/admin-giris", authLimiter, (req, res) => {
  const { email, sifre } = req.body;
  db.query("SELECT * FROM ogretmenler WHERE email=?", [email], async (err, s) => {
    if (err || s.length === 0) return res.redirect("/admin-giris?hata=email_login_invalid");
    const ok = await bcrypt.compare(sifre, s[0].sifre);
    if (!ok) return res.redirect("/admin-giris?hata=email_login_invalid");
    logKaydet('ogretmen', s[0].id, s[0].isim_soyisim, 'Başarılı giriş', req.ip);
    req.session.ogretmen = s[0];
    res.redirect("/admin");
  });
});

// ==========================================
// ÖĞRETMEN PROFİL & ŞİFRE DEĞİŞTİR
// ==========================================
app.get("/ogretmen-profil", ogretmenGirisGerekli, (req, res) => {
  const o = req.session.ogretmen;
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.profile.title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/admin">${req.t('nav.back_panel')}</a><a href="/sistem-log">${req.t('nav.logs')}</a><a href="/cikis">${req.t('nav.logout')}</a>${navLang(req)}</div></div>
  <div class="container">
    <div class="card" style="max-width:550px;margin:0 auto;">
      <div class="profil-header">
        <div class="avatar-lg">${o.isim_soyisim.charAt(0).toUpperCase()}</div>
        <div class="profil-info">
          <h2>${o.isim_soyisim}</h2>
          <p>${o.email}</p>
          <span class="badge badge-blue">${req.t('common.teacher_role')}</span>
        </div>
      </div>

      ${alerts(req)}

      <h3>${req.t('common.update_profile')}</h3>
      <form action="/ogretmen-profil-guncelle" method="POST">
        <input name="isim" placeholder="${req.t('common.full_name')}" value="${o.isim_soyisim}" required>
        <input name="email" type="email" placeholder="${req.t('common.email')}" value="${o.email}" required>
        <button type="submit" style="width:100%">${req.t('common.update_info')}</button>
      </form>

      <hr style="margin:25px 0;border:none;border-top:2px solid #f0f2f5">

      <h3>${req.t('common.change_password_title')}</h3>
      <form action="/ogretmen-sifre-degistir" method="POST">
        <input type="password" name="eski_sifre" placeholder="${req.t('common.current_password')}" required>
        <input type="password" name="yeni_sifre" placeholder="${req.t('common.new_password')}" required minlength="6">
        <input type="password" name="yeni_sifre2" placeholder="${req.t('common.new_password_repeat')}" required minlength="6">
        <button type="submit" class="btn-red" style="width:100%">${req.t('common.change_password')}</button>
      </form>
    </div>
  </div></body></html>`);
});

app.post("/ogretmen-profil-guncelle", ogretmenGirisGerekli, (req, res) => {
  const { isim, email } = req.body;
  if (!isim || !email) return res.redirect("/ogretmen-profil?hata=fields_empty");
  db.query("UPDATE ogretmenler SET isim_soyisim=?,email=? WHERE id=?",
    [isim, email, req.session.ogretmen.id], (err) => {
      if (err) return res.redirect("/ogretmen-profil?hata=update_error");
      req.session.ogretmen.isim_soyisim = isim;
      req.session.ogretmen.email = email;
      res.redirect("/ogretmen-profil?mesaj=profile_updated");
    });
});

app.post("/ogretmen-sifre-degistir", ogretmenGirisGerekli, async (req, res) => {
  const { eski_sifre, yeni_sifre, yeni_sifre2 } = req.body;
  if (yeni_sifre !== yeni_sifre2) return res.redirect("/ogretmen-profil?hata=password_mismatch");
  if (yeni_sifre.length < 6) return res.redirect("/ogretmen-profil?hata=password_min");
  db.query("SELECT sifre FROM ogretmenler WHERE id=?", [req.session.ogretmen.id], async (err, s) => {
    const ok = await bcrypt.compare(eski_sifre, s[0].sifre);
    if (!ok) return res.redirect("/ogretmen-profil?hata=old_password_wrong");
    const hash = await bcrypt.hash(yeni_sifre, 10);
    db.query("UPDATE ogretmenler SET sifre=? WHERE id=?", [hash, req.session.ogretmen.id], () => {
      res.redirect("/ogretmen-profil?mesaj=password_changed");
    });
  });
});

// ==========================================
// ADMIN PANELİ
// ==========================================
app.get("/admin", ogretmenGirisGerekli, (req, res) => {
  const ogretmenAdi = req.session.ogretmen.isim_soyisim;
  db.query(`
    SELECT d.*, COUNT(DISTINCT y.ogrenci_no) as katilan_sayisi
    FROM dersler d LEFT JOIN yoklama y ON y.ders_id=d.id
    WHERE d.ogretmen_adi=? GROUP BY d.id ORDER BY d.id DESC
  `, [ogretmenAdi], (err, dersler) => {
    db.query(`
      SELECT DATE(tarih) as gun, COUNT(*) as sayi
      FROM yoklama y JOIN dersler d ON y.ders_id=d.id
      WHERE d.ogretmen_adi=? AND tarih >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY DATE(tarih) ORDER BY gun
    `, [ogretmenAdi], (err2, haftalik) => {
      const toplamKatilim = dersler.reduce((s, d) => s + (d.katilan_sayisi || 0), 0);
      const gunler = haftalik.map(h => new Date(h.gun).toLocaleDateString(req.dateLoc(), { weekday: 'short', day: 'numeric' }));
      const sayilar = haftalik.map(h => h.sayi);

      let dersListesi = dersler.length === 0
        ? `<tr><td colspan="5" class="text-center" style="color:#999;padding:25px">${req.t('common.no_courses_yet')}</td></tr>`
        : dersler.map(d => `<tr>
            <td><strong>${d.ders_adi}</strong></td>
            <td><span class="badge badge-blue">${d.toplam_ders_sayisi || 14} ${req.t('common.weeks')}</span></td>
            <td><span class="badge badge-green">${d.katilan_sayisi} ${req.t('common.attendance_label')}</span></td>
            <td style="white-space:nowrap">
            <a href="/get-qr/${d.id}" class="btn btn-sm" style="margin-right:2px;padding:5px 8px;font-size:0.75rem">${req.t('common.qr')}</a>
            <a href="/ders-detay/${d.id}" class="btn btn-sm" style="margin-right:2px;padding:5px 8px;font-size:0.75rem;background:linear-gradient(135deg,#4facfe,#00f2fe)">${req.t('common.detail')}</a>
            <a href="/ders-ogrenciler/${d.id}" class="btn btn-sm" style="margin-right:2px;padding:5px 8px;font-size:0.75rem;background:linear-gradient(135deg,#a18cd1,#fbc2eb)">${req.t('common.students_label')}</a>
            <a href="/devamsizlik/${d.id}" class="btn btn-orange btn-sm" style="margin-right:2px;padding:5px 8px;font-size:0.75rem">${req.t('nav.attendance')}</a>
            <a href="/manuel-yoklama/${d.id}" class="btn btn-orange btn-sm" style="margin-right:2px;padding:5px 8px;font-size:0.75rem">${req.t('common.manual')}</a>
            <a href="/ders-duzenle/${d.id}" class="btn btn-gray btn-sm" style="margin-right:2px;padding:5px 8px;font-size:0.75rem">${req.t('common.edit')}</a>
            <a href="/ders-sil/${d.id}" class="btn btn-red btn-sm" style="padding:5px 8px;font-size:0.75rem" onclick="return confirm('${req.t('common.confirm_delete_course')}')">${req.t('common.delete')}</a>
           </td>
          </tr>`).join('');

      res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.admin.title')}</title></head><body>
      <div class="navbar">
        <h2>${req.t('common.admin_panel_title')}</h2>
        <div>
          <a href="/sistem-durum">${req.t('nav.system')}</a>
          <a href="/ogretmen-profil">${req.t('nav.profile_short')}</a><a href="/coklu-qr">${req.t('nav.multi_qr')}</a><a href="/itiraz-yonetim">${req.t('nav.appeals')}</a><a href="/sistem-log">${req.t('nav.logs')}</a><a href="/ogrenci-yonetim">${req.t('nav.students')}</a><a href="/duyuru-yonetim">${req.t('nav.announcements')}</a><a href="/cikis">${req.t('nav.logout')}</a>${navLang(req)}
        </div>
      </div>
      <div class="container">
        ${alerts(req)}
        <div class="card">
          <h1>${req.t('common.welcome_teacher', { name: ogretmenAdi })}</h1>
          <div class="grid-3" style="margin-top:18px">
            <div class="stat-box s1"><div class="num">${dersler.length}</div><div class="lbl">${req.t('common.total_courses')}</div></div>
            <div class="stat-box s2"><div class="num">${toplamKatilim}</div><div class="lbl">${req.t('common.total_attendance_admin')}</div></div>
            <div class="stat-box s3"><div class="num">${haftalik.reduce((s, h) => s + h.sayi, 0)}</div><div class="lbl">${req.t('common.this_week')}</div></div>
          </div>
        </div>
        <div class="card">
          <h3>${req.t('common.system_status')}</h3>
          <p style="color:#666;font-size:0.9rem;line-height:1.5;margin-bottom:10px">
            ${req.t('common.system_status_card_desc')}
          </p>
          <a class="btn btn-sm" href="/sistem-durum">${req.t('common.system_status_screen')}</a>
        </div>
        ${haftalik.length > 0 ? `<div class="card"><h3>${req.t('common.last_7_days_chart')}</h3><div class="chart-container"><canvas id="haftalikGrafik"></canvas></div></div>` : ''}
        <div class="card">
          <h3>${req.t('common.add_new_course')}</h3>
          <form action="/ders-ekle" method="POST">
            <div style="display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:10px;align-items:end">
              <input name="ders_adi" placeholder="${req.t('common.course_name')}" required style="margin:0">
              <input name="lat" placeholder="${req.t('common.latitude')}" required style="margin:0">
              <input name="lng" placeholder="${req.t('common.longitude')}" required style="margin:0">
              <input name="toplam_ders" placeholder="${req.t('common.week')} (14)" type="number" min="1" style="margin:0" value="14">
            </div>
            <input name="baslangic_saati" type="time" placeholder="${req.t('common.start_time')}" style="margin:0">
<input name="bitis_saati" type="time" placeholder="${req.t('common.end_time')}" style="margin:0">
            <button type="submit" style="margin-top:12px">${req.t('common.add_course')}</button>
          </form>
          <p style="color:#aaa;font-size:0.82rem;margin-top:8px">${req.t('common.maps_tip')}</p>
        </div>
        <div class="card">
          <h3>${req.t('common.my_courses')}</h3>
          <table><tr><th>${req.t('common.course_name')}</th><th>${req.t('common.course_duration')}</th><th>${req.t('common.attendance_col')}</th><th>${req.t('common.actions')}</th></tr>${dersListesi}</table>
        </div>
      </div>
      <script>
        ${haftalik.length > 0 ? `new Chart(document.getElementById('haftalikGrafik'),{type:'line',data:{labels:${JSON.stringify(gunler)},datasets:[{label:'${req.t('common.attendance_chart')}',data:${JSON.stringify(sayilar)},borderColor:'#667eea',backgroundColor:'rgba(102,126,234,0.1)',borderWidth:3,pointRadius:6,pointBackgroundColor:'#667eea',fill:true,tension:0.4}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,grid:{color:'#f0f2f5'}},x:{grid:{display:false}}}}});` : ''}
      </script>
      </body></html>`);
    });
  });
});

app.post("/ders-ekle", ogretmenGirisGerekli, (req, res) => {
  const { ders_adi, lat, lng, toplam_ders, baslangic_saati, bitis_saati } = req.body;
  if (!ders_adi || !lat || !lng) return res.redirect("/admin");
  db.query(
    "INSERT INTO dersler (ders_adi, ogretmen_adi, lat, lng, toplam_ders_sayisi, baslangic_saati, bitis_saati) VALUES(?,?,?,?,?,?,?)",
    [ders_adi, req.session.ogretmen.isim_soyisim, lat, lng, toplam_ders || 14, baslangic_saati || null, bitis_saati || null],
    () => res.redirect("/admin")
  );
});

// ==========================================
// SİSTEM DURUMU
// ==========================================
app.get("/sistem-durum", ogretmenGirisGerekli, (req, res) => {
  const baslangic = Date.now();
  db.query("SELECT 1 as ok", (err) => {
    const dbOk = !err;
    const mailOk = !!(MAIL_ADRES && MAIL_SIFRE);
    const sure = Date.now() - baslangic;

    const satir = (ad, deger, ok, aciklama = "") => `
      <tr>
        <td><strong>${ad}</strong></td>
        <td style="word-break:break-word">${deger}</td>
        <td>${ok ? `<span class="badge badge-green">${req.t('common.ok_status')}</span>` : `<span class="badge badge-red">${req.t('common.missing')}</span>`}</td>
        <td style="color:#888">${aciklama}</td>
      </tr>
    `;

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.system_status.title')}</title></head><body>
      <div class="navbar">
        <h2>${req.t('app.name')}</h2>
        ${navBack(req, '/admin', req.t('nav.back_admin_short'))}
      </div>
      <div class="container">
        <div class="card">
          <h1>${req.t('page.system_status.title')}</h1>
          <p style="color:#666;margin-bottom:18px">${req.t('common.system_status_desc')}</p>
          <div class="grid-3">
            <div class="stat-box s1"><div class="num">${process.uptime().toFixed(0)}s</div><div class="lbl">${req.t('common.uptime')}</div></div>
            <div class="stat-box s2"><div class="num">${dbOk ? "OK" : req.t('common.error_status')}</div><div class="lbl">MySQL</div></div>
            <div class="stat-box s3"><div class="num">${QR_TTL_SECONDS}s</div><div class="lbl">${req.t('common.qr_duration_label')}</div></div>
          </div>
        </div>

        <div class="card">
          <h3>${req.t('common.checks')}</h3>
          <table>
            <tr><th>${req.t('common.check')}</th><th>${req.t('common.value')}</th><th>${req.t('common.status')}</th><th>${req.t('common.note')}</th></tr>
            ${satir(req.t('common.mysql_connection'), dbOk ? req.t('common.connected') : (err && err.message ? err.message : req.t('common.could_not_connect')), dbOk, `Ping: ${sure}ms`)}
            ${satir(req.t('common.qr_public_url'), BASE_URL, true, req.t('common.qr_public_url_note'))}
            ${satir(req.t('common.qr_duration'), QR_TTL_SECONDS, true, req.t('common.qr_duration_note'))}
            ${satir(req.t('common.mail_settings'), mailOk ? MAIL_ADRES : req.t('common.mail_missing'), mailOk, req.t('common.mail_settings_note'))}
            ${satir("Node.js", process.version, true)}
            ${satir(req.t('common.environment'), process.env.NODE_ENV || "development", true)}
          </table>
          <p style="color:#aaa;font-size:0.82rem;margin-top:10px">${req.t('common.mail_note')}</p>
        </div>
      </div>
    </body></html>`);
  });
});

// ==========================================
// DERS DÜZENLE & SİL
// ==========================================
app.get("/ders-duzenle/:id", ogretmenGirisGerekli, (req, res) => {
  db.query("SELECT * FROM dersler WHERE id=? AND ogretmen_adi=?",
    [req.params.id, req.session.ogretmen.isim_soyisim], (err, dersler) => {
      if (!dersler[0]) return res.redirect("/admin");
      const d = dersler[0];
      res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.edit_course.title')}</title></head><body>
      <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/admin', req.t('nav.back_admin'))}</div>
      <div class="container"><div class="card" style="max-width:550px;margin:0 auto;">
        <h1>${req.t('common.edit_course')}</h1>
        ${alerts(req)}
        <form action="/ders-duzenle/${d.id}" method="POST">
          <label style="color:#555;font-size:0.9rem;margin-bottom:5px;display:block">${req.t('common.course_name')}</label>
          <input name="ders_adi" value="${d.ders_adi}" required>
          <label style="color:#555;font-size:0.9rem;margin-bottom:5px;display:block">${req.t('common.latitude_label')}</label>
          <input name="lat" value="${d.lat}" required>
          <label style="color:#555;font-size:0.9rem;margin-bottom:5px;display:block">${req.t('common.longitude_label')}</label>
          <input name="lng" value="${d.lng}" required>
          <label style="color:#555;font-size:0.9rem;margin-bottom:5px;display:block">${req.t('common.total_weeks')}</label>
          <input name="toplam_ders" type="number" value="${d.toplam_ders_sayisi || 14}" min="1" required>
          <label style="color:#555;font-size:0.9rem;margin-bottom:5px;display:block">${req.t('common.start_time')}</label>
<input name="baslangic_saati" type="time" value="${d.baslangic_saati || ''}">
<label style="color:#555;font-size:0.9rem;margin-bottom:5px;display:block">${req.t('common.end_time')}</label>
<input name="bitis_saati" type="time" value="${d.bitis_saati || ''}">
          <button type="submit" style="width:100%;margin-top:5px">${req.t('common.save_changes')}</button>
        </form>
        <a href="/admin" class="btn btn-gray" style="width:100%;text-align:center;margin-top:10px">${req.t('common.cancel')}</a>
      </div></div></body></html>`);
    });
});

app.post("/ders-duzenle/:id", ogretmenGirisGerekli, (req, res) => {
  const { ders_adi, lat, lng, toplam_ders, baslangic_saati, bitis_saati } = req.body;
  db.query(
    "UPDATE dersler SET ders_adi=?, lat=?, lng=?, toplam_ders_sayisi=?, baslangic_saati=?, bitis_saati=? WHERE id=? AND ogretmen_adi=?",
    [ders_adi, lat, lng, toplam_ders || 14, baslangic_saati || null, bitis_saati || null, req.params.id, req.session.ogretmen.isim_soyisim],
    () => res.redirect("/admin?mesaj=course_updated")
  );
});

app.get("/ders-sil/:id", ogretmenGirisGerekli, (req, res) => {
  db.query("SELECT id FROM dersler WHERE id=? AND ogretmen_adi=?",
    [req.params.id, req.session.ogretmen.isim_soyisim], (err, d) => {
      if (!d[0]) return res.redirect("/admin");
      // Önce yoklama kayıtlarını sil, sonra dersi sil
      db.query("DELETE FROM yoklama WHERE ders_id=?", [req.params.id], () => {
        db.query("DELETE FROM dersler WHERE id=?", [req.params.id], () => {
          res.redirect("/admin?mesaj=course_deleted");
        });
      });
    });
});

// ==========================================
// ÖĞRENCİ YÖNETİMİ (ÖĞRETMEN)
// ==========================================
app.get("/ogrenci-yonetim", ogretmenGirisGerekli, (req, res) => {
  db.query(`
    SELECT o.*, COUNT(y.id) as toplam_yoklama
    FROM ogrenciler o LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no
    GROUP BY o.id ORDER BY o.isim_soyisim
  `, (err, ogrenciler) => {
    let satirlar = ogrenciler.length === 0
      ? `<tr><td colspan="5" class="text-center" style="color:#999;padding:25px">${req.t('common.no_students_yet')}</td></tr>`
      : ogrenciler.map((o, i) => `<tr>
          <td>${i + 1}</td>
          <td>
            <div style="display:flex;align-items:center;gap:10px">
              <div class="avatar" style="width:35px;height:35px;font-size:0.9rem">${o.isim_soyisim.charAt(0).toUpperCase()}</div>
              <strong>${o.isim_soyisim}</strong>
            </div>
          </td>
          <td>${o.ogrenci_no}</td>
          <td><span class="badge badge-green">${req.t('common.attendance_count_badge', { count: o.toplam_yoklama })}</span></td>
          <td>
            <a href="/ogrenci-detay/${o.ogrenci_no}" class="btn btn-sm" style="margin-right:4px">${req.t('common.view_detail')}</a>
            <a href="/ogrenci-sil/${o.id}" class="btn btn-red btn-sm" onclick="return confirm('${req.t('common.confirm_delete_student')}')">${req.t('common.delete')}</a>
          </td>
        </tr>`).join('');

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.student_mgmt.title')}</title></head><body>
    <div class="navbar">
      <h2>${req.t('app.name')}</h2>
      ${navBack(req, '/admin', req.t('nav.back_admin'))}
    </div>
    <div class="container">
      ${alerts(req)}
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
          <h1 style="margin:0">${req.t('common.student_management')}</h1>
          <span class="badge badge-blue" style="font-size:1rem;padding:8px 18px">${req.t('common.student_count_label', { count: ogrenciler.length })}</span><a href="/ogrenci-import" class="btn btn-green btn-sm">${req.t('common.bulk_add')}</a>
        </div>
        <input type="text" id="aramaInput" placeholder="${req.t('common.search_student')}" onkeyup="ara()" style="margin-bottom:15px">
        <table id="ogrenciTablosu">
          <tr><th>#</th><th>${req.t('common.full_name')}</th><th>${req.t('common.school_no_label')}</th><th>${req.t('common.attendance_col')}</th><th>${req.t('common.actions')}</th></tr>
          ${satirlar}
        </table>
      </div>
    </div>
    <script>
      function ara() {
        const q = document.getElementById('aramaInput').value.toLowerCase();
        document.querySelectorAll('#ogrenciTablosu tr:not(:first-child)').forEach(row => {
          row.style.display = row.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
      }
    </script>
    </body></html>`);
  });
});

app.get("/ogrenci-detay/:ogrenciNo", ogretmenGirisGerekli, (req, res) => {
  const ogrenciNo = req.params.ogrenciNo;
  db.query("SELECT * FROM ogrenciler WHERE ogrenci_no=?", [ogrenciNo], (err, ogrenciler) => {
    if (!ogrenciler[0]) return res.redirect("/ogrenci-yonetim");
    const ogrenci = ogrenciler[0];
    db.query(`
      SELECT y.tarih, d.ders_adi FROM yoklama y
      JOIN dersler d ON y.ders_id=d.id
      WHERE y.ogrenci_no=? ORDER BY y.tarih DESC
    `, [ogrenciNo], (err, yoklamalar) => {
      let satirlar = yoklamalar.length === 0
        ? `<tr><td colspan="2" class="text-center" style="color:#999;padding:25px">${req.t('common.no_attendance_record')}</td></tr>`
        : yoklamalar.map((y, i) => `<tr><td>${y.ders_adi}</td><td>${new Date(y.tarih).toLocaleString(req.dateLoc())}</td></tr>`).join('');

      res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.student_detail.title')}</title></head><body>
      <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/ogrenci-yonetim', req.t('nav.back_students'))}</div>
      <div class="container">
        <div class="card" style="max-width:600px;margin:0 auto;">
          <div class="profil-header">
            <div class="avatar-lg">${ogrenci.isim_soyisim.charAt(0).toUpperCase()}</div>
            <div class="profil-info">
              <h2>${ogrenci.isim_soyisim}</h2>
              <p>${req.t('common.school_no_label')}: <strong>${ogrenci.ogrenci_no}</strong></p>
              <span class="badge badge-green">${req.t('common.total_attendance_count', { count: yoklamalar.length })}</span>
            </div>
          </div>
          <h3>${req.t('common.attendance_history')}</h3>
          <table><tr><th>${req.t('common.course')}</th><th>${req.t('common.date_time')}</th></tr>${satirlar}</table>
        </div>
      </div></body></html>`);
    });
  });
});

app.get("/ogrenci-sil/:id", ogretmenGirisGerekli, (req, res) => {
  db.query("SELECT ogrenci_no FROM ogrenciler WHERE id=?", [req.params.id], (err, s) => {
    if (!s[0]) return res.redirect("/ogrenci-yonetim");
    db.query("DELETE FROM yoklama WHERE ogrenci_no=?", [s[0].ogrenci_no], () => {
      db.query("DELETE FROM ogrenciler WHERE id=?", [req.params.id], () => {
        res.redirect("/ogrenci-yonetim?mesaj=student_deleted");
      });
    });
  });
});

// ==========================================
// DEVAMSIZLIK DETAY
// ==========================================
app.get("/devamsizlik/:dersId", ogretmenGirisGerekli, (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0];
    const toplamPlanlanan = ders.toplam_ders_sayisi || 14;
    // İşlenen ders sayısı = o derse kaç farklı günde yoklama alındı
    db.query("SELECT COUNT(DISTINCT DATE(tarih)) as islenen FROM yoklama WHERE ders_id=?", [dersId], (err, islenenSonuc) => {
      const islenen = islenenSonuc[0].islenen || 0;
      // Hesaplamada işlenen ders sayısını kullan, 0 ise risk gösterme
      const hesaplamaBaz = islenen > 0 ? islenen : null;
      db.query(`
        SELECT o.isim_soyisim, o.ogrenci_no, COUNT(y.id) as katildi, ? as toplam
        FROM ogrenciler o LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no AND y.ders_id=?
        GROUP BY o.ogrenci_no ORDER BY katildi DESC
      `, [toplamPlanlanan, dersId], (err, ogrenciler) => {
        let satirlar = ogrenciler.map((o, i) => {
          const yuzde = hesaplamaBaz ? Math.round((o.katildi / hesaplamaBaz) * 100) : 100;
          const barClass = yuzde >= 70 ? 'bar-green' : yuzde >= 50 ? 'bar-orange' : 'bar-red';
          const badge = yuzde >= 70 ? `<span class="badge badge-green">${req.t('common.pass')}</span>` : yuzde >= 50 ? `<span class="badge badge-orange">${req.t('common.warning')}</span>` : `<span class="badge badge-red">${req.t('common.absent')}</span>`;
          return `<tr>
          <td>${i + 1}</td><td>${o.isim_soyisim}</td><td>${o.ogrenci_no}</td>
          <td>${o.katildi}/${islenen || 0} <span style="color:#aaa;font-size:0.75rem">${req.t('common.plan_prefix', { total: toplamPlanlanan })}</span></td>
          <td style="min-width:140px">
            <div style="display:flex;align-items:center;gap:8px">
              <div class="progress-wrap" style="flex:1"><div class="progress-bar ${barClass}" style="width:${yuzde}%"></div></div>
              <span style="font-size:0.85rem;font-weight:bold;min-width:35px">${yuzde}%</span>
            </div>
          </td>
          <td>${badge}</td></tr>`;
        }).join('');
        const tehlike = hesaplamaBaz ? ogrenciler.filter(o => (o.katildi / hesaplamaBaz) * 100 < 70).length : 0;
        const iyi = ogrenciler.length - tehlike;
        res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.attendance.title')}</title></head><body>
      <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/admin">${req.t('nav.back_admin_short')}</a><a href="/rapor/${dersId}">${req.t('nav.report')}</a>${navLang(req)}</div></div>
      <div class="container">
        ${alerts(req)}
        <div class="card">
          <h1>${ders.ders_adi} — ${req.t('common.attendance_tracking_title')}</h1>
          <div class="grid-4" style="margin-top:18px">
            <div class="stat-box s1"><div class="num">${ogrenciler.length}</div><div class="lbl">${req.t('common.total_students')}</div></div>
            <div class="stat-box s2"><div class="num">${iyi}</div><div class="lbl">${req.t('common.sufficient_attendance')}</div></div>
            <div class="stat-box s4"><div class="num">${tehlike}</div><div class="lbl">${req.t('common.attendance_risk')}</div></div>
            <div class="stat-box" style="background:#555"><div class="num">${islenen}/${toplamPlanlanan}</div><div class="lbl">${req.t('common.processed_planned')}</div></div>
          </div>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
            <h3 style="margin:0">${req.t('common.student_attendance_status')}</h3>
            <div>
              <a href="/rapor-excel/${dersId}" class="btn btn-green btn-sm" style="margin-right:6px">${req.t('common.excel')}</a>
              <a href="/rapor-pdf/${dersId}" class="btn btn-red btn-sm" style="margin-right:6px">${req.t('common.pdf')}</a>
              <a href="/devamsizlik-bildirim/${dersId}" class="btn btn-sm" style="background:linear-gradient(135deg,#f7971e,#ffd200);color:#333" onclick="return confirm('${req.t('common.confirm_send_mail')}')">${req.t('common.send_mail')}</a>
            </div>
          </div>
          <table><tr><th>#</th><th>${req.t('common.full_name')}</th><th>${req.t('common.school_no_label')}</th><th>${req.t('common.participation')}</th><th>${req.t('common.percent')}</th><th>${req.t('common.status')}</th></tr>${satirlar}</table>
        </div>
      </div></body></html>`);
      });
    });
  });
});

// ==========================================
// QR KOD EKRANI
// ==========================================
app.get("/get-qr/:dersId", ogretmenGirisGerekli, async (req, res) => {
  const dersId = req.params.dersId;
  const token = crypto.randomBytes(16).toString('hex');
  const expiry = new Date(Date.now() + QR_TTL_MS);
  db.query("UPDATE dersler SET aktif_token=?,token_expiry=? WHERE id=?", [token, expiry, dersId], () => {
    db.query("SELECT * FROM dersler WHERE id=?", [dersId], async (err, sonuc) => {
      if (err || !sonuc[0]) return res.redirect("/admin");
      const ders = sonuc[0];
      const qrLink = `${BASE_URL}/yoklama-ekrani?dersId=${dersId}&token=${token}`;
      const qrResmi = await qrcode.toDataURL(qrLink, { width: 400, margin: 4, errorCorrectionLevel: 'M' });
      db.query(`
        SELECT y.ogrenci_no, o.isim_soyisim, y.tarih, y.foto
        FROM yoklama y LEFT JOIN ogrenciler o ON o.ogrenci_no=y.ogrenci_no
        WHERE y.ders_id=? ORDER BY y.tarih DESC
      `, [dersId], (err, mevcutlar) => {
        res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.qr.title')} - ${ders.ders_adi}</title>
        <script src="/socket.io/socket.io.js"></script></head><body>
        <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/admin', req.t('nav.back_admin'))}</div>
        <div class="container">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:25px">
            <div class="card text-center">
              <h1 style="font-size:1.4rem">📷 ${ders.ders_adi}</h1>
              <img src="${qrResmi}" style="border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.1);margin:15px 0">
              <p style="color:#666">${req.t('common.remaining_label')}: <strong id="sure" style="color:#667eea;font-size:1.3rem">${QR_TTL_SECONDS}</strong>s</p>
              <div style="background:#f0f2f5;border-radius:10px;height:7px;margin-top:8px;overflow:hidden">
                <div id="progress" style="height:100%;width:100%;background:linear-gradient(135deg,#667eea,#764ba2);transition:width 1s linear;border-radius:10px"></div>
              </div>
            </div>
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
                <h3 style="margin:0">${req.t('common.attendance_participants')}</h3>
                <div style="display:flex;gap:8px;align-items:center">
                  <span class="canli-badge"><span class="canli-nokta"></span>${req.t('common.live')}</span>
                  <span id="sayac" style="background:#667eea;color:white;padding:4px 12px;border-radius:12px;font-size:0.85rem;font-weight:bold">0</span>
                </div>
              </div>
              <div id="liste"><div id="bos" style="color:#aaa;text-align:center;padding:30px">${req.t('common.no_one_yet')}</div></div>
            </div>
          </div>
        </div>
        <script>
          const UNKNOWN=${JSON.stringify(req.t('common.unknown'))};
          const NO_PREFIX=${JSON.stringify(req.t('common.no_prefix'))};
          const DATE_LOC=${JSON.stringify(req.dateLoc())};
          let sure=${QR_TTL_SECONDS};
          setInterval(()=>{sure--;document.getElementById('sure').textContent=sure;document.getElementById('progress').style.width=(sure/${QR_TTL_SECONDS}*100)+'%';if(sure<=0)location.reload();},1000);
          const socket=io();
          socket.emit('ogretmen-katil',${dersId});
          ${JSON.stringify(mevcutlar)}.forEach(o=>ekle(o.isim_soyisim,o.ogrenci_no,new Date(o.tarih),o.foto));
          socket.on('yeni-yoklama',d=>ekle(d.isim,d.ogrenciNo,new Date(d.tarih),d.foto));
          function ekle(isim,no,tarih,foto){
            const bos=document.getElementById('bos');if(bos)bos.remove();
            const s=document.getElementById('sayac');s.textContent=parseInt(s.textContent)+1;
            const saat=tarih.toLocaleTimeString(DATE_LOC,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
            const div=document.createElement('div');div.className='ogrenci-item';
            const avatarHtml=foto
              ? \`<img src="\${foto}" style="width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid #CC0000;cursor:pointer;flex-shrink:0" onclick="document.getElementById('cl-mf').src=this.src;document.getElementById('cl-fm').style.display='flex'">\`
              : \`<div class="avatar">\${isim?isim[0].toUpperCase():'?'}</div>\`;
            div.innerHTML=\`\${avatarHtml}<div class="ogrenci-bilgi"><strong>\${isim||UNKNOWN}</strong><span>\${NO_PREFIX} \${no}</span></div><span class="saat-badge">\${saat}</span>\`;
            document.getElementById('liste').prepend(div);
          }
        </script>
        <!-- Foto Modal -->
        <div id="cl-fm" onclick="this.style.display='none'" style="display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.88);z-index:9999;align-items:center;justify-content:center;cursor:pointer">
          <img id="cl-mf" src="" style="max-width:80vw;max-height:80vh;border-radius:16px;border:4px solid #CC0000">
        </div>
        </body></html>`);
      });
    });
  });
});

// ==========================================
// YOKLAMA EKRANI & KAYDET
// ==========================================
app.get("/yoklama-ekrani", ogrenciGirisGerekli, (req, res) => {
  const { dersId, token } = req.query;
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.attendance_screen.title')}</title></head><body>
  <div class="navbar">
    <div class="navbar-brand"><div class="logo-circle">◑</div><div class="brand-text"><span>${req.t('app.university')}</span><span>${req.t('app.subtitle')}</span></div></div>
    <div><a href="/ogrenci-panel">${req.t('nav.my_panel')}</a>${navLang(req)}</div>
  </div>
  <div class="container"><div class="card text-center" style="max-width:500px;margin:0 auto;">
    <h1>${req.t('common.identity_verification')}</h1>
    <p style="color:#666;margin-bottom:15px">${req.t('common.camera_location_verify')}</p>
    <video id="video" autoplay playsinline style="width:100%;border-radius:10px;border:3px solid #CC0000;margin-bottom:10px;display:none"></video>
    <canvas id="canvas" style="display:none"></canvas>
    <div id="foto-onizleme" style="display:none;margin-bottom:12px">
      <img id="foto-img" style="width:120px;height:120px;border-radius:50%;object-fit:cover;border:3px solid #CC0000">
      <p style="color:#27ae60;font-size:0.85rem;margin-top:6px">${req.t('common.photo_ready')}</p>
    </div>
    <div id="durum" style="color:#CC0000;font-size:1rem;margin-bottom:15px;font-weight:500">${req.t('common.camera_opening')}</div>
    <form id="form" action="/yoklama-kaydet" method="POST" style="display:none">
      <input type="hidden" name="dersId" value="${dersId}">
      <input type="hidden" name="token" value="${token}">
      <input type="hidden" name="userLat" id="la">
      <input type="hidden" name="userLng" id="ln">
      <input type="hidden" name="foto" id="foto">
      <button type="submit" style="width:100%;padding:15px;font-size:1.1rem;background:#27ae60;color:white;border:none;border-radius:8px;cursor:pointer">${req.t('common.join_attendance')}</button>
    </form>
    <div id="hata" style="display:none" class="alert alert-error"></div>
  </div></div>
  <script>
    const MSG = {
      gettingLocation: ${JSON.stringify(req.t('common.getting_location'))},
      takingPhoto: ${JSON.stringify(req.t('common.taking_photo'))},
      ready: ${JSON.stringify(req.t('common.ready_press_button'))},
      locationDenied: ${JSON.stringify(req.t('common.location_denied'))},
      cameraDenied: ${JSON.stringify(req.t('common.camera_denied'))}
    };
    async function baslat() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        const video = document.getElementById('video');
        video.srcObject = stream;
        video.style.display = 'block';
        document.getElementById('durum').textContent = MSG.gettingLocation;
        video.onloadedmetadata = () => {
          navigator.geolocation.getCurrentPosition(pos => {
            document.getElementById('la').value = pos.coords.latitude;
            document.getElementById('ln').value = pos.coords.longitude;
            document.getElementById('durum').textContent = MSG.takingPhoto;
            setTimeout(() => {
              const canvas = document.getElementById('canvas');
              canvas.width = video.videoWidth || 320;
              canvas.height = video.videoHeight || 240;
              canvas.getContext('2d').drawImage(video, 0, 0);
              const fotoData = canvas.toDataURL('image/jpeg', 0.5);
              document.getElementById('foto').value = fotoData;
              document.getElementById('foto-img').src = fotoData;
              stream.getTracks().forEach(t => t.stop());
              video.style.display = 'none';
              document.getElementById('foto-onizleme').style.display = 'block';
              document.getElementById('durum').textContent = MSG.ready;
              document.getElementById('form').style.display = 'block';
            }, 1500);
          }, () => {
            document.getElementById('durum').textContent = '';
            const h = document.getElementById('hata');
            h.style.display = 'block';
            h.textContent = MSG.locationDenied;
          }, { enableHighAccuracy: true, timeout: 10000 });
        };
      } catch(e) {
        document.getElementById('durum').textContent = '';
        const h = document.getElementById('hata');
        h.style.display = 'block';
        h.textContent = MSG.cameraDenied;
      }
    }
    baslat();
  </script></body></html>`);
});

app.post("/yoklama-kaydet", ogrenciGirisGerekli, (req, res) => {
  const { dersId, userLat, userLng, token } = req.body;
  const ogrenci = req.session.ogrenci;

  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.send(req.t('common.course_not_found'));
    const ders = dersler[0];

    // Token kontrolü
    if (ders.aktif_token !== token)
      return res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
        <div class="container"><div class="card text-center">
          <div style="font-size:3rem;margin-bottom:15px">⏰</div>
          <h1 style="color:#e74c3c">${req.t('common.qr_expired')}</h1>
          <p style="color:#666;margin:15px 0">${req.t('common.scan_new_qr')}</p>
          <a href="/ogrenci-panel" class="btn">${req.t('common.back_to_panel')}</a>
        </div></div></body></html>`);

    // Expiry kontrolü
    if (ders.token_expiry && new Date() > new Date(ders.token_expiry))
      return res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
        <div class="container"><div class="card text-center">
          <div style="font-size:3rem;margin-bottom:15px">⏰</div>
          <h1 style="color:#e74c3c">${req.t('common.qr_expired')}</h1>
          <p style="color:#666;margin:15px 0">${req.t('common.qr_time_passed', { seconds: QR_TTL_SECONDS })}</p>
          <a href="/ogrenci-panel" class="btn">${req.t('common.back_to_panel')}</a>
        </div></div></body></html>`);

    // ✅ YENİ: Saat sınırı kontrolü
    if (ders.baslangic_saati && ders.bitis_saati) {
      const simdi = new Date();
      const simdikiSaat = simdi.getHours() * 60 + simdi.getMinutes();

      const [basH, basM] = ders.baslangic_saati.split(':').map(Number);
      const [bitH, bitM] = ders.bitis_saati.split(':').map(Number);
      const baslangicDakika = basH * 60 + basM;
      const bitisDakika = bitH * 60 + bitM;

      if (simdikiSaat < baslangicDakika || simdikiSaat > bitisDakika) {
        return res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
          <div class="container"><div class="card text-center">
            <div style="font-size:3rem;margin-bottom:15px">🕐</div>
            <h1 style="color:#e74c3c">${req.t('common.outside_class_hours')}</h1>
            <p style="color:#666;margin:15px 0">
              ${req.t('common.class_hours_active', { start: ders.baslangic_saati, end: ders.bitis_saati })}
            </p>
            <p style="color:#aaa;font-size:0.9rem">${req.t('common.current_time')}: ${simdi.toLocaleTimeString(req.dateLoc(), { hour: '2-digit', minute: '2-digit' })}</p>
            <a href="/ogrenci-panel" class="btn">${req.t('common.back_to_panel')}</a>
          </div></div></body></html>`);
      }
    }

    // Konum kontrolü
    const mesafe = getDistance(parseFloat(userLat), parseFloat(userLng), ders.lat, ders.lng);
    if (mesafe > 200)
      return res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
        <div class="container"><div class="card text-center">
          <div style="font-size:3rem;margin-bottom:15px">📍</div>
          <h1 style="color:#e74c3c">${req.t('common.location_error')}</h1>
          <p style="color:#666;margin:15px 0">${req.t('common.too_far_from_class', { distance: Math.round(mesafe) })}</p>
          <a href="/ogrenci-panel" class="btn">${req.t('common.back_to_panel')}</a>
        </div></div></body></html>`);

    // Foto ve IP kaydet
    const foto = req.body.foto || null;
    db.query("INSERT INTO yoklama (ders_id, ogrenci_no, foto, kayit_ip) VALUES(?,?,?,?)",
      [dersId, ogrenci.ogrenci_no, foto, req.ip], (err) => {
        if (err && err.code === 'ER_DUP_ENTRY')
          return res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
          <div class="container"><div class="card text-center">
            <div style="font-size:3rem;margin-bottom:15px">⚠️</div>
            <h1 style="color:#f39c12">${req.t('common.already_registered')}</h1>
            <p style="color:#666;margin:15px 0">${req.t('common.attendance_already_taken')}</p>
            <a href="/ogrenci-panel" class="btn">${req.t('common.back_to_panel')}</a>
          </div></div></body></html>`);
        if (err) return res.send(req.t('common.db_error') + ": " + err.message);
        logKaydet('ogrenci', ogrenci.id, ogrenci.isim_soyisim, `Yoklamaya katıldı: ${ders.ders_adi}`, req.ip);
        io.to(`ders-${dersId}`).emit('yeni-yoklama', {
          isim: ogrenci.isim_soyisim, ogrenciNo: ogrenci.ogrenci_no,
          dersId: dersId, tarih: new Date().toISOString(), foto: !!foto
        });
        res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
        <div class="container"><div class="card text-center">
          <div style="font-size:4rem;margin-bottom:15px">✅</div>
          <h1 style="color:#27ae60">${req.t('common.attendance_saved')}</h1>
          ${foto ? '<img src="' + foto + '" style="width:80px;height:80px;border-radius:50%;object-fit:cover;border:3px solid #CC0000;margin:10px auto;display:block">' : ''}
          <p style="color:#666;margin:12px 0">
            <strong>${ogrenci.isim_soyisim}</strong> — <strong>${ders.ders_adi}</strong>
          </p>
          <p style="color:#999;font-size:0.9rem">${new Date().toLocaleString(req.dateLoc())}</p>
          ${foto ? '<p style="color:#27ae60;font-size:0.82rem">' + req.t('common.photo_saved') + '</p>' : ''}
          <a href="/ogrenci-panel" class="btn" style="margin-top:15px">${req.t('common.back_to_panel')}</a>
        </div></div></body></html>`);
      });
  });
});

// ==========================================
// RAPOR
// ==========================================
app.get("/rapor/:dersId", ogretmenGirisGerekli, (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0];
    db.query(`
      SELECT y.ogrenci_no, o.isim_soyisim, y.tarih, y.foto, y.kayit_ip
      FROM yoklama y LEFT JOIN ogrenciler o ON o.ogrenci_no=y.ogrenci_no
      WHERE y.ders_id=? ORDER BY y.tarih DESC
    `, [dersId], (err, sonuclar) => {
      const saatDagilimi = Array(24).fill(0);
      sonuclar.forEach(s => { saatDagilimi[new Date(s.tarih).getHours()]++; });
      const fotoVarSayisi = sonuclar.filter(s => s.foto).length;
      let satirlar = sonuclar.length === 0
        ? `<tr><td colspan="5" class="text-center" style="color:#999;padding:25px">${req.t('common.no_records')}</td></tr>`
        : sonuclar.map((s, i) => {
          const fotoTd = s.foto
            ? `<td><img src="${s.foto}" onclick="document.getElementById('mf').src=this.src;document.getElementById('fm').style.display='flex'"
                  style="width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid #CC0000;cursor:pointer" title="${req.t('common.enlarge_photo')}"></td>`
            : `<td style="color:#ccc;font-size:0.8rem;text-align:center">—</td>`;
          return `<tr><td>${i + 1}</td><td>${s.isim_soyisim || req.t('common.unknown')}</td><td>${s.ogrenci_no}</td><td>${new Date(s.tarih).toLocaleString(req.dateLoc())}</td>${fotoTd}</tr>`;
        }).join('');
      res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.report.title')}</title></head><body>
      <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/admin">${req.t('nav.back_admin_short')}</a><a href="/devamsizlik/${dersId}">${req.t('nav.attendance')}</a>${navLang(req)}</div></div>
      <div class="container">
        <div class="card">
          <h1>${ders.ders_adi} — ${req.t('common.attendance_report')}</h1>
          <div class="grid-2" style="margin-top:18px">
            <div class="stat-box s1"><div class="num">${sonuclar.length}</div><div class="lbl">${req.t('common.total_participants')}</div></div>
            <div class="stat-box s2"><div class="num">${new Date().toLocaleDateString(req.dateLoc())}</div><div class="lbl">${req.t('common.date')}</div></div>
          </div>
        </div>
        ${sonuclar.length > 0 ? `<div class="card"><h3>${req.t('common.hourly_distribution')}</h3><div class="chart-container"><canvas id="saatGrafik"></canvas></div></div>` : ''}
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
            <h3 style="margin:0">${req.t('common.attendance_participants')}</h3>
            <div>
              <a href="/rapor-excel/${dersId}" class="btn btn-green btn-sm" style="margin-right:6px">${req.t('common.download_excel')}</a>
              <a href="/rapor-pdf/${dersId}" class="btn btn-red btn-sm">${req.t('common.download_pdf')}</a>
            </div>
          </div>
          <div style="margin-bottom:10px;font-size:0.85rem;color:#666">
            ${req.t('common.photo_record')}: <strong>${req.t('common.photo_students', { with_photo: fotoVarSayisi, total: sonuclar.length })}</strong>
          </div>
          <table><tr><th>#</th><th>${req.t('common.full_name')}</th><th>${req.t('common.school_no_label')}</th><th>${req.t('report.join_time')}</th><th>${req.t('common.photo')}</th></tr>${satirlar}</table>
        </div>
      </div>

      <!-- Fotoğraf Modal -->
      <div id="fm" onclick="this.style.display='none'" style="display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.88);z-index:9999;align-items:center;justify-content:center;cursor:pointer;flex-direction:column">
        <div style="text-align:center">
          <img id="mf" src="" style="max-width:85vw;max-height:75vh;border-radius:12px;border:4px solid #CC0000">
          <p style="color:white;margin-top:12px;font-size:0.9rem">${req.t('common.close_click')}</p>
        </div>
      </div>

      <script>
        const sd = ${JSON.stringify(saatDagilimi)};
        if(document.getElementById('saatGrafik')) {
          new Chart(document.getElementById('saatGrafik'),{type:'bar',data:{labels:Array.from({length:24},(_,i)=>i+':00'),datasets:[{label:'${req.t('common.participation')}',data:sd,backgroundColor:'rgba(204,0,0,0.7)',borderRadius:6}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,grid:{color:'#f0f2f5'}},x:{grid:{display:false}}}}});
        }
      </script>
      </body></html>`);
    });
  });
});

// ==========================================
// EXCEL & PDF
// ==========================================
app.get("/rapor-excel/:dersId", ogretmenGirisGerekli, async (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], async (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0]; const toplam = ders.toplam_ders_sayisi || 14;
    db.query(`SELECT o.isim_soyisim, o.ogrenci_no, COUNT(y.id) as katildi FROM ogrenciler o LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no AND y.ders_id=? GROUP BY o.ogrenci_no ORDER BY o.isim_soyisim`, [dersId], async (err, ogrenciler) => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(req.t('page.report.title'));
      sheet.mergeCells('A1:F1'); sheet.getCell('A1').value = `${ders.ders_adi} - ${req.t('report.title_suffix')}`;
      sheet.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF667EEA' } };
      sheet.getCell('A1').alignment = { horizontal: 'center' }; sheet.getRow(1).height = 30;
      sheet.mergeCells('A2:F2'); sheet.getCell('A2').value = req.t('report.date_line', { date: new Date().toLocaleDateString(req.dateLoc()), total: toplam });
      sheet.getCell('A2').font = { italic: true, color: { argb: 'FF666666' } }; sheet.getCell('A2').alignment = { horizontal: 'center' };
      sheet.addRow([]);
      const header = sheet.addRow(['#', req.t('common.full_name'), req.t('common.school_no_label'), req.t('report.participation_col', { total: toplam }), req.t('report.attendance_pct_col'), req.t('report.status_col')]);
      header.eachCell(cell => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF764BA2' } }; cell.alignment = { horizontal: 'center' }; });
      sheet.columns = [{ width: 5 }, { width: 25 }, { width: 14 }, { width: 18 }, { width: 12 }, { width: 14 }];
      ogrenciler.forEach((o, i) => {
        const yuzde = Math.round((o.katildi / toplam) * 100);
        const durum = yuzde >= 70 ? `${req.t('report.pass_short')} ✅` : yuzde >= 50 ? `${req.t('report.warning_short')} ⚠️` : `${req.t('report.absent_short')} 🚨`;
        const row = sheet.addRow([i + 1, o.isim_soyisim, o.ogrenci_no, o.katildi, `%${yuzde}`, durum]);
        const renk = yuzde >= 70 ? 'FFD4EDDA' : yuzde >= 50 ? 'FFFFF3CD' : 'FFF8D7DA';
        row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: renk } }; cell.alignment = { horizontal: 'center' }; });
        row.getCell(2).alignment = { horizontal: 'left' };
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${ders.ders_adi}-rapor.xlsx"`);
      await workbook.xlsx.write(res); res.end();
    });
  });
});

app.get("/rapor-pdf/:dersId", ogretmenGirisGerekli, (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0]; const toplam = ders.toplam_ders_sayisi || 14;
    db.query(`SELECT o.isim_soyisim, o.ogrenci_no, COUNT(y.id) as katildi FROM ogrenciler o LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no AND y.ders_id=? GROUP BY o.ogrenci_no ORDER BY o.isim_soyisim`, [dersId], (err, ogrenciler) => {
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${ders.ders_adi}-rapor.pdf"`);
      doc.pipe(res);
      doc.rect(50, 50, 495, 60).fill('#667eea');
      doc.fillColor('white').fontSize(18).font('Helvetica-Bold').text(ders.ders_adi + ' - ' + req.t('report.title_suffix'), 60, 65, { width: 475, align: 'center' });
      doc.fontSize(10).font('Helvetica').text(req.t('report.date_line', { date: new Date().toLocaleDateString(req.dateLoc()), total: toplam }), 60, 88, { width: 475, align: 'center' });
      const iyi = ogrenciler.filter(o => (o.katildi / toplam) * 100 >= 70).length;
      const riskli = ogrenciler.length - iyi;
      doc.rect(50, 125, 150, 50).fill('#d4edda'); doc.fillColor('#155724').fontSize(20).font('Helvetica-Bold').text(ogrenciler.length.toString(), 50, 133, { width: 150, align: 'center' }); doc.fontSize(9).font('Helvetica').text(req.t('report.total_students_pdf'), 50, 155, { width: 150, align: 'center' });
      doc.rect(210, 125, 150, 50).fill('#d4edda'); doc.fillColor('#155724').fontSize(20).font('Helvetica-Bold').text(iyi.toString(), 210, 133, { width: 150, align: 'center' }); doc.fontSize(9).font('Helvetica').text(req.t('common.sufficient_attendance'), 210, 155, { width: 150, align: 'center' });
      doc.rect(370, 125, 175, 50).fill('#f8d7da'); doc.fillColor('#721c24').fontSize(20).font('Helvetica-Bold').text(riskli.toString(), 370, 133, { width: 175, align: 'center' }); doc.fontSize(9).font('Helvetica').text(req.t('common.attendance_risk'), 370, 155, { width: 175, align: 'center' });
      let y = 195;
      doc.rect(50, y, 495, 22).fill('#764ba2'); doc.fillColor('white').fontSize(9).font('Helvetica-Bold');
      doc.text('#', 55, y + 6, { width: 25 }); doc.text(req.t('common.full_name'), 80, y + 6, { width: 160 }); doc.text(req.t('common.school_no_label'), 240, y + 6, { width: 80 }); doc.text(req.t('report.participation_col', { total: toplam }), 320, y + 6, { width: 80 }); doc.text(req.t('common.percent'), 400, y + 6, { width: 60 }); doc.text(req.t('report.status_col'), 460, y + 6, { width: 80 });
      y += 22;
      ogrenciler.forEach((o, i) => {
        const yuzde = Math.round((o.katildi / toplam) * 100);
        const durum = yuzde >= 70 ? req.t('report.pass_short') : yuzde >= 50 ? req.t('report.warning_short') : req.t('report.absent_short');
        const bg = yuzde >= 70 ? '#f0fff4' : yuzde >= 50 ? '#fffdf0' : '#fff5f5';
        const txt = yuzde >= 70 ? '#155724' : yuzde >= 50 ? '#856404' : '#721c24';
        if (y > 750) { doc.addPage(); y = 50; }
        doc.rect(50, y, 495, 20).fill(bg);
        doc.fillColor('#333').fontSize(8).font('Helvetica');
        doc.text((i + 1).toString(), 55, y + 5, { width: 25 }); doc.text(o.isim_soyisim || '-', 80, y + 5, { width: 155 }); doc.text(o.ogrenci_no || '-', 240, y + 5, { width: 75 }); doc.text(o.katildi.toString(), 320, y + 5, { width: 75 });
        doc.fillColor(txt).font('Helvetica-Bold').text('%' + yuzde, 400, y + 5, { width: 55 }); doc.text(durum, 460, y + 5, { width: 80 });
        y += 20;
      });
      doc.fillColor('#aaa').fontSize(8).font('Helvetica').text(req.t('report.generated_by'), 50, y + 20, { align: 'center', width: 495 });
      doc.end();
    });
  });
});
// ==========================================
// MANUEL YOKLAMA
// ==========================================
app.get("/manuel-yoklama/:dersId", ogretmenGirisGerekli, (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0];
    db.query("SELECT * FROM ogrenciler ORDER BY isim_soyisim", (err, ogrenciler) => {
      db.query("SELECT ogrenci_no FROM yoklama WHERE ders_id=?", [dersId], (err, mevcutlar) => {
        const mevcutNolar = mevcutlar.map(m => m.ogrenci_no);
        let satirlar = ogrenciler.map(o => {
          const katildi = mevcutNolar.includes(o.ogrenci_no);
          return `<tr>
            <td>
              <div style="display:flex;align-items:center;gap:10px">
                <div class="avatar" style="width:35px;height:35px;font-size:0.9rem">${o.isim_soyisim.charAt(0).toUpperCase()}</div>
                <strong>${o.isim_soyisim}</strong>
              </div>
            </td>
            <td>${o.ogrenci_no}</td>
            <td>${katildi
              ? `<span class="badge badge-green">${req.t('common.attended_badge')}</span>`
              : `<a href="/manuel-yoklama-ekle/${dersId}/${o.ogrenci_no}" class="btn btn-green btn-sm"
                   onclick="return confirm('${req.t('common.confirm_add_attendance', { name: o.isim_soyisim })}')">${req.t('common.add_plus')}</a>`
            }</td>
            <td>${katildi
              ? `<a href="/manuel-yoklama-sil/${dersId}/${o.ogrenci_no}" class="btn btn-red btn-sm"
                   onclick="return confirm('${req.t('common.confirm_delete_attendance')}')">🗑️ ${req.t('common.delete')}</a>`
              : '-'
            }</td>
          </tr>`;
        }).join('');

        res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.manual_attendance.title')}</title></head><body>
        <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/admin', req.t('nav.back_admin'))}</div>
        <div class="container">
          ${alerts(req)}
          <div class="card">
            <h1>${req.t('common.manual_attendance')} — ${ders.ders_adi}</h1>
            <p style="color:#666;margin-bottom:20px">${req.t('common.manual_attendance_desc')}</p>
            <input type="text" id="ara" placeholder="${req.t('common.search_student')}" onkeyup="araFunc()"
              style="margin-bottom:15px">
            <table id="tablo">
              <tr><th>${req.t('common.full_name')}</th><th>${req.t('common.school_no_label')}</th><th>${req.t('common.status')}</th><th>${req.t('common.action_col')}</th></tr>
              ${satirlar}
            </table>
          </div>
        </div>
        <script>
          function araFunc() {
            const q = document.getElementById('ara').value.toLowerCase();
            document.querySelectorAll('#tablo tr:not(:first-child)').forEach(r => {
              r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
            });
          }
        </script>
        </body></html>`);
      });
    });
  });
});

app.get("/manuel-yoklama-ekle/:dersId/:ogrenciNo", ogretmenGirisGerekli, (req, res) => {
  const { dersId, ogrenciNo } = req.params;
  db.query("INSERT IGNORE INTO yoklama (ders_id, ogrenci_no) VALUES(?,?)", [dersId, ogrenciNo], () => {
    res.redirect(`/manuel-yoklama/${dersId}?mesaj=manual_added`);
  });
});

app.get("/manuel-yoklama-sil/:dersId/:ogrenciNo", ogretmenGirisGerekli, (req, res) => {
  const { dersId, ogrenciNo } = req.params;
  db.query("DELETE FROM yoklama WHERE ders_id=? AND ogrenci_no=?", [dersId, ogrenciNo], () => {
    res.redirect(`/manuel-yoklama/${dersId}?mesaj=manual_removed`);
  });
});

// ==========================================
// YOKLAMA TAKVİMİ
// ==========================================
app.get("/takvim", ogrenciGirisGerekli, (req, res) => {
  const ogrenciNo = req.session.ogrenci.ogrenci_no;
  db.query(`
    SELECT y.tarih, d.ders_adi FROM yoklama y
    JOIN dersler d ON y.ders_id=d.id
    WHERE y.ogrenci_no=? ORDER BY y.tarih DESC
  `, [ogrenciNo], (err, yoklamalar) => {
    const gunler = {};
    yoklamalar.forEach(y => {
      const tarih = new Date(y.tarih).toISOString().split('T')[0];
      if (!gunler[tarih]) gunler[tarih] = [];
      gunler[tarih].push(y.ders_adi);
    });

    const bugun = new Date();
    const yil = parseInt(req.query.yil) || bugun.getFullYear();
    const ay = parseInt(req.query.ay) || bugun.getMonth() + 1;
    const ayBaslangic = new Date(yil, ay - 1, 1);
    const ayBitis = new Date(yil, ay, 0);
    const ilkGun = ayBaslangic.getDay() === 0 ? 6 : ayBaslangic.getDay() - 1;
    const toplamGun = ayBitis.getDate();
    const ayAdi = monthName(req.lang, ay - 1);
    const oncekiAy = ay === 1 ? '?yil=' + (yil - 1) + '&ay=12' : '?yil=' + yil + '&ay=' + (ay - 1);
    const sonrakiAy = ay === 12 ? '?yil=' + (yil + 1) + '&ay=1' : '?yil=' + yil + '&ay=' + (ay + 1);
    const weekdayHeaders = [0, 1, 2, 3, 4, 5, 6].map(i => weekDayName(req.lang, i));

    let hucreler = '';
    for (let i = 0; i < ilkGun; i++) hucreler += '<div></div>';
    for (let g = 1; g <= toplamGun; g++) {
      const tarihStr = yil + '-' + String(ay).padStart(2, '0') + '-' + String(g).padStart(2, '0');
      const dersler = gunler[tarihStr];
      const bugunMu = tarihStr === bugun.toISOString().split('T')[0];
      const katildiMi = !!dersler;
      const bg = bugunMu ? '#667eea' : katildiMi ? '#28a745' : '#f0f2f5';
      const color = (bugunMu || katildiMi) ? 'white' : '#555';
      const title = dersler ? dersler.join(', ') : '';
      hucreler += '<div title="' + title + '" style="background:' + bg + ';color:' + color + ';border-radius:10px;padding:8px 4px;text-align:center;font-weight:' + (bugunMu || katildiMi ? 'bold' : 'normal') + ';font-size:0.9rem;min-height:42px;display:flex;flex-direction:column;align-items:center;justify-content:center;' + (katildiMi ? 'box-shadow:0 2px 8px rgba(40,167,69,0.3)' : '') + '">' + g + (katildiMi ? '<div style="font-size:0.55rem;margin-top:2px;opacity:0.9">' + dersler.length + ' ' + req.t('common.courses_count') + '</div>' : '') + '</div>';
    }

    const toplamKatilim = yoklamalar.length;
    const buAyKatilim = yoklamalar.filter(y => {
      const td = new Date(y.tarih);
      return td.getFullYear() === yil && td.getMonth() + 1 === ay;
    }).length;

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.calendar.title')}</title></head><body>
      <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/ogrenci-panel">${req.t('nav.back_panel')}</a><a href="/cikis">${req.t('nav.logout')}</a>${navLang(req)}</div></div>
      <div class="container">
      <div class="grid-2" style="margin-bottom:22px">
      <div class="stat-box s1" style="border-radius:14px;padding:22px;text-align:center;color:white"><div class="num">${toplamKatilim}</div><div class="lbl">${req.t('common.total_attendance')}</div></div>
      <div class="stat-box s2" style="border-radius:14px;padding:22px;text-align:center;color:white"><div class="num">${buAyKatilim}</div><div class="lbl">${req.t('common.this_month')}</div></div>
      </div>
      <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
      <a href="${oncekiAy}" class="btn btn-gray btn-sm">${req.t('common.previous')}</a>
      <h2 style="color:#333;margin:0">${ayAdi} ${yil}</h2>
      <a href="${sonrakiAy}" class="btn btn-gray btn-sm">${req.t('common.next')}</a>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:8px">
      ${weekdayHeaders.map(g => `<div style="text-align:center;font-size:0.78rem;font-weight:bold;color:#888;padding:4px">${g}</div>`).join('')}
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${hucreler}</div>
      <div style="display:flex;gap:16px;margin-top:16px;font-size:0.82rem;color:#666">
      <span><span style="display:inline-block;width:14px;height:14px;background:#28a745;border-radius:4px;margin-right:4px"></span>${req.t('common.attendance_taken')}</span>
      <span><span style="display:inline-block;width:14px;height:14px;background:#667eea;border-radius:4px;margin-right:4px"></span>${req.t('common.today')}</span>
      <span><span style="display:inline-block;width:14px;height:14px;background:#f0f2f5;border-radius:4px;margin-right:4px"></span>${req.t('common.not_attended')}</span>
      </div></div></div></body></html>`);
  });
});
// ==========================================
// ÖĞRENCİ TOPLU IMPORT
// ==========================================
const multer = require('multer');
const upload = multer({ dest: 'uploads/' });

app.get("/ogrenci-import", ogretmenGirisGerekli, (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.bulk_import.title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/ogrenci-yonetim', req.t('nav.back_students'))}</div>
  <div class="container"><div class="card" style="max-width:600px;margin:0 auto;">
    <h1>${req.t('common.bulk_student_add')}</h1>
    ${alerts(req)}
    <p style="color:#666;margin-bottom:20px">${req.t('common.bulk_import_desc')}</p>
    <div style="background:#f8f9ff;border:2px dashed #667eea;border-radius:12px;padding:25px;text-align:center;margin-bottom:20px">
      <div style="font-size:2.5rem;margin-bottom:10px">📊</div>
      <p style="color:#667eea;font-weight:bold;margin-bottom:5px">${req.t('common.select_excel')}</p>
      <p style="color:#aaa;font-size:0.85rem">${req.t('common.excel_format')}</p>
    </div>
    <form action="/ogrenci-import" method="POST" enctype="multipart/form-data">
      <input type="file" name="excel" accept=".xlsx,.xls" required style="margin-bottom:14px">
      <input type="password" name="varsayilan_sifre" placeholder="${req.t('common.default_password')}" required minlength="6">
      <p style="color:#aaa;font-size:0.82rem;margin-top:-10px;margin-bottom:14px">${req.t('common.default_password_warning')}</p>
      <button type="submit" style="width:100%">${req.t('common.import_students')}</button>
    </form>
  </div></div></body></html>`);
});

app.post("/ogrenci-import", ogretmenGirisGerekli, upload.single('excel'), async (req, res) => {
  if (!req.file) return res.redirect("/ogrenci-import?hata=file_not_selected");
  const { varsayilan_sifre } = req.body;
  if (!varsayilan_sifre || varsayilan_sifre.length < 6)
    return res.redirect("/ogrenci-import?hata=password_min");

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(req.file.path);
    const sheet = workbook.worksheets[0];

    let eklendi = 0, atlandi = 0;
    const hash = await bcrypt.hash(varsayilan_sifre, 10);

    const satirlar = [];
    sheet.eachRow((row, rowNum) => {
      if (rowNum === 1) return; // başlık satırını atla
      const isim = row.getCell(1).value?.toString().trim();
      const ogrenciNo = row.getCell(2).value?.toString().trim();
      if (isim && ogrenciNo) satirlar.push({ isim, ogrenciNo });
    });

    for (const s of satirlar) {
      await new Promise(resolve => {
        db.query("SELECT id FROM ogrenciler WHERE ogrenci_no=?", [s.ogrenciNo], (err, mevcut) => {
          if (mevcut.length > 0) { atlandi++; return resolve(); }
          db.query("INSERT INTO ogrenciler (isim_soyisim, ogrenci_no, sifre) VALUES(?,?,?)",
            [s.isim, s.ogrenciNo, hash], () => { eklendi++; resolve(); });
        });
      });
    }

    const fs = require('fs');
    fs.unlinkSync(req.file.path);

    res.redirect(`/ogrenci-import?mesaj=import_result|${eklendi}|${atlandi}`);
  } catch (e) {
    res.redirect("/ogrenci-import?hata=excel_read_error");
  }
});
// ==========================================
// ÇOKLU QR OTURUMU
// ==========================================
app.get("/coklu-qr", ogretmenGirisGerekli, (req, res) => {
  const ogretmenAdi = req.session.ogretmen.isim_soyisim;
  db.query("SELECT * FROM dersler WHERE ogretmen_adi=? ORDER BY id DESC", [ogretmenAdi], (err, dersler) => {

    let checkboxlar = dersler.length === 0
      ? `<p style="color:#aaa;text-align:center;padding:20px">${req.t('common.no_courses_yet')}</p>`
      : dersler.map(d => `
          <label style="display:flex;align-items:center;gap:12px;padding:14px 18px;
            border:2px solid #e1e5e9;border-radius:12px;cursor:pointer;margin-bottom:10px;
            transition:0.2s;user-select:none"
            onmouseover="this.style.borderColor='#667eea';this.style.background='#f8f9ff'"
            onmouseout="this.style.borderColor='#e1e5e9';this.style.background='white'">
            <input type="checkbox" name="dersler" value="${d.id}"
              style="width:20px;height:20px;margin:0;cursor:pointer;accent-color:#667eea">
            <div>
              <strong style="color:#333;font-size:1rem">${d.ders_adi}</strong>
              <div style="font-size:0.82rem;color:#888;margin-top:2px">
                ${req.t('common.weekly_course', { count: d.toplam_ders_sayisi || 14 })}
              </div>
            </div>
          </label>`).join('');

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.multi_qr.title')}</title></head><body>
    <div class="navbar">
      <h2>${req.t('app.name')}</h2>
      ${navBack(req, '/admin', req.t('nav.back_admin'))}
    </div>
    <div class="container">
      <div class="card" style="max-width:600px;margin:0 auto;">
        <h1>${req.t('common.multi_qr_session')}</h1>
        <p style="color:#666;margin-bottom:25px">${req.t('common.multi_qr_desc')}</p>
        <form action="/coklu-qr-goster" method="POST">
          ${checkboxlar}
          ${dersler.length > 0 ? `
          <button type="submit" style="width:100%;margin-top:10px;padding:15px;font-size:1.05rem">
            ${req.t('common.show_selected_qr')}
          </button>` : ''}
        </form>
      </div>
    </div></body></html>`);
  });
});

app.post("/coklu-qr-goster", ogretmenGirisGerekli, async (req, res) => {
  let seciliDersler = req.body.dersler;
  if (!seciliDersler) return res.redirect("/coklu-qr");
  if (!Array.isArray(seciliDersler)) seciliDersler = [seciliDersler];

  const qrKartlari = await Promise.all(seciliDersler.map(async (dersId) => {
    const token = crypto.randomBytes(16).toString('hex');
    const expiry = new Date(Date.now() + QR_TTL_MS);

    await new Promise(r => db.query(
      "UPDATE dersler SET aktif_token=?, token_expiry=? WHERE id=?",
      [token, expiry, dersId], r
    ));

    const ders = await new Promise(r =>
      db.query("SELECT * FROM dersler WHERE id=?", [dersId], (e, s) => r(s[0]))
    );

    const qrLink = `${BASE_URL}/yoklama-ekrani?dersId=${dersId}&token=${token}`;
    const qrResmi = await qrcode.toDataURL(qrLink, { width: 220, margin: 2 });

    return { ders, qrResmi, dersId };
  }));

  const dersIdleri = qrKartlari.map(q => q.dersId);

  const kartHTML = qrKartlari.map(({ ders, qrResmi, dersId }) => `
    <div style="background:white;border-radius:16px;padding:25px;text-align:center;
      box-shadow:0 4px 20px rgba(0,0,0,0.08);">
      <h3 style="color:#333;margin-bottom:12px;font-size:1rem">📚 ${ders.ders_adi}</h3>
      <img src="${qrResmi}" style="border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,0.1);
        margin:8px 0;width:200px">
      <div id="sure-${dersId}" style="font-size:1rem;color:#667eea;font-weight:bold;margin-top:8px">
        ⏱ 60s
      </div>
      <div style="background:#f0f2f5;border-radius:6px;height:6px;margin-top:6px;overflow:hidden">
        <div id="bar-${dersId}" style="height:100%;width:100%;border-radius:6px;
          background:linear-gradient(135deg,#667eea,#764ba2);transition:width 1s linear"></div>
      </div>
      <div style="margin-top:10px">
        <span class="canli-badge"><span class="canli-nokta"></span>${req.t('common.live')}</span>
      </div>
      <div id="sayac-${dersId}" style="margin-top:8px;font-size:0.85rem;color:#888">
        ${req.t('common.students_joined', { count: 0 })}
      </div>
    </div>`).join('');

  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.multi_qr.title')}</title>
  <script src="/socket.io/socket.io.js"></script>
  </head><body>
  <div class="navbar">
    <h2>${req.t('app.name')}</h2>
    <div>
      <a href="/coklu-qr">${req.t('nav.new_selection')}</a>
      <a href="/admin">${req.t('page.admin.title')}</a>
    </div>
  </div>
  <div class="container">
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
        <h1 style="margin:0;font-size:1.5rem">${req.t('common.active_courses', { count: seciliDersler.length })}</h1>
        <span style="color:#aaa;font-size:0.85rem">${req.t('common.qr_refresh_note', { seconds: QR_TTL_SECONDS })}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:20px">
        ${kartHTML}
      </div>
    </div>
  </div>

  <script>
    const JOINED_MSG=${JSON.stringify(req.t('common.students_joined', { count: '__N__' }))};
    let sure = ${QR_TTL_SECONDS};
    const ids = ${JSON.stringify(dersIdleri)};

    setInterval(() => {
      sure--;
      ids.forEach(id => {
        const sureEl = document.getElementById('sure-' + id);
        const barEl = document.getElementById('bar-' + id);
        if (sureEl) sureEl.textContent = '⏱ ' + sure + 's';
        if (barEl) barEl.style.width = (sure / ${QR_TTL_SECONDS} * 100) + '%';
      });
      if (sure <= 0) location.reload();
    }, 1000);

    const socket = io();
    const sayaclar = {};
    ids.forEach(id => {
      sayaclar[id] = 0;
      socket.emit('ogretmen-katil', id);
    });

    socket.on('yeni-yoklama', d => {
      const dersId = d.dersId;
      if (!sayaclar[dersId]) sayaclar[dersId] = 0;
      sayaclar[dersId]++;
      const el = document.getElementById('sayac-' + dersId);
      if (el) el.textContent = JOINED_MSG.replace('__N__', sayaclar[dersId]);
    });
  </script>
  </body></html>`);
});
// ==========================================
// SİSTEM LOGLARI
// ==========================================



app.get("/sistem-log", ogretmenGirisGerekli, (req, res) => {
  const filtre = req.query.filtre || 'hepsi';

  let where = '';
  if (filtre === 'giris') where = "WHERE islem LIKE '%Başarılı giriş%' OR islem = 'Successful login'";
  else if (filtre === 'hata') where = "WHERE islem LIKE '%Başarısız%' OR islem LIKE '%Failed%'";
  else if (filtre === 'yoklama') where = "WHERE islem LIKE '%yoklama%' OR islem LIKE '%Yoklamaya katıldı%' OR islem LIKE '%Joined attendance%' OR islem LIKE '%attendance%'";
  else if (filtre === 'ogretmen') where = "WHERE kullanici_tip = 'ogretmen'";
  else if (filtre === 'ogrenci') where = "WHERE kullanici_tip = 'ogrenci'";

  db.query(`SELECT * FROM sistem_loglari ${where} ORDER BY tarih DESC LIMIT 200`, (err, loglar) => {

    const toplamKayit = loglar.length;
    const basariliGiris = loglar.filter(l => l.islem && (l.islem.includes('Başarılı giriş') || l.islem === 'Successful login')).length;
    const basarisizGiris = loglar.filter(l => l.islem && (l.islem.includes('Başarısız') || l.islem.includes('Failed'))).length;
    const yoklamaKayit = loglar.filter(l => l.islem && (l.islem.toLowerCase().includes('yoklama') || l.islem.includes('Joined attendance') || l.islem.includes('Yoklamaya katıldı'))).length;

    const satirlar = loglar.map(l => {
      let satırRenk = '';
      let islemBadge = '';
      const islemText = translateLog(req.lang, l.islem);

      if (l.islem && (l.islem.includes('Başarılı giriş') || l.islem === 'Successful login')) {
        satırRenk = 'background:#f0fff4';
        islemBadge = `<span style="background:#d4edda;color:#155724;padding:3px 10px;border-radius:12px;font-size:0.78rem;font-weight:bold">✅ ${islemText}</span>`;
      } else if (l.islem && (l.islem.includes('Başarısız') || l.islem.includes('Failed'))) {
        satırRenk = 'background:#fff5f5';
        islemBadge = `<span style="background:#f8d7da;color:#721c24;padding:3px 10px;border-radius:12px;font-size:0.78rem;font-weight:bold">❌ ${islemText}</span>`;
      } else if (l.islem && (l.islem.toLowerCase().includes('yoklama') || l.islem.includes('Joined attendance') || l.islem.includes('Yoklamaya katıldı'))) {
        satırRenk = 'background:#f0f8ff';
        islemBadge = `<span style="background:#cce5ff;color:#004085;padding:3px 10px;border-radius:12px;font-size:0.78rem;font-weight:bold">📋 ${islemText}</span>`;
      } else if (l.islem && (l.islem.includes('silindi') || l.islem.includes('Sil') || l.islem.includes('deleted'))) {
        satırRenk = 'background:#fffdf0';
        islemBadge = `<span style="background:#fff3cd;color:#856404;padding:3px 10px;border-radius:12px;font-size:0.78rem;font-weight:bold">🗑️ ${islemText}</span>`;
      } else {
        islemBadge = `<span style="background:#e2e3e5;color:#383d41;padding:3px 10px;border-radius:12px;font-size:0.78rem">${islemText}</span>`;
      }

      const tipBadge = l.kullanici_tip === 'ogretmen'
        ? `<span style="background:#e2d9f3;color:#6f42c1;padding:3px 10px;border-radius:12px;font-size:0.78rem;font-weight:bold">👨‍🏫 ${req.t('common.teacher_role')}</span>`
        : `<span style="background:#cce5ff;color:#004085;padding:3px 10px;border-radius:12px;font-size:0.78rem;font-weight:bold">🎓 ${req.t('common.student')}</span>`;

      return `<tr style="${satırRenk}">
        <td style="font-size:0.82rem;color:#666">${new Date(l.tarih).toLocaleString(req.dateLoc())}</td>
        <td>${tipBadge}</td>
        <td><strong style="font-size:0.9rem">${l.kullanici_adi || '-'}</strong></td>
        <td>${islemBadge}</td>
        <td style="font-size:0.75rem;color:#aaa">${l.ip_adresi || '-'}</td>
      </tr>`;
    }).join('');

    const filtreBtnStyle = (f) => filtre === f
      ? 'background:linear-gradient(135deg,#667eea,#764ba2);color:white;border:none;padding:8px 18px;border-radius:20px;cursor:pointer;font-size:0.85rem;text-decoration:none;display:inline-block'
      : 'background:#f0f2f5;color:#555;border:none;padding:8px 18px;border-radius:20px;cursor:pointer;font-size:0.85rem;text-decoration:none;display:inline-block';

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.system_log.title')}</title></head><body>
    <div class="navbar">
      <h2>${req.t('app.name')}</h2>
      ${navBack(req, '/admin', req.t('nav.back_admin'))}
    </div>
    <div class="container">
      <div class="card">
        <h1>${req.t('common.system_logs')}</h1>

        <div class="grid-4" style="margin-top:18px;margin-bottom:25px">
          <div class="stat-box s1"><div class="num">${toplamKayit}</div><div class="lbl">${req.t('common.total_records')}</div></div>
          <div class="stat-box s2"><div class="num">${basariliGiris}</div><div class="lbl">${req.t('common.successful_login')}</div></div>
          <div class="stat-box s4"><div class="num">${basarisizGiris}</div><div class="lbl">${req.t('common.failed_login')}</div></div>
          <div class="stat-box s3"><div class="num">${yoklamaKayit}</div><div class="lbl">${req.t('common.attendance_operation')}</div></div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:20px">
          <a href="/sistem-log?filtre=hepsi" style="${filtreBtnStyle('hepsi')}">${req.t('common.all')}</a>
          <a href="/sistem-log?filtre=giris" style="${filtreBtnStyle('giris')}">${req.t('common.logins')}</a>
          <a href="/sistem-log?filtre=hata" style="${filtreBtnStyle('hata')}">${req.t('common.errors')}</a>
          <a href="/sistem-log?filtre=yoklama" style="${filtreBtnStyle('yoklama')}">${req.t('common.attendance_ops')}</a>
          <a href="/sistem-log?filtre=ogretmen" style="${filtreBtnStyle('ogretmen')}">${req.t('common.teachers')}</a>
          <a href="/sistem-log?filtre=ogrenci" style="${filtreBtnStyle('ogrenci')}">${req.t('nav.students')}</a>
        </div>

        <div style="overflow-x:auto">
          <table>
            <tr>
              <th>${req.t('common.date_time')}</th>
              <th>${req.t('common.user_type')}</th>
              <th>${req.t('common.user')}</th>
              <th>${req.t('common.operation')}</th>
              <th>${req.t('common.ip_address')}</th>
            </tr>
            ${satirlar || `<tr><td colspan="5" class="text-center" style="color:#999;padding:30px">${req.t('common.no_logs_yet')}</td></tr>`}
          </table>
        </div>
      </div>
    </div></body></html>`);
  });
});
// ==========================================
// ŞİFREMİ UNUTTUM SİSTEMİ
// ==========================================
// ÖNEMLİ: Bu satırları server.js'in EN ÜSTÜNE
// diğer require'ların yanına ekle:
// const nodemailer = require("nodemailer");
//
// Ve şu değişkenleri de en üste ekle:
// const MAIL_ADRES = "senin@gmail.com";       // kendi gmail adresin
// const MAIL_SIFRE = "xxxx xxxx xxxx xxxx";   // uygulama şifresi

function createMailer() {
  if (!MAIL_ADRES || !MAIL_SIFRE) return null;
  return nodemailer.createTransport({
    service: "gmail",
    auth: { user: MAIL_ADRES, pass: MAIL_SIFRE }
  });
}

const transporter = createMailer();

// --- ÖĞRETMEN ŞİFRE SIFIRLAMA ---

app.get("/sifre-unuttum", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.forgot_password.title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/admin-giris">${req.t('nav.back_login')}</a>${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
  <h1>${req.t('common.forgot_password_title')}</h1>
  <p style="color:#666;margin-bottom:20px">${req.t('common.forgot_password_teacher_desc')}</p>
  ${alerts(req)}
  <form action="/sifre-unuttum" method="POST">
    <input name="email" type="email" placeholder="${req.t('common.your_email')}" required>
    <button style="width:100%">${req.t('common.send_reset_mail')}</button>
  </form>
  <p class="text-center mt-20"><a href="/admin-giris" class="link">${req.t('common.back_to_login')}</a></p>
  </div></div></body></html>`);
});

app.post("/sifre-unuttum", authLimiter, (req, res) => {
  const { email } = req.body;
  db.query("SELECT * FROM ogretmenler WHERE email=?", [email], (err, sonuc) => {
    if (sonuc.length === 0)
      return res.redirect("/sifre-unuttum?hata=email_not_registered");

    const token = crypto.randomBytes(32).toString('hex');
    const expiry = new Date(Date.now() + 1000 * 60 * 30); // 30 dakika

    db.query("INSERT INTO sifre_sifirlama (email, token) VALUES(?,?)", [email, token], () => {
      const link = `${BASE_URL}/sifre-sifirla?token=${token}`;

      const mailSecenekleri = {
        from: MAIL_ADRES,
        to: email,
        subject: req.t('common.password_reset_mail_subject'),
        html: `
          <div style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto">
            <div style="background:linear-gradient(135deg,#667eea,#764ba2);padding:25px;border-radius:12px 12px 0 0;text-align:center">
              <h2 style="color:white;margin:0">🎓 ${req.t('app.name')}</h2>
            </div>
            <div style="background:#f8f9ff;padding:30px;border-radius:0 0 12px 12px">
              <h3 style="color:#333">${req.t('common.password_reset_mail_title')}</h3>
              <p style="color:#666">${req.t('common.password_reset_mail_hello')}</p>
              <p style="color:#666">${req.t('common.password_reset_mail_body')}</p>
              <div style="text-align:center;margin:25px 0">
                <a href="${link}" style="background:linear-gradient(135deg,#667eea,#764ba2);
                  color:white;padding:14px 30px;border-radius:10px;text-decoration:none;
                  font-weight:bold;display:inline-block">${req.t('common.password_reset_mail_btn')}</a>
              </div>
              <p style="color:#aaa;font-size:0.85rem">${req.t('common.password_reset_mail_expiry')}</p>
              <p style="color:#aaa;font-size:0.85rem">${req.t('common.password_reset_mail_ignore')}</p>
            </div>
          </div>`
      };

      if (!transporter) {
        return res.redirect("/sifre-unuttum?hata=mail_not_configured");
      }
      transporter.sendMail(mailSecenekleri, (err) => {
        if (err) {
          console.log('Mail hatası:', err);
          return res.redirect("/sifre-unuttum?hata=mail_send_failed");
        }
        res.redirect("/sifre-unuttum?mesaj=mail_sent");
      });
    });
  });
});

app.get("/sifre-sifirla", (req, res) => {
  const { token } = req.query;
  db.query("SELECT * FROM sifre_sifirlama WHERE token=? AND kullanildi=0", [token], (err, sonuc) => {
    if (sonuc.length === 0)
      return res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}</head><body>
        <div class="container"><div class="card text-center">
          <h1 style="color:#e74c3c">${req.t('common.invalid_link')}</h1>
          <p style="color:#666;margin:15px 0">${req.t('common.invalid_link_desc')}</p>
          <a href="/sifre-unuttum" class="btn">${req.t('common.try_again')}</a>
        </div></div></body></html>`);

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.reset_password.title')}</title></head><body>
    <div class="navbar"><h2>${req.t('app.name')}</h2>${navLang(req)}</div>
    <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
      <h1>${req.t('common.set_new_password')}</h1>
      ${alerts(req)}
      <form action="/sifre-sifirla" method="POST">
        <input type="hidden" name="token" value="${token}">
        <input type="password" name="yeni_sifre" placeholder="${req.t('common.new_password')}" required minlength="6">
        <input type="password" name="yeni_sifre2" placeholder="${req.t('common.new_password_repeat')}" required minlength="6">
        <button style="width:100%">${req.t('common.update_password')}</button>
      </form>
    </div></div></body></html>`);
  });
});

app.post("/sifre-sifirla", async (req, res) => {
  const { token, yeni_sifre, yeni_sifre2 } = req.body;
  if (yeni_sifre !== yeni_sifre2)
    return res.redirect(`/sifre-sifirla?token=${token}&hata=passwords_mismatch`);

  db.query("SELECT * FROM sifre_sifirlama WHERE token=? AND kullanildi=0", [token], async (err, sonuc) => {
    if (sonuc.length === 0)
      return res.redirect("/sifre-unuttum?hata=invalid_link");

    const hash = await bcrypt.hash(yeni_sifre, 10);
    db.query("UPDATE ogretmenler SET sifre=? WHERE email=?", [hash, sonuc[0].email], () => {
      db.query("UPDATE sifre_sifirlama SET kullanildi=1 WHERE token=?", [token], () => {
        res.redirect("/admin-giris?mesaj=password_reset_success");
      });
    });
  });
});

// --- ÖĞRENCİ ŞİFRE SIFIRLAMA ---

app.get("/ogrenci-sifre-unuttum", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.forgot_password.title')}</title></head><body>
  <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/giris">${req.t('nav.back_login')}</a>${navLang(req)}</div></div>
  <div class="container"><div class="card" style="max-width:450px;margin:0 auto;">
    <h1>${req.t('common.forgot_password_title')}</h1>
    <p style="color:#666;margin-bottom:20px">${req.t('common.forgot_password_student_desc')}</p>
    ${alerts(req)}
    <form action="/ogrenci-sifre-unuttum" method="POST">
      <input name="ogrenci_no" placeholder="${req.t('common.your_student_no')}" required>
      <input name="yeni_sifre" type="password" placeholder="${req.t('common.new_password')}" required minlength="6">
      <input name="yeni_sifre2" type="password" placeholder="${req.t('common.new_password_repeat')}" required minlength="6">
      <button style="width:100%">${req.t('common.reset_password')}</button>
    </form>
    <p class="text-center mt-20"><a href="/giris" class="link">${req.t('common.back_to_login')}</a></p>
  </div></div></body></html>`);
});

app.post("/ogrenci-sifre-unuttum", async (req, res) => {
  const { ogrenci_no, yeni_sifre, yeni_sifre2 } = req.body;
  if (yeni_sifre !== yeni_sifre2)
    return res.redirect("/ogrenci-sifre-unuttum?hata=passwords_mismatch");
  if (yeni_sifre.length < 6)
    return res.redirect("/ogrenci-sifre-unuttum?hata=password_min");

  db.query("SELECT * FROM ogrenciler WHERE ogrenci_no=?", [ogrenci_no], async (err, sonuc) => {
    if (sonuc.length === 0)
      return res.redirect("/ogrenci-sifre-unuttum?hata=student_not_registered");

    const hash = await bcrypt.hash(yeni_sifre, 10);
    db.query("UPDATE ogrenciler SET sifre=? WHERE ogrenci_no=?", [hash, ogrenci_no], () => {
      res.redirect("/giris?mesaj=password_reset_success");
    });
  });
});
// ==========================================
// ÇIKIŞ
// ==========================================
// ==========================================
// DUYURU SİSTEMİ - ÖĞRETMEN
// ==========================================
app.get("/duyuru-yonetim", ogretmenGirisGerekli, (req, res) => {
  db.query("SELECT * FROM duyurular WHERE ogretmen_id=? ORDER BY tarih DESC",
    [req.session.ogretmen.id], (err, duyurular) => {

      let liste = duyurular.length === 0
        ? `<p style="color:#aaa;text-align:center;padding:20px">${req.t('common.no_announcements_published')}</p>`
        : duyurular.map(d => `
          <div style="border-radius:12px;padding:20px;margin-bottom:14px;border-left:5px solid #667eea;background:#f8f9ff;position:relative">
            <h4 style="color:#333;margin-bottom:6px">📢 ${d.baslik}</h4>
            <p style="color:#555;font-size:0.9rem;line-height:1.5">${d.icerik}</p>
            <div style="font-size:0.78rem;color:#aaa;margin-top:8px">${new Date(d.tarih).toLocaleString(req.dateLoc())}</div>
            <a href="/duyuru-sil/${d.id}" style="position:absolute;top:15px;right:15px"
               class="btn btn-red btn-sm" onclick="return confirm('${req.t('common.confirm_delete_announcement')}')">🗑️ ${req.t('common.delete')}</a>
          </div>`).join('');

      res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.announcements.title')}</title></head><body>
    <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/admin', req.t('nav.back_admin'))}</div>
    <div class="container">
      ${alerts(req)}
      <div class="card">
        <h1>${req.t('common.announcement_management')}</h1>
        <h3>${req.t('common.new_announcement')}</h3>
        <form action="/duyuru-ekle" method="POST">
          <input name="baslik" placeholder="${req.t('common.announcement_title')}" required>
          <textarea name="icerik" placeholder="${req.t('common.announcement_content')}" required
            style="width:100%;padding:12px 16px;border:2px solid #e1e5e9;border-radius:10px;
            font-size:1rem;margin-bottom:14px;outline:none;resize:vertical;min-height:100px;
            font-family:inherit"></textarea>
          <button type="submit">${req.t('common.publish_announcement')}</button>
        </form>
      </div>
      <div class="card">
        <h3>${req.t('common.published_announcements', { count: duyurular.length })}</h3>
        ${liste}
      </div>
    </div></body></html>`);
    });
});

app.post("/duyuru-ekle", ogretmenGirisGerekli, (req, res) => {
  const { baslik, icerik } = req.body;
  if (!baslik || !icerik) return res.redirect("/duyuru-yonetim");
  db.query("INSERT INTO duyurular (ogretmen_id, baslik, icerik) VALUES(?,?,?)",
    [req.session.ogretmen.id, baslik, icerik], () => {
      res.redirect("/duyuru-yonetim?mesaj=announcement_published");
    });
});

app.get("/duyuru-sil/:id", ogretmenGirisGerekli, (req, res) => {
  db.query("DELETE FROM duyurular WHERE id=? AND ogretmen_id=?",
    [req.params.id, req.session.ogretmen.id], () => {
      res.redirect("/duyuru-yonetim?mesaj=announcement_deleted");
    });
});

// ==========================================
// DUYURULAR - ÖĞRENCİ
// ==========================================
app.get("/duyurular", ogrenciGirisGerekli, (req, res) => {
  db.query(`
 SELECT DISTINCT du.*, o.isim_soyisim as ogretmen_adi
    FROM duyurular du
    JOIN ogretmenler o ON du.ogretmen_id = o.id
    JOIN dersler d ON d.ogretmen_adi = o.isim_soyisim
    JOIN yoklama y ON y.ders_id = d.id AND y.ogrenci_no = ?
    ORDER BY du.tarih DESC
  `, [req.session.ogrenci.ogrenci_no], (err, duyurular) => {

    let duyuruHTML = duyurular.length === 0
      ? `<p style="color:#aaa;text-align:center;padding:30px">${req.t('common.no_announcements_yet')}</p>`
      : duyurular.map(d => `
          <div style="border-radius:12px;padding:20px;margin-bottom:14px;border-left:5px solid #667eea;background:#f8f9ff">
            <h4 style="color:#333;margin-bottom:6px">📢 ${d.baslik}</h4>
            <p style="color:#555;font-size:0.9rem;line-height:1.5">${d.icerik}</p>
            <div style="font-size:0.78rem;color:#aaa;margin-top:8px">
              👨‍🏫 ${d.ogretmen_adi} · ${new Date(d.tarih).toLocaleString(req.dateLoc())}
            </div>
          </div>`).join('');

    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.announcements.title')}</title></head><body>
    <div class="navbar"><h2>${req.t('app.name')}</h2><div><a href="/ogrenci-panel">${req.t('nav.back_panel')}</a>${navLang(req)}</div></div>
    <div class="container">
      <div class="card">
        <h1>${req.t('page.announcements.title')}</h1>
        <p style="color:#666;margin-bottom:20px">${req.t('common.total_announcements', { count: duyurular.length })}</p>
        ${duyuruHTML}
      </div>
    </div></body></html>`);
  });
});
app.get("/cikis", (req, res) => { req.session.destroy(); res.redirect("/giris"); });

// ==========================================
// LANDING PAGE
// ==========================================
app.get("/anasayfa", (req, res) => {
  res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>
  <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${req.t('page.landing.title')}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', sans-serif; background: #fff; }
    .topbar { background: #1a1a1a; padding: 7px 30px; display:flex; align-items:center; justify-content:space-between; }
    .topbar span { color: rgba(255,255,255,0.6); font-size: 0.78rem; }
    .topbar a { color: rgba(255,255,255,0.8); font-size: 0.78rem; text-decoration:none; margin-left:15px; }
    .topbar a:hover { color: white; }
    .header { background: white; padding: 15px 40px; display:flex; align-items:center;
      justify-content:space-between; border-bottom: 3px solid #CC0000;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
    .header-logo { display:flex; align-items:center; gap:15px; }
    .header-logo .circle { width:55px; height:55px; border-radius:50%;
      border: 3px solid #CC0000; display:flex; align-items:center; justify-content:center;
      font-size:1.8rem; color: #CC0000; font-weight: bold; }
    .header-logo .title h1 { font-size:1.3rem; font-weight:800; color:#CC0000; letter-spacing:1px; }
    .header-logo .title p { font-size:0.7rem; color:#666; letter-spacing:1px; margin-top:2px; }
    .header-nav a { color: #333; text-decoration:none; margin-left:15px; font-size:0.9rem;
      padding:8px 18px; border-radius:4px; transition:0.2s; font-weight:500; }
    .header-nav a:hover { background: #CC0000; color: white; }
    .header-nav .btn-login { background: #CC0000; color: white; border-radius: 4px; }
    .header-nav .btn-login:hover { background: #AA0000; }
    .nav-bar { background: #CC0000; padding: 0 40px; }
    .nav-bar a { color: white; text-decoration:none; padding: 12px 18px; display:inline-block;
      font-size: 0.88rem; font-weight:500; transition:0.2s; }
    .nav-bar a:hover { background: rgba(0,0,0,0.2); }
    .hero { background: linear-gradient(135deg, #CC0000 0%, #990000 100%);
      padding: 70px 40px; text-align:center; position:relative; overflow:hidden; }
    .hero::after { content:''; position:absolute; bottom:-2px; left:0; right:0; height:60px;
      background:white; clip-path: ellipse(55% 100% at 50% 100%); }
    .hero-badge { background:rgba(255,255,255,0.15); border:1px solid rgba(255,255,255,0.3);
      color:white; padding:6px 18px; border-radius:20px; font-size:0.82rem;
      margin-bottom:20px; display:inline-block; }
    .hero h1 { font-size:2.8rem; color:white; font-weight:800; margin-bottom:15px; line-height:1.2; }
    .hero p { font-size:1.05rem; color:rgba(255,255,255,0.85); max-width:580px;
      margin:0 auto 40px; line-height:1.8; }
    .btn-group { display:flex; gap:12px; flex-wrap:wrap; justify-content:center; position:relative; z-index:1; }
    .btn-hero { padding:13px 30px; border-radius:4px; font-size:0.95rem; font-weight:bold;
      text-decoration:none; transition:all 0.2s; display:inline-block; }
    .btn-white { background:white; color:#CC0000; }
    .btn-white:hover { transform:translateY(-2px); box-shadow:0 6px 20px rgba(0,0,0,0.2); }
    .btn-dark { background:#1a1a1a; color:white; }
    .btn-dark:hover { background:#333; transform:translateY(-2px); }
    .btn-outline { background:transparent; color:white; border:2px solid rgba(255,255,255,0.6); }
    .btn-outline:hover { background:rgba(255,255,255,0.1); }
    .features { padding: 70px 20px; background: #f8f8f8; }
    .features h2 { text-align:center; font-size:1.8rem; color:#CC0000; margin-bottom:8px; font-weight:800; }
    .features .sub { text-align:center; color:#888; margin-bottom:45px; font-size:0.95rem; }
    .features-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr));
      gap:22px; max-width:1100px; margin:0 auto; }
    .feature-card { background:white; border-radius:8px; padding:28px;
      box-shadow:0 2px 12px rgba(0,0,0,0.06); text-align:center; transition:0.3s;
      border-top:3px solid #CC0000; }
    .feature-card:hover { transform:translateY(-4px); box-shadow:0 8px 25px rgba(204,0,0,0.12); }
    .feature-icon { font-size:2.2rem; margin-bottom:12px; }
    .feature-card h3 { color:#CC0000; margin-bottom:8px; font-size:1rem; }
    .feature-card p { color:#777; font-size:0.88rem; line-height:1.6; }
    .stats { padding:55px 20px; background:#CC0000; }
    .stats-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr));
      gap:20px; max-width:900px; margin:0 auto; text-align:center; }
    .stat-item { color:white; }
    .stat-item .num { font-size:2.8rem; font-weight:800; }
    .stat-item .lbl { font-size:0.85rem; opacity:0.85; margin-top:5px; }
    .cta { padding:70px 20px; text-align:center; background:white; }
    .cta h2 { font-size:1.8rem; color:#CC0000; margin-bottom:12px; font-weight:800; }
    .cta p { color:#888; margin-bottom:28px; }
    .footer { background:#1a1a1a; color:#aaa; padding:30px; }
    .footer-inner { max-width:1000px; margin:0 auto; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:15px; }
    .footer-logo { color:white; font-weight:bold; font-size:1rem; }
    .footer-logo span { color:#CC0000; }
    .lang-switch-landing { display:inline-flex; align-items:center; gap:6px; margin-left:12px; }
    .lang-switch-landing a { color:#666; text-decoration:none; padding:4px 10px; border-radius:4px; font-size:0.82rem; border:1px solid #ddd; }
    .lang-switch-landing a.active { background:#CC0000; color:white; border-color:#CC0000; font-weight:bold; }
  </style>
  </head><body>
  <div class="topbar">
    <span>${req.t('landing.topbar')}</span>
    <div><a href="https://neu.edu.tr" target="_blank">neu.edu.tr</a><a href="/giris">${req.t('nav.login')}</a></div>
  </div>
  <div class="header">
    <div class="header-logo">
      <div class="circle">◑</div>
      <div class="title">
        <h1>${req.t('app.university')}</h1>
        <p>${req.t('landing.established')}</p>
      </div>
    </div>
    <div class="header-nav">
      <a href="/giris">${req.t('nav.student_login')}</a>
      <a href="/admin-giris" class="btn-login">${req.t('nav.teacher_login')}</a>
      ${navLangLanding(req)}
    </div>
  </div>
  <div class="nav-bar">
    <a href="/anasayfa">🏠 ${req.t('nav.home')}</a>
    <a href="/giris">${req.t('nav.student')}</a>
    <a href="/admin-giris">${req.t('nav.teacher')}</a>
    <a href="/kayit">${req.t('nav.register')}</a>
  </div>
  <section class="hero">
    <div class="hero-badge">${req.t('landing.badge')}</div>
    <h1>${req.t('landing.hero_title')}</h1>
    <p>${req.t('landing.hero_desc')}</p>
    <div class="btn-group">
      <a href="/giris" class="btn-hero btn-white">${req.t('nav.student_login')}</a>
      <a href="/admin-giris" class="btn-hero btn-dark">${req.t('nav.teacher_login')}</a>
      <a href="/kayit" class="btn-hero btn-outline">${req.t('common.register')}</a>
    </div>
  </section>
  <section class="features">
    <h2>${req.t('landing.features_title')}</h2>
    <p class="sub">${req.t('landing.features_sub')}</p>
    <div class="features-grid">
      <div class="feature-card"><div class="feature-icon">📷</div><h3>${req.t('landing.feature_qr_title')}</h3><p>${req.t('landing.feature_qr_desc', { seconds: QR_TTL_SECONDS })}</p></div>
      <div class="feature-card"><div class="feature-icon">📍</div><h3>${req.t('landing.feature_location_title')}</h3><p>${req.t('landing.feature_location_desc')}</p></div>
      <div class="feature-card"><div class="feature-icon">📊</div><h3>${req.t('landing.feature_reports_title')}</h3><p>${req.t('landing.feature_reports_desc')}</p></div>
      <div class="feature-card"><div class="feature-icon">⚡</div><h3>${req.t('landing.feature_realtime_title')}</h3><p>${req.t('landing.feature_realtime_desc')}</p></div>
      <div class="feature-card"><div class="feature-icon">📅</div><h3>${req.t('landing.feature_calendar_title')}</h3><p>${req.t('landing.feature_calendar_desc')}</p></div>
      <div class="feature-card"><div class="feature-icon">🔐</div><h3>${req.t('landing.feature_secure_title')}</h3><p>${req.t('landing.feature_secure_desc')}</p></div>
    </div>
  </section>
  <section class="stats">
    <div class="stats-grid">
      <div class="stat-item"><div class="num">${QR_TTL_SECONDS}s</div><div class="lbl">${req.t('landing.stat_qr_refresh')}</div></div>
      <div class="stat-item"><div class="num">200m</div><div class="lbl">${req.t('landing.stat_location')}</div></div>
      <div class="stat-item"><div class="num">%100</div><div class="lbl">${req.t('landing.stat_secure')}</div></div>
      <div class="stat-item"><div class="num">7/24</div><div class="lbl">${req.t('landing.stat_access')}</div></div>
    </div>
  </section>
  <section class="cta">
    <h2>${req.t('landing.cta_title')}</h2>
    <p>${req.t('landing.cta_desc')}</p>
    <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
      <a href="/kayit" style="padding:13px 30px;background:#CC0000;color:white;border-radius:4px;text-decoration:none;font-weight:bold">${req.t('landing.student_register')}</a>
      <a href="/admin-kayit" style="padding:13px 30px;background:#1a1a1a;color:white;border-radius:4px;text-decoration:none;font-weight:bold">${req.t('landing.teacher_register')}</a>
    </div>
  </section>
  <footer class="footer">
    <div class="footer-inner">
      <div class="footer-logo">◑ <span>${req.t('app.university')}</span> — ${req.t('app.subtitle')}</div>
      <div style="font-size:0.8rem">${req.t('landing.footer')} &copy; ${new Date().getFullYear()}</div>
    </div>
  </footer>
  </body></html>`);
});

// ==========================================
// ÖĞRETMEN-ÖĞRENCİ EŞLEŞTİRME
// ==========================================
app.get("/ders-ogrenciler/:dersId", ogretmenGirisGerekli, (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0];
    db.query("SELECT ogrenci_no FROM ders_ogrenci WHERE ders_id=?", [dersId], (err, kayitlilar) => {
      const kayitliNolar = kayitlilar.map(k => k.ogrenci_no);
      db.query("SELECT * FROM ogrenciler ORDER BY isim_soyisim", (err, tumOgrenciler) => {
        const satirlar = tumOgrenciler.map(o => {
          const kayitli = kayitliNolar.includes(o.ogrenci_no);
          return `<tr>
            <td>
              <div style="display:flex;align-items:center;gap:10px">
                <div class="avatar" style="width:35px;height:35px;font-size:0.9rem">${o.isim_soyisim.charAt(0).toUpperCase()}</div>
                <strong>${o.isim_soyisim}</strong>
              </div>
            </td>
            <td>${o.ogrenci_no}</td>
            <td>${kayitli
              ? `<span class="badge badge-green">${req.t('common.registered')}</span>`
              : `<span class="badge badge-gray">— ${req.t('common.unregistered')}</span>`
            }</td>
            <td>${kayitli
              ? `<a href="/ders-ogrenci-cikar/${dersId}/${o.ogrenci_no}" class="btn btn-red btn-sm" onclick="return confirm('${req.t('common.confirm_remove_student')}')">${req.t('common.remove_minus')}</a>`
              : `<a href="/ders-ogrenci-ekle/${dersId}/${o.ogrenci_no}" class="btn btn-green btn-sm">${req.t('common.add_plus')}</a>`
            }</td>
          </tr>`;
        }).join('');

        res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.course_students.title')}</title></head><body>
        <div class="navbar"><h2>${req.t('app.name')}</h2>${navBack(req, '/admin', req.t('nav.back_admin'))}</div>
        <div class="container">
          ${alerts(req)}
          <div class="card">
            <h1>${ders.ders_adi} — ${req.t('common.student_list')}</h1>
            <p style="color:#666;margin-bottom:20px">
              <span class="badge badge-green">${req.t('common.registered_students', { count: kayitlilar.length })}</span>
            </p>
            <input type="text" id="ara" placeholder="${req.t('common.search_student')}" onkeyup="araFunc()" style="margin-bottom:15px">
            <table id="tablo">
              <tr><th>${req.t('common.full_name')}</th><th>${req.t('common.school_no_label')}</th><th>${req.t('common.status')}</th><th>${req.t('common.action_col')}</th></tr>
              ${satirlar}
            </table>
          </div>
        </div>
        <script>
          function araFunc() {
            const q = document.getElementById('ara').value.toLowerCase();
            document.querySelectorAll('#tablo tr:not(:first-child)').forEach(r => {
              r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
            });
          }
        </script>
        </body></html>`);
      });
    });
  });
});

app.get("/ders-ogrenci-ekle/:dersId/:ogrenciNo", ogretmenGirisGerekli, (req, res) => {
  const { dersId, ogrenciNo } = req.params;
  db.query("INSERT IGNORE INTO ders_ogrenci (ders_id, ogrenci_no) VALUES(?,?)", [dersId, ogrenciNo], () => {
    res.redirect(`/ders-ogrenciler/${dersId}?mesaj=student_added_to_course`);
  });
});

app.get("/ders-ogrenci-cikar/:dersId/:ogrenciNo", ogretmenGirisGerekli, (req, res) => {
  const { dersId, ogrenciNo } = req.params;
  db.query("DELETE FROM ders_ogrenci WHERE ders_id=? AND ogrenci_no=?", [dersId, ogrenciNo], () => {
    res.redirect(`/ders-ogrenciler/${dersId}?mesaj=student_removed_from_course`);
  });
});

// ==========================================
// DERS DETAY DASHBOARD
// ==========================================
app.get("/ders-detay/:dersId", ogretmenGirisGerekli, (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0];
    const toplam = ders.toplam_ders_sayisi || 14;

    db.query(`
      SELECT o.isim_soyisim, o.ogrenci_no, COUNT(y.id) as katildi
      FROM ogrenciler o
      LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no AND y.ders_id=?
      GROUP BY o.ogrenci_no ORDER BY katildi DESC
    `, [dersId], (err, ogrenciler) => {
      db.query(`
        SELECT DATE(tarih) as gun, COUNT(*) as sayi
        FROM yoklama WHERE ders_id=?
        GROUP BY DATE(tarih) ORDER BY gun DESC LIMIT 14
      `, [dersId], (err, gunluk) => {
        db.query(
          "SELECT COUNT(DISTINCT DATE(tarih)) as islenen FROM yoklama WHERE ders_id=?",
          [dersId],
          (err, islenenSonuc) => {
            const islenen = islenenSonuc?.[0]?.islenen || 0;

            const toplamKatilim = ogrenciler.reduce((s, o) => s + o.katildi, 0);
            const iyi = ogrenciler.filter(o => (o.katildi / toplam) * 100 >= 70).length;
            const riskli = ogrenciler.filter(o => (o.katildi / toplam) * 100 < 70).length;
            const ortalama = ogrenciler.length > 0 ? Math.round(toplamKatilim / ogrenciler.length) : 0;

            const satirlar = ogrenciler.map((o, i) => {
              const yuzde = toplam > 0 ? Math.round((o.katildi / toplam) * 100) : 0;
              const barClass = yuzde >= 70 ? 'bar-green' : yuzde >= 50 ? 'bar-orange' : 'bar-red';
              const badge = yuzde >= 70
                ? `<span class="badge badge-green">${req.t('common.good')}</span>`
                : yuzde >= 50
                  ? `<span class="badge badge-orange">${req.t('common.warning')}</span>`
                  : `<span class="badge badge-red">${req.t('common.risk')}</span>`;
              return `<tr>
                <td>${i + 1}</td>
                <td><strong>${o.isim_soyisim}</strong></td>
                <td>${o.ogrenci_no}</td>
                <td>${o.katildi}/${islenen} <span style="color:#aaa;font-size:0.75rem">${req.t('common.plan_prefix', { total: toplam })}</span></td>
                <td style="min-width:120px">
                  <div style="display:flex;align-items:center;gap:6px">
                    <div class="progress-wrap" style="flex:1"><div class="progress-bar ${barClass}" style="width:${yuzde}%"></div></div>
                    <span style="font-size:0.82rem;font-weight:bold">${yuzde}%</span>
                  </div>
                </td>
                <td>${badge}</td>
              </tr>`;
            }).join('');

            const gunLabels = gunluk.map(g => new Date(g.gun).toLocaleDateString(req.dateLoc(), { day: 'numeric', month: 'short' })).reverse();
            const gunSayilar = gunluk.map(g => g.sayi).reverse();

            res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.course_detail.title')}</title></head><body>
        <div class="navbar">
          <h2>${req.t('app.name')}</h2>
          <div>
            <a href="/admin">${req.t('nav.back_admin_short')}</a>
            <a href="/rapor-excel/${dersId}" class="btn btn-green btn-sm">${req.t('common.excel')}</a>
            <a href="/rapor-pdf/${dersId}" class="btn btn-red btn-sm">${req.t('common.pdf')}</a>
            ${navLang(req)}
          </div>
        </div>
        <div class="container">
          <div class="card">
            <h1>📚 ${ders.ders_adi}</h1>
            <p style="color:#888;margin-bottom:18px">
              ${ders.ogretmen_adi} · ${toplam} ${req.t('common.weeks')}
              ${ders.baslangic_saati ? `· <span class="saat-badge">${ders.baslangic_saati} - ${ders.bitis_saati}</span>` : ''}
            </p>
            <div class="grid-4">
              <div class="stat-box s1"><div class="num">${ogrenciler.length}</div><div class="lbl">${req.t('common.student')}</div></div>
              <div class="stat-box s2"><div class="num">${iyi}</div><div class="lbl">${req.t('common.sufficient_attendance')}</div></div>
              <div class="stat-box s4"><div class="num">${riskli}</div><div class="lbl">${req.t('common.risky_label')}</div></div>
              <div class="stat-box s3"><div class="num">${ortalama}</div><div class="lbl">${req.t('common.avg_participation')}</div></div>
            </div>
          </div>
          ${gunluk.length > 0 ? `
          <div class="card">
            <h3>${req.t('common.last_14_days')}</h3>
            <div class="chart-container"><canvas id="gunlukGrafik"></canvas></div>
          </div>` : ''}
          <div class="card">
            <h3>${req.t('common.student_detail_list')}</h3>
            <input type="text" id="ara" placeholder="${req.t('common.search_student')}" onkeyup="araFunc()" style="margin-bottom:15px">
            <table id="tablo">
              <tr><th>#</th><th>${req.t('common.full_name')}</th><th>${req.t('common.school_no_label')}</th><th>${req.t('common.participation')}</th><th>${req.t('common.percent')}</th><th>${req.t('common.status')}</th></tr>
              ${satirlar}
            </table>
          </div>
        </div>
        <script>
          ${gunluk.length > 0 ? `new Chart(document.getElementById('gunlukGrafik'),{type:'bar',data:{labels:${JSON.stringify(gunLabels)},datasets:[{label:'${req.t('common.participation')}',data:${JSON.stringify(gunSayilar)},backgroundColor:'rgba(102,126,234,0.7)',borderRadius:6}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,grid:{color:'#f0f2f5'}},x:{grid:{display:false}}}}});` : ''}
          function araFunc() {
            const q = document.getElementById('ara').value.toLowerCase();
            document.querySelectorAll('#tablo tr:not(:first-child)').forEach(r => {
              r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
            });
          }
        </script>
        </body></html>`);
          }
        );
      });
    });
  });
});

// ==========================================
// DEVAMSIZLIK MAİL BİLDİRİMİ
// ==========================================
app.get("/devamsizlik-bildirim/:dersId", ogretmenGirisGerekli, async (req, res) => {
  const dersId = req.params.dersId;
  db.query("SELECT * FROM dersler WHERE id=?", [dersId], async (err, dersler) => {
    if (!dersler[0]) return res.redirect("/admin");
    const ders = dersler[0];
    const toplam = ders.toplam_ders_sayisi || 14;

    db.query(`
      SELECT o.isim_soyisim, o.ogrenci_no, COUNT(y.id) as katildi
      FROM ogrenciler o
      LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no AND y.ders_id=?
      GROUP BY o.ogrenci_no
      HAVING (COUNT(y.id) / ?) * 100 < 70
    `, [dersId, toplam], async (err, riskliOgrenciler) => {

      if (riskliOgrenciler.length === 0)
        return res.redirect(`/devamsizlik/${dersId}?mesaj=all_attendance_sufficient`);

      db.query("SELECT email FROM ogretmenler WHERE id=?", [req.session.ogretmen.id], async (err, ogretmen) => {
        const ogretmenEmail = ogretmen[0].email;
        const transporter = createMailer();
        if (!transporter) {
          return res.redirect(`/devamsizlik/${dersId}?mesaj=mail_not_configured`);
        }

        const ogrenciListesi = riskliOgrenciler.map(o => {
          const yuzde = Math.round((o.katildi / toplam) * 100);
          return `<tr>
            <td style="padding:8px 12px;border-bottom:1px solid #f0f2f5">${o.isim_soyisim}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #f0f2f5">${o.ogrenci_no}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #f0f2f5">${o.katildi}/${toplam}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #f0f2f5;color:#e74c3c;font-weight:bold">%${yuzde}</td>
          </tr>`;
        }).join('');

        const mailOptions = {
          from: MAIL_ADRES,
          to: ogretmenEmail,
          subject: `${req.t('common.mail_attendance_warning')} — ${ders.ders_adi}`,
          html: `
            <div style="font-family:'Segoe UI',sans-serif;max-width:600px;margin:0 auto">
              <div style="background:linear-gradient(135deg,#667eea,#764ba2);padding:30px;border-radius:12px 12px 0 0;text-align:center">
                <h1 style="color:white;margin:0;font-size:1.5rem">${req.t('common.mail_attendance_warning')}</h1>
                <p style="color:rgba(255,255,255,0.85);margin-top:8px">${ders.ders_adi}</p>
              </div>
              <div style="background:white;padding:30px;border:1px solid #f0f2f5;border-radius:0 0 12px 12px">
                <p style="color:#555;margin-bottom:20px">${req.t('common.mail_below_70')}</p>
                <table style="width:100%;border-collapse:collapse">
                  <tr style="background:#667eea;color:white">
                    <th style="padding:10px 12px;text-align:left">${req.t('common.full_name')}</th>
                    <th style="padding:10px 12px;text-align:left">${req.t('common.school_no_label')}</th>
                    <th style="padding:10px 12px;text-align:left">${req.t('common.participation')}</th>
                    <th style="padding:10px 12px;text-align:left">${req.t('common.rate_col')}</th>
                  </tr>
                  ${ogrenciListesi}
                </table>
                <p style="color:#aaa;font-size:0.85rem;margin-top:20px">${req.t('common.mail_auto_footer')}</p>
              </div>
            </div>`
        };

        try {
          await transporter.sendMail(mailOptions);
          res.redirect(`/devamsizlik/${dersId}?mesaj=mail_sent_risky|${riskliOgrenciler.length}`);
        } catch (e) {
          res.redirect(`/devamsizlik/${dersId}?mesaj=mail_send_failed`);
        }
      });
    });
  });
});


// ==========================================
// İTİRAZ SİSTEMİ — Öğrenci yoklama itiraz eder
// ==========================================
// SQL: CREATE TABLE IF NOT EXISTS itirazlar (
//   id INT AUTO_INCREMENT PRIMARY KEY,
//   ogrenci_no VARCHAR(50), ogrenci_ad VARCHAR(100),
//   ders_id INT, ders_adi VARCHAR(100),
//   tarih DATE, aciklama TEXT,
//   durum ENUM('bekliyor','onaylandi','reddedildi') DEFAULT 'bekliyor',
//   olusturma_tarihi DATETIME DEFAULT CURRENT_TIMESTAMP
// );

app.get("/itiraz-gonder", ogrenciGirisGerekli, (req, res) => {
  const o = req.session.ogrenci;
  db.query(`SELECT DISTINCT d.id, d.ders_adi FROM yoklama y
    JOIN dersler d ON y.ders_id=d.id
    WHERE y.ogrenci_no=? ORDER BY d.ders_adi`, [o.ogrenci_no], (err, dersler) => {
    const dersOptions = dersler.map(d => `<option value="${d.id}|${d.ders_adi}">${d.ders_adi}</option>`).join('');
    res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.appeal.title')}</title></head><body>
    <div class="navbar">
      <div class="navbar-brand"><div class="logo-circle">◑</div><div class="brand-text"><span>${req.t('app.university')}</span><span>${req.t('app.subtitle')}</span></div></div>
      <div><a href="/ogrenci-panel">${req.t('nav.back_panel')}</a><a href="/cikis">${req.t('nav.logout')}</a>${navLang(req)}</div>
    </div>
    <div class="container"><div class="card" style="max-width:600px;margin:0 auto">
      <h1>${req.t('common.appeal_title')}</h1>
      <p style="color:#666;margin-bottom:20px">${req.t('common.appeal_desc')}</p>
      ${alerts(req)}
      <form action="/itiraz-gonder" method="POST">
        <label style="font-weight:600;color:#444;display:block;margin-bottom:6px">${req.t('common.select_course_label')}</label>
        <select name="ders" required><option value="">${req.t('common.select_course')}</option>${dersOptions}</select>
        <label style="font-weight:600;color:#444;display:block;margin-bottom:6px">${req.t('common.appeal_date')}</label>
        <input type="date" name="tarih" required max="${new Date().toISOString().split('T')[0]}">
        <label style="font-weight:600;color:#444;display:block;margin-bottom:6px">${req.t('common.description')}</label>
        <textarea name="aciklama" rows="4" required placeholder="${req.t('common.appeal_placeholder')}"
          style="width:100%;padding:12px;border:2px solid #e1e5e9;border-radius:8px;font-size:1rem;margin-bottom:14px;resize:vertical"></textarea>
        <button style="width:100%">${req.t('common.send_appeal')}</button>
      </form>
      <div class="mt-20">
        <h3>${req.t('common.my_appeals')}</h3>
        ${req.query.liste || ''}
      </div>
    </div></div></body></html>`);
  });
});

app.post("/itiraz-gonder", ogrenciGirisGerekli, (req, res) => {
  const o = req.session.ogrenci;
  const { ders, tarih, aciklama } = req.body;
  if (!ders || !tarih || !aciklama) return res.redirect("/itiraz-gonder?hata=all_fields");
  const [dersId, dersAdi] = ders.split('|');
  db.query(`CREATE TABLE IF NOT EXISTS itirazlar (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ogrenci_no VARCHAR(50), ogrenci_ad VARCHAR(100),
    ders_id INT, ders_adi VARCHAR(100), tarih DATE, aciklama TEXT,
    durum ENUM('bekliyor','onaylandi','reddedildi') DEFAULT 'bekliyor',
    olusturma_tarihi DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, () => {
    db.query("INSERT INTO itirazlar (ogrenci_no,ogrenci_ad,ders_id,ders_adi,tarih,aciklama) VALUES(?,?,?,?,?,?)",
      [o.ogrenci_no, o.isim_soyisim, dersId, dersAdi, tarih, aciklama], (err) => {
        if (err) return res.redirect("/itiraz-gonder?hata=appeal_send");
        res.redirect("/itiraz-gonder?mesaj=appeal_sent");
      });
  });
});

// Öğretmen itiraz yönetimi
app.get("/itiraz-yonetim", ogretmenGirisGerekli, (req, res) => {
  db.query(`CREATE TABLE IF NOT EXISTS itirazlar (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ogrenci_no VARCHAR(50), ogrenci_ad VARCHAR(100),
    ders_id INT, ders_adi VARCHAR(100), tarih DATE, aciklama TEXT,
    durum ENUM('bekliyor','onaylandi','reddedildi') DEFAULT 'bekliyor',
    olusturma_tarihi DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, () => {
    db.query(`SELECT i.*, d.ders_adi FROM itirazlar i
      JOIN dersler d ON i.ders_id=d.id
      WHERE d.ogretmen_adi=? ORDER BY i.olusturma_tarihi DESC`,
      [req.session.ogretmen.isim_soyisim], (err, itirazlar) => {
        const bekleyenSayisi = itirazlar.filter(i => i.durum === 'bekliyor').length;
        const satirlar = itirazlar.map(i => {
          const renk = i.durum === 'bekliyor' ? 'badge-orange' : i.durum === 'onaylandi' ? 'badge-green' : 'badge-red';
          const durum = i.durum === 'bekliyor' ? req.t('common.pending') : i.durum === 'onaylandi' ? req.t('common.approved') : req.t('common.rejected');
          return `<tr>
          <td><strong>${i.ogrenci_ad}</strong><br><span style="font-size:0.8rem;color:#888">${i.ogrenci_no}</span></td>
          <td>${i.ders_adi}</td>
          <td>${new Date(i.tarih).toLocaleDateString(req.dateLoc())}</td>
          <td style="max-width:200px;font-size:0.85rem">${i.aciklama}</td>
          <td><span class="badge ${renk}">${durum}</span></td>
          <td>
            ${i.durum === 'bekliyor' ? `
              <a href="/itiraz-karar/${i.id}/onaylandi" class="btn btn-green btn-sm" onclick="return confirm('${req.t('common.confirm_approve_appeal')}')">✅</a>
              <a href="/itiraz-karar/${i.id}/reddedildi" class="btn btn-red btn-sm" onclick="return confirm('${req.t('common.confirm_reject_appeal')}')">❌</a>
            ` : '-'}
          </td>
        </tr>`;
        }).join('');
        res.send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.appeals_mgmt.title')}</title></head><body>
      <div class="navbar">
        <h2>${req.t('app.name')}</h2>
        ${teacherNav(req)}
      </div>
      <div class="container">
        ${alerts(req)}
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
            <h1>${req.t('common.appeals_management')}</h1>
            ${bekleyenSayisi > 0 ? `<span class="badge badge-orange">${req.t('common.pending_count', { count: bekleyenSayisi })}</span>` : `<span class="badge badge-green">${req.t('common.no_pending')}</span>`}
          </div>
          ${itirazlar.length === 0 ? `<p style="color:#888;text-align:center;padding:30px">${req.t('common.no_appeals_yet')}</p>` : `
          <table>
            <tr><th>${req.t('common.student')}</th><th>${req.t('common.course')}</th><th>${req.t('common.date')}</th><th>${req.t('common.description')}</th><th>${req.t('common.status')}</th><th>${req.t('common.action_col')}</th></tr>
            ${satirlar}
          </table>`}
        </div>
      </div></body></html>`);
      });
  });
});

app.get("/itiraz-karar/:id/:karar", ogretmenGirisGerekli, (req, res) => {
  const { id, karar } = req.params;
  if (!['onaylandi', 'reddedildi'].includes(karar)) return res.redirect("/itiraz-yonetim");
  db.query("UPDATE itirazlar SET durum=? WHERE id=?", [karar, id], (err) => {
    if (karar === 'onaylandi') {
      // Onaylanırsa yoklamaya ekle
      db.query("SELECT * FROM itirazlar WHERE id=?", [id], (err, rows) => {
        if (rows[0]) {
          db.query("INSERT IGNORE INTO yoklama (ders_id, ogrenci_no, tarih) VALUES(?,?,?)",
            [rows[0].ders_id, rows[0].ogrenci_no, rows[0].tarih], () => {
              res.redirect("/itiraz-yonetim?mesaj=appeal_approved");
            });
        } else res.redirect("/itiraz-yonetim");
      });
    } else {
      res.redirect("/itiraz-yonetim?mesaj=appeal_rejected");
    }
  });
});

// ==========================================
// HAFTALIK OTOMATİK DEVAMSIZLIK MAIL RAPORU
// ==========================================
function haftalikRaporGonder() {
  db.query("SELECT * FROM ogretmenler", (err, ogretmenler) => {
    if (err || !ogretmenler.length) return;
    ogretmenler.forEach(ogretmen => {
      db.query("SELECT * FROM dersler WHERE ogretmen_adi=?", [ogretmen.isim_soyisim], (err, dersler) => {
        if (!dersler.length) return;
        let raporHTML = `<h2 style="color:#CC0000">NEU QR Yoklama — Haftalık Devamsızlık Raporu</h2>
          <p>Sayın <strong>${ogretmen.isim_soyisim}</strong>,</p>
          <p>Derslerinize ait haftalık devamsızlık özeti aşağıdadır:</p>`;
        let islem = 0;
        dersler.forEach(ders => {
          db.query(`SELECT o.isim_soyisim, o.ogrenci_no,
            COUNT(DISTINCT y.tarih) as katilim,
            ? as toplam,
            ROUND(COUNT(DISTINCT y.tarih)*100/?, 1) as yuzde
            FROM ogrenciler o
            LEFT JOIN yoklama y ON y.ogrenci_no=o.ogrenci_no AND y.ders_id=?
            GROUP BY o.ogrenci_no ORDER BY yuzde ASC`,
            [ders.toplam_ders_sayisi, ders.toplam_ders_sayisi, ders.id], (err, ogrenciler) => {
              const riskli = ogrenciler.filter(o => o.yuzde < 70);
              raporHTML += `<h3 style="margin-top:20px;color:#333;border-bottom:2px solid #CC0000;padding-bottom:5px">${ders.ders_adi}</h3>`;
              if (riskli.length === 0) {
                raporHTML += `<p style="color:green">✅ Tüm öğrencilerin devamı yeterli.</p>`;
              } else {
                raporHTML += `<p style="color:#CC0000">⚠️ ${riskli.length} öğrenci %70 devam şartını karşılamıyor:</p>
                <table style="width:100%;border-collapse:collapse;margin-top:8px">
                  <tr style="background:#CC0000;color:white"><th style="padding:8px">Öğrenci</th><th>Katılım</th><th>Yüzde</th></tr>
                  ${riskli.map(r => `<tr style="border-bottom:1px solid #eee">
                    <td style="padding:7px">${r.isim_soyisim} (${r.ogrenci_no})</td>
                    <td>${r.katilim}/${r.toplam}</td>
                    <td style="color:${r.yuzde < 50 ? '#CC0000' : '#f39c12'};font-weight:bold">%${r.yuzde}</td>
                  </tr>`).join('')}
                </table>`;
              }
              islem++;
              if (islem === dersler.length) {
                const transporter = createMailer();
                if (!transporter) {
                  return console.log("Mail ayarları yapılmadı (MAIL_ADRES/MAIL_SIFRE). Haftalık rapor gönderilmedi.");
                }
                transporter.sendMail({
                  from: `"NEU QR Yoklama" <${MAIL_ADRES}>`,
                  to: ogretmen.email,
                  subject: `📊 ${t('tr', 'common.attendance_tracking_title')} — ${new Date().toLocaleDateString(dateLocale('tr'))}`,
                  html: raporHTML
                }).catch(e => console.log("Mail hatası:", e.message));
              }
            });
        });
      });
    });
  });
}

// Her Pazartesi sabah 08:00'de çalış
function haftalikZamanlayici() {
  const simdi = new Date();
  const hedef = new Date(simdi);
  // Haftalik rapor: Pazartesi 08:00.
  // Eğer bu haftaki zaman gecmisse bir sonraki haftaya at.
  const gunFarki = (1 - hedef.getDay() + 7) % 7; // 1 = Pazartesi
  hedef.setDate(hedef.getDate() + gunFarki);
  hedef.setHours(8, 0, 0, 0);
  if (hedef <= simdi) hedef.setDate(hedef.getDate() + 7);
  const fark = hedef - simdi;
  setTimeout(() => {
    haftalikRaporGonder();
    setInterval(haftalikRaporGonder, 7 * 24 * 60 * 60 * 1000);
  }, fark);
  console.log(`Haftalik rapor ${hedef.toLocaleString('tr-TR')} tarihinde gonderilecek`);
}
haftalikZamanlayici();

// ==========================================
// HATA YAKALAMA (Sunucu çökmesini önler)
// ==========================================
app.use((err, req, res, next) => {
  console.error("❌ Uygulama hatası:", err);
  if (res.headersSent) return next(err);
  res.status(500).send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.error.title')}</title></head><body>
    <div class="navbar"><h2>${req.t('app.name')}</h2>${navLang(req)}</div>
    <div class="container"><div class="card" style="max-width:620px;margin:60px auto;text-align:center">
      <div style="font-size:4rem;margin-bottom:18px">⚠️</div>
      <h1 style="font-size:2rem;color:#CC0000;margin-bottom:10px">${req.t('common.error_occurred')}</h1>
      <p style="color:#666;margin-bottom:18px">${req.t('common.error_try_again')}</p>
      <p style="color:#aaa;font-size:0.85rem;word-break:break-word">${(process.env.NODE_ENV === "development" && err && err.message) ? err.message : ""}</p>
      <a href="/anasayfa" class="btn">${req.t('nav.back_home')}</a>
    </div></div>
  </body></html>`);
});

process.on("unhandledRejection", (reason) => {
  console.error("❌ unhandledRejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("❌ uncaughtException:", err);
});

// ==========================================
// 404 HATA SAYFASI (en sonda kalmalı)
// ==========================================
app.use((req, res) => {
  res.status(404).send(`<!DOCTYPE html><html lang="${htmlLangAttr(req.lang)}"><head>${style}<title>${req.t('page.not_found.title')}</title></head><body>
    <div class="navbar">
      <div class="navbar-brand"><div class="logo-circle">◑</div><div class="brand-text"><span>${req.t('app.university')}</span><span>${req.t('app.subtitle')}</span></div></div>
      ${navLang(req)}
    </div>
    <div class="container"><div class="card" style="max-width:500px;margin:60px auto;text-align:center">
      <div style="font-size:5rem;margin-bottom:20px">🔍</div>
      <h1 style="font-size:3rem;color:#CC0000;margin-bottom:10px">404</h1>
      <h3 style="margin-bottom:15px">${req.t('common.page_not_found')}</h3>
      <p style="color:#888;margin-bottom:25px">${req.t('common.page_not_found_desc')}</p>
      <a href="/anasayfa" class="btn">${req.t('nav.back_home')}</a>
    </div></div></body></html>`);
});

server.listen(3000, () => console.log("🚀 Çalışıyor: http://localhost:3000"));