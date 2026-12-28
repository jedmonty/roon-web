; The Windows installer, made with Inno Setup:
;   iscc /DVersion=1.2.3 /DFrom=<folder from build.js> /O<output folder> packaging\windows\setup.iss
; service.ps1 does the work of starting, stopping and removing it.

[Setup]
AppId=RoonWeb
AppName=Roon Web
AppVersion={#Version}
AppPublisher=Roon Web
DefaultDirName={autopf}\Roon Web
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=roon-web-{#Version}-windows-x64-setup
Compression=lzma2
SolidCompression=yes
CloseApplications=no
LicenseFile={#From}\LICENSE
UninstallDisplayName=Roon Web

[Files]
Source: "{#From}\service.ps1"; Flags: dontcopy
Source: "{#From}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

; An update: none of the old version's files stay behind
[InstallDelete]
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\lib"
Type: filesandordirs; Name: "{app}\features"
Type: filesandordirs; Name: "{app}\public"

[INI]
Filename: "{app}\Roon Web.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:3000/"

[Icons]
Name: "{autoprograms}\Roon Web"; Filename: "{app}\Roon Web.url"

[Run]
Filename: "http://localhost:3000/"; Description: "Open Roon Web"; Flags: postinstall shellexec nowait skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\service.ps1"" remove"; Flags: runhidden; RunOnceId: "RemoveService"

[UninstallDelete]
Type: files; Name: "{app}\Roon Web.url"

[Code]
function Service(Script, What: String): Boolean;
var
  Code: Integer;
begin
  Result := Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + Script + '" ' + What + ' -App "' + ExpandConstant('{app}') + '"',
    '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  ExtractTemporaryFile('service.ps1');
  if Service(ExpandConstant('{tmp}\service.ps1'), 'stop') then
    Result := ''
  else
    Result := 'The Roon Web that is running now could not be stopped. Restart Windows and try again.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and not Service(ExpandConstant('{app}\service.ps1'), 'install') then
    RaiseException('Roon Web was copied, but could not be set up to start with Windows.');
end;
