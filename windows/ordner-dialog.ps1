# The usual window of Windows for choosing a folder. Started by the helper after a click on the page, in a process of its own.
# Writes the chosen path to the file $Ziel; nothing is written when the window is closed without a choice.
param([Parameter(Mandatory = $true)][string]$Ziel, [string]$Start = '', [switch]$NurPruefen)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Ordnerfenster {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class Fenster { }
  // IFileOpenDialog up to GetResult; the order of the methods is the interface
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint n, IntPtr types); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i); void Advise(IntPtr events, out uint cookie); void Unadvise(uint cookie);
    void SetOptions(uint options); void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem item); void SetFolder(IShellItem item); void GetFolder(out IShellItem item); void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void GetResult(out IShellItem item);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellItem {
    void BindToHandler(IntPtr ctx, ref Guid handler, ref Guid iid, out IntPtr result); void GetParent(out IShellItem item);
    void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string path, IntPtr ctx, ref Guid iid, out IShellItem item);
  /// Folders only, real paths only, links are not followed. Null when nothing was chosen; with show = false only prepared.
  public static string Waehle(IntPtr owner, string start, bool show) {
    var d = (IFileDialog)new Fenster();
    uint o; d.GetOptions(out o);
    d.SetOptions(o | 0x20 /* folders */ | 0x40 /* file system */ | 0x800 /* path must exist */ | 0x8 /* no change of folder */ | 0x100000 /* links as they are */ | 0x2000000 /* not in "recent" */);
    d.SetTitle("Projekte-Ordner auswählen"); d.SetOkButtonLabel("Ordner auswählen");
    if (!String.IsNullOrEmpty(start)) { try { var iid = typeof(IShellItem).GUID; IShellItem s; SHCreateItemFromParsingName(start, IntPtr.Zero, ref iid, out s); d.SetFolder(s); } catch (Exception) { } }
    if (!show) return null;
    int r = d.Show(owner);
    if (r == unchecked((int)0x800704C7)) return null; // closed by the user
    if (r != 0) Marshal.ThrowExceptionForHR(r);
    IShellItem item; string path; d.GetResult(out item); item.GetDisplayName(0x80058000, out path);
    return path;
  }
}
'@
if ($NurPruefen) { [void][Ordnerfenster]::Waehle([IntPtr]::Zero, $Start, $false); exit 0 }

# An invisible window that is always on top owns the dialog, so the dialog lies above the browser that was clicked in
$vorn = New-Object Windows.Forms.Form -Property @{ FormBorderStyle = 'None'; ShowInTaskbar = $false; TopMost = $true; Opacity = 0; StartPosition = 'Manual'; Size = (New-Object Drawing.Size 1, 1) }
$schirm = [Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea
$vorn.Location = New-Object Drawing.Point ($schirm.X + [int]($schirm.Width / 2)), ($schirm.Y + [int]($schirm.Height / 2))
try {
    $vorn.Show(); $vorn.Activate()
    $pfad = [Ordnerfenster]::Waehle($vorn.Handle, $Start, $true)
    if ($pfad) { [IO.File]::WriteAllText($Ziel, $pfad, (New-Object Text.UTF8Encoding $false)) }
} finally { $vorn.Dispose() }
