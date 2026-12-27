param([string]$Root = 'D:\MIKI-Models', [string]$Comfy = 'D:\Comfy\Comfy\ComfyUI', [switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$repo = 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/5df3a4a3ed0628002308022198249dbbbd045d09/split_files'
$files = @(
  'vae/wan2.2_vae.safetensors 1409400960 e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156'
  'text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors 6735906897 c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68'
  'diffusion_models/wan2.2_ti2v_5B_fp16.safetensors 9999658848 456f901338bd9eadbded3828b819109a9b68e8a525ca5cf8d0049a69fcfeca1e'
  'audio_encoders/wav2vec2_large_english_fp16.safetensors 630997322 f0017a43ea57ef6b3d4866be607844bbd8cada6d30966f7d70044ed0d63d3f9e'
  'vae/wan_2.1_vae.safetensors 253815318 2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b'
  'diffusion_models/wan2.2_s2v_14B_fp8_scaled.safetensors 16394832474 140e75af5534ac3d91e710d9df756f7032addd64b341ba2c1c70e3e6da9aa216'
)
if (!(Test-Path (Join-Path $Comfy 'main.py'))) { throw 'Set -Comfy to the ComfyUI installation.' }
$yaml = Join-Path $Comfy 'extra_model_paths.yaml'
# Respect the model location written by earlier versions of this installer.
if (Test-Path -LiteralPath $yaml) {
  $config = [IO.File]::ReadAllText($yaml)
  if ($config -match '(?m)^miki_wan:[ \t]*\r?\n[ \t]+base_path:[ \t]*([A-Za-z]:[\\/][^\r\n#]+)') {
    $configured = [IO.Path]::GetFullPath($Matches[1].Trim()).TrimEnd('\')
    if (!$PSBoundParameters.ContainsKey('Root')) { $Root = $configured }
    elseif ([IO.Path]::GetFullPath($Root).TrimEnd('\') -ne $configured) {
      throw "ComfyUI uses $configured. Update miki_wan.base_path in $yaml before changing -Root."
    }
  }
}
if ($VerifyOnly) {
  foreach ($file in $files) {
    $name,$size,$hash = $file.Split(' ')
    $target = Join-Path $Root $name
    if ((Get-Item -LiteralPath $target).Length -ne [long]$size -or
        (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $hash) {
      throw "Model size or SHA-256 mismatch: $target"
    }
    "Verified $target"
  }
  return
}
foreach ($folder in 'vae','text_encoders','diffusion_models','audio_encoders') {
  New-Item -ItemType Directory -Path (Join-Path $Root $folder) -Force | Out-Null
}
if (!(Test-Path $yaml) -or !(Select-String -LiteralPath $yaml -Pattern '^miki_wan:')) {
  $entry = @"

miki_wan:
    base_path: $($Root.Replace('\','/'))
    diffusion_models: diffusion_models
    vae: vae
    text_encoders: text_encoders
    audio_encoders: audio_encoders
"@
  [IO.File]::AppendAllText($yaml, $entry + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
}
$tasks = foreach ($file in $files) {
  $name,$size,$hash = $file.Split(' ')
  $target = Join-Path $Root $name
  $job = Start-Job -ArgumentList $target,$size,$hash,"$repo/$name" -ScriptBlock {
    param($target,$size,$hash,$url)
    $ErrorActionPreference = 'Stop'
    $partial = "$target.part"
    # A prior installer may still be writing this particular model. Wait without touching its stream.
    while ((Test-Path $partial) -and !(Test-Path $target)) {
      try {
        $check = [IO.File]::Open($partial,'Open','Read','Read')
        $check.Close()
        break
      } catch [IO.IOException] { Start-Sleep -Seconds 30 }
    }
    if (Test-Path $target) {
      if ((Get-FileHash -LiteralPath $target).Hash -ne $hash) { throw "Existing file mismatch: $target" }
      return
    }
    for ($retry = 0; $retry -lt 360; $retry++) {
      if ((Test-Path $partial) -and (Get-Item $partial).Length -eq [long]$size) { break }
      if (Test-Path $target) { break }
      # Windows PowerShell turns stderr from native tools into terminating errors in Start-Job.
      & curl.exe --fail --silent --location --proto '=https' --proto-redir '=https' --connect-timeout 30 --speed-time 100 --speed-limit 4096 --continue-at - --output $partial $url
      if (!$LASTEXITCODE) { break }
      "Transfer $LASTEXITCODE for $target. Resuming in 30 seconds."
      Start-Sleep -Seconds 30
    }
    if (Test-Path $target) {
      if ((Get-FileHash -LiteralPath $target).Hash -ne $hash) { throw "SHA256 mismatch: $target" }
      return
    }
    if ((Get-Item $partial).Length -ne [long]$size -or (Get-FileHash -LiteralPath $partial).Hash -ne $hash) { throw "Download incomplete or SHA256 mismatch: $target" }
    if (!(Test-Path $target)) { Rename-Item -LiteralPath $partial -NewName (Split-Path -Leaf $target) }
    "Verified $target"
  }
  $job
}
$failed = $false
while ($tasks.Count -gt 0) {
  $rows = foreach ($file in $files) {
    $name,$size,$hash=$file.Split(' ')
    $final = Join-Path $Root $name
    $part = "$final.part"
    $n=0
    if (Test-Path $final) { $n=[long]$size }
    elseif (Test-Path $part) {
      try {
        $reader = [IO.File]::Open($part,'Open','Read','ReadWrite')
        $n=$reader.Length
        $reader.Close()
      } catch [IO.IOException] {}
    }
    [PSCustomObject]@{ Model=(Split-Path -Leaf $name); Size=[long]$size; Downloaded=$n;
      Percent=[Math]::Round($n*100/[long]$size,2); Verified=(Test-Path $final) }
  }
  $rows | Export-Csv -LiteralPath (Join-Path $Root 'download-progress.csv') -NoTypeInformation -Encoding UTF8
  $done = Wait-Job -Job $tasks -Any -Timeout 20
  if (!$done) { continue }
  Receive-Job -Job $done -ErrorAction Continue
  if ($done.State -ne 'Completed') { $failed = $true }
  $tasks = @($tasks | Where-Object Id -ne $done.Id)
}
if ($failed) { throw 'Retry install-wan.ps1 to resume partial files. Check the log first.' }
foreach ($row in $rows) { $row.Downloaded=$row.Size; $row.Verified=$true; $row.Percent=100 }
$rows | Export-Csv -LiteralPath (Join-Path $Root 'download-progress.csv') -NoTypeInformation -Encoding UTF8
'All six Wan files verified. Refresh ComfyUI.'
