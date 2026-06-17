-- QR Yoklama - Kurulum SQL (MySQL / MariaDB)
-- XAMPP phpMyAdmin üzerinden çalıştırabilirsiniz.

CREATE DATABASE IF NOT EXISTS qr_yoklama
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE qr_yoklama;

-- Öğrenciler
CREATE TABLE IF NOT EXISTS ogrenciler (
  id INT AUTO_INCREMENT PRIMARY KEY,
  isim_soyisim VARCHAR(120) NOT NULL,
  ogrenci_no VARCHAR(50) NOT NULL UNIQUE,
  sifre VARCHAR(255) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Öğretmenler
CREATE TABLE IF NOT EXISTS ogretmenler (
  id INT AUTO_INCREMENT PRIMARY KEY,
  isim_soyisim VARCHAR(120) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  sifre VARCHAR(255) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Dersler
CREATE TABLE IF NOT EXISTS dersler (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ders_adi VARCHAR(150) NOT NULL,
  ogretmen_adi VARCHAR(120) NOT NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  toplam_ders_sayisi INT DEFAULT 14,
  baslangic_saati TIME NULL,
  bitis_saati TIME NULL,
  aktif_token VARCHAR(64) NULL,
  token_expiry DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ogretmen_adi (ogretmen_adi)
) ENGINE=InnoDB;

-- Ders-Öğrenci eşleştirme
CREATE TABLE IF NOT EXISTS ders_ogrenci (
  ders_id INT NOT NULL,
  ogrenci_no VARCHAR(50) NOT NULL,
  PRIMARY KEY (ders_id, ogrenci_no),
  CONSTRAINT fk_do_ders FOREIGN KEY (ders_id) REFERENCES dersler(id) ON DELETE CASCADE,
  CONSTRAINT fk_do_ogr FOREIGN KEY (ogrenci_no) REFERENCES ogrenciler(ogrenci_no) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Yoklama
CREATE TABLE IF NOT EXISTS yoklama (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ders_id INT NOT NULL,
  ogrenci_no VARCHAR(50) NOT NULL,
  tarih DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- aynı gün içinde aynı derse 1 kayıt kuralı (generated column)
  tarih_gun DATE GENERATED ALWAYS AS (DATE(tarih)) STORED,
  foto MEDIUMTEXT NULL,
  kayit_ip VARCHAR(50) NULL,
  CONSTRAINT fk_y_ders FOREIGN KEY (ders_id) REFERENCES dersler(id) ON DELETE CASCADE,
  CONSTRAINT fk_y_ogr FOREIGN KEY (ogrenci_no) REFERENCES ogrenciler(ogrenci_no) ON DELETE CASCADE,
  UNIQUE KEY uq_yoklama_gun (ders_id, ogrenci_no, tarih_gun),
  INDEX idx_yoklama_ders (ders_id),
  INDEX idx_yoklama_tarih (tarih)
) ENGINE=InnoDB;

-- Sistem logları
CREATE TABLE IF NOT EXISTS sistem_loglari (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kullanici_tip VARCHAR(30) NOT NULL,
  kullanici_id INT NULL,
  kullanici_adi VARCHAR(150) NULL,
  islem VARCHAR(255) NOT NULL,
  ip_adresi VARCHAR(50) NULL,
  tarih DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_log_tarih (tarih)
) ENGINE=InnoDB;

-- Şifre sıfırlama
CREATE TABLE IF NOT EXISTS sifre_sifirlama (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(120) NOT NULL,
  token VARCHAR(128) NOT NULL UNIQUE,
  kullanildi TINYINT(1) NOT NULL DEFAULT 0,
  olusturma_tarihi DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ss_email (email),
  INDEX idx_ss_olusturma (olusturma_tarihi)
) ENGINE=InnoDB;

-- Duyurular
CREATE TABLE IF NOT EXISTS duyurular (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ogretmen_id INT NOT NULL,
  baslik VARCHAR(150) NOT NULL,
  icerik TEXT NOT NULL,
  tarih DATETIME DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_duyuru_ogretmen FOREIGN KEY (ogretmen_id) REFERENCES ogretmenler(id) ON DELETE CASCADE,
  INDEX idx_duyuru_tarih (tarih)
) ENGINE=InnoDB;

-- İtirazlar
CREATE TABLE IF NOT EXISTS itirazlar (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ogrenci_no VARCHAR(50),
  ogrenci_ad VARCHAR(100),
  ders_id INT,
  ders_adi VARCHAR(100),
  tarih DATE,
  aciklama TEXT,
  durum ENUM('bekliyor','onaylandi','reddedildi') DEFAULT 'bekliyor',
  olusturma_tarihi DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_itiraz_durum (durum),
  INDEX idx_itiraz_ogr (ogrenci_no)
) ENGINE=InnoDB;

