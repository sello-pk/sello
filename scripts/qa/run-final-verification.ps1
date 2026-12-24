<#
Owner-run release verification. Run from the repository root in Windows PowerShell 5+.
Test environment switches read by server/tests (git grep inventory):
SELLO_AUTO_BROWSER, SELLO_AUTO_COMPARE_MAIN, SELLO_AUTO_PHASE, SELLO_BLOG_BASELINE_ROOT,
SELLO_BLOG_BROWSER, SELLO_BLOG_STAGE, SELLO_CEO_BROWSER, SELLO_CEO_SKIP_PACK,
SELLO_CEO_WIDTHS, SELLO_HARDEN_BROWSER, SELLO_INCIDENT_BROWSER, SELLO_PAYMENT_BROWSER,
SELLO_RECOVERY_ONLY, SELLO_RECOVERY_WIDTHS, SELLO_TERMS_BROWSER, SELLO_TEST_BUILT_CLIENT,
SELLO_TEST_URI. The full-suite run enables the established full-run flags listed below.
#>
[CmdletBinding()]
param([switch]$ConfirmDocumentedTestSigningException)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$evidence = Join-Path $root 'qa-evidence/final'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$backendLog = Join-Path $evidence 'backend.log'
$buildLog = Join-Path $evidence 'client-build.log'
$lintCurrentLog = Join-Path $evidence 'lint-current.json'
$lintMainLog = Join-Path $evidence 'lint-origin-main.json'
$lintLog = Join-Path $evidence 'lint-comparison.log'
$secretLog = Join-Path $evidence 'secret-scan.txt'
$summaryJson = Join-Path $evidence 'summary.json'
$summaryMd = Join-Path $evidence 'summary.md'
$checks = [ordered]@{}
$backend = @{ tests = 0; passed = 0; failed = 0; skipped = 0; cancelled = 0 }
$moduleCount = 0
$lintCounts = @{ errors = 0; warnings = 0; newDiagnostics = 0 }
$baselineWorktree = $null
$worktreeAdded = $false

function Set-Check([string]$Name, [string]$Status, [string]$Detail) {
  $script:checks[$Name] = [ordered]@{ status = $Status; detail = $Detail }
  Write-Host ("{0}: {1} - {2}" -f $Name, $Status, $Detail)
}
function Write-Summary([string]$Verdict) {
  $record = [ordered]@{
    timestamp = (Get-Date).ToUniversalTime().ToString('o')
    branch = (& git branch --show-current).Trim()
    commit = (& git rev-parse HEAD).Trim()
    checks = $checks
    backend = $backend
    clientBuild = @{ modules = $moduleCount; log = 'qa-evidence/final/client-build.log' }
    lint = $lintCounts
    logs = @('qa-evidence/final/backend.log','qa-evidence/final/client-build.log','qa-evidence/final/lint-current.json','qa-evidence/final/lint-origin-main.json','qa-evidence/final/lint-comparison.log','qa-evidence/final/secret-scan.txt')
    evidenceFolders = @('qa-evidence/ceo-pack/after','qa-evidence/ceo-pack/before') + @(Get-ChildItem (Join-Path $root 'qa-evidence/ceo-pack') -Directory -Filter 'incident_*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName.Substring($root.Length+1).Replace('\\','/') })
    walkthroughVideos = @(Get-ChildItem (Join-Path $root 'qa-evidence/ceo-pack') -Recurse -File -Filter '*.webm' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName.Substring($root.Length+1).Replace('\\','/') })
    verdict = $Verdict
  }
  $record | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 $summaryJson
  $lines = @('# Final verification summary','',("- UTC: {0}" -f $record.timestamp),("- Branch: {0}" -f $record.branch),("- Commit: {0}" -f $record.commit),'',('| Check | Result | Detail |'),'|---|---|---|')
  foreach ($key in $checks.Keys) { $v=$checks[$key]; $lines += "| $key | $($v.status) | $($v.detail.Replace('|','/')) |" }
  $lines += @('',("Backend totals: tests {0}, passed {1}, failed {2}, skipped {3}, cancelled {4}." -f $backend.tests,$backend.passed,$backend.failed,$backend.skipped,$backend.cancelled),("Client build modules: {0}." -f $moduleCount),("Lint: {0} errors, {1} warnings, {2} new diagnostics." -f $lintCounts.errors,$lintCounts.warnings,$lintCounts.newDiagnostics),'','Evidence folders: `qa-evidence/ceo-pack/before/`, `qa-evidence/ceo-pack/after/`, `qa-evidence/ceo-pack/incident_fa477c60fb34/`.','',("Final verdict: **{0}**" -f $Verdict))
  $lines += @('', '## Final 40 lines of backend.log', '', '```text')
  if (Test-Path -LiteralPath $backendLog) { $lines += @(Get-Content -LiteralPath $backendLog -Tail 40) } else { $lines += 'NOT RUN: backend.log was not created.' }
  $lines += '```'
  $lines | Set-Content -Encoding UTF8 $summaryMd
}

