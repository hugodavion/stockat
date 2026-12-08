; Custom Stockat Windows installer (NSIS / electron-builder).
; Handles clean installs, seamless updates from legacy appId fr.dariohd.comptoir,
; automatic UAC elevation for per-machine installs, duplicate cleanup, and clean app closing.

; Registry key of installs made before the appId changed from fr.dariohd.comptoir
; (UUID v5 of that appId, as electron-builder computes it).
!define STOCKAT_OLD_GUID "929933bc-03b3-58be-bbe6-fb552bfcbab4"
!define STOCKAT_OLD_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${STOCKAT_OLD_GUID}"

!ifndef BUILD_UNINSTALLER
Var DesktopShortcutCheckbox
Var CreateDesktopShortcut
Var StockatInstalled
Var StockatMachineDir
Var StockatUserDir
Var StockatTargetDir
Var StockatHasMachine
Var StockatHasUser
Var StockatHadDuplicate
!endif

!macro customHeader
  LangString STOCKAT_SC_TITLE ${LANG_FRENCH} "Raccourcis"
  LangString STOCKAT_SC_TITLE ${LANG_ENGLISH} "Shortcuts"
  LangString STOCKAT_SC_SUB ${LANG_FRENCH} "L'icône sur le bureau est facultative."
  LangString STOCKAT_SC_SUB ${LANG_ENGLISH} "The desktop icon is optional."
  LangString STOCKAT_SC_HINT ${LANG_FRENCH} "Un raccourci est toujours ajouté au menu Démarrer. Décoche la case si tu ne veux pas d'icône sur le bureau."
  LangString STOCKAT_SC_HINT ${LANG_ENGLISH} "A Start menu shortcut is always created. Uncheck the box if you do not want a desktop icon."
  LangString STOCKAT_SC_BOX ${LANG_FRENCH} "Créer une icône sur le bureau"
  LangString STOCKAT_SC_BOX ${LANG_ENGLISH} "Create a desktop icon"

  LangString STOCKAT_INTRO_TITLE ${LANG_FRENCH} "Stockat"
  LangString STOCKAT_INTRO_TITLE ${LANG_ENGLISH} "Stockat"
  LangString STOCKAT_INTRO_SUB ${LANG_FRENCH} "Version ${VERSION}"
  LangString STOCKAT_INTRO_SUB ${LANG_ENGLISH} "Version ${VERSION}"

  LangString STOCKAT_INTRO_NEW ${LANG_FRENCH} "Stockat ${VERSION} va être installé pour votre session Windows.$\r$\n$\r$\nS'il a déjà été utilisé sur cet ordinateur, vos articles, clients, ventes et photos sont conservés."
  LangString STOCKAT_INTRO_NEW ${LANG_ENGLISH} "Stockat ${VERSION} will be installed for your Windows account.$\r$\n$\r$\nIf it was already used on this computer, your articles, clients, sales and photos are kept."

  LangString STOCKAT_INTRO_SAME ${LANG_FRENCH} "Stockat ${VERSION} est déjà installé.$\r$\n$\r$\nContinuer réinstalle le programme proprement. Les données de votre boutique restent intactes."
  LangString STOCKAT_INTRO_SAME ${LANG_ENGLISH} "Stockat ${VERSION} is already installed.$\r$\n$\r$\nContinue cleanly reinstalls the program. Your shop data remains untouched."

  LangString STOCKAT_INTRO_UPDATE_BEFORE ${LANG_FRENCH} "Stockat "
  LangString STOCKAT_INTRO_UPDATE_BEFORE ${LANG_ENGLISH} "Stockat "
  LangString STOCKAT_INTRO_UPDATE_AFTER ${LANG_FRENCH} " est déjà installé sur cet ordinateur.$\r$\n$\r$\nContinuer le met à jour vers la version ${VERSION} (l'autorisation administrateur Windows peut être demandée). Vos articles, clients, ventes, photos et sauvegardes restent intacts."
  LangString STOCKAT_INTRO_UPDATE_AFTER ${LANG_ENGLISH} " is already installed on this computer.$\r$\n$\r$\nContinue updates it to version ${VERSION} (Windows administrator approval may be requested). Your articles, clients, sales, photos and backups remain untouched."

  LangString STOCKAT_INTRO_DUP ${LANG_FRENCH} "Deux installations de Stockat ont été détectées sur cet ordinateur.$\r$\n$\r$\nContinuer va nettoyer l'ancien doublon et installer proprement Stockat ${VERSION}. Vos articles, clients, ventes, photos et sauvegardes ne sont jamais touchés."
  LangString STOCKAT_INTRO_DUP ${LANG_ENGLISH} "Two Stockat installations were detected on this computer.$\r$\n$\r$\nContinue will remove the duplicate and cleanly install Stockat ${VERSION}. Your articles, clients, sales, photos and backups are never touched."

  LangString STOCKAT_RUNNING_ASK ${LANG_FRENCH} "Stockat est actuellement ouvert.$\r$\n$\r$\nCliquez sur OK pour le fermer automatiquement (vos données seront sauvegardées) et poursuivre l'opération."
  LangString STOCKAT_RUNNING_ASK ${LANG_ENGLISH} "Stockat is currently running.$\r$\n$\r$\nClick OK to close it automatically (your data will be saved) and continue."

  LangString STOCKAT_RUNNING_RETRY ${LANG_FRENCH} "Stockat est toujours ouvert et bloque la mise à jour.$\r$\n$\r$\nFermez Stockat manuellement puis cliquez sur Réessayer."
  LangString STOCKAT_RUNNING_RETRY ${LANG_ENGLISH} "Stockat is still running and blocking the update.$\r$\n$\r$\nPlease close Stockat manually and click Retry."

  LangString STOCKAT_VERIFY_FAIL ${LANG_FRENCH} "L'installation n'a pas pu écrire Stockat.exe dans le dossier cible. Réessayez en tant qu'administrateur."
  LangString STOCKAT_VERIFY_FAIL ${LANG_ENGLISH} "Installation could not write Stockat.exe to the target folder. Please retry as administrator."
