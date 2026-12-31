#Requires -Version 7.4
# Nothing is registered and no checkpoint is created without explicit opt-in.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(ParameterSetName='Install')][switch]$Enable,
    [Parameter(ParameterSetName='Scheduled')][switch]$Run
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$worker = Join-Path $PSScriptRoot 'sync-maya-newsletters.mjs'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$name = 'Compass - Maya newsletter dates'
$owner = [Security.Principal.WindowsIdentity]::GetCurrent()
if ($owner.IsSystem) { throw 'Use the signed-in HQ certificate owner.' }

if ($Run) {
    if ($PSCmdlet.ShouldProcess('Compass', 'Sync confirmed newsletter dates from the saved checkpoint')) {
        & $node $worker --run
        exit $LASTEXITCODE
    }
    return
}
if (!$Enable) { throw 'For read-only checks use node scripts/sync-maya-newsletters.mjs --check.' }
if (!$PSCmdlet.ShouldProcess($name, 'Start from now and sync new sends to Compass production every 15 minutes')) { return }

if (Get-ScheduledTask -TaskPath '\' | Where-Object TaskName -eq $name) {
    throw 'A task with this name already exists. No changes made.'
}
$pwsh = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
$arguments = '-NoProfile -NoLogo -NonInteractive -WindowStyle Hidden -File "' + $PSCommandPath + '" -Run'
$action = New-ScheduledTaskAction -Execute $pwsh -Argument $arguments -WorkingDirectory $root
$principal = New-ScheduledTaskPrincipal -UserId $owner.Name -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 14)
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)

& $node $worker --start-from-now
if ($LASTEXITCODE -ne 0) { throw 'Preflight or checkpoint creation failed. No task was registered.' }
Register-ScheduledTask -TaskPath '\' -TaskName $name -Action $action -Principal $principal -Settings $settings -Trigger $trigger -Description 'Update only Maya contact dates from new, confirmed Marketing newsletters approved in HQ. No sending.'