try {
  $branch = (& git branch --show-current).Trim()
  Write-Host "Branch: $branch"
  Write-Host 'Git status --short:'
  & git status --short
  Write-Host 'Last 5 commits:'
  & git log -5 --oneline
  $dirty = @(& git status --porcelain=v1 --untracked-files=all)
  if ($dirty.Count -gt 0) { Set-Check 'clean-working-tree' 'FAIL' 'Commit or stash tracked/unignored changes, then rerun.'; throw 'Working tree is not clean.' }
  Set-Check 'clean-working-tree' 'PASS' 'No tracked or unignored changes.'

  $inspect = & docker inspect --format '{{.State.Running}}' sello-mongo-test 2>$null
  if ($LASTEXITCODE -ne 0 -or $inspect.Trim() -ne 'true') { Set-Check 'docker-container' 'FAIL' 'Container missing or stopped. Fix: docker start sello-mongo-test'; throw 'Docker container check failed.' }
  Set-Check 'docker-container' 'PASS' 'sello-mongo-test is running.'
  $port = Test-NetConnection 127.0.0.1 -Port 27151 -WarningAction SilentlyContinue
  if (-not $port.TcpTestSucceeded) { Set-Check 'mongo-port' 'FAIL' '127.0.0.1:27151 is closed. Fix: docker restart sello-mongo-test; inspect with docker port sello-mongo-test'; throw 'Mongo port check failed.' }
  Set-Check 'mongo-port' 'PASS' '127.0.0.1:27151 accepts TCP connections.'
  $helloText = & docker exec sello-mongo-test mongosh --quiet --port 27151 --eval 'JSON.stringify(db.adminCommand({hello:1}))' 2>$null
  if ($LASTEXITCODE -ne 0) { Set-Check 'mongo-hello' 'FAIL' 'mongosh hello failed. Fix: docker restart sello-mongo-test'; throw 'Mongo hello check failed.' }
  $hello = ($helloText | Out-String | ConvertFrom-Json)
  if (-not $hello.isWritablePrimary -or $hello.setName -ne 'partner-qa' -or $hello.primary -ne '127.0.0.1:27151') { Set-Check 'mongo-hello' 'FAIL' 'Expected writable partner-qa primary at 127.0.0.1:27151. Fix: docker restart sello-mongo-test'; throw 'Replica-set hello check failed.' }
  Set-Check 'mongo-hello' 'PASS' 'partner-qa writable primary verified via docker exec mongosh.'

  $env:SELLO_TEST_URI = 'mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa'
  $resolvedDb = ([Uri]$env:SELLO_TEST_URI.Replace('mongodb://','http://')).AbsolutePath.Trim('/').Split('?')[0]
  if ($resolvedDb -ne 'sello_test') { Set-Check 'database-guard' 'FAIL' 'Resolved database is not sello_test.'; throw 'Database guard refused to run.' }
  $env:NODE_OPTIONS = '--max-old-space-size=4096'
  $env:SELLO_INCIDENT_BROWSER = 'true'; $env:SELLO_TERMS_BROWSER = 'true'; $env:SELLO_TEST_BUILT_CLIENT = 'true'
  $env:SELLO_AUTO_BROWSER = 'true'; $env:SELLO_BLOG_BROWSER = 'true'; $env:SELLO_HARDEN_BROWSER = 'true'; $env:SELLO_PAYMENT_BROWSER = 'true'
  $env:SELLO_CEO_BROWSER = 'true'; $env:SELLO_CEO_WIDTHS = '1366,390'; $env:SELLO_CEO_SKIP_PACK = 'false'
  Set-Check 'database-guard' 'PASS' 'Process-only URI resolves exactly to sello_test.'

  Push-Location (Join-Path $root 'server')
  try {
    $nodeVersionText = (& node --version).Trim()
    Write-Host "Node version: $nodeVersionText"
    $nodeVersion = [version]$nodeVersionText.TrimStart('v')
    $usesMockModule = @(Get-ChildItem tests -Filter '*.test.js' -Recurse | Select-String -Pattern '\bmock\.module\b' -List).Count -gt 0
    $supportsTestModuleMocks = ($nodeVersion.Major -gt 22 -or ($nodeVersion.Major -eq 22 -and $nodeVersion -ge [version]'22.3.0'))
    $testArgs = @('--test','--test-concurrency=1')
    if ($usesMockModule -and $supportsTestModuleMocks) { $testArgs = @('--experimental-test-module-mocks') + $testArgs; Write-Host 'Using --experimental-test-module-mocks (Node >=22.3 and mock.module is imported).' }
    elseif ($usesMockModule) { Write-Host 'Omitting --experimental-test-module-mocks (Node is older than 22.3).' }
    else { Write-Host 'Omitting --experimental-test-module-mocks (no test imports mock.module).' }
    & node @testArgs 2>&1 | Tee-Object -FilePath $backendLog; $testExit=$LASTEXITCODE
  } finally { Pop-Location }
  $raw = Get-Content $backendLog -Raw
  foreach ($pair in @(@('tests','tests'),@('pass','passed'),@('fail','failed'),@('skipped','skipped'),@('cancelled','cancelled'))) {
    $summaryMatches = [regex]::Matches($raw, "(?m)^.*\b$($pair[0])\s+(\d+)\s*$")
    if ($summaryMatches.Count -gt 0) { $backend[$pair[1]]=[int]$summaryMatches[$summaryMatches.Count-1].Groups[1].Value }
  }
  $backendOk = ($testExit -eq 0 -and $backend.tests -gt 0 -and $backend.failed -eq 0 -and $backend.skipped -eq 0 -and $backend.cancelled -eq 0)
  Set-Check 'backend-suite' $(if($backendOk){'PASS'}else{'FAIL'}) ("tests={0}, pass={1}, fail={2}, skipped={3}, cancelled={4}" -f $backend.tests,$backend.passed,$backend.failed,$backend.skipped,$backend.cancelled)

  Push-Location (Join-Path $root 'client')
  try { & node scripts/build-sandbox-qa.mjs 2>&1 | Tee-Object -FilePath $buildLog; $buildExit=$LASTEXITCODE } finally { Pop-Location }
  $buildRaw=Get-Content $buildLog -Raw
  if ($buildRaw -match '(?m)✓\s+(\d+) modules transformed') { $moduleCount=[int]$Matches[1] }
  Set-Check 'client-build' $(if($buildExit -eq 0 -and $moduleCount -gt 0){'PASS'}else{'FAIL'}) ("exit=$buildExit; modules=$moduleCount")

  $client=Join-Path $root 'client'
  Push-Location $client
  try { & .\node_modules\.bin\eslint.cmd . -f json 2>$null | Set-Content -Encoding UTF8 $lintCurrentLog; $lintCurrentExit=$LASTEXITCODE } finally { Pop-Location }
  & git fetch origin 2>&1 | Tee-Object -FilePath $lintLog
  if ($LASTEXITCODE -ne 0) { throw 'git fetch origin failed; lint baseline was not updated.' }
  $originMainCommit = (& git rev-parse origin/main).Trim()
  Write-Host "origin/main commit: $originMainCommit"
  Set-Check 'origin-main-baseline' 'PASS' "Fetched origin; origin/main is $originMainCommit."
  $tempRoot=Join-Path $env:TEMP ('sello-main-lint-'+[guid]::NewGuid().ToString('N'))
  $baselineWorktree=Join-Path $tempRoot 'worktree'
  New-Item -ItemType Directory -Force $tempRoot | Out-Null
  & git worktree add --detach $baselineWorktree origin/main 2>&1 | Tee-Object -FilePath $lintLog
  if ($LASTEXITCODE -ne 0) { throw 'Could not create origin/main lint worktree.' }; $worktreeAdded=$true
  Push-Location (Join-Path $baselineWorktree 'client')
  try { & npm ci --ignore-scripts --no-audit --no-fund 2>&1 | Tee-Object -Append -FilePath $lintLog; if($LASTEXITCODE -ne 0){throw 'npm ci failed in baseline worktree.'}; & .\node_modules\.bin\eslint.cmd . -f json 2>$null | Set-Content -Encoding UTF8 $lintMainLog; $lintMainExit=$LASTEXITCODE } finally { Pop-Location }
  $cur=Get-Content $lintCurrentLog -Raw | ConvertFrom-Json; $base=Get-Content $lintMainLog -Raw | ConvertFrom-Json
  function Convert-Diagnostics($items,$prefix) { $out=@(); foreach($file in $items){ foreach($m in $file.messages){ $path=$file.filePath; if($path.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){$path=$path.Substring($prefix.Length).TrimStart('\','/')}; $out += [pscustomobject]@{key=($path+'|'+$m.ruleId+'|'+$m.message+'|'+$m.severity);severity=[int]$m.severity} } }; return $out }
  $curDiag=Convert-Diagnostics $cur $client; $baseClient=Join-Path $baselineWorktree 'client'; $baseDiag=Convert-Diagnostics $base $baseClient
  $lintCounts.errors=@($curDiag|Where-Object severity -eq 2).Count; $lintCounts.warnings=@($curDiag|Where-Object severity -eq 1).Count
  $baseCounts=@{}; foreach($d in $baseDiag){if(!$baseCounts.ContainsKey($d.key)){$baseCounts[$d.key]=0};$baseCounts[$d.key]++}; $new=0; foreach($d in $curDiag){if($baseCounts.ContainsKey($d.key) -and $baseCounts[$d.key] -gt 0){$baseCounts[$d.key]--}else{$new++}}; $lintCounts.newDiagnostics=$new
  Set-Check 'client-lint-comparison' $(if($new -eq 0){'PASS'}else{'FAIL'}) ("errors=$($lintCounts.errors); warnings=$($lintCounts.warnings); new=$new")
  Remove-Item -LiteralPath (Join-Path $baselineWorktree 'client/node_modules') -Recurse -ErrorAction SilentlyContinue
  & git worktree remove $baselineWorktree
  if($LASTEXITCODE -ne 0){throw 'Could not remove clean baseline worktree.'}; $worktreeAdded=$false; Remove-Item -LiteralPath $tempRoot -Recurse -ErrorAction SilentlyContinue

  # This one test file contains the controlled Safepay test-signing fixture. A match there is always surfaced as needs review; it never silently passes.
  $documentedExceptionFiles = @('server/tests/productionIncidents.integration.test.js')
  $secretMatches=@(); $diff=& git diff --unified=0 origin/main...HEAD
  $relative=''; $newLine=0
  foreach($line in $diff){
    if($line.StartsWith('+++ b/')){ $relative=$line.Substring(6); if($relative -match '(^|/)\.env(?:\.|$)' -and (& git diff --name-status origin/main...HEAD -- $relative) -match '^A\s'){$secretMatches += [pscustomobject]@{file=$relative;line=1;rule='added-env-file';documentedException=$false}}; continue }
    if($line -match '^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@'){$newLine=[int]$Matches[1];continue}
    if($line.StartsWith('+') -and -not $line.StartsWith('+++')){
      $value=$line.Substring(1); $rules=@()
      if($value -match '(?i)mongodb(?:\+srv)?://[^\s:@/]+:[^\s@/]+@'){$rules+='credentialed-mongo-uri'}
      if($value -match '-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'){$rules+='private-key'}
      if($value -match '(?i)(?:token|secret|api[_-]?key)\s*[:=]\s*["''][A-Za-z0-9_\-/+=]{32,}'){$rules+='long-token'}
      if($documentedExceptionFiles -contains $relative -and $value -match '(?i)createHmac\s*\('){$rules+='documented-test-signing-value'}
      foreach($rule in $rules){$secretMatches += [pscustomobject]@{file=$relative;line=$newLine;rule=$rule;documentedException=($documentedExceptionFiles -contains $relative -and $rule -eq 'documented-test-signing-value')}}
      $newLine++
    }
    elseif($line.StartsWith(' ')){$newLine++}
  }
  $secretLines=@(); foreach($match in $secretMatches){$state=if($match.documentedException){'needs review'}else{'FAIL'};$entry="{0}:{1} rule={2} status={3}" -f $match.file,$match.line,$match.rule,$state;$secretLines += $entry;Write-Host $entry}
  $secretLines | Set-Content -Encoding UTF8 $secretLog
  $unapprovedMatches=@($secretMatches|Where-Object {-not $_.documentedException})
  $needsReview=@($secretMatches|Where-Object {$_.documentedException})
  if($unapprovedMatches.Count){Set-Check 'secret-scan' 'FAIL' "$($unapprovedMatches.Count) unapproved match(es); see secret-scan.txt (file, line, rule only)."}
  elseif($needsReview.Count -and -not $ConfirmDocumentedTestSigningException){Set-Check 'secret-scan' 'NOT READY' "$($needsReview.Count) documented test-signing match(es) need owner review. Rerun with -ConfirmDocumentedTestSigningException only after review."}
  elseif($needsReview.Count){Set-Check 'secret-scan' 'PASS' "Owner confirmed $($needsReview.Count) documented test-signing match(es); details remain listed in secret-scan.txt."}
  else {Set-Check 'secret-scan' 'PASS' 'No targeted secret patterns found.'}
  $ceoOk=($backendOk -and $raw -match 'CEO raw paired Admin and public screenshot pack' -and $raw -match 'CEO dealer complete connected workflow' -and $raw -match 'CEO garage complete connected workflow')
  Set-Check 'ceo-pack-and-walkthrough' $(if($ceoOk){'PASS'}else{'FAIL'}) $(if($ceoOk){'Full-suite CEO browser tests ran at 1366 and 390 px; see qa-evidence/ceo-pack/.'}else{'CEO pack/dealer/garage browser test results were not all found in the backend log.'})
} catch {
  Write-Host ("Verification stopped: {0}" -f $_.Exception.Message) -ForegroundColor Red
} finally {
  if ($worktreeAdded -and $baselineWorktree) { Remove-Item -LiteralPath (Join-Path $baselineWorktree 'client/node_modules') -Recurse -ErrorAction SilentlyContinue; & git worktree remove $baselineWorktree 2>$null | Out-Null }
  $failed=@($checks.Values|Where-Object status -ne 'PASS')
  $verdict=if($failed.Count -eq 0){'READY'}else{'NOT READY'}
  Write-Summary $verdict
  Write-Host "Final verdict: $verdict"
  if($verdict -ne 'READY'){exit 1}
}
