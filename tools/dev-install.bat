@echo off
setlocal
rem Simi-ni - installation de developpement (machine de l'auteur uniquement).
rem Active les extensions non signees (PlayerDebugMode), genere le manifeste
rem et relie le dossier extension\ au dossier des extensions CEP.
cd /d "%~dp0.."
for %%V in (11 12) do reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
node tools\manifest.js || goto :error
set "DEST=%APPDATA%\Adobe\CEP\extensions"
if not exist "%DEST%" mkdir "%DEST%"
rem Copie signee posee par l'installeur (META-INF absent du depot, donc jamais vu a travers
rem la jonction) : supprimee. Sinon une jonction : rmdir sans /s ne retire que le lien.
if exist "%DEST%\com.simini\META-INF\signatures.xml" rmdir /s /q "%DEST%\com.simini"
if exist "%DEST%\com.simini" rmdir "%DEST%\com.simini"
mklink /J "%DEST%\com.simini" "%CD%\extension" || goto :error
rem Ancien SIMING (com.siming, nom d'avant la 2.0.0) : copie de l'installeur ou jonction, retire
rem pour qu'After Effects ne voie pas les deux.
if exist "%DEST%\com.siming\META-INF\signatures.xml" rmdir /s /q "%DEST%\com.siming"
if exist "%DEST%\com.siming" rmdir "%DEST%\com.siming"
if exist "%DEST%\com.siming" echo Attention : ancien SIMING toujours dans %DEST%\com.siming, a retirer a la main.
echo.
echo Simi-ni relie : %DEST%\com.simini
echo Relance After Effects, puis Fenetre ^> Extensions ^> Simi-ni.
pause
exit /b 0
:error
echo.
echo Echec de l'installation de developpement.
pause
exit /b 1
