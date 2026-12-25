; Older Windows packages included Gradle intermediates. Their full names can
; exceed MAX_PATH when the old uninstaller moves them to $PLUGINSDIR\old-install.
; Keep the cache inside the old installation for the normal NSIS rollback.
!macro mikiShortenBuildPath ROOT
  ${If} ${FileExists} "${ROOT}\resources\app.asar.unpacked\node_modules\@capacitor\android\capacitor\build\*.*"
    ClearErrors
    Rename "${ROOT}\resources\app.asar.unpacked\node_modules\@capacitor\android\capacitor\build" "${ROOT}\.miki-g"
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "Could not move the old MIKI Android build cache. Check write access to ${ROOT} and run Setup again." /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER
  ; electron-builder omits these declarations for a custom running-app check.
  !macro customHeader
    !include "getProcessInfo.nsh"
    Var pid
  !macroend

  !macro customCheckAppRunning
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
    ; Only touch an existing, registered MIKI installation after the user
    ; starts installation and the normal process check has completed.
    Push $R8
    ReadRegStr $R8 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ${If} $R8 != ""
    ${AndIf} ${FileExists} "$R8\${APP_EXECUTABLE_FILENAME}"
    ${AndIf} ${FileExists} "$R8\${UNINSTALL_FILENAME}"
      !insertmacro mikiShortenBuildPath "$R8"
    ${EndIf}
    Pop $R8
    ClearErrors
  !macroend
!endif
