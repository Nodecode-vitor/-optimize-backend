# Deploy do Optimize Backend para VPS
$VPS = "207.58.153.234"
$KEY = "C:\Users\Vitor Gomes\.ssh\id_rsa"
$REMOTE_DIR = "/opt/optimize-backend"

Write-Host "=== Deploy Optimize Backend ===" -ForegroundColor Cyan

# Build local
Write-Host "`n1. Build TypeScript..." -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "ERRO no build!" -ForegroundColor Red; exit 1 }

# Criar pasta na VPS
Write-Host "`n2. Preparando VPS..." -ForegroundColor Yellow
ssh -i $KEY -o StrictHostKeyChecking=no root@$VPS "mkdir -p $REMOTE_DIR/prompts"

# Enviar arquivos
Write-Host "`n3. Enviando arquivos..." -ForegroundColor Yellow
scp -i $KEY -r dist package.json .env root@${VPS}:$REMOTE_DIR/

# Enviar prompts (se existirem)
if (Test-Path "prompts") {
    scp -i $KEY -r prompts root@${VPS}:$REMOTE_DIR/
}

# Instalar dependencias e reiniciar
Write-Host "`n4. Instalando e reiniciando..." -ForegroundColor Yellow
ssh -i $KEY -o StrictHostKeyChecking=no root@$VPS @"
cd $REMOTE_DIR
npm install --production
pm2 delete optimize-backend 2>/dev/null || true
pm2 start dist/index.js --name optimize-backend
pm2 save
echo 'Deploy concluido!'
"@

Write-Host "`n Deploy finalizado!" -ForegroundColor Green
Write-Host "  Health: http://${VPS}:3201/health" -ForegroundColor Cyan
