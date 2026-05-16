' Run the tracker hidden (no console window).
' Usage: double-click, or point Task Scheduler at this file.
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "g:\lol-tools"
sh.Run """C:\Program Files\nodejs\node.exe"" src\xmpp-main.js >> tracker.log 2>&1", 0, False
