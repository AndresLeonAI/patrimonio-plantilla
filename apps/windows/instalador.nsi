; Instalador de Windows de Patrimonio (≈ 150 KB). Crea accesos directos que abren TU instancia como una app en su propia ventana,
; usando el Microsoft Edge (o Google Chrome) que ya trae el equipo. No incluye un navegador propio: se actualiza con Edge/Chrome,
; así siempre tiene los parches de seguridad al día. No guarda datos: todo vive en tu base cifrada.
; Compilar: makensis /DAPP_URL=https://tu-app.vercel.app instalador.nsi
Unicode true
!ifndef APP_URL
  !error "Falta /DAPP_URL=https://..."
!endif
!define APP "Patrimonio"
!include "MUI2.nsh"

Name "${APP}"
OutFile "Patrimonio-Windows.exe"
InstallDir "$LOCALAPPDATA\${APP}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APP}"
Icon "icon.ico"
UninstallIcon "icon.ico"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$DESKTOP\${APP}.lnk"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir Patrimonio ahora"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Var BROWSER

Function .onInit
  StrCpy $BROWSER ""
  ReadRegStr $BROWSER HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" ""
  StrCmp $BROWSER "" 0 found
  ReadRegStr $BROWSER HKCU "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" ""
  StrCmp $BROWSER "" 0 found
  ReadRegStr $BROWSER HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" ""
  StrCmp $BROWSER "" 0 found
  ReadRegStr $BROWSER HKCU "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" ""
  StrCmp $BROWSER "" 0 found
  MessageBox MB_ICONSTOP "Patrimonio necesita Microsoft Edge o Google Chrome, y no encontré ninguno instalado. Instala uno e inténtalo de nuevo."
  Abort
found:
FunctionEnd

Section "Instalar"
  SetOutPath "$INSTDIR"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  ; Perfil propio de la app: sus cookies y su sesión quedan separadas de tu navegador diario.
  CreateShortCut "$DESKTOP\${APP}.lnk" "$BROWSER" '--app="${APP_URL}" --user-data-dir="$INSTDIR\perfil" --no-first-run --no-default-browser-check' "$INSTDIR\icon.ico" 0
  CreateShortCut "$SMPROGRAMS\${APP}.lnk" "$BROWSER" '--app="${APP_URL}" --user-data-dir="$INSTDIR\perfil" --no-first-run --no-default-browser-check' "$INSTDIR\icon.ico" 0
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}" "DisplayName" "${APP}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}" "UninstallString" "$INSTDIR\Desinstalar.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}" "Publisher" "${APP}"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}" "NoModify" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"
SectionEnd
