@echo off
setlocal EnableExtensions EnableDelayedExpansion
title NEU QR Yoklama
color 0A

echo.
echo  ==========================================
echo   NEAR EAST UNIVERSITY - QR Yoklama
echo  ==========================================
echo.

rem Proje klasorunu bu .bat dosyasinin bulundugu yerden al
set "PROJE=%~dp0"
if "%PROJE:~-1%"=="\" set "PROJE=%PROJE:~0,-1%"

set "LOGDOSYA=%TEMP%\cf_log.txt"
set "CLOUDFLARED_EXE=%USERPROFILE%\Downloads\cloudflared-windows-amd64.exe"

if not exist "%PROJE%\server.js" (
  echo  HATA: Proje klasoru bulunamadi: %PROJE%
  echo  Lutfen bu .bat dosyasini proje klasorunde tutun.
  pause
  exit /b 1
)

if exist "%LOGDOSYA%" del "%LOGDOSYA%"
taskkill /f /im node.exe >nul 2>&1

echo  [0/4] MySQL kontrol ediliyor...
netstat -an | findstr ":3306" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto MYSQL_HAZIR

if not exist "C:\xampp\mysql_start.bat" (
  echo  HATA: MySQL calismiyor ve XAMPP bulunamadi.
  echo  Cozum: XAMPP kurup MySQL'i baslatin.
  pause
  exit /b 1
)

echo  MySQL kapali, XAMPP MySQL baslatiliyor...
start "XAMPP MySQL" /MIN cmd /c "C:\xampp\mysql_start.bat"
set /a MYSQL_DENEME=0

:MYSQL_BEKLE
timeout /t 2 /nobreak >nul
set /a MYSQL_DENEME+=1
netstat -an | findstr ":3306" | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
  if !MYSQL_DENEME! lss 20 goto MYSQL_BEKLE
  echo  HATA: MySQL baslatilamadi. XAMPP Control Panel'den MySQL'i acin.
  pause
  exit /b 1
)
echo  MySQL hazir.
goto MYSQL_DEVAM

:MYSQL_HAZIR
echo  MySQL zaten calisiyor.

:MYSQL_DEVAM

echo  [1/4] Cloudflare baslatiliyor...
if exist "%CLOUDFLARED_EXE%" (
  start "" cmd /c ""%CLOUDFLARED_EXE%" tunnel --url http://localhost:3000 > "%LOGDOSYA%" 2>&1"
) else (
  where cloudflared >nul 2>&1
  if errorlevel 1 (
    echo  HATA: cloudflared bulunamadi.
    echo  Cozum: cloudflared.exe dosyasini Downloads klasorune koyun
    echo  veya PATH'e cloudflared komutunu ekleyin.
    pause
    exit /b 1
  )
  start "" cmd /c "cloudflared tunnel --url http://localhost:3000 > ^"%LOGDOSYA%^" 2>&1"
)

echo  [2/4] URL bekleniyor...
set "URL="
set /a DENEME=0

:BEKLE
timeout /t 2 /nobreak >nul
set /a DENEME+=1
for /f "delims=" %%L in ('findstr /i "trycloudflare.com" "%LOGDOSYA%" 2^>nul') do (
  for %%W in (%%L) do (
    echo %%W | findstr /i "^https://" >nul 2>&1
    if not errorlevel 1 set "URL=%%W"
  )
)

if "%URL%"=="" (
  if %DENEME% lss 30 goto BEKLE
  echo  HATA: URL alinamadi.
  echo  Cloudflared log: %LOGDOSYA%
  pause
  exit /b 1
)

echo  URL: %URL%
echo  [3/4] Sunucu baslatiliyor...
start "QR Sunucu" cmd /k "cd /d ""%PROJE%"" && set BASE_URL=%URL% && node server.js"

echo.
echo  ==========================================
echo   SISTEM HAZIR
echo   Ogretmen : http://localhost:3000/admin-giris
echo   Ogrenci  : %URL%
echo  ==========================================
echo.
echo  QR Sunucu penceresini acik birakin.
echo.
pause
