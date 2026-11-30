# Waktools helper: tells which window is in front, which Node can't ask
# Windows by itself. Prints, one per line (tab-separated):
#   fg <pid> <title>        the foreground window, when it changes

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class WinHelper {
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt; }

  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
  [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr h, IntPtr id, uint ms, IntPtr fn);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);

  const int WM_TIMER = 0x0113;
  static string last = "";

  // Checks the foreground window every 300 ms, until the process is stopped.
  public static void Run() {
    SetTimer(IntPtr.Zero, IntPtr.Zero, 300, IntPtr.Zero);
    Foreground();
    MSG m;
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {
      if (m.message == WM_TIMER) Foreground();
    }
  }

  static void Foreground() {
    IntPtr h = GetForegroundWindow();
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    var sb = new StringBuilder(256);
    GetWindowText(h, sb, 256);
    string cur = pid + "\t" + sb.ToString().Replace("\t", " ");
    if (cur == last) return;
    last = cur;
    Console.Out.WriteLine("fg\t" + cur);
  }
}
'@

[WinHelper]::Run()
