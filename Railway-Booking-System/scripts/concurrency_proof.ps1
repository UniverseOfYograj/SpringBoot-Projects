<#
.SYNOPSIS
  Proves zero double-booking under concurrency by firing 100 parallel seat-hold
  requests for the exact same journey, seat, and route segment.
  Expected result: 1 HTTP 2xx (held) and 99 HTTP 409/4xx (rejected).
#>
param(
    [string]$BaseUrl = "http://localhost:8080",
    [string]$Username = "rama9",
    [string]$Password = "Siyaram@2754",
    [long]$JourneyId = 1,
    [long]$SeatId = 1,
    [string]$FromStationCode = "KMZ",
    [string]$ToStationCode = "STA",
    [int]$Concurrency = 100
)

$ErrorActionPreference = "Stop"

Write-Host "1. Logging in as $Username..." -ForegroundColor Cyan
$loginBody = @{ username = $Username; password = $Password } | ConvertTo-Json
$auth = Invoke-RestMethod -Uri "$BaseUrl/api/auth/login" -Method Post -ContentType "application/json" -Body $loginBody
$token = $auth.accessToken

$holdUrl = "$BaseUrl/api/journeys/$JourneyId/seats/hold"
$payload = @{
    seatId          = $SeatId
    fromStationCode = $FromStationCode
    toStationCode   = $ToStationCode
} | ConvertTo-Json

Write-Host "2. Firing $Concurrency parallel hold requests on Journey=$JourneyId Seat=$SeatId ($FromStationCode -> $ToStationCode)..." -ForegroundColor Cyan

Add-Type -AssemblyName System.Net.Http
$client = [System.Net.Http.HttpClient]::new()
$client.DefaultRequestHeaders.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new("Bearer", $token)

$tasks = 1..$Concurrency | ForEach-Object {
    $content = [System.Net.Http.StringContent]::new($payload, [System.Text.Encoding]::UTF8, "application/json")
    $client.PostAsync($holdUrl, $content)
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
