; Hooks for the Windows (NSIS) installer: bundle > windows > nsis > installerHooks in
; tauri.conf.json. Checked by .github/workflows/windows-check.yml.

; Up to version 0.39 the game was called "Tactics", and the installer keys everything by
; the product name: its folder (%LOCALAPPDATA%\Tactics), shortcuts and uninstall entry. So
; installing "Velden" over it, e.g. by the in-game update, would leave the old game
; installed next to the new one. Once Velden is installed, this removes the old install:
; its program files, its uninstall entry and the shortcuts that point to it. Where the old
; game had a shortcut, Velden gets one instead (an update doesn't create shortcuts itself).
;
; The saves stay. They live in the app data folder (%APPDATA%\io.github.nerggnet.tactics),
; named by the app id, which both versions share. The old uninstaller only deletes that
; folder when a checkbox in its window is ticked; run silently, and with /UPDATE, it
; never does.
!macro NSIS_HOOK_POSTINSTALL
  !define /ifndef OLD_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Tactics"
  ReadRegStr $R0 SHCTX "${OLD_UNINSTKEY}" "InstallLocation"
  ReadRegStr $R1 SHCTX "${OLD_UNINSTKEY}" "MainBinaryName"
  ${If} $R0 != ""
    ; Written with quotes around it: "C:\Users\...\Tactics".
    StrCpy $R2 $R0 1
    ${If} $R2 == '"'
      StrCpy $R0 $R0 "" 1
      StrCpy $R0 $R0 -1
    ${EndIf}
    ${If} $R1 == ""
      StrCpy $R1 "tactics.exe"
    ${EndIf}
    ${If} $R0 != $INSTDIR
      ; The shortcuts first: the check needs the old program to still be there.
      !insertmacro IsShortcutTarget "$SMPROGRAMS\Tactics.lnk" "$R0\$R1"
      Pop $R2
      ${If} $R2 = 1
        !insertmacro UnpinShortcut "$SMPROGRAMS\Tactics.lnk"
        Delete "$SMPROGRAMS\Tactics.lnk"
        CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
        !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      ${EndIf}
      !insertmacro IsShortcutTarget "$DESKTOP\Tactics.lnk" "$R0\$R1"
      Pop $R2
      ${If} $R2 = 1
        !insertmacro UnpinShortcut "$DESKTOP\Tactics.lnk"
        Delete "$DESKTOP\Tactics.lnk"
        CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
        !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
      ${EndIf}
      ${If} ${FileExists} "$R0\uninstall.exe"
        ; _?= runs the uninstaller in place, so ExecWait really waits for it (it then
        ; leaves itself and the folder behind: removed below).
        ExecWait '"$R0\uninstall.exe" /S /UPDATE _?=$R0'
        Delete "$R0\uninstall.exe"
        RMDir "$R0"
      ${EndIf}
    ${EndIf}
    DeleteRegKey SHCTX "${OLD_UNINSTKEY}"
    DeleteRegKey SHCTX "Software\${MANUFACTURER}\Tactics"
  ${EndIf}

  ; Up to 3.0.1 there was also an .msi installer (a per-machine install, in Program Files).
  ; From 3.0.2 only this setup is built, so the in-game update of an MSI install runs this
  ; setup, which installs per user. Once it has, this removes the MSI install (msiexec asks
  ; for administrator rights), so only one game is left, and adds the Start menu shortcut
  ; the MSI had. The saves stay: the app data folder is per user and not the installer's.
  !define /ifndef MSI_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall"
  SetRegView 64
  StrCpy $R3 0
  StrCpy $R6 0
  ${Do}
    EnumRegKey $R4 HKLM "${MSI_UNINSTALL}" $R3
    ${If} $R4 == ""
      ${Break}
    ${EndIf}
    IntOp $R3 $R3 + 1
    ReadRegDWORD $R5 HKLM "${MSI_UNINSTALL}\$R4" "WindowsInstaller"
    ReadRegStr $R7 HKLM "${MSI_UNINSTALL}\$R4" "DisplayName"
    ${If} $R5 = 1
    ${AndIf} $R7 == "${PRODUCTNAME}"
      ; The key is the MSI's product code.
      ExecWait '"$SYSDIR\msiexec.exe" /x $R4 /passive /norestart'
      ReadRegStr $R7 HKLM "${MSI_UNINSTALL}\$R4" "DisplayName"
      ${If} $R7 == ""
        ; Removed: the keys after it moved up one.
        IntOp $R3 $R3 - 1
        StrCpy $R6 1
      ${EndIf}
    ${EndIf}
  ${Loop}
  SetRegView lastused
  ${If} $R6 = 1
  ${AndIfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend
