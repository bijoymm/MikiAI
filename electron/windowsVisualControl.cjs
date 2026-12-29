const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const nativeWindows = String.raw`
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class MikiWindows {
    private delegate bool EnumProc(IntPtr handle, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr handle);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr handle, StringBuilder text, int capacity);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr handle, StringBuilder text, int capacity);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr handle, int command);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);

    public static IntPtr[] VisibleWindows() {
        var windows = new List<IntPtr>();
        EnumWindows((handle, parameter) => {
            if (IsWindowVisible(handle)) windows.Add(handle);
            return true;
        }, IntPtr.Zero);
        return windows.ToArray();
    }
    public static string Title(IntPtr handle) {
        var text = new StringBuilder(1024);
        GetWindowText(handle, text, text.Capacity);
        return text.ToString();
    }
    public static string WindowClass(IntPtr handle) {
        var text = new StringBuilder(256);
        GetClassName(handle, text, text.Capacity);
        return text.ToString();
    }
}
'@

function Get-VisibleWindows {
    foreach ($handle in [MikiWindows]::VisibleWindows()) {
        $title = [MikiWindows]::Title($handle)
        if (-not $title) { continue }
        [uint32]$owner = 0
        [MikiWindows]::GetWindowThreadProcessId($handle, [ref]$owner) | Out-Null
        $process = Get-Process -Id $owner -ErrorAction SilentlyContinue
        if ($process) {
            [pscustomobject]@{ Handle = $handle; Title = $title; ProcessName = $process.ProcessName; Owner = $owner }
        }
    }
}

function Select-NamedTarget($items, $query, $field) {
    $exact = @($items | Where-Object { [string]::Equals($_.$field, $query, [StringComparison]::OrdinalIgnoreCase) })
    if ($exact.Count) { return $exact }
    $items | Where-Object { $_.$field.IndexOf($query, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
}
`;

