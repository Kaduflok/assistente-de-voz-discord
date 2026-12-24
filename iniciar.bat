@echo off
cd /d "%~dp0"
if not exist .env (
  copy .env.exemplo .env >nul
  echo Preencha o token do bot e a chave da IA no arquivo que vai abrir, salve, feche e rode de novo.
  notepad .env
  exit /b
)
if not exist node_modules call npm ci || goto erro
if not exist models\sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8 call npm run baixar || goto erro
node src\index.js
pause
exit /b
:erro
echo Nao consegui instalar. Veja o erro acima e o README.md.
pause
