$ErrorActionPreference = "Stop"
$project = "C:\htdocs\wild-west-duel"
$source = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path "$project\package.json")) {
  throw "プロジェクトが見つかりません: $project"
}

Copy-Item "$source\app" $project -Recurse -Force
Copy-Item "$source\components" $project -Recurse -Force
Copy-Item "$source\lib" $project -Recurse -Force
Copy-Item "$source\types" $project -Recurse -Force
Copy-Item "$source\server.ts" $project -Force

$packagePath = "$project\package.json"
$package = Get-Content $packagePath -Raw | ConvertFrom-Json
$package.scripts.dev = "tsx watch server.ts"
$package.scripts.build = "next build"
$package.scripts.start = "NODE_ENV=production tsx server.ts"
$package | ConvertTo-Json -Depth 20 | Set-Content $packagePath -Encoding UTF8

Write-Host "Phase 2を適用しました。" -ForegroundColor Green
Write-Host "次を実行してください: cd $project; npm run dev"