function createWindowsVisualControl(execFilePromise) {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  function run(script, args = {}) {
    const encoded = Buffer.from(JSON.stringify(args), 'utf8').toString('base64');
    const source = [
      "$ErrorActionPreference = 'Stop'",
      "$ProgressPreference = 'SilentlyContinue'",
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
      `$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')) | ConvertFrom-Json`,
      'try {',
      script,
      '} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }',
    ].join('\n');
    return execFilePromise(powershell, [
      '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64'),
    ], 15000, 512 * 1024);
  }

  async function foregroundWindow() {
    const result = await run(nativeWindows + String.raw`
$handle = [MikiWindows]::GetForegroundWindow()
[uint32]$owner = 0
[MikiWindows]::GetWindowThreadProcessId($handle, [ref]$owner) | Out-Null
[pscustomobject]@{ handle = $handle.ToInt64().ToString(); owner = $owner } | ConvertTo-Json -Compress
`);
    if (!result.ok) return result;
    const target = JSON.parse(result.output);
    return target.owner ? { ok: true, target } : { ok: false, output: 'No foreground window found.' };
  }

  function controlWindow(titleQuery, action, current) {
    return run(nativeWindows + String.raw`
$windows = @(Get-VisibleWindows)
$query = $request.titleQuery
if ($request.current) {
    $matches = @($windows | Where-Object {
        $_.Handle.ToInt64().ToString() -eq $request.current.handle -and $_.Owner -eq $request.current.owner
    })
} elseif ($query -in 'File Explorer', 'Windows Explorer', 'Explorer') {
    $matches = @($windows | Where-Object { [MikiWindows]::WindowClass($_.Handle) -in 'CabinetWClass', 'ExploreWClass' })
} else {
    $matches = @($windows | Where-Object { $_.Title -ieq $query -or $_.ProcessName -ieq $query })
    if (-not $matches.Count) {
        $matches = @($windows | Where-Object {
            $_.Title.IndexOf($query, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
            $_.ProcessName.IndexOf($query, [StringComparison]::OrdinalIgnoreCase) -ge 0
        })
    }
}
if (-not $matches.Count) { throw "No open window matches '$query'." }
if ($matches.Count -gt 1) {
    $titles = ($matches | Select-Object -First 8 -ExpandProperty Title) -join ', '
    throw "Several windows match '$query'. Use a more specific title. Matches: $titles"
}
$window = $matches[0]
$handle = $window.Handle
switch ($request.action) {
    'close' {
        if (-not [MikiWindows]::PostMessage($handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'Windows rejected the close request.' }
        "Requested close for '$($window.Title)'."
    }
    'focus' {
        if ([MikiWindows]::IsIconic($handle)) { [MikiWindows]::ShowWindowAsync($handle, 9) | Out-Null }
        if (-not [MikiWindows]::SetForegroundWindow($handle)) { throw 'Windows refused to focus the selected window.' }
        "Focused '$($window.Title)'."
    }
    default {
        $command = @{ minimize = 6; maximize = 3; restore = 9 }[$request.action]
        if (-not [MikiWindows]::ShowWindowAsync($handle, $command)) { throw 'Windows rejected the window action.' }
        "Requested $($request.action) for '$($window.Title)'."
    }
}
`, { titleQuery, action, current });
  }

  async function openChrome(url) {
    const locations = [process.env.LOCALAPPDATA, process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
      .filter(Boolean).map((root) => path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    let executable = locations.find((location) => fs.existsSync(location));
    if (!executable) {
      const registered = await run(String.raw`
$keys = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
foreach ($key in $keys) {
    $entry = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
    if ($entry) {
        $file = $entry.GetValue('')
        if ($file -and (Test-Path -LiteralPath $file -PathType Leaf)) { Write-Output $file; break }
    }
}
`);
      if (registered.ok && /^[a-z]:[\\/]/i.test(registered.output) &&
          path.basename(registered.output).toLowerCase() === 'chrome.exe') {
        executable = registered.output;
      }
    }
    if (!executable) return { ok: false, output: 'Google Chrome is not installed or could not be located.' };
    return new Promise((resolve) => {
      const child = spawn(executable, [url], { detached: true, stdio: 'ignore' });
      child.once('error', (error) => resolve({ ok: false, output: error.message }));
      child.once('spawn', () => {
        child.unref();
        resolve({ ok: true, output: 'Opened in Google Chrome: ' + url });
      });
    });
  }

  async function chromeTabs(action, tabQuery) {
    const result = await run(nativeWindows + String.raw`
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$automation = [System.Windows.Automation.AutomationElement]
$raw = [System.Windows.Automation.TreeWalker]::RawViewWalker
$tabCondition = New-Object System.Windows.Automation.PropertyCondition(
    $automation::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
$tabs = @(
    foreach ($window in (Get-VisibleWindows)) {
        if ($window.ProcessName -ne 'chrome' -or [MikiWindows]::WindowClass($window.Handle) -ne 'Chrome_WidgetWin_1') { continue }
        try {
            $root = $automation::FromHandle($window.Handle)
            foreach ($element in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCondition)) {
                $parent = $raw.GetParent($element)
                $tabStrip = $null
                while ($parent -and $parent.Current.NativeWindowHandle -ne $root.Current.NativeWindowHandle) {
                    $role = $parent.Current.ControlType
                    if ($role -eq [System.Windows.Automation.ControlType]::Document) { $tabStrip = $null; break }
                    if ($role -eq [System.Windows.Automation.ControlType]::Tab) { $tabStrip = $parent }
                    $parent = $raw.GetParent($parent)
                }
                if (-not $tabStrip) { continue }
                $title = $element.GetCurrentPropertyValue($automation::NameProperty)
                if ($title) {
                    [pscustomobject]@{ Title = $title; Window = $window; Element = $element; TabStrip = $tabStrip }
                }
            }
        } catch [System.Windows.Automation.ElementNotAvailableException] {
            # Chrome can close or replace windows while UI Automation is reading them.
            if ($request.action -eq 'close_tab') { throw 'Chrome changed while finding tabs. Retry the request.' }
        }
    }
)
if ($request.action -eq 'list_tabs') {
    $list = @($tabs | ForEach-Object { @{ title = $_.Title; windowTitle = $_.Window.Title } })
    ConvertTo-Json -InputObject $list -Compress
    exit
}
$matches = @(Select-NamedTarget $tabs $request.tabQuery 'Title')
if (-not $matches.Count) { throw "No Chrome tab matches '$($request.tabQuery)'." }
if ($matches.Count -gt 1) {
    $titles = ($matches | Select-Object -First 8 -ExpandProperty Title) -join ', '
    throw "Several Chrome tabs match. Use a unique title. Matches: $titles"
}
$target = $matches[0]
$handle = $target.Window.Handle
Add-Type -AssemblyName System.Windows.Forms
if ([MikiWindows]::IsIconic($handle)) { [MikiWindows]::ShowWindowAsync($handle, 9) | Out-Null }
[MikiWindows]::SetForegroundWindow($handle) | Out-Null
$selection = $target.Element.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
$selection.Select()
for ($i = 0; $i -lt 10; $i++) {
    if ($selection.Current.IsSelected -and [MikiWindows]::GetForegroundWindow() -eq $handle) { break }
    Start-Sleep -Milliseconds 50
}
$selected = $target.TabStrip.GetCurrentPattern([System.Windows.Automation.SelectionPattern]::Pattern).Current.GetSelection()
if ($selected.Count -ne 1 -or -not $selected[0].Equals($target.Element) -or
    $target.Element.GetCurrentPropertyValue($automation::NameProperty) -cne $target.Title -or
    [MikiWindows]::GetForegroundWindow() -ne $handle) {
    throw 'Could not verify the selected Chrome tab and foreground window.'
}
$runtimeId = $target.Element.GetRuntimeId() -join ':'
[System.Windows.Forms.SendKeys]::SendWait('^w')
for ($i = 0; $i -lt 10; $i++) {
    $remaining = @()
    if ([MikiWindows]::IsWindow($handle)) {
        try {
            $remaining = @($automation::FromHandle($handle).FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCondition) |
                Where-Object { ($_.GetRuntimeId() -join ':') -eq $runtimeId })
        } catch [System.Windows.Automation.ElementNotAvailableException] {
            Start-Sleep -Milliseconds 100
            continue
        }
    }
    if (-not $remaining.Count) {
        Write-Output "Closed Chrome tab '$($target.Title)'."
        exit
    }
    Start-Sleep -Milliseconds 100
}
throw "Sent Close Tab for '$($target.Title)', but Chrome has not confirmed the tab closed."
`, { action, tabQuery });
    if (!result.ok || action !== 'list_tabs') return result;
    try {
      const tabs = JSON.parse(result.output);
      return {
        ok: true,
        output: tabs.map((tab) => `${tab.title} (${tab.windowTitle})`).join('\n') || 'No open Chrome tabs found.',
        data: { tabs },
      };
    } catch {
      return { ok: false, output: 'Unable to read the Chrome tab list.' };
    }
  }

  return { foregroundWindow, controlWindow, openChrome, chromeTabs };
}

module.exports = { createWindowsVisualControl };
