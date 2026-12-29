; Second start menu entry: Glaring without a window, opened in the default browser (--server).
!macro customInstall
  Delete "$SMPROGRAMS\Hearth (Browser).lnk"
  CreateShortCut "$SMPROGRAMS\Glaring (Browser).lnk" "$INSTDIR\Glaring.exe" "--server" "$INSTDIR\Glaring.exe" 0
!macroend
!macro customUnInstall
  Delete "$SMPROGRAMS\Glaring (Browser).lnk"
!macroend
