@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    python -m venv .venv || goto hata
)
".venv\Scripts\python.exe" -c "import flask" 2>nul || (
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto hata
)
echo Tarayicida http://127.0.0.1:5000 adresini acin.
".venv\Scripts\python.exe" app.py
pause
exit /b
:hata
echo Kurulum tamamlanamadi. Python 3.10 veya ustunu ve internet baglantisini kontrol edin.
pause
exit /b 1
