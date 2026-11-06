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
!macroend

!macro customInstall
  ${If} $CreateDesktopShortcut == "0"
    Delete "$newDesktopLink"
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  ${EndIf}
!macroend
