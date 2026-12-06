param([Parameter(Mandatory=$true)][string]$Revision)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$ctr='ks-step12j-supabase'
$src='ks_integration'
$usr='supabase_admin'
$repo=Join-Path $env:USERPROFILE 'Desktop\kristalstreams'
$tag=[Guid]::NewGuid().ToString('N').Substring(0,12)
$db='ks_native_'+$tag
$remote='/tmp/ks-native-'+$tag
$work=Join-Path $env:USERPROFILE ('Desktop\KS-Native-DB-Rehearsal-'+$tag)
$log=Join-Path $work 'rehearsal.log'
$job=$null
$created=$false
$success=$false
function Run {
 param([string]$Exe,[string[]]$Argv,[switch]$Quiet)
 $old=$ErrorActionPreference
 try {
  $ErrorActionPreference='Continue'
  $lines=& $Exe @Argv 2>&1
  $code=$LASTEXITCODE
 } finally {$ErrorActionPreference=$old}
 $out=($lines | ForEach-Object {$_.ToString()}) -join [Environment]::NewLine
 if($code -ne 0 -or -not $Quiet){if($out){Add-Content -LiteralPath $log -Value $out;Write-Host $out}}
 if($code -ne 0){throw "$Exe exited $code. See $log"}
 return $out
}
function D {
 param([string[]]$Argv,[switch]$Quiet)
 Run -Exe 'docker.exe' -Argv $Argv -Quiet:$Quiet
}
function P {
 param([string]$Sql,[string]$File,[switch]$Quiet)
 $av=@('exec',$ctr,'psql','-X','-h','/var/run/postgresql','-U',$usr,'-d',$db,'-v','ON_ERROR_STOP=1','-At')
 if($File){$av+=@('-f',"$remote/$File")}else{$av+=@('-c',$Sql)}
 D -Argv $av -Quiet:$Quiet
}
try {
 New-Item -ItemType Directory -Path $work | Out-Null
 Set-Content -LiteralPath $log -Value 'Native schema-only rehearsal; no production connection.'
 if($Revision -notmatch '^[0-9a-f]{40}$'){throw 'Pinned rehearsal revision required'}
 if($env:DOCKER_HOST -or $env:DOCKER_CONTEXT){throw 'Docker host/context override present; refusing rehearsal'}
 $ctx=(D -Argv @('context','show') -Quiet).Trim()
 if($ctx -notin @('default','desktop-linux')){throw 'Unknown Docker context'}
 $endpoint=(D -Argv @('context','inspect',$ctx,'--format','{{.Endpoints.docker.Host}}') -Quiet).Trim()
 if($endpoint -notmatch '^npipe:////\./pipe/' -and $endpoint -notmatch '^unix:///'){throw 'Refusing nonlocal Docker endpoint'}
 $running=(D -Argv @('inspect','--format','{{.State.Running}}',$ctr) -Quiet).Trim()
 if($running -ne 'true'){throw 'Previous local rehearsal container is not running'}
 $identity=(D -Argv @('exec',$ctr,'psql','-X','-h','/var/run/postgresql','-U',$usr,'-d',$src,'-At','-v','ON_ERROR_STOP=1','-c',"select current_database()||'|'||(inet_server_addr() is null)::text||'|'||(current_setting('server_version_num')::int/10000)::text") -Quiet).Trim()
 if($identity -ne 'ks_integration|true|15'){throw "Unexpected local PostgreSQL identity: $identity"}
 $files=@{}
 foreach($stage in @('storage','completion','credential','billing','confirmation')){$f="ks-live-$stage-candidate.sql";$files[$f]="payment-release/sql/$f"}
 foreach($f in @('native-preflight.sql','native-rollback-install.sql','native-commit-install.sql','native-seed.sql','native-concurrency-rejection.sql','native-complete.sql')){$files[$f]="payment-release/native/$f"}
 foreach($f in $files.Keys){
  $content=Run -Exe 'git.exe' -Argv @('-C',$repo,'show',("$Revision"+':'+$files[$f])) -Quiet
  [IO.File]::WriteAllText((Join-Path $work $f),$content,(New-Object Text.UTF8Encoding($false)))
 }
 D -Argv @('exec',$ctr,'mkdir','-p',$remote) | Out-Null
 foreach($f in $files.Keys){D -Argv @('cp',(Join-Path $work $f),($ctr+':'+$remote+'/'+$f)) | Out-Null}
 D -Argv @('exec',$ctr,'pg_dump','-h','/var/run/postgresql','-U',$usr,'-d',$src,'--schema-only','--format=custom','-f',"$remote/schema.dump") | Out-Null
 D -Argv @('exec',$ctr,'createdb','-h','/var/run/postgresql','-U',$usr,'-T','template0',$db) | Out-Null
 $created=$true
 D -Argv @('exec',$ctr,'pg_restore','-h','/var/run/postgresql','-U',$usr,'-d',$db,'--exit-on-error','--single-transaction',"$remote/schema.dump") | Out-Null
 P -File 'native-preflight.sql' | Out-Null
 P -File 'native-rollback-install.sql' | Out-Null
 P -File 'native-preflight.sql' | Out-Null
 P -File 'native-commit-install.sql' | Out-Null
 P -File 'native-seed.sql' | Out-Null
 $holder="select pg_advisory_lock(hashtextextended('ks-reseller-reservation/v1:123',0));select pg_sleep(20);"
 $job=Start-Job -ArgumentList $ctr,$usr,$db,$holder -ScriptBlock {
  param($c,$u,$d,$s)
  & docker.exe exec $c psql -X -h /var/run/postgresql -U $u -d $d -v ON_ERROR_STOP=1 -At -c $s 2>&1
  if($LASTEXITCODE -ne 0){throw 'Native lock holder failed'}
 }
 $held=$false
 for($i=0;$i -lt 24;$i++){
  $probe=(P -Sql "select not pg_try_advisory_lock(hashtextextended('ks-reseller-reservation/v1:123',0))" -Quiet).Trim()
  if($probe -eq 't'){$held=$true;break}
  Start-Sleep -Milliseconds 250
 }
 if(-not $held){throw 'Independent native lock holder not observed'}
 P -File 'native-concurrency-rejection.sql' | Out-Null
 Wait-Job $job | Out-Null
 Receive-Job $job -ErrorAction Stop | Out-Null
 if($job.State -ne 'Completed'){throw 'Native lock holder did not complete'}
 Remove-Job $job;$job=$null
 P -File 'native-complete.sql' | Out-Null
 D -Argv @('exec',$ctr,'dropdb','-h','/var/run/postgresql','-U',$usr,$db) | Out-Null
 $created=$false
 D -Argv @('exec',$ctr,'rm','-rf','--',$remote) | Out-Null
 $success=$true
 Write-Host 'PASS: Native PostgreSQL rehearsal, rollback, independent-session locking, commit, replay and relock. Temporary clone removed. No production writes.' -ForegroundColor Green
 [System.Windows.Forms.MessageBox]::Show("PASS: Native PostgreSQL rehearsal complete. Temporary clone removed. No production writes. Log: $log",'Kristal Streams') | Out-Null
} catch {
 $msg=$_.Exception.Message
 if($created){$msg+=" Disposable local database retained: $db"}
 Write-Host "STOPPED: $msg" -ForegroundColor Red
 if(Test-Path $work){Add-Content -LiteralPath $log -Value "STOPPED: $msg"}
 [System.Windows.Forms.MessageBox]::Show("STOPPED: $msg",'Kristal Streams') | Out-Null
} finally {if($job){Stop-Job $job -ErrorAction SilentlyContinue;Remove-Job $job -Force -ErrorAction SilentlyContinue}}
if(-not $success){exit 1}
