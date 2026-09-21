!ifndef BUILD_UNINSTALLER
Var DesktopShortcutCheckbox
Var CreateDesktopShortcut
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
!macroend

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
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
