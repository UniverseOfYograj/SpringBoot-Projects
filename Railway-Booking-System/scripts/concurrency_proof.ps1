<#
.SYNOPSIS
  Proves zero double-booking under concurrency by firing 100 parallel seat-hold
  requests for the exact same journey, seat, and route segment.
  Expected result: 1 HTTP 2xx (held) and 99 HTTP 409/4xx (rejected).
#>
param(
    [string]$BaseUrl = "http://localhost:8080",
    [string]$UsernamePrefix = "concurrency_user",
    [string]$Password = $env:RAILORA_PASSWORD,
    [long]$JourneyId = 1,
    [long]$SeatId = 1,
    [long]$BoardingJourneyStopId = 1,
    [long]$AlightingJourneyStopId = 2,
    [int]$Concurrency = 100
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Password)) {
    throw "Password is required. Pass -Password <value> or set `$env:RAILORA_PASSWORD."
}

Write-Host "1. Preparing $Concurrency distinct user tokens..." -ForegroundColor Cyan
$tokens = @()
for ($i = 1; $i -le $Concurrency; $i++) {
    $user = "$UsernamePrefix`_$i"
    $loginBody = @{ username = $user; password = $Password } | ConvertTo-Json
    try {
        $auth = Invoke-RestMethod -Uri "$BaseUrl/api/auth/login" -Method Post -ContentType "application/json" -Body $loginBody
    } catch {
        $phone = "98{0:D8}" -f (Get-Random -Minimum 10000000 -Maximum 99999999)
        $registerBody = @{
            username    = $user
            password    = $Password
            email       = "$user@example.com"
            fullName    = "Concurrency User $i"
            phoneNumber = $phone
        } | ConvertTo-Json
        $null = Invoke-RestMethod -Uri "$BaseUrl/api/auth/register" -Method Post -ContentType "application/json" -Body $registerBody
        $auth = Invoke-RestMethod -Uri "$BaseUrl/api/auth/login" -Method Post -ContentType "application/json" -Body $loginBody
    }
    $tokens += $auth.accessToken
}

$holdUrl = "$BaseUrl/api/journeys/$JourneyId/seats/hold"
$payload = @{
    seatId                 = $SeatId
    boardingJourneyStopId  = $BoardingJourneyStopId
    alightingJourneyStopId = $AlightingJourneyStopId
} | ConvertTo-Json

Write-Host "2. Firing $Concurrency parallel hold requests on Journey=$JourneyId Seat=$SeatId (Stops $BoardingJourneyStopId -> $AlightingJourneyStopId)..." -ForegroundColor Cyan

Add-Type -AssemblyName System.Net.Http
$client = [System.Net.Http.HttpClient]::new()

$tasks = for ($i = 0; $i -lt $Concurrency; $i++) {
    $req = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Post, $holdUrl)
    $req.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new("Bearer", $tokens[$i])
    $req.Content = [System.Net.Http.StringContent]::new($payload, [System.Text.Encoding]::UTF8, "application/json")
    $client.SendAsync($req)
}

[System.Threading.Tasks.Task]::WaitAll($tasks)

$results = $tasks | ForEach-Object { [int]$_.Result.StatusCode }
$success = ($results | Where-Object { $_ -ge 200 -and $_ -lt 300 }).Count
$conflict = ($results | Where-Object { $_ -eq 409 }).Count
$other = $Concurrency - $success - $conflict

Write-Host ""
Write-Host "=== CONCURRENCY PROOF RESULT ===" -ForegroundColor Green
Write-Host "Total Requests : $Concurrency"
Write-Host "2xx Held       : $success" -ForegroundColor Green
Write-Host "409 Rejected   : $conflict" -ForegroundColor Yellow
Write-Host "Other          : $other"
