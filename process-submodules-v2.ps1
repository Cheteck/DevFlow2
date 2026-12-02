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
    
    # Get all files to add (modified, deleted, untracked) except .md
    $filesToAdd = @()
    git status --porcelain | ForEach-Object {
        $line = $_
        if ($line -match '^[AMD]  ' -and $line -notmatch '\.md$') {
            $filesToAdd += $line.Substring(3)
        } elseif ($line -match '^\?\? ' -and $line -notmatch '\.md$') {
            $filesToAdd += $line.Substring(3)
        }
    }
    
    if ($filesToAdd.Count -eq 0) {
        Write-Host "  Aucun fichier a commiter (seuls des .md)" -ForegroundColor Gray
        Set-Location $origLoc
        return "SKIP"
    }
    
    Write-Host ("  Fichiers a commiter: " + $filesToAdd.Count) -ForegroundColor Green
    
    # Add files - use git add for each to handle deleted files
    foreach ($f in $filesToAdd) {
        if (Test-Path $f) {
            git add $f 2>$null
        } else {
            git rm --cached $f 2>$null
            git add $f 2>$null
        }
    }
    
    # Write commit message to temp file to avoid quoting issues
    $msgFile = [IO.Path]::GetTempFileName()
    $msg = "chore(" + $submodulePath + "): mise a jour automatique des fichiers sources`n`nFichiers modifies: " + $filesToAdd.Count + "`n[skip ci]"
    [IO.File]::WriteAllText($msgFile, $msg)
    
    $commitResult = git commit -F $msgFile 2>&1
    Remove-Item $msgFile -Force
    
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

# Traiter la racine (hors .md)
Write-Host "`n=== Traitement de la racine (hors .md) ===" -ForegroundColor Cyan
Set-Location $repoRoot

$rootStatus = git status --porcelain | Where-Object { 
    $_ -notmatch '^\?\?.*\.md$' -and 
    $_ -notmatch '^M.*\.md$' -and
    $_ -notmatch '^D.*\.md$' -and
    $_ -notmatch '^MM.*\.md$'
}

if ($rootStatus) {
    Write-Host "Changements a la racine (hors .md):" -ForegroundColor Yellow
    $rootStatus | ForEach-Object { Write-Host ("  " + $_) }
    
    $rootFiles = @()
    $rootStatus | ForEach-Object {
        $line = $_
        $f = $line.Substring(3)
        $rootFiles += $f
    }
    
    foreach ($f in $rootFiles) {
        if (Test-Path $f) {
            git add $f 2>$null
        } else {
            git rm --cached $f 2>$null
            git add $f 2>$null
        }
    }
    
    $msgFile = [IO.Path]::GetTempFileName()
    [IO.File]::WriteAllText($msgFile, "chore(root): mise a jour fichiers de configuration et source`n`n[skip ci]")
    $commitResult = git commit -F $msgFile 2>&1
    Remove-Item $msgFile -Force
    
    if ($LASTEXITCODE -eq 0) { Write-Host "Commit racine cree" -ForegroundColor Green }
    else { Write-Host ("Erreur commit racine: " + $commitResult) -ForegroundColor Red }
} else {
    Write-Host "Aucun changement a la racine (hors .md)" -ForegroundColor Gray
}

# Mettre a jour les pointeurs de sous-modules
Write-Host "`n=== Mise a jour des pointeurs de sous-modules ===" -ForegroundColor Cyan
$submodulePointerChanges = git status --porcelain | Where-Object { $_ -match '^M apps/|^M packages/|^M plugins/' }
if ($submodulePointerChanges) {
    Write-Host "Pointeurs de sous-modules mis a jour:" -ForegroundColor Yellow
    $submodulePointerChanges | ForEach-Object { Write-Host ("  " + $_) }
    git add apps/ packages/ plugins/
    $msgFile = [IO.Path]::GetTempFileName()
    [IO.File]::WriteAllText($msgFile, "chore(submodules): mise a jour des pointeurs de sous-modules`n`n[skip ci]")
    $commitResult = git commit -F $msgFile 2>&1
    Remove-Item $msgFile -Force
    if ($LASTEXITCODE -eq 0) { Write-Host "Commit pointeurs sous-modules cree" -ForegroundColor Green }
    else { Write-Host ("Erreur commit pointeurs: " + $commitResult) -ForegroundColor Red }
} else {
    Write-Host "Aucun pointeur de sous-module a mettre a jour" -ForegroundColor Gray
}

Write-Host "`n=== Termine ===" -ForegroundColor Cyan