# A股日内盯盘 - PowerShell 启动脚本
# 双击运行或右键"使用 PowerShell 运行"

$Host.UI.RawUI.WindowTitle = "A股日内盯盘 - 启动器"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host ""
Write-Host "   ╔══════════════════════════════════════╗"
Write-Host "   ║     🚀 A股日内盯盘 - 一键启动        ║"
Write-Host "   ╚══════════════════════════════════════╝"
Write-Host ""

# 获取脚本所在目录
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

Write-Host "   📂 工作目录: $(Get-Location)"
Write-Host ""

# 检查文件
if (-not (Test-Path "proxy.js")) {
    Write-Host "   ❌ 错误: 未找到 proxy.js" -ForegroundColor Red
    Read-Host "按回车退出"
    exit 1
}

if (-not (Test-Path "index.html")) {
    Write-Host "   ❌ 错误: 未找到 index.html" -ForegroundColor Red
    Read-Host "按回车退出"
    exit 1
}

# 检查 Node.js
$nodeVersion = node -v 2>$null
if (-not $nodeVersion) {
    Write-Host "   ❌ 错误: 未检测到 Node.js" -ForegroundColor Red
    Write-Host "   请安装: https://nodejs.org/" -ForegroundColor Yellow
    Read-Host "按回车退出"
    exit 1
}

Write-Host "   ✅ Node.js 版本: $nodeVersion" -ForegroundColor Green
Write-Host ""

# 检查端口占用
$portInUse = Get-NetTCPConnection -LocalPort 3456 -ErrorAction SilentlyContinue | Where-Object { $_.State -eq 'Listen' }
if ($portInUse) {
    Write-Host "   ⚠️  端口 3456 被占用，正在释放..." -ForegroundColor Yellow
    $portInUse | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
}

# 启动代理服务（新窗口，最小化）
Write-Host "   ✅ 正在启动代理服务..." -ForegroundColor Green
Write-Host ""

Start-Process cmd -ArgumentList "/c", "cd /d `"$scriptDir`" && node proxy.js && pause" -WindowStyle Minimized

# 等待服务就绪
Write-Host "   ⏳ 等待服务启动..." -ForegroundColor Yellow

$maxWait = 5
$waited = 0
$ready = $false

while ($waited -lt $maxWait) {
    Start-Sleep -Seconds 1
    $waited++
    
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:3456/api/ai/health" -TimeoutSec 1 -UseBasicParsing -ErrorAction Stop
        if ($response.StatusCode -eq 200) {
            $ready = $true
            break
        }
    } catch {
        # 继续等待
    }
}

if ($ready) {
    Write-Host "   ✅ 服务已就绪！" -ForegroundColor Green
} else {
    Write-Host "   ⚠️  服务启动超时，继续打开浏览器" -ForegroundColor Yellow
}

# 打开浏览器
Write-Host ""
Write-Host "   ✅ 正在打开浏览器..." -ForegroundColor Green
Start-Process "$scriptDir\index.html"

Write-Host ""
Write-Host "   ╔═══════════════════════════════════════════╗"
Write-Host "   ║   ✅ 启动完成！                           ║"
Write-Host "   ║                                           ║"
Write-Host "   ║   🌐 浏览器已打开                         ║"
Write-Host "   ║   🔧 代理服务端口: 3456                   ║"
Write-Host "   ║                                           ║"
Write-Host "   ║   提示:                                   ║"
Write-Host "   ║   • 关闭此窗口不会停止服务               ║"
Write-Host "   ║   • 停止服务请关闭 'OpenFund-Proxy' 窗口  ║"
Write-Host "   ╚═══════════════════════════════════════════╝"
Write-Host ""

Read-Host "按回车关闭此窗口（服务将继续运行）"
