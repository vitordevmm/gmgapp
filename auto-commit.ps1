$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.git')) { throw 'Este projeto ainda não está conectado ao Git.' }
$branch = (git branch --show-current).Trim()
if (-not $branch) { throw 'Nenhuma branch Git ativa.' }
Write-Host 'Observando alterações. A cada lote estável, faz commit e envia para o GitHub. Ctrl+C encerra.'
$pendingPush = $false
while ($true) {
  $activeBranch = (git branch --show-current).Trim()
  if (-not $activeBranch) { throw 'Nenhuma branch Git ativa.' }
  if ($activeBranch -ne $branch) { $branch = $activeBranch; Write-Host "Branch ativa: $branch" }
  $first = (git status --porcelain --untracked-files=normal) -join "`n"
  Start-Sleep -Seconds 10
  if (-not $first) {
    if ($pendingPush) {
      git push origin $branch
      $pendingPush = $LASTEXITCODE -ne 0
    }
    continue
  }
  $second = (git status --porcelain --untracked-files=normal) -join "`n"
  if ($first -ne $second) { continue }
  git add -A
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Falha ao preparar arquivos.'; continue }
  git diff --cached --quiet
  if ($LASTEXITCODE -eq 0) { continue }
  $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  git commit -m "Atualização automática GMG $stamp"
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Falha no commit.'; continue }
  git push origin $branch
  $pendingPush = $LASTEXITCODE -ne 0
  if ($pendingPush) { Write-Warning 'Commit local salvo; envio ao GitHub falhou. A próxima verificação tentará novamente.' }
}
