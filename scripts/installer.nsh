; Registry key of the installs made before the appId changed from fr.dariohd.comptoir
; (UUID v5 of that appId, as electron-builder computes it). Per-user installs only.
!define STOCKAT_OLD_GUID "929933bc-03b3-58be-bbe6-fb552bfcbab4"
!define STOCKAT_OLD_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${STOCKAT_OLD_GUID}"

!ifndef BUILD_UNINSTALLER
Var DesktopShortcutCheckbox
Var CreateDesktopShortcut
Var StockatInstalled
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
  LangString STOCKAT_INTRO_NEW ${LANG_FRENCH} "Stockat ${VERSION} va être installé pour ce compte Windows.$\r$\n$\r$\nS'il a déjà été utilisé sur ce compte, les articles, les clients et les ventes sont conservés."
  LangString STOCKAT_INTRO_NEW ${LANG_ENGLISH} "Stockat ${VERSION} will be installed for this Windows account.$\r$\n$\r$\nIf it was already used on this account, the articles, clients and sales are kept."
  LangString STOCKAT_INTRO_SAME ${LANG_FRENCH} "Stockat ${VERSION} est déjà installé.$\r$\n$\r$\nContinuer réinstalle le programme. Le registre de la boutique est conservé."
  LangString STOCKAT_INTRO_SAME ${LANG_ENGLISH} "Stockat ${VERSION} is already installed.$\r$\n$\r$\nContinue reinstalls the program. The shop register is kept."
  LangString STOCKAT_INTRO_UPDATE_BEFORE ${LANG_FRENCH} "Stockat "
  LangString STOCKAT_INTRO_UPDATE_BEFORE ${LANG_ENGLISH} "Stockat "
  LangString STOCKAT_INTRO_UPDATE_AFTER ${LANG_FRENCH} " est déjà installé.$\r$\n$\r$\nContinuer le met à jour vers la version ${VERSION}. Les articles, les clients, les ventes et les photos restent sur cet ordinateur."
  LangString STOCKAT_INTRO_UPDATE_AFTER ${LANG_ENGLISH} " is already installed.$\r$\n$\r$\nContinue updates it to version ${VERSION}. Articles, clients, sales and photos stay on this computer."
!macroend

!macro customWelcomePage
  Page custom StockatIntroCreate

  Function StockatIntroCreate
    !insertmacro MUI_HEADER_TEXT "$(STOCKAT_INTRO_TITLE)" "$(STOCKAT_INTRO_SUB)"

    StrCpy $StockatInstalled ""
    ReadRegStr $StockatInstalled HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
    ${EndIf}
    ; An install made under the old appId is an update too (per-user or per-machine).
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKCU "${STOCKAT_OLD_UNINSTALL_KEY}" "DisplayVersion"
    ${EndIf}
    ${If} $StockatInstalled == ""
      ReadRegStr $StockatInstalled HKLM "${STOCKAT_OLD_UNINSTALL_KEY}" "DisplayVersion"
    ${EndIf}

    ${If} $StockatInstalled == ""
      StrCpy $0 "$(STOCKAT_INTRO_NEW)"
    ${ElseIf} $StockatInstalled == "${VERSION}"
      StrCpy $0 "$(STOCKAT_INTRO_SAME)"
    ${Else}
      StrCpy $0 "$(STOCKAT_INTRO_UPDATE_BEFORE)$StockatInstalled$(STOCKAT_INTRO_UPDATE_AFTER)"
    ${EndIf}

    nsDialogs::Create 1018
    Pop $1
    ${NSD_CreateLabel} 0 0u 100% 72u "$0"
    Pop $1
    nsDialogs::Show
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  Page custom ShortcutsPageCreate ShortcutsPageLeave

  Function ShortcutsPageCreate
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

!macro customInit
  StrCpy $CreateDesktopShortcut "1"
  !ifndef BUILD_UNINSTALLER
    ; First update after the appId change: the new registry key has no folder yet,
    ; so reuse the folder and install mode (per-user vs per-machine) of the old install.
    ReadRegStr $0 HKLM "Software\${APP_GUID}" InstallLocation
    ReadRegStr $2 HKCU "Software\${APP_GUID}" InstallLocation
    ${If} $0 == ""
      ReadRegStr $1 HKLM "Software\${STOCKAT_OLD_GUID}" InstallLocation
      ; Handle both a fresh <= 1.5.2 per-machine install ($2 == "") and a machine
      ; where an earlier silent 1.5.3/1.5.4 update wrote HKCU to the same folder ($2 == $1).
      ${If} $1 != ""
      ${AndIf} ${FileExists} "$1\*.*"
        ${If} $2 == ""
        ${OrIf} $2 == $1
          ; Tell installer.nsi (silent --updated /S) to elevate via UAC before writing to Program Files.
          StrCpy $hasPerMachineInstallation "1"
          StrCpy $hasPerUserInstallation "0"
          StrCpy $installMode "all"
          SetShellVarContext all
          StrCpy $INSTDIR $1
          ${If} ${Silent}
          ${AndIf} ${UAC_IsAdmin}
            ; Keep a non-default per-machine folder when installer.nsi calls setInstallModePerAllUsers.
            WriteRegStr HKLM "Software\${APP_GUID}" InstallLocation "$1"
          ${EndIf}
        ${EndIf}
      ${EndIf}
      ${If} $hasPerMachineInstallation != "1"
      ${AndIf} $2 == ""
        ReadRegStr $1 HKCU "Software\${STOCKAT_OLD_GUID}" InstallLocation
        ${If} $1 != ""
        ${AndIf} ${FileExists} "$1\*.*"
          StrCpy $hasPerUserInstallation "1"
          StrCpy $hasPerMachineInstallation "0"
          StrCpy $installMode "CurrentUser"
          SetShellVarContext current
          StrCpy $INSTDIR $1
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro customInstall
  ; The old "Stockat" entry in Windows > Apps points to the uninstaller just replaced:
  ; removing the app from there would uninstall this version. Drop the old keys (data untouched).
  DeleteRegKey HKCU "${STOCKAT_OLD_UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\${STOCKAT_OLD_GUID}"
  DeleteRegKey HKLM "${STOCKAT_OLD_UNINSTALL_KEY}"
  DeleteRegKey HKLM "Software\${STOCKAT_OLD_GUID}"
  ; Remove any stray per-user key pointing to this per-machine folder (left by a non-elevated 1.5.3/1.5.4 attempt).
  ${If} $installMode == "all"
    ReadRegStr $0 HKCU "Software\${APP_GUID}" InstallLocation
    ${If} $0 == $INSTDIR
      DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
      DeleteRegKey HKCU "Software\${APP_GUID}"
    ${EndIf}
  ${EndIf}
  ${If} $CreateDesktopShortcut == "0"
    Delete "$newDesktopLink"
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  ${EndIf}
!macroend
