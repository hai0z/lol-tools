' Run push-tokens.mjs --watch hidden (no console window).
' Logs append to push-tokens.log in project root.
' Usage:
'   - Double-click to start in background
'   - Add to Task Scheduler "At log on" trigger for auto-start
'   - Add to shell:startup folder for auto-start on every login
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "g:\lol-tools"
sh.Run """C:\Program Files\nodejs\node.exe"" scripts\push-tokens.mjs --watch >> push-tokens.log 2>&1", 0, False
