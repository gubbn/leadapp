# Requires Microsoft.Graph.Authentication. No user assignments are made here.
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [guid] $TenantId,
    [switch] $Create
)
$ErrorActionPreference = 'Stop'
$groups = [ordered]@{
    'Compass-Users' = 'ENTRA_GROUP_USERS'
    'Compass-Administrators' = 'ENTRA_GROUP_ADMINISTRATORS'
}
if (-not $Create) {
    $groups.Keys
    return
}

$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.development.local'
$settings = Get-Content -LiteralPath $envFile -Raw
if ($settings -notmatch "(?m)^M365_SSO_TENANT_ID=$TenantId\s*$") {
    throw 'The requested directory must match the configured Compass tenant.'
}

$base = 'https://graph.microsoft.com/v1.0/groups'
try {
    Connect-MgGraph -TenantId $TenantId.ToString() -Scopes 'Group.ReadWrite.All' -ContextScope Process -NoWelcome
    $context = Get-MgContext
    if ($context.TenantId -ne $TenantId.ToString() -or $context.AuthType -ne 'Delegated') {
        throw 'Unexpected sign-in context. No groups created.'
    }
    $pending = @()
    foreach ($name in $groups.Keys) {
        $key = $groups[$name]
        $filter = [uri]::EscapeDataString("displayName eq '$name'")
        $results = Invoke-MgGraphRequest -Method GET -Uri ($base + '?$select=id,displayName,securityEnabled,mailEnabled&$filter=' + $filter)
        if ($null -eq $results.value) { throw "Cannot verify existing groups for $name." }
        if ($results.value.Count -gt 0) {
            $existing = $results.value[0]
            if ($results.value.Count -eq 1 -and $existing.securityEnabled -and !$existing.mailEnabled -and
                $settings -match "(?m)^$key=$($existing.id)\s*$") { continue }
            throw "$name already exists. Verify its Object ID manually before granting access."
        }
        if ($settings -match "(?m)^$key=") { throw "$key is already configured. No groups created." }
        $pending += $name
    }
    foreach ($name in $pending) {
        $body = @{
            displayName = $name
            mailNickname = $name
            mailEnabled = $false
            securityEnabled = $true
            groupTypes = @()
        } | ConvertTo-Json
        $created = Invoke-MgGraphRequest -Method POST -Uri $base -Body $body -ContentType 'application/json'
        $id = [guid]::Parse($created.id)
        if (!$created.securityEnabled -or $created.mailEnabled -or $created.displayName -ne $name) {
            throw "Verify the new $name group before configuring Compass."
        }
        Add-Content -LiteralPath $envFile -Value ([Environment]::NewLine + $groups[$name] + '=' + $id)
        Write-Output "Created $name and saved its Object ID to the local server configuration."
    }
} finally {
    Disconnect-MgGraph -ErrorAction SilentlyContinue | Out-Null
}