!macroend

; Closes ANY running Stockat.exe (regardless of folder: Program Files, AppData, or Portable).
; Sends a graceful close first so Stockat writes its close backup before forced termination.
!macro customCheckAppRunning
  ${Do}
    nsExec::Exec `"$CmdPath" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R0
    ${If} $R0 != 0
      ${ExitDo}
    ${EndIf}

    ${IfNot} ${Silent}
    ${AndIfNot} ${isUpdated}
      MessageBox MB_OKCANCEL|MB_ICONINFORMATION "$(STOCKAT_RUNNING_ASK)" /SD IDOK IDOK +2
      Quit
    ${EndIf}

    ; Graceful close first so Stockat runs its final backup on close.
    nsExec::Exec `"$CmdPath" /C taskkill /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $R0

    StrCpy $R1 0
    ${Do}
      Sleep 500
      nsExec::Exec `"$CmdPath" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
      Pop $R0
      ${If} $R0 != 0
        ${ExitDo}
      ${EndIf}
      IntOp $R1 $R1 + 1
      ${If} $R1 >= 7
        ${ExitDo}
      ${EndIf}
    ${Loop}

    ; Still alive after 3.5 s: force-close so files are not locked during extraction.
    ${If} $R0 == 0
      nsExec::Exec `"$CmdPath" /C taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"`
      Pop $R0
      Sleep 800
      nsExec::Exec `"$CmdPath" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
      Pop $R0
    ${EndIf}

    ${If} $R0 != 0
      ${ExitDo}
    ${EndIf}

    ${If} ${Silent}
      ClearErrors
      FileOpen $0 "$TEMP\Stockat-install.log" w
      ${IfNot} ${Errors}
        FileWrite $0 "version=${VERSION}$\r$\nstage=app_still_running$\r$\ninstdir=$INSTDIR$\r$\n"
        FileClose $0
      ${EndIf}
      Quit
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(STOCKAT_RUNNING_RETRY)" /SD IDCANCEL IDRETRY +2
    Quit
  ${Loop}
!macroend

; Detects all existing installs (new appId, legacy appId, and physical disk fallbacks)
; so updates always target the right folder and request UAC automatically when needed.
!macro customInit
  StrCpy $CreateDesktopShortcut "1"
  !ifndef BUILD_UNINSTALLER
    ${GetParameters} $R0
    ${GetOptions} $R0 "/NODESKTOP" $R1
    ${IfNot} ${Errors}
      StrCpy $CreateDesktopShortcut "0"
    ${EndIf}
    StrCpy $StockatInstalled ""
    StrCpy $StockatMachineDir ""
    StrCpy $StockatUserDir ""
    StrCpy $StockatTargetDir ""
    StrCpy $StockatHasMachine "0"
    StrCpy $StockatHasUser "0"
    StrCpy $StockatHadDuplicate "0"

    ; 1. Detect any per-machine (HKLM / Program Files) installation.
    ReadRegStr $0 HKLM "Software\${APP_GUID}" InstallLocation
    ${If} $0 == ""
      ReadRegStr $0 HKLM "Software\${STOCKAT_OLD_GUID}" InstallLocation
    ${EndIf}
    ${If} $0 == ""
      ${If} ${FileExists} "$PROGRAMFILES64\Stockat\${APP_EXECUTABLE_FILENAME}"
        StrCpy $0 "$PROGRAMFILES64\Stockat"
      ${EndIf}
    ${EndIf}
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\${APP_EXECUTABLE_FILENAME}"
      StrCpy $StockatMachineDir $0
      StrCpy $StockatHasMachine "1"
    ${EndIf}

    ; 2. Detect any per-user (HKCU / AppData\Local\Programs) installation.
    ReadRegStr $1 HKCU "Software\${APP_GUID}" InstallLocation
    ${If} $1 == ""
      ReadRegStr $1 HKCU "Software\${STOCKAT_OLD_GUID}" InstallLocation
    ${EndIf}
    ${If} $1 == ""
      ${If} ${FileExists} "$LOCALAPPDATA\Programs\Stockat\${APP_EXECUTABLE_FILENAME}"
        StrCpy $1 "$LOCALAPPDATA\Programs\Stockat"
      ${EndIf}
    ${EndIf}
    ; Ignore a stray HKCU key that points to the exact same per-machine folder (failed 1.5.3/1.5.4 attempt).
    ${If} $1 != ""
    ${AndIf} $1 != $StockatMachineDir
    ${AndIf} ${FileExists} "$1\${APP_EXECUTABLE_FILENAME}"
      StrCpy $StockatUserDir $1
      StrCpy $StockatHasUser "1"
    ${EndIf}

    ; 3. Detect the installed version across all 4 uninstall keys (prefer machine when present).
    ${If} $StockatHasMachine == "1"
      ReadRegStr $StockatInstalled HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${If} $StockatInstalled == ""
        ReadRegStr $StockatInstalled HKLM "${STOCKAT_OLD_UNINSTALL_KEY}" "DisplayVersion"
      ${EndIf}
    ${EndIf}
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${EndIf}
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKCU "${STOCKAT_OLD_UNINSTALL_KEY}" "DisplayVersion"
    ${EndIf}
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${EndIf}
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKLM "${STOCKAT_OLD_UNINSTALL_KEY}" "DisplayVersion"
    ${EndIf}

    ; 4. Decide target mode and folder unambiguously.
    ${If} $StockatHasMachine == "1"
      StrCpy $hasPerMachineInstallation "1"
      StrCpy $hasPerUserInstallation "0"
      StrCpy $installMode "all"
      SetShellVarContext all
      StrCpy $StockatTargetDir $StockatMachineDir
      StrCpy $INSTDIR $StockatMachineDir
      ${If} $StockatHasUser == "1"
        StrCpy $StockatHadDuplicate "1"
      ${EndIf}
      ; In an elevated silent or inner UAC process, preserve a non-default Program Files folder
      ; before electron-builder's setInstallModePerAllUsers reads HKLM Software\APP_GUID.
      ${If} ${UAC_IsAdmin}
        ${If} ${Silent}
        ${OrIf} ${UAC_IsInnerInstance}
          ReadRegStr $2 HKLM "Software\${APP_GUID}" InstallLocation
          ${If} $2 == ""
            WriteRegStr HKLM "Software\${APP_GUID}" InstallLocation "$StockatMachineDir"
          ${EndIf}
          ; Remove any stray HKCU entry pointing to this Program Files folder BEFORE
          ; electron-builder's uninstallOldVersion HKEY_CURRENT_USER runs the old uninstaller.
          ReadRegStr $2 HKCU "Software\${APP_GUID}" InstallLocation
          ${If} $2 == $StockatMachineDir
            DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
            DeleteRegKey HKCU "Software\${APP_GUID}"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${ElseIf} $StockatHasUser == "1"
      StrCpy $hasPerUserInstallation "1"
      StrCpy $hasPerMachineInstallation "0"
      StrCpy $installMode "CurrentUser"
      SetShellVarContext current
      StrCpy $StockatTargetDir $StockatUserDir
      StrCpy $INSTDIR $StockatUserDir
    ${Else}
      StrCpy $hasPerUserInstallation "1"
      StrCpy $hasPerMachineInstallation "0"
      StrCpy $installMode "CurrentUser"
      SetShellVarContext current
    ${EndIf}
  !endif
!macroend

; Skips the confusing "All users vs Only for me" radio page:
; automatically elevates if a per-machine install exists, otherwise installs per-user cleanly.
; Never abort the installation with exit code 2 when an old/legacy uninstaller
; (e.g. v1.2 or a broken per-user entry) returns non-zero: installApplicationFiles
; and customInstall cleanly overwrite all files and remove legacy registry keys.
!macro customUnInstallCheck
  DetailPrint "Old uninstaller returned $R0 (ignored; proceeding with clean overwrite)."
!macroend

!macro customUnInstallCheckCurrentUser
  DetailPrint "Old per-user uninstaller returned $R0 (ignored; proceeding with clean overwrite)."
!macroend

!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $StockatHasMachine == "1"
      StrCpy $isForceMachineInstall "1"
    ${Else}
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !endif
!macroend

!macro customWelcomePage
  Page custom StockatIntroCreate

  Function StockatIntroCreate
    !insertmacro MUI_HEADER_TEXT "$(STOCKAT_INTRO_TITLE)" "$(STOCKAT_INTRO_SUB)"

    ${If} $StockatHadDuplicate == "1"
      StrCpy $0 "$(STOCKAT_INTRO_DUP)"
    ${ElseIf} $StockatHasMachine == "0"
    ${AndIf} $StockatHasUser == "0"
      StrCpy $0 "$(STOCKAT_INTRO_NEW)"
    ${ElseIf} $StockatInstalled == "${VERSION}"
      StrCpy $0 "$(STOCKAT_INTRO_SAME)"
    ${ElseIf} $StockatInstalled != ""
      StrCpy $0 "$(STOCKAT_INTRO_UPDATE_BEFORE)$StockatInstalled$(STOCKAT_INTRO_UPDATE_AFTER)"
    ${Else}
      StrCpy $0 "$(STOCKAT_INTRO_UPDATE_BEFORE)existante$(STOCKAT_INTRO_UPDATE_AFTER)"
    ${EndIf}

    nsDialogs::Create 1018
    Pop $1
    ${NSD_CreateLabel} 0 0u 100% 84u "$0"
    Pop $1
    nsDialogs::Show
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  Page custom ShortcutsPageCreate ShortcutsPageLeave

  Function ShortcutsPageCreate
    ; Restore a custom legacy per-user directory if setInstallModePerUser reset it to the default.
    ${If} $StockatTargetDir != ""
    ${AndIf} $StockatHasMachine == "0"
    ${AndIf} $INSTDIR == "$LOCALAPPDATA\Programs\${APP_FILENAME}"
      ReadRegStr $0 HKCU "Software\${APP_GUID}" InstallLocation
      ${If} $0 == ""
        StrCpy $INSTDIR $StockatTargetDir
      ${EndIf}
    ${EndIf}

    ${If} ${isUpdated}
      Abort
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "$(STOCKAT_SC_TITLE)" "$(STOCKAT_SC_SUB)"
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateLabel} 0 0u 100% 36u "$(STOCKAT_SC_HINT)"
    Pop $0

    ${NSD_CreateCheckbox} 0 48u 100% 12u "$(STOCKAT_SC_BOX)"
    Pop $DesktopShortcutCheckbox
    ${If} $CreateDesktopShortcut == "0"
      ${NSD_SetState} $DesktopShortcutCheckbox ${BST_UNCHECKED}
    ${Else}
      ${NSD_SetState} $DesktopShortcutCheckbox ${BST_CHECKED}
    ${EndIf}

    nsDialogs::Show
  FunctionEnd

  Function ShortcutsPageLeave
    ${NSD_GetState} $DesktopShortcutCheckbox $CreateDesktopShortcut
  FunctionEnd
!macroend

!macro customInstall
  ; 1. Remove legacy appId keys (fr.dariohd.comptoir) so Windows > Apps only lists this version.
  ; User data lives in %AppData%\Le Comptoir and Documents\Stockat and is never touched.
  DeleteRegKey HKCU "${STOCKAT_OLD_UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\${STOCKAT_OLD_GUID}"
  DeleteRegKey HKLM "${STOCKAT_OLD_UNINSTALL_KEY}"
  DeleteRegKey HKLM "Software\${STOCKAT_OLD_GUID}"

  ; 2. Free ~450 MB of obsolete LLM model files left behind by v1.2 / v1.3 installs.
  ${If} ${FileExists} "$INSTDIR\resources\llm\*.*"
    RMDir /r "$INSTDIR\resources\llm"
  ${EndIf}

  ; 3. When installing per-machine, clean up any stray per-user keys, duplicate binary folder,
  ; and duplicate per-user shortcuts so only one Stockat installation exists.
  ${If} $installMode == "all"
    DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
    DeleteRegKey HKCU "Software\${APP_GUID}"
    ${If} $StockatUserDir != ""
    ${AndIf} $StockatUserDir != $INSTDIR
    ${AndIf} ${FileExists} "$StockatUserDir\${APP_EXECUTABLE_FILENAME}"
      RMDir /r "$StockatUserDir"
    ${EndIf}
    SetShellVarContext current
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
    SetShellVarContext all
  ${EndIf}

  ; 4. Always refresh Start Menu and Desktop shortcuts so they point to the new executable and APP_ID.
  CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${If} $CreateDesktopShortcut == "0"
    Delete "$newDesktopLink"
  ${Else}
    CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  ; 5. Write a compact diagnostic log to %TEMP%\Stockat-install.log for support.
  ClearErrors
  FileOpen $0 "$TEMP\Stockat-install.log" w
  ${IfNot} ${Errors}
    FileWrite $0 "version=${VERSION}$\r$\n"
    FileWrite $0 "installMode=$installMode$\r$\n"
    FileWrite $0 "instdir=$INSTDIR$\r$\n"
    FileWrite $0 "detectedVersion=$StockatInstalled$\r$\n"
    FileWrite $0 "machineDir=$StockatMachineDir$\r$\n"
    FileWrite $0 "userDir=$StockatUserDir$\r$\n"
    FileWrite $0 "hadDuplicate=$StockatHadDuplicate$\r$\n"
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      FileWrite $0 "exePresent=1$\r$\n"
    ${Else}
      FileWrite $0 "exePresent=0$\r$\n"
    ${EndIf}
    FileClose $0
  ${EndIf}

  ; 6. Fail loudly if the executable is missing after extraction (never pretend success).
  ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP "$(STOCKAT_VERIFY_FAIL)"
    ${EndIf}
    Abort
  ${EndIf}
!macroend
