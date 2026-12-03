!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\hydralauncher-updater"
    RMDir /r "$LOCALAPPDATA\gnf-launcher-updater"
  ${endIf}
!macroend
