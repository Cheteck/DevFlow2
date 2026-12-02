#!/usr/bin/env pwsh
Set-StrictMode -Version Latest
$ErrorActionPreference = "Continue"

$repoRoot = "E:\Projets\devflow"
Set-Location $repoRoot

$submodules = git submodule foreach --quiet 'echo $sm_path'
$processed = 0
$skipped = 0
$errors = @()

function Process-Submodule {
    param($submodulePath)
    $fullPath = Join-Path $repoRoot $submodulePath
    
    if (-not (Test-Path $fullPath)) {
        Write-Warning ("Sous-module introuvable: " + $submodulePath)
        return $submodulePath + ": introuvable"
    }
    
    Write-Host ("=== Traitement: " + $submodulePath) -ForegroundColor Cyan
    
    $origLoc = Get-Location
    Set-Location $fullPath
    
    $status = git status --porcelain
    if (-not $status) {
        Write-Host "  Aucun changement - ignore" -ForegroundColor Gray
        Set-Location $origLoc
        return "SKIP"
    }
    
    Write-Host "  Changements detectes:" -ForegroundColor Yellow
    $status | ForEach-Object { Write-Host ("    " + $_) }
    
    $filesToAdd = git status --porcelain | Where-Object { $_ -match '^[AMD]  ' -and $_ -notmatch '\.md$' } | ForEach-Object { $_.Substring(3) }
    $untrackedToAdd = git status --porcelain | Where-Object { $_ -match '^\?\? ' -and $_ -notmatch '\.md$' } | ForEach-Object { $_.Substring(3) }
    $allFiles = $filesToAdd + $untrackedToAdd
    
    if ($allFiles.Count -eq 0) {
        Write-Host "  Aucun fichier a commiter (seuls des .md)" -ForegroundColor Gray
        Set-Location $origLoc
        return "SKIP"
    }
    
    Write-Host ("  Fichiers a commiter: " + $allFiles.Count) -ForegroundColor Green
    
    git add $allFiles
    
    $commitMsg = "chore(" + $submodulePath + "): mise a jour automatique des fichiers sources`n`nFichiers modifies: " + $allFiles.Count + "`n[skip ci]"
    
    $commitResult = git commit -m $commitMsg 2>&1
    if ($LASTEXITCODE -ne 0) {
        Set-Location $origLoc
        return $submodulePath + ": " + $commitResult
    }
    
    Write-Host "  Commit cree" -ForegroundColor Green
    Set-Location $origLoc
    return "OK"
}

foreach ($submodulePath in $submodules) {
    $result = Process-Submodule $submodulePath
    if ($result -eq "OK") { $processed++ }
    elseif ($result -eq "SKIP") { $skipped++ }
    else { $errors += $result }
}

Write-Host "`n=== Resume ===" -ForegroundColor Cyan
Write-Host ("Traites: " + $processed) -ForegroundColor Green
Write-Host ("Ignores: " + $skipped) -ForegroundColor Gray
if ($errors.Count -gt 0) {
    Write-Host ("Erreurs: " + $errors.Count) -ForegroundColor Red
    $errors | ForEach-Object { Write-Host ("  " + $_) -ForegroundColor Red }
}

Write-Host "`n=== Traitement de la racine (hors .md) ===" -ForegroundColor Cyan
Set-Location $repoRoot

$rootStatus = git status --porcelain | Where-Object { $_ -notmatch '^\?\?.*\.md$' -and $_ -notmatch '^M.*\.md$' -and $_ -notmatch '^D.*\.md$' }

if ($rootStatus) {
    Write-Host "Changements a la racine (hors .md):" -ForegroundColor Yellow
    $rootStatus | ForEach-Object { Write-Host ("  " + $_) }
    $rootFiles = $rootStatus | ForEach-Object { $_.Substring(3) }
    git add $rootFiles
    $commitResult = git commit -m "chore(root): mise a jour fichiers de configuration et source`n`n[skip ci]" 2>&1
    if ($LASTEXITCODE -eq 0) { Write-Host "Commit racine cree" -ForegroundColor Green }
    else { Write-Host ("Erreur commit racine: " + $commitResult) -ForegroundColor Red }
} else {
    Write-Host "Aucun changement a la racine (hors .md)" -ForegroundColor Gray
}

Write-Host "`n=== Mise a jour des pointeurs de sous-modules ===" -ForegroundColor Cyan
$submodulePointerChanges = git status --porcelain | Where-Object { $_ -match '^M apps/|^M packages/|^M plugins/' }
if ($submodulePointerChanges) {
    Write-Host "Pointeurs de sous-modules mis a jour:" -ForegroundColor Yellow
    $submodulePointerChanges | ForEach-Object { Write-Host ("  " + $_) }
    git add apps/ packages/ plugins/
    $commitResult = git commit -m "chore(submodules): mise a jour des pointeurs de sous-modules`n`n[skip ci]" 2>&1
    if ($LASTEXITCODE -eq 0) { Write-Host "Commit pointeurs sous-modules cree" -ForegroundColor Green }
    else { Write-Host ("Erreur commit pointeurs: " + $commitResult) -ForegroundColor Red }
} else {
    Write-Host "Aucun pointeur de sous-module a mettre a jour" -ForegroundColor Gray
}

Write-Host "`n=== Termine ===" -ForegroundColor Cyan