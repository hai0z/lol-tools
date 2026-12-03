' Launch the Python GUI for push-tokens, hidden (no console flash).
' pythonw.exe runs Python scripts without a console window.
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "g:\lol-tools"
sh.Run "pythonw.exe scripts\push_tokens_gui.py", 0, False
